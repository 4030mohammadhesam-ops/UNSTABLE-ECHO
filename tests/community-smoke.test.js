'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const frontendPath = path.join(__dirname, '..', 'index.html');
const frontendSource = require('node:fs').readFileSync(frontendPath, 'utf8');
const shopSource = require('node:fs').readFileSync(path.join(__dirname, '..', 'shop.html'), 'utf8');
const blueprintPack = JSON.parse(require('node:fs').readFileSync(path.join(__dirname, '..', 'blueprints', 'unstable-expansion-pack.json'), 'utf8'));
const zlib = require('node:zlib');
const adminSource = require('node:fs').readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
const communitySource = require('node:fs').readFileSync(path.join(__dirname, '..', 'community.js'), 'utf8');
const serverSource = require('node:fs').readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const communityCssSource = require('node:fs').readFileSync(path.join(__dirname, '..', 'community.css'), 'utf8');
const aiSource = require('node:fs').readFileSync(path.join(__dirname, '..', 'echo-ai.html'), 'utf8');
assert.ok(shopSource.includes("request('/api/shop/purchase'") && shopSource.includes("fetch(API+path"), 'market must submit purchases to the server');
assert.ok(adminSource.includes('id="panelLanguage"') && adminSource.includes('id="panelTheme"') && adminSource.includes('id="panelDensity"') && adminSource.includes('id="panelTextSize"'), 'admin panel must expose language and appearance preferences');
assert.ok(adminSource.includes('id="newsStudio"') && adminSource.includes('id="newsForm"') && adminSource.includes('async function loadNews()') && adminSource.includes('id="newsSchedule"'), 'admin panel must provide news authoring, scheduling and management');
assert.ok(frontendSource.includes('href="news.html"') && frontendSource.includes('id="homeNewsFeatured"') && frontendSource.includes('api/news'), 'homepage must promote the dedicated news page and load the latest public story');
assert.ok(require('node:fs').readFileSync(path.join(__dirname, '..', 'news.html'), 'utf8').includes('id="newsGrid"'), 'the dedicated news page must render the public article archive');
assert.ok(serverSource.includes("app.get('/api/news'") && serverSource.includes("app.get('/api/admin/news'") && serverSource.includes("app.post('/api/admin/news/:id/action'"), 'news API must expose public listing and protected admin publishing controls');
assert.ok(serverSource.includes('news: Array.isArray(parsed.news)') && serverSource.includes('incoming.news'), 'news must survive normalization and backup restore');
assert.ok(adminSource.includes('id="newsAdded"') && adminSource.includes('id="newsImproved"') && adminSource.includes('id="newsFixed"'), 'news editor must separate added features, improvements and fixes');
assert.ok(serverSource.includes('const changeList = value') && serverSource.includes('      added,') && serverSource.includes('      improved,') && serverSource.includes('      fixed,'), 'news API must persist structured changelog entries');
assert.ok(require('node:fs').readFileSync(path.join(__dirname, '..', 'news.html'), 'utf8').includes('WHAT CHANGED IN THIS UPDATE'), 'public news detail must show structured patch notes');
assert.ok(adminSource.includes('id="loginServerStatus"') && adminSource.includes('adminNotConfigured') && adminSource.includes("await request('/api/admin/visitors')"), 'admin login must diagnose missing configuration and validate sessions before opening the dashboard');
assert.ok(adminSource.includes("action(v,'rank'") && adminSource.includes("action(v,'auto-rank')"), 'admin panel must support manual and automatic rank controls');
assert.ok(frontendSource.includes('id="echoLeaderboardSearch"') && frontendSource.includes('id="echoLeaderboardRankFilter"') && frontendSource.includes('id="echoLeaderboardSort"'), 'public leaderboard must expose search, rank filter and sort controls');
assert.ok(frontendSource.includes('href="index.html?view=arcade"') && frontendSource.includes('id="arcadeScorePanel"'), 'Echo Run must have a focused page with its own score and wallet panel');
const mainNavigation = frontendSource.match(/<nav class="nav"[\s\S]*?<\/nav>/)?.[0] || '';
assert.ok(frontendSource.includes('html:not(.echo-arcade-mode) #game{display:none!important}') && frontendSource.includes('data-en="ECHO HUB"'), 'the arcade must be hidden from the main page and promoted as a dedicated ECHO HUB');
assert.ok(mainNavigation.includes('href="shop.html"') && shopSource.includes('href="index.html?view=arcade"'), 'the market must be directly reachable from the main navigation and ECHO HUB');
assert.ok(communityCssSource.includes('.echo-leaderboard{grid-column:2;grid-row:1}') && communityCssSource.includes('.echo-profile-panel{grid-column:1;grid-row:1}'), 'desktop leaderboard must be placed in the right column');
assert.ok(communityCssSource.includes('.echo-community-grid .echo-leaderboard,.echo-community-grid .echo-profile-panel{grid-column:1;grid-row:auto}'), 'community panels must stack on narrow screens');
assert.ok(shopSource.includes('data-category="rank"') && shopSource.includes('data-category="schematic"') && shopSource.includes('DOWNLOAD .SCHEM') && shopSource.includes('3D PREVIEW') && shopSource.includes('DOWNLOAD SKIN PNG'), 'market must offer ranks, downloadable schematics, 3D skins and PNG textures');

assert.ok(frontendSource.includes("ROHAM EXCLUSIVE THEME") && frontendSource.includes("normalize('NFKC')"), 'Roham theme must normalize case and Unicode name variants');
assert.ok(frontendSource.includes("['roham','رهام']") && frontendSource.includes("echo:registered"), 'Roham-only theme must activate from the registered name, including saved profiles');
assert.ok(frontendSource.includes("رهام نوب تو چیتری") && frontendSource.includes("assets/roham/") && frontendSource.includes("1000084569.png") && frontendSource.includes("1000074050.jpg"), 'Roham theme must preserve the requested red message and supplied photo assets');
assert.ok(frontendSource.includes("overlay.hidden=!enabled") && frontendSource.includes("photoWall.hidden=!enabled"), 'Roham visuals must remain exclusive to matching names and be hidden for other visitors');

assert.ok(frontendSource.includes('id="echoCustomColor"') && frontendSource.includes('id="echoNeonStrength"') && frontendSource.includes('id="echoSettingsReset"'), 'custom neon settings must expose colour, intensity and reset controls');
assert.ok(frontendSource.includes('unstableEchoDisplaySettingsV1') && frontendSource.includes("addEventListener('input'") && frontendSource.includes("setProperty('--echo-accent'"), 'custom display settings must persist and apply to the page');
assert.ok(communitySource.includes('No players match these filters.') && communitySource.includes('player.rank?.manual'), 'leaderboard must filter cached data and identify manual ranks');
assert.ok(serverSource.includes("app.get('/api/ai/status'") && serverSource.includes("callGemini('Reply with exactly ECHO_OK.'"), 'AI diagnostics must probe an actual Gemini response, not only a configured key');
assert.ok(serverSource.includes('async function analyzeMinecraftGameplayFrames') && serverSource.includes("reviewType: 'minecraft_gameplay'"), 'automatic video review must focus on Minecraft gameplay evidence');
assert.ok(serverSource.includes('probeVideoMetadata') && serverSource.includes('Source resolution (technical metadata only): ') && serverSource.includes('Requested review focus'), 'video review must separate file metadata from the selected Minecraft gameplay focus');
assert.ok(serverSource.includes('ECHO_MINECRAFT_RADAR:') && serverSource.includes('const gameplayRadar = radarMatch ?'), 'Minecraft gameplay indicators must be returned as structured radar metrics');
assert.ok(frontendSource.includes('function buildVideoQualityRadar') && frontendSource.includes('minecraft-gameplay-radar') && frontendSource.includes('HUD readability'), 'Video Lab must visualize Minecraft-specific gameplay evidence in its radar chart');
assert.ok(serverSource.includes('ECHO_VIDEO_EVIDENCE:') && serverSource.includes('const evidenceReport = null')===false && serverSource.includes('evidenceReport = {'), 'video review must return validated confidence and frame evidence');
assert.ok(frontendSource.includes('function buildVideoEvidenceReport') && frontendSource.includes('video-evidence-item'), 'Video Lab must display confidence, frame references and limitations');
assert.ok(serverSource.includes('adminLoginConfigured: Boolean(ADMIN_PASSWORD)') && serverSource.includes('ADMIN_LOGIN_NOT_CONFIGURED'), 'health diagnostics must expose whether admin login is configured without exposing its secret');
assert.ok(!serverSource.includes('analyzeVideoFrames') && !serverSource.includes('buildCombinedForecast'), 'video frames must not be used for combat comparison');
assert.ok(aiSource.includes('/api/ai/status') && aiSource.includes('function addTyping()') && aiSource.includes('retryStatus'), 'AI UI must show live service diagnostics and a typing state');
assert.ok(frontendSource.includes('id="videoProgress"') && frontendSource.includes('uploadVideoForReview') && frontendSource.includes('video-progress-track'), 'Video Lab must expose accessible upload and processing progress');
assert.ok(frontendSource.includes('id="echoGlobalLoader"') && frontendSource.includes('renderVideoReview(data)') && frontendSource.includes('video-report-meta'), 'site-wide network activity and the structured video report must have visible loading/result UI');
assert.ok(shopSource.includes("Authorization:'Bearer '+accessToken"), 'market must authenticate wallet requests');
assert.ok(shopSource.includes('mc-heads.net/skin/') && shopSource.includes('skinview3d.SkinViewer'), 'skin previews must expose PNG textures and interactive 3D models');
assert.equal(Object.keys(blueprintPack).length, 15, 'the expansion pack must contain fifteen additional schematic files');
for (const [filename, encoded] of Object.entries(blueprintPack)) {
  assert.ok(filename.endsWith('.schem'), 'schematic pack entries must use the .schem extension');
  let schematicBytes;
  try {
    schematicBytes = zlib.gunzipSync(Buffer.from(encoded, 'base64'));
  } catch (error) {
    throw new Error('Invalid gzip/NBT schematic payload: ' + filename + ' — ' + error.message);
  }
  assert.equal(schematicBytes.readUInt8(0), 10, 'schematic payload must be a gzip-compressed NBT compound: ' + filename);
  const dataVersionOffset = schematicBytes.indexOf(Buffer.from('DataVersion'));
  assert.ok(dataVersionOffset > 0 && schematicBytes.readInt32BE(dataVersionOffset + Buffer.byteLength('DataVersion')) === 4671, 'expansion schematics must target Minecraft Java 1.21.11 DataVersion 4671: ' + filename);
}

assert.ok(serverSource.includes("id: 'schem-echo-grand-citadel'") && serverSource.includes("id: 'schem-echo-ancient-archive'"), 'market must include the expanded Unstable schematic collection');
assert.ok(serverSource.includes("name: 'Nether Transit Hub'") && serverSource.includes("name: 'Echo Community Event Plaza'"), 'event-focused schematic names must describe non-combat community builds');
assert.ok(
  frontendSource.includes('localStorage.setItem(bestKey,String(best));if(window.echoSyncScore)window.echoSyncScore(best);'),
  'HMKING45 reward must sync its best score to the server'
);

(async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'echo-smoke-'));
  const port = 18780 + Math.floor(Math.random() * 500);
  const adminPassword = 'echo-smoke-test-password';
  const env = {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    ADMIN_PASSWORD: adminPassword,
    GEMINI_API_KEY: '',
    DATA_FILE: path.join(tempDir, 'site-data.json'),
    ECHO_TEST_ALLOW_EPHEMERAL_WALLET: 'true'
  };
  const child = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk.toString(); });
  child.stderr.on('data', chunk => { logs += chunk.toString(); });
  const base = 'http://127.0.0.1:' + port;
  const call = async (route, options = {}) => {
    const response = await fetch(base + route, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  };
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        const { response } = await call('/api/health');
        if (response.ok) { ready = true; break; }
      } catch {}
      await delay(250);
    }
    assert.equal(ready, true, 'server should start');
    const visitorId = 'test_user_000000000001';
    const health = await call('/api/health');
    assert.equal(health.data.walletReady, true);
    assert.equal(health.data.adminLoginConfigured, true);
    const aiStatus = await call('/api/ai/status');
    assert.equal(aiStatus.response.status, 200);
    assert.equal(aiStatus.data.status, 'not_configured');
    assert.equal(aiStatus.data.configured, false);
    assert.equal('apiKey' in aiStatus.data, false);
    const missingVideo = await call('/api/analyze', { method: 'POST' });
    assert.equal(missingVideo.response.status, 400);
    const matchupVideo = new FormData();
    matchupVideo.append('video', new Blob(['test clip'], { type: 'video/mp4' }), 'sample.mp4');
    const blockedMatchupVideo = await fetch(base + '/api/predict', { method: 'POST', body: matchupVideo });
    assert.equal(blockedMatchupVideo.status, 410);
    const registered = await call('/api/visitor/register', {
      method: 'POST',
      body: JSON.stringify({ visitorId, name: 'ECHO Test', bestScore: 450000 })
    });
    assert.equal(registered.response.status, 200);
    assert.ok(typeof registered.data.accessToken === 'string' && registered.data.accessToken.length >= 32);
    const visitorAuth = { Authorization: 'Bearer ' + registered.data.accessToken };
    const initialProfile = await call('/api/community/profile/' + visitorId);
    assert.equal(initialProfile.data.score, 0, 'registration must not accept a client-reported initial score');
    const catalog = await call('/api/shop/catalog');
    assert.equal(catalog.response.status, 200);
    assert.equal(catalog.data.items.length, 50);
    assert.equal(catalog.data.items.filter(item => item.type === 'rank').length, 8);
const rankCatalog = catalog.data.items.filter(item => item.type === 'rank').sort((a,b)=>a.rankLevel-b.rankLevel);
assert.deepEqual(rankCatalog.map(item => item.price), [15000,30000,50000,80000,130000,190000,260000,350000], 'rank prices must remain stable');
assert.deepEqual(rankCatalog.map(item => item.dailyBonus), [100,150,250,400,650,900,1300,1800], 'daily rewards must scale by rank');
assert.ok(rankCatalog.every(item => Array.isArray(item.features) && item.features.length >= 2 && Array.isArray(item.featuresFa) && item.featuresFa.length === item.features.length), 'every rank must expose bilingual perks');
assert.ok(rankCatalog.find(item => item.rankId === 'silver').features.some(item => item.includes('profile frame')), 'Silver must unlock a stronger profile feature');
assert.ok(rankCatalog.find(item => item.rankId === 'premium').features.some(item => item.includes('showcase')), 'Premium must unlock the highest-tier showcase feature');
assert.ok(require('node:fs').existsSync(path.join(__dirname, '..', 'assets', 'rank-emblems.svg')), 'rank emblem artwork must exist');
assert.ok(shopSource.includes('id="claimDailyBonus"') && shopSource.includes('/api/shop/daily-bonus') && shopSource.includes('rank-perks'), 'market must display rank perks and a real daily reward claim control');
assert.ok(communitySource.includes('rankArtwork') && communityCssSource.includes('.echo-rank-chip-image'), 'profile and leaderboard must display the rank emblem artwork');
    assert.equal(catalog.data.items.filter(item => item.type === 'schematic').length, 20);
    assert.equal(catalog.data.items.filter(item => (item.type || 'skin') === 'skin').length, 22);
    assert.ok(catalog.data.items.some(item => item.id === 'schem-echo-grand-citadel' && item.packKey === 'echo-grand-citadel.schem' && item.dimensions === '39 × 22 × 39'));
    assert.ok(catalog.data.items.filter(item => item.type === 'schematic' && item.packKey).every(item => blueprintPack[item.packKey]), 'every expansion schematic in the API catalog must exist in the downloadable pack');
    assert.ok(catalog.data.items.some(item => item.id === 'schem-unstable-nexus' && item.downloadUrl.endsWith('/blueprints/unstable-nexus.schem')));
    assert.ok(catalog.data.items.some(item => item.id === 'rank-premium' && item.rankId === 'premium'));
    assert.equal(catalog.data.walletReady, true);
    const walletUnauthorized = await call('/api/visitor/wallet/' + visitorId);
    assert.equal(walletUnauthorized.response.status, 401);
    const walletStart = await call('/api/visitor/wallet/' + visitorId, { headers: visitorAuth });
    assert.equal(walletStart.response.status, 200);
    assert.equal(walletStart.data.walletPoints, 0);
    assert.equal(walletStart.data.walletReady, true);
assert.equal(walletStart.data.rank.id, 'unranked');
    assert.equal(walletStart.data.dailyBonus.amount, 0);
    const lockedDailyBonus = await call('/api/shop/daily-bonus', {
      method: 'POST', headers: visitorAuth, body: JSON.stringify({ visitorId })
    });
    assert.equal(lockedDailyBonus.response.status, 403, 'unranked players must not claim rank rewards');
    const scoreUnauthorized = await call('/api/visitor/score', {
      method: 'POST', body: JSON.stringify({ visitorId, bestScore: 5000000 })
    });
    assert.equal(scoreUnauthorized.response.status, 401);
    const scoreSynced = await call('/api/visitor/score', {
      method: 'POST', headers: visitorAuth,
      body: JSON.stringify({ visitorId, bestScore: 5000000 })
    });
    assert.equal(scoreSynced.response.status, 200);
    assert.equal(scoreSynced.data.score, 5000000);
const scoreOnlyWallet = await call('/api/visitor/wallet/' + visitorId, { headers: visitorAuth });
    assert.equal(scoreOnlyWallet.data.rank.name, 'Premium');
    assert.equal(scoreOnlyWallet.data.dailyBonus.amount, 0, 'client-reported score alone must not unlock spendable daily rank rewards');
    const scoreOnlyClaim = await call('/api/shop/daily-bonus', {
      method: 'POST', headers: visitorAuth, body: JSON.stringify({ visitorId })
    });
    assert.equal(scoreOnlyClaim.response.status, 403, 'score-only ranks must not mint daily wallet points');
    const profile = await call('/api/community/profile/' + visitorId);
    assert.equal(profile.data.rank.name, 'Premium');
    assert.equal(profile.data.rank.premium, true);
    assert.equal('ip' in profile.data, false);

    const rankCases = [
      { id: 'rank_test_000000000001', score: 16999, expected: 'Unranked' },
      { id: 'rank_test_000000000002', score: 17000, expected: 'Iron' },
      { id: 'rank_test_000000000003', score: 399999, expected: 'Champion' },
      { id: 'rank_test_000000000004', score: 400000, expected: 'Premium' },
      { id: 'rank_test_000000000005', score: 8000000, expected: 'Premium' }
    ];
    for (const item of rankCases) {
      const result = await call('/api/visitor/register', {
        method: 'POST',
        body: JSON.stringify({ visitorId: item.id, name: item.expected + ' Test', bestScore: item.score })
      });
      assert.equal(result.response.status, 200);
      const rankAuth = { Authorization: 'Bearer ' + result.data.accessToken };
      const scoreUpdate = await call('/api/visitor/score', { method: 'POST', headers: rankAuth, body: JSON.stringify({ visitorId: item.id, bestScore: item.score }) });
      assert.equal(scoreUpdate.response.status, 200);
      const publicProfile = await call('/api/community/profile/' + item.id);
      assert.equal(publicProfile.data.rank.name, item.expected);
    }

    const zeroScoreId = 'leaderboard_zero_score_01';
    const zeroScorePlayer = await call('/api/visitor/register', {
      method: 'POST',
      body: JSON.stringify({ visitorId: zeroScoreId, name: 'New Player' })
    });
    assert.equal(zeroScorePlayer.response.status, 200);
    const leaderboard = await call('/api/community/leaderboard');
    assert.equal(leaderboard.response.status, 200);
    assert.ok(leaderboard.data.players.some(player => player.name === 'New Player' && player.score === 0), 'leaderboard must include registered players who have not earned points yet');
    assert.equal(leaderboard.data.players[0].rank.id, 'premium', 'leaderboard must put the highest rank tier first');
    assert.equal(leaderboard.data.players[0].score, 8000000, 'players within the same rank tier must be ordered by score');

    const presenceUnauthorized = await call('/api/visitor/presence', { method: 'POST', body: JSON.stringify({ visitorId }) });
    assert.equal(presenceUnauthorized.response.status, 401);
    await call('/api/visitor/presence', { method: 'POST', headers: visitorAuth, body: JSON.stringify({ visitorId }) });
    await delay(1100);
    const heartbeat = await call('/api/visitor/presence', { method: 'POST', headers: visitorAuth, body: JSON.stringify({ visitorId }) });
    assert.equal(heartbeat.response.status, 200);
    assert.ok(heartbeat.data.playtimeSeconds >= 1);

    const commentUnauthorized = await call('/api/community/comments', {
      method: 'POST', body: JSON.stringify({ visitorId, text: 'A forged comment attempt.' })
    });
    assert.equal(commentUnauthorized.response.status, 401);
    const sent = await call('/api/community/comments', {
      method: 'POST', headers: visitorAuth,
      body: JSON.stringify({ visitorId, text: 'A helpful community note.' })
    });
    assert.equal(sent.response.status, 201);
    const publicBeforeReview = await call('/api/community/comments');
    assert.equal(publicBeforeReview.data.comments.length, 0);
    const limited = await call('/api/community/comments', {
      method: 'POST', headers: visitorAuth,
      body: JSON.stringify({ visitorId, text: 'A second note too soon.' })
    });
    assert.equal(limited.response.status, 429);

    const testUnauthorized = await call('/api/visitor/test', { method: 'POST', body: JSON.stringify({ visitorId, matches: [] }) });
    assert.equal(testUnauthorized.response.status, 401);
    const testSaved = await call('/api/visitor/test', { method: 'POST', headers: visitorAuth, body: JSON.stringify({ visitorId, matches: [{ name: 'Test Character', percent: 88 }] }) });
    assert.equal(testSaved.response.status, 200);

    const badLogin = await call('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: 'not-the-admin-password' })
    });
    assert.equal(badLogin.response.status, 401);
    assert.equal(badLogin.data.code, 'ADMIN_INVALID_PASSWORD');
    const login = await call('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: adminPassword })
    });
    assert.equal(login.response.status, 200);
    const auth = { Authorization: 'Bearer ' + login.data.token };
    const manualRank = await call('/api/admin/visitor/' + visitorId + '/action', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ action: 'rank', rankId: 'diamond' })
    });
    assert.equal(manualRank.response.status, 200);
    assert.equal(manualRank.data.visitor.rank.name, 'Diamond');
    assert.equal(manualRank.data.visitor.rank.manual, true);
    assert.equal(manualRank.data.visitor.rankOverride, 'diamond');
    const manualPublicProfile = await call('/api/community/profile/' + visitorId);
    assert.equal(manualPublicProfile.data.rank.name, 'Diamond');
    assert.equal(manualPublicProfile.data.rank.manual, true);
    const invalidRank = await call('/api/admin/visitor/' + visitorId + '/action', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ action: 'rank', rankId: 'mythic' })
    });
    assert.equal(invalidRank.response.status, 400);
    const automaticRank = await call('/api/admin/visitor/' + visitorId + '/action', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ action: 'auto-rank' })
    });
    assert.equal(automaticRank.response.status, 200);
    assert.equal(automaticRank.data.visitor.rank.name, 'Premium');
    assert.equal(automaticRank.data.visitor.rank.manual, false);
    const autoPublicProfile = await call('/api/community/profile/' + visitorId);
    assert.equal(autoPublicProfile.data.rank.name, 'Premium');

    const walletGrant = await call('/api/admin/visitor/' + visitorId + '/action', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ action: 'wallet', amount: 25000 })
    });
    assert.equal(walletGrant.response.status, 200);
    assert.equal(walletGrant.data.visitor.walletPoints, 25000);
    const rankBuyerId = 'rank_buyer_000000001';
    const rankBuyerRegistration = await call('/api/visitor/register', {
      method: 'POST', body: JSON.stringify({ visitorId: rankBuyerId, name: 'Rank Buyer' })
    });
    assert.equal(rankBuyerRegistration.response.status, 200);
    const rankBuyerAuth = { Authorization: 'Bearer ' + rankBuyerRegistration.data.accessToken };
    const rankBuyerWalletGrant = await call('/api/admin/visitor/' + rankBuyerId + '/action', {
      method: 'POST', headers: auth, body: JSON.stringify({ action: 'wallet', amount: 140000 })
    });
    assert.equal(rankBuyerWalletGrant.response.status, 200);
    const purchasedRank = await call('/api/shop/purchase', {
      method: 'POST', headers: rankBuyerAuth,
      body: JSON.stringify({ visitorId: rankBuyerId, itemId: 'rank-iron', requestId: 'rank_purchase_001' })
    });
    assert.equal(purchasedRank.response.status, 201);
    assert.equal(purchasedRank.data.item.type, 'rank');
    assert.equal(purchasedRank.data.walletPoints, 125000);
    const rankBuyerProfile = await call('/api/community/profile/' + rankBuyerId);
    assert.equal(rankBuyerProfile.data.rank.name, 'Iron');
    assert.equal(rankBuyerProfile.data.rank.purchased, true);
    const schematicPurchase = await call('/api/shop/purchase', {
      method: 'POST', headers: rankBuyerAuth,
      body: JSON.stringify({ visitorId: rankBuyerId, itemId: 'schem-unstable-nexus', requestId: 'schem_purchase_001' })
    });
    assert.equal(schematicPurchase.response.status, 201);
    assert.equal(schematicPurchase.data.item.type, 'schematic');
    assert.equal(schematicPurchase.data.item.downloadUrl.endsWith('/blueprints/unstable-nexus.schem'), true);
    const walletAfterNewItems = await call('/api/visitor/wallet/' + rankBuyerId, { headers: rankBuyerAuth });
    assert.equal(walletAfterNewItems.data.walletPoints, 5000);
const dailyBonusClaim = await call('/api/shop/daily-bonus', {
      method: 'POST', headers: rankBuyerAuth, body: JSON.stringify({ visitorId: rankBuyerId })
    });
    assert.equal(dailyBonusClaim.response.status, 201);
    assert.equal(dailyBonusClaim.data.bonusPoints, 100);
    assert.equal(dailyBonusClaim.data.walletPoints, 5100);
    const repeatDailyBonus = await call('/api/shop/daily-bonus', {
      method: 'POST', headers: rankBuyerAuth, body: JSON.stringify({ visitorId: rankBuyerId })
    });
    assert.equal(repeatDailyBonus.response.status, 409, 'daily rank reward must only be claimed once per UTC day');
    const walletAfterDailyBonus = await call('/api/visitor/wallet/' + rankBuyerId, { headers: rankBuyerAuth });
    assert.equal(walletAfterDailyBonus.data.walletPoints, 5100);
    assert.equal(walletAfterDailyBonus.data.dailyBonus.claimedToday, true);
    assert.equal(walletAfterDailyBonus.data.dailyBonus.amount, 100);
    assert.equal(walletAfterNewItems.data.ownedItems.length, 2);
    assert.equal(walletAfterNewItems.data.rank.name, 'Iron');
    const manualOverridesPurchased = await call('/api/admin/visitor/' + rankBuyerId + '/action', {
      method: 'POST', headers: auth, body: JSON.stringify({ action: 'rank', rankId: 'diamond' })
    });
    assert.equal(manualOverridesPurchased.response.status, 200);
    assert.equal(manualOverridesPurchased.data.visitor.rank.name, 'Diamond');
    assert.equal(manualOverridesPurchased.data.visitor.rank.manual, true);
    const resetPurchasedRank = await call('/api/admin/visitor/' + rankBuyerId + '/action', {
      method: 'POST', headers: auth, body: JSON.stringify({ action: 'auto-rank' })
    });
    assert.equal(resetPurchasedRank.response.status, 200);
    assert.equal(resetPurchasedRank.data.visitor.rank.name, 'Iron');
    assert.equal(resetPurchasedRank.data.visitor.rank.purchased, true);
    const unauthPurchase = await call('/api/shop/purchase', {
      method: 'POST', body: JSON.stringify({ visitorId, itemId: 'skin-notskrilley', requestId: 'unauth_try_0001' })
    });
    assert.equal(unauthPurchase.response.status, 401);
    const purchase = await call('/api/shop/purchase', {
      method: 'POST', headers: visitorAuth,
      body: JSON.stringify({ visitorId, itemId: 'skin-notskrilley', requestId: 'purchase_test_0001' })
    });
    assert.equal(purchase.response.status, 201);
    assert.equal(purchase.data.walletPoints, 5000);
    assert.equal(purchase.data.item.id, 'skin-notskrilley');
    const duplicatePurchase = await call('/api/shop/purchase', {
      method: 'POST', headers: visitorAuth,
      body: JSON.stringify({ visitorId, itemId: 'skin-notskrilley', requestId: 'purchase_test_0001' })
    });
    assert.equal(duplicatePurchase.response.status, 200);
    assert.equal(duplicatePurchase.data.duplicate, true);
    const repeatedItem = await call('/api/shop/purchase', {
      method: 'POST', headers: visitorAuth,
      body: JSON.stringify({ visitorId, itemId: 'skin-notskrilley', requestId: 'purchase_test_0002' })
    });
    assert.equal(repeatedItem.response.status, 409);
    const insufficient = await call('/api/shop/purchase', {
      method: 'POST', headers: visitorAuth,
      body: JSON.stringify({ visitorId, itemId: 'skin-horace-altman', requestId: 'purchase_test_0003' })
    });
    assert.equal(insufficient.response.status, 402);
    const walletAfter = await call('/api/visitor/wallet/' + visitorId, { headers: visitorAuth });
    assert.equal(walletAfter.data.walletPoints, 5000);
    assert.equal(walletAfter.data.ownedItems.length, 1);
    assert.equal(walletAfter.data.transactions.filter(tx => tx.type === 'purchase').length, 1);
    const moderation = await call('/api/admin/comments', { headers: auth });
    assert.equal(moderation.data.pending, 1);
    const commentId = moderation.data.comments[0].id;
    const approved = await call('/api/admin/comments/' + commentId + '/moderate', {
      method: 'POST', headers: auth, body: JSON.stringify({ action: 'approve' })
    });
    assert.equal(approved.response.status, 200);
    const publicAfterReview = await call('/api/community/comments');
    assert.equal(publicAfterReview.data.comments.length, 1);
    const deletedComment = await call('/api/admin/comments/' + commentId + '/moderate', {
      method: 'POST', headers: auth, body: JSON.stringify({ action: 'delete' })
    });
    assert.equal(deletedComment.response.status, 200);
    const auditAfterDelete = await call('/api/admin/backup', { headers: auth });
    assert.equal(auditAfterDelete.data.siteData.audit.at(-1).name, 'ECHO Test', 'deleting a comment must log the deleted author, not the next array entry or a generic label');
    assert.equal(auditAfterDelete.data.siteData.audit.at(-1).action, 'comment-delete');

    const report = await call('/api/admin/reports', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ summary: 'Smoke-test report', files: 'server.js', bugs: 'None', tests: 'Passed', remaining: 'None' })
    });
    assert.equal(report.response.status, 201);
    const reports = await call('/api/admin/reports', { headers: auth });
    assert.equal(reports.data.reports[0].summary, 'Smoke-test report');

    const board = await call('/api/community/leaderboard');
    assert.equal(board.response.status, 200);
    assert.equal(board.data.players[0].rank.name, 'Premium');
    assert.equal('ip' in board.data.players[0], false);
    assert.equal('visitorId' in board.data.players[0], false);

    const backup = await call('/api/admin/backup', { headers: auth });
    assert.equal(backup.response.status, 200);
    assert.equal(backup.data.version, 1);
    const restored = await call('/api/admin/backup/restore', {
      method: 'POST', headers: auth, body: JSON.stringify({ backup: backup.data })
    });
    assert.equal(restored.response.status, 200);
    assert.equal(restored.data.visitors, rankCases.length + 3);

    for (const id of [visitorId, rankBuyerId, zeroScoreId, ...rankCases.map(item => item.id)]) {
      const banned = await call('/api/admin/visitor/' + id + '/action', {
        method: 'POST', headers: auth, body: JSON.stringify({ action: 'ban' })
      });
      assert.equal(banned.response.status, 200);
    }
    const boardAfterBan = await call('/api/community/leaderboard');
    assert.equal(boardAfterBan.data.players.length, 0);
    console.log('ECHO community smoke tests passed.');
  } catch (error) {
    console.error(logs);
    throw error;
  } finally {
    child.kill('SIGTERM');
    await delay(200);
    await fs.rm(tempDir, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

assert.ok(frontendSource.includes('id="videoFocus"') && frontendSource.includes('Elytra travel & flight'), 'Video Lab must offer Minecraft-specific gameplay review modes');
assert.ok(frontendSource.includes('MINECRAFT GAMEPLAY RADAR') && frontendSource.includes('statusVisibility') && frontendSource.includes('worldNavigation'), 'Video Lab radar must describe Minecraft gameplay evidence rather than generic image quality');
assert.ok(frontendSource.includes('.minecraft-video-card') && frontendSource.includes('.mc-hotbar'), 'Video Lab must use Minecraft-inspired block and HUD styling');
assert.ok(serverSource.includes('ECHO_MINECRAFT_RADAR:') && serverSource.includes('ECHO_MINECRAFT_META:'), 'backend must return structured Minecraft gameplay indicators and version evidence');
assert.ok(serverSource.includes('analyzeMinecraftGameplayFrames') && serverSource.includes('Requested review focus'), 'backend must analyze the selected Minecraft gameplay focus');
assert.ok(!serverSource.includes('ECHO_VIDEO_RADAR: sharpness=') && !serverSource.includes('recording-quality report is ready'), 'legacy recording-quality radar must no longer drive the gameplay report');
