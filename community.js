(()=>{
'use strict';
const API='https://unstable-echo-api.onrender.com';
const $=id=>document.getElementById(id);
const number=value=>new Intl.NumberFormat().format(Math.max(0,Math.floor(Number(value)||0)));
const rankArtwork=(id,className='echo-rank-artwork')=>{
 const art=document.createElement('span');
 const safe=/^(iron|bronze|silver|gold|platinum|diamond|champion|premium)$/.test(id||'')?id:'iron';
 art.className=className+' rank-emblem-sprite rank-art-'+safe;
 art.setAttribute('aria-hidden','true');return art;
};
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
let leaderboardPlayers=[];
function leaderboardLanguage(){return document.body.getAttribute('lang')||'en'}
function updateLeaderboardControls(language=leaderboardLanguage()){
 const search=$('echoLeaderboardSearch');
 if(search)search.placeholder=language==='fa'?'جست‌وجوی بازیکن...':'Search players...';
 const rank=$('echoLeaderboardRankFilter'),sort=$('echoLeaderboardSort');
 if(rank)rank.setAttribute('aria-label',language==='fa'?'فیلتر بر اساس رنک':'Filter by rank');
 if(sort)sort.setAttribute('aria-label',language==='fa'?'مرتب‌سازی جدول':'Sort leaderboard');
}
function renderLeaderboard(players){
 if(Array.isArray(players))leaderboardPlayers=players;
 const list=$('echoLeaderboard');if(!list)return;list.replaceChildren();
 const query=String($('echoLeaderboardSearch')?.value||'').trim().toLocaleLowerCase();
 const rankFilter=$('echoLeaderboardRankFilter')?.value||'all';
 const sortMode=$('echoLeaderboardSort')?.value||'rank';
 const filtered=leaderboardPlayers.filter(player=>
  String(player.name||'').toLocaleLowerCase().includes(query)&&
  (rankFilter==='all'||(player.rank?.id||'unranked')===rankFilter)
 );
 const rankOrder=['unranked','iron','bronze','silver','gold','platinum','diamond','champion','premium'];
 filtered.sort((a,b)=>sortMode==='playtime'
  ?Number(b.playtimeSeconds||0)-Number(a.playtimeSeconds||0)||Number(b.score||0)-Number(a.score||0)
  :sortMode==='score'
   ?Number(b.score||0)-Number(a.score||0)||rankOrder.indexOf(b.rank?.id||'unranked')-rankOrder.indexOf(a.rank?.id||'unranked')
   :rankOrder.indexOf(b.rank?.id||'unranked')-rankOrder.indexOf(a.rank?.id||'unranked')||Number(b.score||0)-Number(a.score||0)||Number(b.playtimeSeconds||0)-Number(a.playtimeSeconds||0));
 const fa=leaderboardLanguage()==='fa';
 if(!leaderboardPlayers.length){const li=document.createElement('li');li.className='echo-loading';li.textContent=fa?'هنوز بازیکنی در جدول نیست. برای ثبت رکورد، Echo Run را بازی کن.':'No ranked players yet. Complete an Echo Run to appear here.';list.append(li);setStatus('echoLeaderboardStatus',fa?'هنوز رکوردی ثبت نشده است.':'No player records yet.');return}
 if(!filtered.length){const li=document.createElement('li');li.className='echo-loading';li.textContent=fa?'بازیکنی با این فیلتر پیدا نشد.':'No players match these filters.';list.append(li);setStatus('echoLeaderboardStatus',fa?'نتیجه‌ای پیدا نشد.':'No matching players.');return}
 for(let index=0;index<filtered.length;index++){
  const player=filtered[index],li=document.createElement('li'),rankId=player.rank?.id||'unranked';li.className='echo-leaderboard-item rank-tier-'+rankId;
  const position=document.createElement('span');position.className='echo-position'+(index===0?' top-one':index===1?' top-two':index===2?' top-three':'');position.textContent=String(index+1).padStart(2,'0');
  const identity=document.createElement('div'),name=document.createElement('div');name.className='echo-player-name';name.textContent=player.name;const meta=document.createElement('div');meta.className='echo-player-meta';
  const rank=document.createElement('span');rank.className='echo-rank-chip rank-tier-'+rankId;
  const rankIcon=rankArtwork(rankId,'echo-rank-chip-image'),rankName=document.createElement('span');rankName.textContent=player.rank?.name||'Unranked';rank.append(rankIcon,rankName);
  const time=document.createElement('span');time.textContent='◷ '+formatTime(player.playtimeSeconds);
  meta.append(rank);
  if(player.rank?.manual){const manual=document.createElement('span');manual.className='echo-rank-manual';manual.textContent=fa?'رنک دستی':'ADMIN';manual.title=fa?'این رنک توسط مدیر تعیین شده است.':'Rank assigned by an administrator.';meta.append(manual)}
  meta.append(time);identity.append(name,meta);
  const score=document.createElement('strong');score.className='echo-score';score.textContent=number(player.score);
  li.append(position,identity,score);list.append(li);
 }
 setStatus('echoLeaderboardStatus',fa?'نمایش '+filtered.length+' از '+leaderboardPlayers.length+' بازیکن':'Showing '+filtered.length+' of '+leaderboardPlayers.length+' players');
}
async function loadLeaderboard(){
 setStatus('echoLeaderboardStatus','Updating global records…');
 try{const data=await request('/api/community/leaderboard');renderLeaderboard(data.players||[]);}
 catch(error){setStatus('echoLeaderboardStatus','Leaderboard unavailable: '+error.message)}
}
function renderRankLadder(score,currentId){
 const target=$('echoRankLadder');if(!target)return;target.replaceChildren();
 const tiers=[['Iron',17000],['Bronze',35000],['Silver',60000],['Gold',100000],['Platinum',160000],['Diamond',230000],['Champion',320000],['Premium',400000]];
 for(const [name,minimum] of tiers){const chip=document.createElement('span');chip.className='echo-rank-step'+(score>=minimum?' earned':'')+(currentId===name.toLowerCase()?' current':'');chip.textContent=name+' · '+number(minimum);target.append(chip)}
}
function renderProfile(){
 if(!profile)return;
 const rank=profile.rank||{name:'Unranked',min:0,nextMin:17000,premium:false},score=Number(profile.score)||0,fa=leaderboardLanguage()==='fa';
 const emblem=$('echoMyRank');emblem.classList.toggle('premium',Boolean(rank.premium));emblem.classList.remove(...Array.from(emblem.classList).filter(value=>value.startsWith('rank-tier-')));emblem.classList.add('rank-tier-'+(rank.id||'unranked'));emblem.replaceChildren();
 const icon=rankArtwork(rank.id,'echo-rank-emblem');
 const details=document.createElement('div');const title=document.createElement('strong');title.textContent=rank.name;const sub=document.createElement('small');sub.textContent=number(score)+' points · '+formatTime(profile.playtimeSeconds)+' playtime'+(rank.manual?(fa?' · رنک دستی مدیر':' · ADMIN-ASSIGNED RANK'):'');details.append(title,sub);emblem.append(icon,details);
 const scoreDisplay=$('echoSidebarScore');if(scoreDisplay)scoreDisplay.textContent=number(score)+(fa?' امتیاز':' POINTS');
 const progress=$('echoRankProgress'),label=$('echoRankProgressLabel');
 if(rank.manual){progress.style.width='100%';label.textContent=fa?'این رنک را مدیر تعیین کرده و به امتیاز فعلی وابسته نیست.':'This rank was assigned by an administrator and is independent of your current score.';}
 else if(rank.nextMin){const pct=Math.min(100,Math.max(0,(score-rank.min)/(rank.nextMin-rank.min)*100));progress.style.width=pct.toFixed(1)+'%';label.textContent=number(score)+' / '+number(rank.nextMin)+' points to '+nextRankName(rank.name);}
 else{progress.style.width='100%';label.textContent='Highest earned tier reached. Premium profile styling is unlocked.'}
 renderRankLadder(score,rank.id);
 const custom=$('echoCustomColor'),hint=$('echoPremiumHint'),access=$('echoThemeAccess');
 custom.disabled=false;hint.textContent=fa?'رنگ و شدت نئون فقط در همین مرورگر ذخیره می‌شود.':'Custom colour and neon intensity are saved in this browser.';access.textContent=fa?'قابل استفاده برای همه':'Available to everyone';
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
function applyGlow(value){const strength=Math.max(0,Math.min(100,Number(value)||0));const saved=readTheme(),color=saved.customColor||saved.accent||palette[0],alpha=Math.round(8+strength*.55).toString(16).padStart(2,'0');document.documentElement.style.setProperty('--echo-glow','0 0 '+Math.round(10+strength*.42)+'px '+color+alpha);const slider=$('echoNeonStrength'),label=$('echoNeonStrengthValue');if(slider)slider.value=String(strength);if(label)label.textContent=strength+'%';}
function saveTheme(partial){
 const old=readTheme(),next={...old,...partial};
 try{localStorage.setItem('echoDisplayPrefsV1',JSON.stringify(next))}catch{}
}
function initTheme(){
 const saved=readTheme();applyIconSize(saved.iconSize||20);
 const accent=saved.accent||palette[0];
 if(saved.customColor)applyAccent(saved.customColor);else applyAccent(palette.includes(accent)?accent:palette[0]);
 applyGlow(saved.neonStrength??45);
 document.querySelectorAll('.echo-swatch').forEach(button=>button.addEventListener('click',()=>{const color=button.dataset.color;if(!palette.includes(color))return;applyAccent(color);saveTheme({accent:color,customColor:''})}));
 $('echoIconSize')?.addEventListener('input',event=>{applyIconSize(event.target.value);saveTheme({iconSize:Number(event.target.value)})});
 $('echoCustomColor')?.addEventListener('input',event=>{applyAccent(event.target.value);saveTheme({accent:event.target.value,customColor:event.target.value});applyGlow(readTheme().neonStrength??45)});
 $('echoNeonStrength')?.addEventListener('input',event=>{applyGlow(event.target.value);saveTheme({neonStrength:Number(event.target.value)})});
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
 updateLeaderboardControls();startPresence();loadLeaderboard();loadComments();initTheme();
 setInterval(loadLeaderboard,60000);
}
$('echoLeaderboardRefresh')?.addEventListener('click',loadLeaderboard);
loadLeaderboard();
$('echoLeaderboardSearch')?.addEventListener('input',()=>renderLeaderboard());
$('echoLeaderboardRankFilter')?.addEventListener('change',()=>renderLeaderboard());
$('echoLeaderboardSort')?.addEventListener('change',()=>renderLeaderboard());
window.addEventListener('echo:language',event=>{updateLeaderboardControls(event.detail?.language||leaderboardLanguage());renderLeaderboard()});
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
