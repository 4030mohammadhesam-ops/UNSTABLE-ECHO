(()=>{
'use strict';
const API='https://unstable-echo-api.onrender.com';
const $=id=>document.getElementById(id);
const number=value=>new Intl.NumberFormat().format(Math.max(0,Math.floor(Number(value)||0)));
let visitorId='',profile=null,presenceTimer=null,initialized=false;
const palette=['#c8ff55','#5de4f2','#ff5d9e','#a98bff'];
function request(path,options={}){
 return fetch(API+path,{...options,headers:{'Content-Type':'application/json',...(window.echoAccessToken?{Authorization:'Bearer '+window.echoAccessToken}:{}),...(options.headers||{})}})
  .then(async response=>{const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'Request failed.');return data});
}
function formatTime(seconds){
 const total=Math.max(0,Math.floor(Number(seconds)||0)),hours=Math.floor(total/3600),minutes=Math.floor((total%3600)/60);
 return hours?hours+'h '+minutes+'m':minutes+'m';
}
function setStatus(id,message){const el=$(id);if(el)el.textContent=message}
function renderLeaderboard(players){
 const list=$('echoLeaderboard');if(!list)return;list.replaceChildren();
 if(!players.length){const li=document.createElement('li');li.className='echo-loading';li.textContent='No ranked players yet. Complete an Echo Run to appear here.';list.append(li);return}
 for(const player of players){
  const li=document.createElement('li');li.className='echo-leaderboard-item';
  const position=document.createElement('span');position.className='echo-position'+(player.position===1?' top-one':player.position===2?' top-two':player.position===3?' top-three':'');position.textContent=String(player.position).padStart(2,'0');
  const identity=document.createElement('div');const name=document.createElement('div');name.className='echo-player-name';name.textContent=player.name;const meta=document.createElement('div');meta.className='echo-player-meta';
  const rank=document.createElement('span');rank.className='echo-rank-chip';rank.textContent=player.rank?.name||'Unranked';
  const time=document.createElement('span');time.textContent='◷ '+formatTime(player.playtimeSeconds);
  meta.append(rank,time);identity.append(name,meta);
  const score=document.createElement('strong');score.className='echo-score';score.textContent=number(player.score);
  li.append(position,identity,score);list.append(li);
 }
}
async function loadLeaderboard(){
 setStatus('echoLeaderboardStatus','Updating global records…');
 try{const data=await request('/api/community/leaderboard');renderLeaderboard(data.players||[]);setStatus('echoLeaderboardStatus',(data.players?.length||0)+' players · updated '+new Date(data.updatedAt||Date.now()).toLocaleTimeString());}
 catch(error){setStatus('echoLeaderboardStatus','Leaderboard unavailable: '+error.message)}
}
function renderRankLadder(score,currentId){
 const target=$('echoRankLadder');if(!target)return;target.replaceChildren();
 const tiers=[['Iron',17000],['Bronze',35000],['Silver',60000],['Gold',100000],['Platinum',160000],['Diamond',230000],['Champion',320000],['Premium',400000]];
 for(const [name,minimum] of tiers){const chip=document.createElement('span');chip.className='echo-rank-step'+(score>=minimum?' earned':'')+(currentId===name.toLowerCase()?' current':'');chip.textContent=name+' · '+number(minimum);target.append(chip)}
}
function renderProfile(){
 if(!profile)return;
 const rank=profile.rank||{name:'Unranked',min:0,nextMin:17000,premium:false},score=Number(profile.score)||0;
 const emblem=$('echoMyRank');emblem.classList.toggle('premium',Boolean(rank.premium));emblem.replaceChildren();
 const icon=document.createElement('span');icon.className='echo-rank-emblem';icon.textContent=rank.name==='Premium'?'✦':rank.name.slice(0,1).toUpperCase();
 const details=document.createElement('div');const title=document.createElement('strong');title.textContent=rank.name;const sub=document.createElement('small');sub.textContent=number(score)+' points · '+formatTime(profile.playtimeSeconds)+' playtime';details.append(title,sub);emblem.append(icon,details);
 const progress=$('echoRankProgress'),label=$('echoRankProgressLabel');
 if(rank.nextMin){const pct=Math.min(100,Math.max(0,(score-rank.min)/(rank.nextMin-rank.min)*100));progress.style.width=pct.toFixed(1)+'%';label.textContent=number(score)+' / '+number(rank.nextMin)+' points to '+nextRankName(rank.name);}
 else{progress.style.width='100%';label.textContent='Highest earned tier reached. Premium profile styling is unlocked.'}
 renderRankLadder(score,rank.id);
 const custom=$('echoCustomColor'),hint=$('echoPremiumHint'),access=$('echoThemeAccess');
 custom.disabled=!rank.premium;hint.textContent=rank.premium?'Premium unlocked: choose a custom accent colour.':'Unlock custom accent colours at 400,000 points.';access.textContent=rank.premium?'Premium unlocked':'Preset colours for all players';
 const saved=readTheme();if(rank.premium&&saved?.customColor)applyAccent(saved.customColor);
}
function nextRankName(current){const names=['Iron','Bronze','Silver','Gold','Platinum','Diamond','Champion','Premium'];const i=names.indexOf(current);return names[Math.min(names.length-1,i+1)]||'next rank'}
async function loadProfile(){
 if(!visitorId)return;
 try{profile=await request('/api/community/profile/'+encodeURIComponent(visitorId));renderProfile();return true}
 catch(error){setStatus('echoRankProgressLabel','Profile is not synced yet. Complete registration and try again.');return false}
}
function readTheme(){try{return JSON.parse(localStorage.getItem('echoDisplayPrefsV1')||'{}')}catch{return{}}}
function applyAccent(color){
 if(!/^#[0-9a-f]{6}$/i.test(color))return;
 document.documentElement.style.setProperty('--echo-accent',color);
 const input=$('echoCustomColor');if(input)input.value=color;
}
function applyIconSize(value){
 const size=Math.max(14,Math.min(30,Number(value)||20));
 document.documentElement.style.setProperty('--echo-icon-size',size+'px');
 if($('echoIconSize'))$('echoIconSize').value=String(size);
 if($('echoIconSizeValue'))$('echoIconSizeValue').textContent=size+' px';
}
function saveTheme(partial){
 const old=readTheme(),next={...old,...partial};
 try{localStorage.setItem('echoDisplayPrefsV1',JSON.stringify(next))}catch{}
}
function initTheme(){
 const saved=readTheme();applyIconSize(saved.iconSize||20);
 const accent=saved.accent||palette[0];
 if(profile?.rank?.premium&&saved.customColor)applyAccent(saved.customColor);else applyAccent(palette.includes(accent)?accent:palette[0]);
 document.querySelectorAll('.echo-swatch').forEach(button=>button.addEventListener('click',()=>{const color=button.dataset.color;if(!palette.includes(color))return;applyAccent(color);saveTheme({accent:color,customColor:''})}));
 $('echoIconSize')?.addEventListener('input',event=>{applyIconSize(event.target.value);saveTheme({iconSize:Number(event.target.value)})});
 $('echoCustomColor')?.addEventListener('input',event=>{if(!profile?.rank?.premium)return;applyAccent(event.target.value);saveTheme({accent:event.target.value,customColor:event.target.value})});
}
async function loadComments(){
 try{
  const data=await request('/api/community/comments'),list=$('echoCommentsList');list.replaceChildren();
  if(!data.comments?.length){const empty=document.createElement('p');empty.className='echo-muted';empty.textContent='No approved comments yet. Be the first to share constructive feedback.';list.append(empty);return}
  for(const item of data.comments){
   const card=document.createElement('article');card.className='echo-comment';
   const head=document.createElement('div');head.className='echo-comment-head';
   const name=document.createElement('strong');name.textContent=item.name||'Player';
   const date=document.createElement('time');date.dateTime=item.createdAt||'';date.textContent=item.createdAt?new Date(item.createdAt).toLocaleDateString():'';
   const body=document.createElement('p');body.textContent=item.text||'';
   head.append(name,date);card.append(head,body);list.append(card);
  }
 }catch(error){setStatus('echoCommentsList','Comments could not be loaded: '+error.message)}
}
async function pingPresence(){
 if(!visitorId||document.hidden)return;
 try{const data=await request('/api/visitor/presence',{method:'POST',body:JSON.stringify({visitorId})});if(profile&&Number.isFinite(data.playtimeSeconds)){profile.playtimeSeconds=data.playtimeSeconds;renderProfile()}}
 catch(error){console.warn('ECHO presence update failed:',error.message)}
}
function startPresence(){if(presenceTimer)return;pingPresence();presenceTimer=setInterval(pingPresence,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)pingPresence()})}
async function start(){
 if(initialized)return;
 visitorId=window.echoVisitorId||localStorage.getItem('unstableEchoVisitorId')||'';
 const gate=$('echoNameGate');
 if(!visitorId||!localStorage.getItem('unstableEchoVisitorName')||(gate&&!gate.hidden))return;
 initialized=true;
 await loadProfile();
 startPresence();loadLeaderboard();loadComments();initTheme();
 setInterval(loadLeaderboard,60000);
}
$('echoLeaderboardRefresh')?.addEventListener('click',loadLeaderboard);
$('echoCommentForm')?.addEventListener('submit',async event=>{
 event.preventDefault();
 const textValue=$('echoCommentText').value.trim(),button=$('echoCommentSubmit');
 if(!visitorId){setStatus('echoCommentStatus','Register your name before posting.');return}
 button.disabled=true;setStatus('echoCommentStatus','Sending for moderator review…');
 try{const data=await request('/api/community/comments',{method:'POST',body:JSON.stringify({visitorId,text:textValue})});$('echoCommentText').value='';setStatus('echoCommentStatus',data.message||'Sent for review.');}
 catch(error){setStatus('echoCommentStatus',error.message)}
 finally{button.disabled=false}
});
window.addEventListener('echo:registered',()=>{if(initialized)loadProfile();else start()});
const language=$('languageSelect');language?.addEventListener('change',()=>{loadLeaderboard();loadComments()});
const readyPoll=setInterval(()=>{const gate=$('echoNameGate');const ready=Boolean((window.echoVisitorId||localStorage.getItem('unstableEchoVisitorId'))&&localStorage.getItem('unstableEchoVisitorName')&&(!gate||gate.hidden));if(ready){clearInterval(readyPoll);start()}},1500);
setTimeout(()=>clearInterval(readyPoll),90000);
document.addEventListener('DOMContentLoaded',start);
})();
