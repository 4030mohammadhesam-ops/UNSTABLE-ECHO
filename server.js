const express = require('express');
const multer = require('multer');
const ffmpegPath = require('ffmpeg-static');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_FRAMES = 40;
const VIDEO_SAMPLE_FPS = 2;
const ANALYSIS_TIMEOUT_MS = 8 * 60 * 1000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const MAX_BYTES = 150 * 1024 * 1024;
const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const supportedExtensions = new Set([
      '.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.wmv',
      '.flv', '.f4v', '.mpeg', '.mpg', '.mpe', '.m2v', '.3gp',
      '.3g2', '.ts', '.mts', '.m2ts', '.vob', '.ogv', '.gifv'
    ]);
    const mime = String(file.mimetype || '').toLowerCase();
    // Some mobile pickers send a valid video with a generic or missing MIME type
    // and may omit the original extension. Accept generic binary uploads here;
    // FFmpeg performs the actual media validation before any frames are analyzed.
    const genericBinaryMime = mime === 'application/octet-stream' || mime === 'binary/octet-stream' || mime === '';
    const allowed = mime.startsWith('video/') || supportedExtensions.has(ext) || genericBinaryMime;
    cb(allowed ? null : new Error('Unsupported file type. Choose a common video file such as MP4, MOV, MKV, WebM, AVI, WMV, MPEG, 3GP or TS.'), allowed);
  }
});

const allowedOrigins = new Set([
  'https://4030mohammadhesam-ops.github.io',
  'http://localhost:8787',
  'http://127.0.0.1:8787'
]);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.resolve(__dirname)));

const DATA_FILE = process.env.DATA_FILE || (fs.existsSync('/var/data') ? '/var/data/unstable-echo-data.json' : path.join(__dirname, 'data', 'unstable-echo-data.json'));
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
if (Boolean(SUPABASE_URL) !== Boolean(SUPABASE_SERVICE_ROLE_KEY)) throw new Error('Supabase storage requires both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const WALLET_STORAGE_READY = SUPABASE_CONFIGURED || (DATA_FILE.startsWith('/var/data/') && process.env.ECHO_PERSISTENT_STORAGE_CONFIRMED === 'true') || process.env.ECHO_TEST_ALLOW_EPHEMERAL_WALLET === 'true';
let saveQueue = Promise.resolve();
let aiStatusCache = null;
let aiStatusProbePromise = null;
let aiStatusLastProbeAt = 0;
const adminSessions = new Map();
const adminLoginAttempts = new Map();
let siteData = { visitors: {}, audit: [], comments: [], reports: [] };
const presenceSessions = new Map();
const RANKS = [
  { id: 'unranked', name: 'Unranked', min: 0 },
  { id: 'iron', name: 'Iron', min: 17000 },
  { id: 'bronze', name: 'Bronze', min: 35000 },
  { id: 'silver', name: 'Silver', min: 60000 },
  { id: 'gold', name: 'Gold', min: 100000 },
  { id: 'platinum', name: 'Platinum', min: 160000 },
  { id: 'diamond', name: 'Diamond', min: 230000 },
  { id: 'champion', name: 'Champion', min: 320000 },
  { id: 'premium', name: 'Premium', min: 400000 }
];

// Wallet currency is separate from the client-reported Echo Run personal best.
const SHOP_CATALOG = [
  { id: 'skin-notskrilley', name: 'NotSkrilley', price: 20000, tier: 'FIELD SCOUT', medal: 'MIST SCOUT MEDAL' },
  { id: 'skin-horace-altman', name: 'Horace_Altman', price: 30000, tier: 'BUILDER', medal: 'MASTER BUILDER MEDAL' },
  { id: 'skin-4cvit', name: '4CVIT', price: 42000, tier: 'ENGINEER', medal: 'REDSTONE ENGINEER MEDAL' },
  { id: 'skin-reddoons', name: 'Reddoons', price: 55000, tier: 'TRADE MASTER', medal: 'CAPITAL TYCOON MEDAL' },
  { id: 'skin-lettucek', name: 'LettuceK', price: 70000, tier: 'STRATEGIST', medal: 'CROWN STRATEGIST MEDAL' },
  { id: 'skin-boosfer', name: 'Boosfer', price: 85000, tier: 'TREASURE HUNTER', medal: 'GOLDEN JESTER MEDAL' },
  { id: 'skin-parrotx2', name: 'ParrotX2', price: 100000, tier: 'KINGDOM BUILDER', medal: 'KINGDOM ARCHITECT MEDAL' },
  { id: 'skin-jumperwho', name: 'JumperWho', price: 115000, tier: 'ELITE OPERATIVE', medal: 'ELITE OPERATIVE MEDAL' },
  { id: 'skin-clownpierce', name: 'ClownPierce', price: 135000, tier: 'NETHER SOVEREIGN', medal: 'NETHER SOVEREIGN MEDAL' },
  { id: 'skin-spoke', name: 'Spoke', price: 155000, tier: 'NULL COMMANDER', medal: 'NULL COMMANDER MEDAL' },
  { id: 'skin-flamefrags', name: 'FlameFrags', price: 175000, tier: 'IMMORTAL DEMON', medal: 'IMMORTAL DEMON MEDAL' },
  { id: 'skin-wemmbu', name: 'Wemmbu', price: 200000, tier: 'INVISIBLE KNIGHT', medal: 'INVISIBLE KNIGHT MEDAL' }
];
const SHOP_ITEMS = new Map(SHOP_CATALOG.map(item => [item.id, item]));
function rankForScore(value) {
  const score = Math.max(0, Math.floor(Number(value) || 0));
  let rank = RANKS[0];
  for (const tier of RANKS) if (score >= tier.min) rank = tier;
  const next = RANKS[RANKS.indexOf(rank) + 1] || null;
  return { id: rank.id, name: rank.name, min: rank.min, nextMin: next?.min || null, premium: rank.id === 'premium', manual: false };
}
function rankForVisitor(visitor) {
  const overrideId = typeof visitor?.rankOverride === 'string' ? visitor.rankOverride : '';
  const index = RANKS.findIndex(rank => rank.id === overrideId);
  if (index < 0) return rankForScore(visitor?.score);
  const rank = RANKS[index];
  const next = RANKS[index + 1] || null;
  return { id: rank.id, name: rank.name, min: rank.min, nextMin: next?.min || null, premium: rank.id === 'premium', manual: true };
}

function normalizeSiteData(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Stored ECHO data is invalid.');
  return {
    visitors: parsed.visitors && typeof parsed.visitors === 'object' && !Array.isArray(parsed.visitors) ? parsed.visitors : {},
    audit: Array.isArray(parsed.audit) ? parsed.audit.slice(-500) : [],
    comments: Array.isArray(parsed.comments) ? parsed.comments.slice(-2000) : [],
    reports: Array.isArray(parsed.reports) ? parsed.reports.slice(-180) : []
  };
}
async function supabaseRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Supabase storage returned HTTP ${response.status}${detail ? ': ' + detail.slice(0, 400) : ''}`);
  }
  return response;
}
async function loadSiteData() {
  if (SUPABASE_CONFIGURED) {
    const response = await supabaseRequest(`${SUPABASE_URL}/rest/v1/echo_state?id=eq.main&select=payload&limit=1`);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('Supabase returned an invalid ECHO state response.');
    if (rows.length) siteData = normalizeSiteData(rows[0].payload);
    else await supabaseRequest(`${SUPABASE_URL}/rest/v1/echo_state`, { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ id: 'main', payload: siteData }) });
    console.log('ECHO data store: Supabase PostgreSQL');
    return;
  }
  try { siteData = normalizeSiteData(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('Could not read admin data store: ' + error.message); }
}
async function saveSiteData(res) {
  if (SUPABASE_CONFIGURED) {
    const snapshot = JSON.stringify(siteData);
    const write = saveQueue.catch(() => {}).then(async () => {
      await supabaseRequest(SUPABASE_URL + '/rest/v1/echo_state?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ id: 'main', payload: JSON.parse(snapshot) }) });
    });
    saveQueue = write;
    try { await write; return true; }
    catch (error) {
      saveQueue = Promise.resolve();
      console.error('ECHO data persistence failed:', error.message);
      if (res && !res.headersSent) res.status(503).json({ error: 'ECHO could not save this change. Please retry after storage connectivity is restored.', code: 'STORAGE_WRITE_FAILED' });
      return false;
    }
  }
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const temp = DATA_FILE + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(siteData, null, 2), { mode: 0o600 });
    fs.renameSync(temp, DATA_FILE);
    return true;
  } catch (error) {
    console.error('ECHO local data persistence failed:', error.message);
    if (res && !res.headersSent) res.status(503).json({ error: 'ECHO could not save this change.', code: 'STORAGE_WRITE_FAILED' });
    return false;
  }
}
function adminAuth(req, res, next) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const session = adminSessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (token) adminSessions.delete(token);
    return res.status(401).json({ error: 'Admin session expired. Sign in again.' });
  }
  next();
}
function hashVisitorToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}
function verifyVisitorToken(visitor, token) {
  if (!visitor?.accessTokenHash || typeof token !== 'string' || token.length < 32 || token.length > 128) return false;
  const expected = Buffer.from(visitor.accessTokenHash, 'hex');
  const supplied = Buffer.from(hashVisitorToken(token), 'hex');
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}
function bearerToken(req) {
  const match = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function safeVisitor(visitor) {
  return {
    id: visitor.id, name: visitor.name, createdAt: visitor.createdAt, lastSeen: visitor.lastSeen,
    visits: visitor.visits, ip: visitor.ip || '', banned: Boolean(visitor.banned), nameChangesUsed: Math.max(0, Math.min(2, Math.floor(Number(visitor.nameChangesUsed) || 0))), nameChangesRemaining: Math.max(0, 2 - Math.max(0, Math.min(2, Math.floor(Number(visitor.nameChangesUsed) || 0)))), score: Number(visitor.score || 0),
    skin: visitor.skin || '', tests: Array.isArray(visitor.tests) ? visitor.tests.slice(-10) : [],
    playtimeSeconds: Math.max(0, Math.floor(Number(visitor.playtimeSeconds) || 0)),
    walletPoints: Math.max(0, Math.floor(Number(visitor.walletPoints) || 0)),
    ownedShopItems: Array.isArray(visitor.ownedShopItems) ? visitor.ownedShopItems.slice(0, 100) : [],
    walletTransactions: Array.isArray(visitor.walletTransactions) ? visitor.walletTransactions.slice(-10) : [],
    rank: rankForVisitor(visitor), rankOverride: RANKS.some(rank => rank.id === visitor.rankOverride) ? visitor.rankOverride : ''
  };
}
// Storage is loaded before the HTTP server accepts requests.

app.post('/api/visitor/register', async (req, res) => {
  const id = typeof req.body?.visitorId === 'string' ? req.body.visitorId.slice(0, 80) : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 24) : '';
  const ip = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
  if (!/^[a-zA-Z0-9_-]{12,80}$/.test(id) || !name) return res.status(400).json({ error: 'A valid visitor ID and name are required.' });
  const now = new Date().toISOString();
  let visitor = siteData.visitors[id];
  if (visitor?.banned) return res.status(403).json({ banned: true, error: 'Access to this site has been restricted by the administrator.' });
  if (!visitor) visitor = siteData.visitors[id] = { id, name, nameChangesUsed: 0, createdAt: now, lastSeen: now, visits: 0, banned: false, score: 0, skin: '', tests: [], walletPoints: 0, ownedShopItems: [], walletTransactions: [] };
  visitor.nameChangesUsed = Math.max(0, Math.min(2, Math.floor(Number(visitor.nameChangesUsed) || 0)));
  if (visitor.name && visitor.name !== name) {
    if (visitor.nameChangesUsed >= 2) return res.status(409).json({ error: 'You have used both allowed name changes. Your name can no longer be changed.', nameChangesUsed: 2, nameChangesRemaining: 0 });
    visitor.nameChangesUsed += 1;
  }
  let issuedAccessToken = '';
  if (visitor.accessTokenHash) {
    if (!verifyVisitorToken(visitor, req.body?.accessToken)) return res.status(401).json({ error: 'This visitor profile requires its saved access token. Restore the original browser data or contact the site administrator.' });
  } else {
    issuedAccessToken = crypto.randomBytes(32).toString('base64url');
    visitor.accessTokenHash = hashVisitorToken(issuedAccessToken);
  }
  visitor.walletPoints = Math.max(0, Math.min(1_000_000_000, Math.floor(Number(visitor.walletPoints) || 0)));
  visitor.ownedShopItems = Array.isArray(visitor.ownedShopItems) ? visitor.ownedShopItems : [];
  visitor.walletTransactions = Array.isArray(visitor.walletTransactions) ? visitor.walletTransactions.slice(-100) : [];
  visitor.name = name;
  visitor.score = Math.max(0, Math.floor(Number(visitor.score) || 0));
  visitor.ip = ip;
  visitor.lastSeen = now;
  visitor.visits = Math.min(1_000_000, Number(visitor.visits || 0) + 1);
  if (!await saveSiteData(res)) return;
  const payload = { ok: true, visitor: { id: visitor.id, name: visitor.name, score: visitor.score, skin: visitor.skin, nameChangesUsed: visitor.nameChangesUsed, nameChangesRemaining: Math.max(0, 2 - visitor.nameChangesUsed) } };
  if (issuedAccessToken) payload.accessToken = issuedAccessToken;
  return res.json(payload);
});

app.post('/api/visitor/score', async (req, res) => {
  const id = typeof req.body?.visitorId === 'string' ? req.body.visitorId.slice(0, 80) : '';
  const visitor = siteData.visitors[id];
  if (!visitor) return res.status(404).json({ error: 'Visitor registration was not found.' });
  if (visitor.banned) return res.status(403).json({ banned: true, error: 'Access restricted.' });
  if (!verifyVisitorToken(visitor, bearerToken(req))) return res.status(401).json({ error: 'A valid visitor access token is required.' });
  const score = Number(req.body?.bestScore);
  if (!Number.isFinite(score) || score < 0 || score > 1_000_000_000) return res.status(400).json({ error: 'Invalid score.' });
  visitor.score = Math.max(Number(visitor.score || 0), Math.floor(score));
  visitor.lastSeen = new Date().toISOString();
  if (!await saveSiteData(res)) return;
  return res.json({ ok: true, score: visitor.score });
});

app.get('/api/shop/catalog', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({ currency: 'ECHO POINTS', walletReady: WALLET_STORAGE_READY, items: SHOP_CATALOG });
});

app.get('/api/visitor/wallet/:id', (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const visitor = siteData.visitors[id];
  if (!visitor) return res.status(404).json({ error: 'Visitor registration was not found.' });
  if (visitor.banned) return res.status(403).json({ banned: true, error: 'Access restricted.' });
  if (!verifyVisitorToken(visitor, bearerToken(req))) return res.status(401).json({ error: 'A valid visitor access token is required.' });
  const ownedItems = (Array.isArray(visitor.ownedShopItems) ? visitor.ownedShopItems : []).map(itemId => SHOP_ITEMS.get(itemId)).filter(Boolean);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ walletReady: WALLET_STORAGE_READY, walletPoints: Math.max(0, Math.floor(Number(visitor.walletPoints) || 0)), ownedItems, transactions: (Array.isArray(visitor.walletTransactions) ? visitor.walletTransactions : []).slice(-20).reverse() });
});

app.post('/api/shop/purchase', async (req, res) => {
  const id = typeof req.body?.visitorId === 'string' ? req.body.visitorId.slice(0, 80) : '';
  const visitor = siteData.visitors[id];
  if (!visitor) return res.status(404).json({ error: 'Visitor registration was not found.' });
  if (visitor.banned) return res.status(403).json({ banned: true, error: 'Access restricted.' });
  if (!verifyVisitorToken(visitor, bearerToken(req))) return res.status(401).json({ error: 'A valid visitor access token is required.' });
  if (!WALLET_STORAGE_READY) return res.status(503).json({ error: 'Purchases are paused until durable storage is configured.', code: 'WALLET_STORAGE_NOT_DURABLE' });
  const itemId = typeof req.body?.itemId === 'string' ? req.body.itemId : '';
  const item = SHOP_ITEMS.get(itemId);
  if (!item) return res.status(404).json({ error: 'Shop item was not found.' });
  const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId : '';
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(requestId)) return res.status(400).json({ error: 'A valid purchase request ID is required.' });
  visitor.walletPoints = Math.max(0, Math.min(1_000_000_000, Math.floor(Number(visitor.walletPoints) || 0)));
  visitor.ownedShopItems = Array.isArray(visitor.ownedShopItems) ? visitor.ownedShopItems : [];
  visitor.walletTransactions = Array.isArray(visitor.walletTransactions) ? visitor.walletTransactions : [];
  const previous = visitor.walletTransactions.find(tx => tx.requestId === requestId);
  if (previous) return res.json({ ok: true, duplicate: true, walletPoints: visitor.walletPoints, transaction: previous });
  if (visitor.ownedShopItems.includes(item.id)) return res.status(409).json({ error: 'You already own this item.' });
  if (visitor.walletPoints < item.price) return res.status(402).json({ error: 'Not enough ECHO POINTS.', required: item.price, balance: visitor.walletPoints });
  const now = new Date().toISOString();
  visitor.walletPoints -= item.price;
  visitor.ownedShopItems.push(item.id);
  const transaction = { id: crypto.randomUUID(), requestId, type: 'purchase', itemId: item.id, itemName: item.name, amount: -item.price, balanceAfter: visitor.walletPoints, at: now };
  visitor.walletTransactions.push(transaction);
  visitor.walletTransactions = visitor.walletTransactions.slice(-100);
  visitor.lastSeen = now;
  if (!await saveSiteData(res)) return;
  res.status(201).json({ ok: true, walletPoints: visitor.walletPoints, item, transaction });
});

app.post('/api/visitor/test', async (req, res) => {
  const id = typeof req.body?.visitorId === 'string' ? req.body.visitorId.slice(0, 80) : '';
  const visitor = siteData.visitors[id];
  if (!visitor) return res.status(404).json({ error: 'Visitor registration was not found.' });
  if (visitor.banned) return res.status(403).json({ banned: true, error: 'Access restricted.' });
  if (!verifyVisitorToken(visitor, bearerToken(req))) return res.status(401).json({ error: 'A valid visitor access token is required.' });
  const matches = Array.isArray(req.body?.matches) ? req.body.matches.slice(0, 3).map(item => ({
    name: String(item?.name || '').slice(0, 60), percent: Math.max(0, Math.min(100, Number(item?.percent) || 0))
  })) : [];
  visitor.tests = Array.isArray(visitor.tests) ? visitor.tests : [];
  visitor.tests.push({ at: new Date().toISOString(), matches, answered: 45 });
  visitor.tests = visitor.tests.slice(-10);
  visitor.lastSeen = new Date().toISOString();
  if (!await saveSiteData(res)) return;
  res.json({ ok: true });
});


app.post('/api/visitor/presence', async (req, res) => {
  const id = typeof req.body?.visitorId === 'string' ? req.body.visitorId.slice(0, 80) : '';
  const visitor = siteData.visitors[id];
  if (!/^[a-zA-Z0-9_-]{12,80}$/.test(id) || !visitor) return res.status(404).json({ error: 'Visitor registration was not found.' });
  if (visitor.banned) return res.status(403).json({ banned: true, error: 'Access restricted.' });
  if (!verifyVisitorToken(visitor, bearerToken(req))) return res.status(401).json({ error: 'A valid visitor access token is required.' });
  const now = Date.now();
  const previous = presenceSessions.get(id);
  if (previous && now > previous && now - previous <= 90_000) {
    visitor.playtimeSeconds = Math.max(0, Math.floor(Number(visitor.playtimeSeconds) || 0)) + Math.min(45, Math.floor((now - previous) / 1000));
  }
  presenceSessions.set(id, now);
  visitor.lastSeen = new Date(now).toISOString();
  if (!await saveSiteData(res)) return;
  res.json({ ok: true, playtimeSeconds: Number(visitor.playtimeSeconds || 0) });
});

app.get('/api/community/leaderboard', (_req, res) => {
  const players = Object.values(siteData.visitors)
    .filter(visitor => !visitor.banned && (Number(visitor.score) > 0 || Number(visitor.playtimeSeconds) > 0))
    .sort((a, b) => Number(b.score || 0) - Number(a.score || 0) || Number(b.playtimeSeconds || 0) - Number(a.playtimeSeconds || 0))
    .slice(0, 100)
    .map((visitor, index) => ({
      position: index + 1,
      name: String(visitor.name || 'Player').slice(0, 24),
      score: Math.max(0, Math.floor(Number(visitor.score) || 0)),
      playtimeSeconds: Math.max(0, Math.floor(Number(visitor.playtimeSeconds) || 0)),
      rank: rankForVisitor(visitor),
      scoreVerified: false
    }));
  res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=30');
  res.json({ players, updatedAt: new Date().toISOString(), scorePolicy: 'Player-reported personal best; not independently verified.' });
});

app.get('/api/community/profile/:id', (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const visitor = siteData.visitors[id];
  if (!visitor || visitor.banned) return res.status(404).json({ error: 'Public profile is unavailable.' });
  res.json({
    name: String(visitor.name || 'Player').slice(0, 24),
    score: Math.max(0, Math.floor(Number(visitor.score) || 0)),
    playtimeSeconds: Math.max(0, Math.floor(Number(visitor.playtimeSeconds) || 0)),
    rank: rankForVisitor(visitor),
    scoreVerified: false
  });
});

app.get('/api/community/comments', (_req, res) => {
  const comments = (Array.isArray(siteData.comments) ? siteData.comments : [])
    .filter(comment => comment.status === 'approved')
    .slice(-60).reverse()
    .map(({ id, name, text, createdAt }) => ({ id, name, text, createdAt }));
  res.setHeader('Cache-Control', 'public, max-age=20, stale-while-revalidate=20');
  res.json({ comments });
});

app.post('/api/community/comments', async (req, res) => {
  const id = typeof req.body?.visitorId === 'string' ? req.body.visitorId.slice(0, 80) : '';
  const visitor = siteData.visitors[id];
  const bodyText = typeof req.body?.text === 'string' ? req.body.text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, 600) : '';
  if (!visitor || visitor.banned) return res.status(403).json({ error: 'Register an active visitor account before commenting.' });
  if (!verifyVisitorToken(visitor, bearerToken(req))) return res.status(401).json({ error: 'A valid visitor access token is required.' });
  if (bodyText.length < 3) return res.status(400).json({ error: 'Comment must contain at least 3 characters.' });
  const now = Date.now();
  if (visitor.lastCommentAt && now - Date.parse(visitor.lastCommentAt) < 60_000) {
    return res.status(429).json({ error: 'Please wait one minute before posting another comment.' });
  }
  const pendingCount = siteData.comments.filter(item => item.visitorId === id && item.status === 'pending').length;
  if (pendingCount >= 3) return res.status(429).json({ error: 'You already have 3 comments awaiting review.' });
  const comment = {
    id: crypto.randomUUID(), visitorId: id, name: String(visitor.name || 'Player').slice(0, 24),
    text: bodyText, status: 'pending', createdAt: new Date(now).toISOString()
  };
  siteData.comments.push(comment);
  siteData.comments = siteData.comments.slice(-2000);
  visitor.lastCommentAt = comment.createdAt;
  if (!await saveSiteData(res)) return;
  res.status(201).json({ ok: true, status: 'pending', message: 'Your comment was sent for moderator review.' });
});

app.get('/api/admin/comments', adminAuth, (_req, res) => {
  const comments = (Array.isArray(siteData.comments) ? siteData.comments : []).slice(-250).reverse();
  res.json({ comments, pending: comments.filter(comment => comment.status === 'pending').length });
});

app.post('/api/admin/comments/:id/moderate', adminAuth, async (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const action = String(req.body?.action || '');
  const index = siteData.comments.findIndex(comment => comment.id === id);
  if (index < 0) return res.status(404).json({ error: 'Comment not found.' });
  if (action === 'delete') siteData.comments.splice(index, 1);
  else if (action === 'approve' || action === 'hide') siteData.comments[index].status = action === 'approve' ? 'approved' : 'hidden';
  else return res.status(400).json({ error: 'Unknown moderation action.' });
  siteData.audit.push({ name: siteData.comments[index]?.name || 'Comment', action: 'comment-' + action, at: new Date().toISOString() });
  siteData.audit = siteData.audit.slice(-500);
  if (!await saveSiteData(res)) return;
  res.json({ ok: true });
});

app.get('/api/admin/backup', adminAuth, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', 'attachment; filename="unstable-echo-backup.json"');
  res.json({ version: 1, exportedAt: new Date().toISOString(), siteData });
});

app.post('/api/admin/backup/restore', adminAuth, async (req, res) => {
  const backup = req.body?.backup;
  const incoming = backup?.siteData;
  if (!backup || backup.version !== 1 || !incoming || typeof incoming !== 'object' ||
      !incoming.visitors || typeof incoming.visitors !== 'object' ||
      (incoming.comments !== undefined && !Array.isArray(incoming.comments)) ||
      (incoming.audit !== undefined && !Array.isArray(incoming.audit)) ||
      (incoming.reports !== undefined && !Array.isArray(incoming.reports))) {
    return res.status(400).json({ error: 'Invalid ECHO backup file.' });
  }
  if (Object.keys(incoming.visitors).length > 100_000 ||
      (Array.isArray(incoming.comments) && incoming.comments.length > 2_000) ||
      (Array.isArray(incoming.audit) && incoming.audit.length > 500) ||
      (Array.isArray(incoming.reports) && incoming.reports.length > 180)) {
    return res.status(413).json({ error: 'Backup exceeds the supported data limits.' });
  }
  siteData = {
    visitors: incoming.visitors,
    comments: (Array.isArray(incoming.comments) ? incoming.comments : []).slice(-2000),
    audit: (Array.isArray(incoming.audit) ? incoming.audit : []).slice(-500),
    reports: (Array.isArray(incoming.reports) ? incoming.reports : []).slice(-180)
  };
  presenceSessions.clear();
  if (!await saveSiteData(res)) return;
  res.json({ ok: true, visitors: Object.keys(siteData.visitors).length, comments: siteData.comments.length });
});

app.get('/api/admin/reports', adminAuth, (_req, res) => {
  res.json({ reports: (Array.isArray(siteData.reports) ? siteData.reports : []).slice(-60).reverse() });
});

app.post('/api/admin/reports', adminAuth, async (req, res) => {
  const field = (value, max) => String(value || '').trim().slice(0, max);
  const report = {
    id: crypto.randomUUID(), date: new Date().toISOString(),
    summary: field(req.body?.summary, 1600),
    files: field(req.body?.files, 1200),
    bugs: field(req.body?.bugs, 1200),
    tests: field(req.body?.tests, 1200),
    remaining: field(req.body?.remaining, 1200)
  };
  if (!report.summary) return res.status(400).json({ error: 'A report summary is required.' });
  siteData.reports.push(report);
  siteData.reports = siteData.reports.slice(-180);
  if (!await saveSiteData(res)) return;
  res.status(201).json({ ok: true, report });
});

app.post('/api/admin/login', async (req, res) => {
  const loginKey = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const attempts = (adminLoginAttempts.get(loginKey) || []).filter(t => now - t < 15 * 60 * 1000);
  if (attempts.length >= 10) return res.status(429).json({ error: 'Too many login attempts. Wait 15 minutes and try again.' });
  attempts.push(now);
  adminLoginAttempts.set(loginKey, attempts);
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Admin login is not configured. Set ADMIN_PASSWORD in the Render environment.' });
  const supplied = Buffer.from(String(req.body?.password || ''));
  const expected = Buffer.from(ADMIN_PASSWORD);
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ error: 'Incorrect admin password.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, { expiresAt: Date.now() + 12 * 60 * 60 * 1000 });
  res.json({ ok: true, token, expiresIn: 43200 });
});
app.get('/api/admin/visitors', adminAuth, (_req, res) => {
  const visitors = Object.values(siteData.visitors).map(safeVisitor).sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)));
  res.json({ visitors, total: visitors.length, banned: visitors.filter(v => v.banned).length });
});
app.post('/api/admin/visitor/:id/action', adminAuth, async (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const visitor = siteData.visitors[id];
  if (!visitor) return res.status(404).json({ error: 'Visitor not found.' });
  const action = String(req.body?.action || '');
  if (action === 'ban') visitor.banned = true;
  else if (action === 'unban') visitor.banned = false;
  else if (action === 'score') {
    const delta = Number(req.body?.amount);
    if (!Number.isFinite(delta) || Math.abs(delta) > 1_000_000) return res.status(400).json({ error: 'Score change must be between -1,000,000 and 1,000,000.' });
    visitor.score = Math.max(0, Math.min(1_000_000_000, Number(visitor.score || 0) + Math.trunc(delta)));
  } else if (action === 'wallet') {
    if (!WALLET_STORAGE_READY) return res.status(503).json({ error: 'Wallet adjustments are paused until durable storage is configured.', code: 'WALLET_STORAGE_NOT_DURABLE' });
    const delta = Number(req.body?.amount);
    const current = Math.max(0, Math.min(1_000_000_000, Math.floor(Number(visitor.walletPoints) || 0)));
    if (!Number.isFinite(delta) || Math.abs(delta) > 1_000_000) return res.status(400).json({ error: 'Wallet adjustment must be between -1,000,000 and 1,000,000.' });
    const next = current + Math.trunc(delta);
    if (next < 0 || next > 1_000_000_000) return res.status(400).json({ error: 'Wallet balance would be outside the supported range.' });
    visitor.walletPoints = next;
    visitor.walletTransactions = Array.isArray(visitor.walletTransactions) ? visitor.walletTransactions : [];
    visitor.walletTransactions.push({ id: crypto.randomUUID(), requestId: 'admin_' + crypto.randomUUID(), type: 'admin_adjustment', itemId: '', itemName: 'Admin wallet adjustment', amount: Math.trunc(delta), balanceAfter: next, at: new Date().toISOString() });
    visitor.walletTransactions = visitor.walletTransactions.slice(-100);
  } else if (action === 'rank') {
    const rankId = typeof req.body?.rankId === 'string' ? req.body.rankId.trim().toLowerCase() : '';
    if (!RANKS.some(rank => rank.id === rankId)) return res.status(400).json({ error: 'Choose a valid rank: ' + RANKS.map(rank => rank.id).join(', ') });
    visitor.rankOverride = rankId;
  } else if (action === 'auto-rank') {
    delete visitor.rankOverride;
  } else if (action === 'skin') {
    const skin = typeof req.body?.skin === 'string' ? req.body.skin.trim().slice(0, 60) : '';
    if (!skin) return res.status(400).json({ error: 'Enter a skin name or identifier.' });
    visitor.skin = skin;
  } else if (action === 'reset-skin') visitor.skin = '';
  else return res.status(400).json({ error: 'Unknown admin action.' });
  visitor.lastAdminAction = { action, at: new Date().toISOString() };
  siteData.audit.push({ visitorId: id, name: visitor.name, action, at: visitor.lastAdminAction.at });
  siteData.audit = siteData.audit.slice(-500);
  if (!await saveSiteData(res)) return;
  res.json({ ok: true, visitor: safeVisitor(visitor) });
});

app.get('/api/ai/status', async (req, res) => {
  try {
    const result = await getGeminiRuntimeStatus(req.query?.refresh === '1');
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  } catch (error) {
    res.status(503).json({ status: 'connection_error', available: false, configured: Boolean(GEMINI_API_KEY), provider: 'Google Gemini', model: GEMINI_MODEL, checkedAt: new Date().toISOString() });
  }
});

app.get('/api/health', async (_req, res) => {
  res.json({ ok: true, provider: 'Google Gemini', chatReady: Boolean(GEMINI_API_KEY), chatConfigured: Boolean(GEMINI_API_KEY), chatEngine: GEMINI_API_KEY ? GEMINI_MODEL : 'built-in guide only', videoAIReady: Boolean(GEMINI_API_KEY && ffmpegPath && fs.existsSync(ffmpegPath)), videoAIConfigured: Boolean(GEMINI_API_KEY && ffmpegPath && fs.existsSync(ffmpegPath)), videoEngine: GEMINI_API_KEY ? GEMINI_MODEL : 'not configured', communityReady: true, commentsRequireApproval: true, storageMode: SUPABASE_CONFIGURED ? 'supabase-postgres' : (DATA_FILE.startsWith('/var/data/') ? 'persistent-disk-path-configured' : 'ephemeral-filesystem'), walletReady: WALLET_STORAGE_READY, rankThresholds: RANKS.map(({ id, name, min }) => ({ id, name, min })), ffmpegReady: Boolean(ffmpegPath && fs.existsSync(ffmpegPath)), maxUploadMB: 150, supportedVideoExtensions: ['mp4','m4v','mov','webm','mkv','avi','wmv','flv','mpeg','mpg','m2v','3gp','3g2','ts','mts','m2ts','vob','ogv'], maxFrames: MAX_FRAMES });
});

function probeVideoDuration(input) {
  return new Promise(resolve => {
    const child = spawn(ffmpegPath, ['-hide_banner', '-i', input], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => stderr += chunk.toString());
    child.on('error', () => resolve(null));
    child.on('close', () => {
      const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (!match) return resolve(null);
      resolve(Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]));
    });
  });
}

async function runFfmpeg(input, outDir) {
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) throw new Error('FFmpeg binary is unavailable. Reinstall dependencies with npm install inside backend.');
  const duration = await probeVideoDuration(input);
  const rate = duration && duration > 0 ? Math.min(VIDEO_SAMPLE_FPS, MAX_FRAMES / duration) : 1;
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-i', input, '-vf', `fps=${rate.toFixed(6)},scale=768:768:force_original_aspect_ratio=decrease:force_divisible_by=2`, '-frames:v', String(MAX_FRAMES), '-q:v', '3', path.join(outDir, 'frame-%03d.jpg')];
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    child.stderr.on('data', chunk => error += chunk.toString());
    child.on('error', () => reject(new Error('Could not start FFmpeg. Reinstall backend dependencies with npm install.')));
    child.on('close', code => code === 0 ? resolve({ rate, duration }) : reject(new Error(error || `FFmpeg exited with ${code}`)));
  });
}

function readTimedFrames(outDir, rate) {
  return fs.readdirSync(outDir).filter(f => /^frame-\d+\.jpg$/.test(f)).sort().map((file, index) => ({
    timestamp: Number((index / rate).toFixed(2)),
    base64: fs.readFileSync(path.join(outDir, file)).toString('base64')
  }));
}

async function callGemini(input, timeoutMs = ANALYSIS_TIMEOUT_MS, instructions = '', maxOutputTokens = 2200) {
  if (!GEMINI_API_KEY) throw new Error('Gemini is not configured. Add GEMINI_API_KEY to Render environment variables.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const sourceParts = typeof input === 'string'
      ? [{ type: 'input_text', text: input }]
      : (Array.isArray(input) && input[0]?.content ? input[0].content : input);
    const parts = (sourceParts || []).map(part => {
      if (part.type === 'input_image') {
        const match = String(part.image_url || '').match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!match) throw new Error('Invalid image data supplied to Gemini.');
        return { inlineData: { mimeType: 'image/' + match[1], data: match[2] } };
      }
      return { text: String(part.text || '') };
    });
    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: { maxOutputTokens: Math.max(8, Math.min(2200, Math.floor(Number(maxOutputTokens) || 2200))), temperature: Number(maxOutputTokens) <= 16 ? 0 : 0.6 },
      ...(instructions ? { systemInstruction: { parts: [{ text: instructions }] } } : {})
    };
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
      signal: controller.signal,
      body: JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error?.message || `Gemini returned HTTP ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    const answer = (payload.candidates || []).flatMap(candidate => candidate.content?.parts || [])
      .map(part => part.text || '').join('\n').trim();
    if (!answer) throw new Error('Gemini returned an empty response.');
    return answer;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('AI request timed out. Try again with a shorter message or clip.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function getGeminiRuntimeStatus(refresh = false) {
  const now = Date.now();
  if (!GEMINI_API_KEY) {
    return { status: 'not_configured', available: false, configured: false, provider: 'Google Gemini', model: GEMINI_MODEL, checkedAt: new Date(now).toISOString() };
  }
  if (!refresh && aiStatusCache && now - aiStatusCache.checkedAt < 60_000) return aiStatusCache.payload;
  if (refresh && aiStatusCache && now - aiStatusLastProbeAt < 15_000) return aiStatusCache.payload;
  if (aiStatusProbePromise) return aiStatusProbePromise;

  aiStatusLastProbeAt = now;
  aiStatusProbePromise = (async () => {
    let payload;
    try {
      const answer = await callGemini('Reply with exactly ECHO_OK.', 12_000, 'This is a service availability check. Reply with exactly ECHO_OK and no other text.', 8);
      const available = answer.trim().toUpperCase().includes('ECHO_OK');
      payload = {
        status: available ? 'online' : 'unexpected_response',
        available,
        configured: true,
        provider: 'Google Gemini',
        model: GEMINI_MODEL,
        checkedAt: new Date().toISOString()
      };
    } catch (error) {
      let status = {"401":"invalid_key","403":"access_denied","404":"model_unavailable","429":"rate_limited","500":"provider_error","502":"provider_error","503":"provider_error"}[Number(error.status)] || 'connection_error';
      if (/timed out|timeout/i.test(error.message || '')) status = 'timeout';
      payload = {
        status,
        available: false,
        configured: true,
        provider: 'Google Gemini',
        model: GEMINI_MODEL,
        checkedAt: new Date().toISOString()
      };
      console.error('Gemini availability check failed:', status, error.status || 'no-http-status');
    }
    aiStatusCache = { checkedAt: Date.now(), payload };
    return payload;
  })();

  try {
    return await aiStatusProbePromise;
  } finally {
    aiStatusProbePromise = null;
  }
}

async function analyzeVideoFrames(frames, language = 'en') {
  const timeline = frames.map((frame, i) => `Frame ${i + 1} — video time ${frame.timestamp.toFixed(2)} seconds`).join('\n');
  const prompt = language === 'fa'
    ? `تو تحلیل‌گر تخصصی Minecraft Java PvP هستی. نسخه هدف کاربر Minecraft Java 1.21.11 است؛ اگر نشانه‌ای از نسخه یا مکانیک خاص در تصویر قابل تأیید نیست، آن را قطعی فرض نکن. این فریم‌ها به ترتیب زمانی و با زمان تقریبی زیر ثبت شده‌اند:\n${timeline}\n\nیک گزارش دقیق و زمان‌دار به فارسی بده. روی این موارد تمرکز کن: تشخیص سلاح قابل مشاهده (از جمله Mace و Spear فقط اگر واقعاً قابل تشخیص باشند)، تعویض سلاح و فاصله زمانی تقریبی بین تعویض‌ها، تلاش برای حمله در برابر برخورد قابل تأیید، زمان‌بندی و ریتم حمله، نشانه‌های قابل مشاهده آسیب‌دیدن مثل تغییر نوار سلامتی یا افکت آسیب، فاصله و موقعیت‌گیری، جاخالی/عقب‌نشینی، خطاهای قابل مشاهده و فرصت‌های ازدست‌رفته. رویدادها را با timestamp فهرست کن. میان «مشاهده مستقیم»، «استنباط با اطمینان» و «قابل تشخیص نیست» تفاوت بگذار. از فریم‌های نمونه‌برداری‌شده نمی‌توان CPS دقیق، هر کلیک، دمیج عددی یا برخوردهای خارج از فریم را اثبات کرد؛ عددسازی نکن. اگر HUD، دست بازیکن یا سلاح واضح نیست، صریح بگو. در پایان نقاط قوت، موارد قابل بهبود و محدودیت‌ها را خلاصه کن.`
    : `You are a specialist Minecraft Java PvP video analyst. Target version is Minecraft Java 1.21.11; do not assume a version-specific mechanic unless visible evidence supports it. Frames are in chronological order with approximate timestamps:\n${timeline}\n\nWrite a detailed timestamped report. Focus on visible weapons (including Mace and Spear only when identifiable), weapon swaps and approximate swap intervals, attempted attacks versus visually supported hits, attack rhythm and timing, visible damage evidence such as health-bar changes or hurt indicators, spacing and positioning, dodges/retreats, observable mistakes and missed opportunities. Separate direct observation, cautious inference, and not identifiable. Sampled frames cannot prove exact CPS, every click, numeric damage, or events between frames; never invent these. State when the HUD, hand, or weapon is unclear. End with strengths, improvement areas, and limitations.`;
  const content = [{ type: 'input_text', text: prompt }];
  for (const frame of frames) content.push({
    type: 'input_image',
    image_url: `data:image/jpeg;base64,${frame.base64}`,
    detail: 'high'
  });
  return callGemini([{ role: 'user', content }], ANALYSIS_TIMEOUT_MS, language === 'fa' ? 'تمام متن گزارش را فقط به فارسی روان و طبیعی بنویس. نام آیتم‌ها و اصطلاحات فنی Minecraft می‌توانند انگلیسی بمانند، اما توضیحات، تیترها، جمع‌بندی و محدودیت‌ها باید فارسی باشند. زبان انتخاب‌شده کاربر را تغییر نده. فقط رویدادهای قابل مشاهده را گزارش کن و هیچ داده‌ای را جعل نکن.' : 'Write the entire report in clear natural English. Keep Minecraft item names and technical terms in English. All headings, explanations, summary and limitations must be in English. Report only observable events and never fabricate telemetry.');
}

async function buildCombinedForecast(quiz, videoAnalysis, language = 'en') {
  const summary = quiz.answers.map((a, i) => `${i + 1}. ${a.question} => ${a.answer}`).join('\n');
  const matchup = quiz.matchup;
  const soloDuel = matchup.sideCount === 1 && matchup.opponentCount === 1;
  const prompt = language === 'fa'
    ? `برای UNSTABLE // ECHO یک تحلیل و پیش‌بینی نبرد بساز. بازی هدف Minecraft Java 1.21.11 است. طرف اول: ${matchup.side} (تعداد ثبت‌شده: ${matchup.sideCount}). طرف دوم: ${matchup.opponent} (تعداد ثبت‌شده: ${matchup.opponentCount}). پاسخ‌های آزمون یک بازیکن:\n${summary}\n\nتحلیل ویدئوی واقعی:\n${videoAnalysis}\n\nخروجی فقط JSON معتبر با کلیدهای summary، confidence (low/medium/high)، win_range (یکی از 35-40,40-45,45-55,55-60,60-65,over-65,insufficient_data)، evidence (آرایه حداکثر 6 مورد)، limitations. تمام مقدارهای متنی JSON باید فقط به فارسی باشند؛ کلیدهای JSON و مقادیر ثابت confidence و win_range دقیقاً طبق فهرست انگلیسی بمانند. پاسخ‌های آزمون فقط سبک تصمیم‌گیری و گرایش‌های رفتاری یک بازیکن را نشان می‌دهند و به‌تنهایی مدرک مهارت PvP نیستند. ویدئو را به‌عنوان شاهد اصلی عملکرد قابل مشاهده بررسی کن. ${soloDuel ? 'این مسابقه یک‌به‌یک است. در این حالت صرفاً به‌خاطر POV بودن ویدئو یا نبود آمار کامل حریف، نتیجه را insufficient_data نکن. تبادل ضربه‌های قابل مشاهده، موفقیت یا ناموفق بودن حمله‌های قابل تأیید، فاصله‌گیری، موقعیت‌گیری، عقب‌نشینی، نشانه‌های سلامتی و تکرار برتری قابل مشاهده را برای دو بازیکن مقایسه کن. پاسخ آزمون فقط زمینه تکمیلی درباره تصمیم‌گیری است. اگر ویدئو یک درگیری واقعی و تعامل قابل ارزیابی نشان می‌دهد اما شواهد محدود است، یک برآورد محتاطانه نزدیک به 45-55 با confidence پایین بده و محدودیت را توضیح بده. فقط وقتی insufficient_data بده که در فریم‌ها هیچ درگیری یا تعامل قابل مقایسه‌ای دیده نمی‌شود یا هویت دو طرف قابل تشخیص نیست. بازه‌های دورتر از 45-55 فقط با چند نشانه روشن و هم‌جهت در ویدئو مجازند.' : 'برای مسابقه گروهی، نبود شواهد قابل مقایسه درباره هر دو طرف را صریحاً لحاظ کن؛ پاسخ یک بازیکن و یک POV برای تعیین مهارت کل گروه کافی نیست. در صورت نبود شواهد معتبر مقایسه‌ای، win_range را insufficient_data قرار بده و درصد نساز.'} تعداد نفرات به‌تنهایی برتری مهارتی را ثابت نمی‌کند. شواهد مستقیم و استنباط را از هم جدا کن و عدم‌قطعیت را روشن توضیح بده.`
    : `Create a careful battle forecast for UNSTABLE // ECHO. Target game: Minecraft Java 1.21.11. Side A: ${matchup.side} (listed size ${matchup.sideCount}). Side B: ${matchup.opponent} (listed size ${matchup.opponentCount}). One player's quiz answers:\n${summary}\n\nActual video analysis:\n${videoAnalysis}\n\nReturn valid JSON only with keys summary, confidence (low/medium/high), win_range (one of 35-40,40-45,45-55,55-60,60-65,over-65,insufficient_data), evidence (array up to 6 items), limitations. All JSON text values must be written entirely in clear English; keep JSON keys and the fixed confidence/win_range values exactly as specified. Quiz answers describe one player's decision tendencies only and are not, by themselves, evidence of PvP skill. Treat the video as the primary source for observable performance. ${soloDuel ? 'This is a one-versus-one matchup. Do NOT return insufficient_data merely because the footage is POV or complete opponent statistics are unavailable. Compare visible exchanges, visually supported hits and missed attacks, spacing, positioning, retreats, health indicators, and repeated observable advantages for the two participants. Use quiz answers only as secondary context about decision tendencies. If the clip shows an actual duel with assessable interaction but the evidence is limited, return a cautious near-neutral 45-55 range with low confidence and explain the limitation. Return insufficient_data only when no actual duel or comparable interaction is visible in the sampled frames, or the two participants cannot be distinguished. Wider ranges than 45-55 require multiple clear, consistent video indicators.' : "For a team matchup, explicitly account for missing comparable evidence about both sides; one player's quiz and a single POV do not establish the skill of an entire team. If reliable comparative evidence is missing, use insufficient_data and do not invent odds."} Headcount alone does not establish skill advantage. Separate direct observations from inference and explain uncertainty clearly.`;
  const raw = await callGemini(prompt, 90000, language === 'fa' ? 'فقط JSON معتبر برگردان. تمام مقدارهای متنی باید فارسی باشند. کلیدهای JSON و مقادیر ثابت confidence و win_range انگلیسی و دقیق بمانند. برای نبرد یک‌به‌یکِ دارای درگیری قابل مشاهده، فقط به دلیل POV بودن یا نبود آمار کامل از insufficient_data استفاده نکن. آمار، توانایی، رویداد یا نتیجه‌ای را جعل نکن.' : 'Return strict valid JSON only. All text values must be in English. Keep JSON keys and fixed confidence/win_range values exactly as specified. For a one-versus-one matchup with a visible duel, do not use insufficient_data solely because footage is POV or complete statistics are missing. Never invent statistics, abilities, events, or outcomes.');
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    const parsed = JSON.parse(cleaned);
    const validRanges = new Set(['35-40','40-45','45-55','55-60','60-65','over-65','insufficient_data']);
    return {
      win_range: validRanges.has(parsed.win_range) ? parsed.win_range : 'insufficient_data',
      confidence: ['low','medium','high'].includes(parsed.confidence) ? parsed.confidence : 'low',
      side: matchup.side, opponent: matchup.opponent,
      summary: String(parsed.summary || (language === 'fa' ? 'شواهد برای پیش‌بینی قطعی کافی نیست.' : 'There is not enough evidence for a definitive forecast.')).slice(0, 2500),
      evidence: Array.isArray(parsed.evidence) ? parsed.evidence.slice(0, 6).map(x => String(x).slice(0, 500)) : [],
      limitations: String(parsed.limitations || (language === 'fa' ? 'اطلاعات مقایسه‌ای کافی در دسترس نیست.' : 'Sufficient comparative information is unavailable.')).slice(0, 1500)
    };
  } catch {
    return { win_range: 'insufficient_data', confidence: 'low', side: matchup.side, opponent: matchup.opponent, summary: raw.slice(0, 2500), evidence: ['خروجی مدل قابل تبدیل به پیش‌بینی ساختاریافته نبود.'], limitations: 'هیچ درصد پیروزی قابل اتکایی محاسبه نشد.' };
  }
}

function cleanQuiz(raw) {
  const q = raw && typeof raw === 'object' ? raw : {};
  const answers = Array.isArray(q.answers) ? q.answers.slice(0, 45).map((a, i) => ({
    question: String(a?.question || `Question ${i + 1}`).slice(0, 500),
    answer: String(a?.answer || '').slice(0, 500),
    trait: Number.isInteger(Number(a?.trait)) && Number(a?.trait) >= 0 && Number(a?.trait) <= 5 ? Number(a.trait) : -1,
    battleTag: ['tactics','combat','adaptation','coordination','preparation'].includes(a?.battleTag) ? a.battleTag : null
  })) : [];
  const m = q.matchup && typeof q.matchup === 'object' ? q.matchup : {};
  const validSides = new Set(['End', 'Overworld', 'Nether', 'Wemmbu', 'FlameFrags', 'MineTech', 'Spoke']);
  const side = validSides.has(m.side) ? m.side : 'End';
  const opponent = validSides.has(m.opponent) ? m.opponent : 'Overworld';
  const count = name => ['End', 'Overworld', 'Nether'].includes(name) ? 20 : 1;
  return {
    name: String(q.name || 'Player').slice(0, 24),
    answers,
    matchup: { side, sideCount: count(side), opponent, opponentCount: count(opponent) }
  };
}

function buildQuizOnlyForecast(quiz) {
  const { side, opponent, sideCount, opponentCount } = quiz.matchup;
  const labels = ['strategy and analysis', 'action and initiative', 'creativity and adaptation', 'leadership and coordination', 'loyalty and support', 'exploration and discovery'];
  const counts = [0, 0, 0, 0, 0, 0];
  for (const item of quiz.answers) if (item.trait >= 0 && item.trait < counts.length) counts[item.trait]++;
  const ranked = counts.map((n, i) => ({ n, label: labels[i] })).sort((a, b) => b.n - a.n);
  const evidence = [
    `The quiz most often indicates ${ranked[0].label} (${ranked[0].n} of 45 choices).`,
    `The next strongest tendency is ${ranked[1].label} (${ranked[1].n} of 45 choices).`,
    `Listed team size: ${side} has ${sideCount}; ${opponent} has ${opponentCount}.`,
    'No verified comparative player statistics, complete rosters, equipment data or match footage were supplied.'
  ];
  let summary = `The quiz describes one player's decision preferences. It does not measure PvP performance or establish who would win ${side} versus ${opponent}.`;
  if (sideCount !== opponentCount) summary += ` The listed player counts differ (${sideCount} versus ${opponentCount}), but headcount alone is not enough to calculate a reliable win probability.`;
  return {
    win_range: 'insufficient_data',
    confidence: 'low',
    side,
    opponent,
    summary,
    evidence,
    limitations: 'No win percentage is shown because the quiz does not measure combat performance. A fair comparison needs comparable player records, rules, equipment, team composition and match evidence.'
  };
}

app.post('/api/predict', upload.single('video'), async (req, res) => {
  let workDir = null;
  if (req.file) {
    fs.promises.unlink(req.file.path).catch(() => {});
    const fa = req.body?.language === 'fa';
    return res.status(410).json({ error: fa
      ? 'تحلیل مقایسه‌ای مبارزه از روی ویدئو در دسترس نیست. بخش Video Lab فقط کیفیت فنی ضبط و خوانایی تصویر را بررسی می‌کند.'
      : 'Video-based combat comparison is unavailable. Video Lab only reviews recording quality and image readability.' });
  }
  try {
    const raw = req.body;
    const quiz = cleanQuiz(raw);
    if (quiz.answers.length !== 45 || quiz.answers.some(a => !a.answer)) return res.status(400).json({ error: 'Answer all 45 questions before requesting a forecast.' });
    if (quiz.matchup.side === quiz.matchup.opponent) return res.status(400).json({ error: 'Choose two different sides.' });
    if (!req.file) {
      const forecast = buildQuizOnlyForecast(quiz);
      return res.json({ forecast, source: 'quiz answers only', engine: 'local deterministic rules', requiresVideoForCombatComparison: true });
    }
    if (!GEMINI_API_KEY) throw new Error('Gemini is not configured on Render.');
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) throw new Error('FFmpeg is unavailable on this server.');
    workDir = path.join(os.tmpdir(), `unstable-echo-forecast-${crypto.randomUUID()}`);
    fs.mkdirSync(workDir, { recursive: true });
    const media = await runFfmpeg(req.file.path, workDir);
    const frames = readTimedFrames(workDir, media.rate);
    if (!frames.length) throw new Error('No frames could be extracted from this video.');
    const language = req.body?.language === 'fa' ? 'fa' : 'en';
    const videoAnalysis = await analyzeVideoFrames(frames, language);
    const forecast = await buildCombinedForecast(quiz, videoAnalysis, language);
    return res.json({ ok: true, forecast, videoAnalysis, framesAnalysed: frames.length, durationSeconds: media.duration, samplingFps: media.rate, model: GEMINI_MODEL, provider: 'Google Gemini', source: 'quiz + timestamped gameplay video' });
  } catch (err) {
    console.error('Battle forecast failed:', err);
    return res.status(503).json({ error: err.message || 'Battle forecast failed.' });
  } finally {
    if (req.file?.path) fs.rmSync(req.file.path, { force: true });
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  }
});

async function analyzeRecordingQualityFrames(frames, language = 'en') {
  const timeline = frames.map((frame, i) => `Frame ${i + 1} — video time ${frame.timestamp.toFixed(2)} seconds`).join('\\n');
  const prompt = language === 'fa'
    ? `تو کارشناس کیفیت فنی ویدئو هستی، نه تحلیل‌گر رفتار بازیکنان. فریم‌های نمونه به ترتیب زمانی از یک ویدئوی Minecraft گرفته شده‌اند:\\n${timeline}\\n\\nفقط کیفیت خودِ ضبط و تصویر را بررسی کن و گزارش را به فارسی روان بنویس. موارد مجاز: وضوح و خوانایی تصویر، تاری حرکت، فشرده‌سازی و پیکسل‌شدن، قابل‌خواندن بودن نوشته‌ها و HUD، پوشیده‌شدن بخشی از تصویر با overlay، نسبت تصویر و ثبات ظاهری فریم‌های نمونه. اگر نسخه بازی یا برچسبی در خود تصویر واضح نوشته شده، عین همان نشانه را نقل کن؛ در غیر این صورت نسخه را تأییدنشده اعلام کن. برای هر ایراد، زمان تقریبی فریم را بنویس. از فریم‌های نمونه نمی‌توان FPS واقعی، لگ شبکه یا اتفاقات بین فریم‌ها را اثبات کرد؛ این موارد را حدس نزن. درباره مهارت بازیکن، درگیری، سلاح، حمله، آسیب، حریف یا نتیجه بازی هیچ ارزیابی نکن. در پایان یک جمع‌بندی کوتاه از کیفیت فایل و محدودیت‌های بررسی بده.`
    : `You are a technical video-recording quality reviewer, not a player-behavior analyst. These sampled frames are taken in chronological order from a Minecraft video:\\n${timeline}\\n\\nReview only the recording and image quality. Allowed topics: image clarity and readability, motion blur, compression/pixelation, legibility of text and HUD, obstructing overlays, aspect ratio, and visual consistency across sampled frames. If the game version or a label is clearly printed in the image, quote only that visible evidence; otherwise say the version is unverified. Timestamp visible recording-quality issues approximately. Sampled stills cannot prove true FPS, network latency, or events between frames; do not guess. Do not evaluate player skill, fights, weapons, attacks, damage, opponents, or match outcomes. End with a concise file-quality summary and limitations.`;
  const content = [{ type: 'input_text', text: prompt }];
  for (const frame of frames) content.push({
    type: 'input_image',
    image_url: `data:image/jpeg;base64,${frame.base64}`,
    detail: 'high'
  });
  const instructions = language === 'fa'
    ? 'فقط کیفیت فنی فایل تصویری را بررسی کن. درباره مبارزه، سلاح، حمله، آسیب، مهارت یا نتیجه بازی توضیح نده. متن گزارش فقط فارسی باشد. اطلاعاتی را که از فریم‌ها قابل مشاهده نیست جعل نکن.'
    : 'Review only the technical quality of the recording. Do not discuss fights, weapons, attacks, damage, player skill, or match outcomes. Write only in clear English. Never invent details that are not visible in the sampled frames.';
  return callGemini([{ role: 'user', content }], ANALYSIS_TIMEOUT_MS, instructions);
}

app.post('/api/analyze', upload.single('video'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a valid video file first.' });
  let workDir = null;
  try {
    if (!GEMINI_API_KEY) throw new Error('Gemini video analysis is not configured on Render yet. Add GEMINI_API_KEY to the service environment.');
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) throw new Error('FFmpeg is unavailable on this server.');
    workDir = path.join(os.tmpdir(), `unstable-echo-${crypto.randomUUID()}`);
    fs.mkdirSync(workDir, { recursive: true });
    const media = await runFfmpeg(req.file.path, workDir);
    const frames = readTimedFrames(workDir, media.rate);
    if (!frames.length) throw new Error('No frames could be extracted. The video codec may not be supported.');
    const language = req.body?.language === 'fa' ? 'fa' : 'en';
    const analysis = await analyzeRecordingQualityFrames(frames, language);
    res.json({ ok: true, analysis, reviewType: 'recording_quality', framesAnalysed: frames.length, durationSeconds: media.duration, samplingFps: media.rate, model: GEMINI_MODEL, provider: 'Google Gemini', versionEvidence: 'Only reported when a version label is clearly visible in the sampled frames.' });
  } catch (err) {
    console.error('Video analysis failed:', err);
    res.status(503).json({ error: err.message || 'Video analysis failed.' });
  } finally {
    if (req.file?.path) fs.rmSync(req.file.path, { force: true });
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  }
});


const chatRate = new Map();

function echoLocalAnswer(raw, language) {
  const q = raw.toLowerCase().normalize('NFKC').replace(/[\u064B-\u065F\u0670]/g, '').replace(/[؟?!.,،؛:()[\]{}"'`]/g, ' ').replace(/\s+/g, ' ').trim();
  const fa = language !== 'en';
  const has = (...terms) => terms.some(term => q.includes(term));
  const answers = [
    { keys: ['تحلیل جواب','تحلیل پاسخ','آنالیز جواب','آنالیز پاسخ','analyze my answers','analyse my answers','quiz analysis','45 answers'], fa: 'برای تحلیل ۴۵ پاسخ، بعد از پایان آزمون روی «تحلیل کامل ۴۵ پاسخ» بزن. گزارش، گرایش‌های تصمیم‌گیری، نقش احتمالی در تیم، ابعاد پررنگ و کم‌رنگ و نمونه انتخاب‌هایت را بررسی می‌کند.', en: 'After completing the quiz, select “ANALYZE ALL 45 ANSWERS” in the result panel. It reviews decision tendencies, likely team contribution, stronger and less represented dimensions, and examples from your choices.' },
    { keys: ['سلام','درود','hello','hi','hey','سلام echo'], fa: 'سلام! من ECHO هستم؛ راهنمای اختصاصی سایت UNSTABLE // ECHO. می‌توانم درباره گروه‌های End، Overworld و Nether، شخصیت‌ها، آزمون ۴۵ سؤالی و امکانات سایت راهنمایی‌ات کنم. چه چیزی می‌خواهی بدانی؟', en: 'Hello! I’m ECHO, the guide for UNSTABLE // ECHO. I can help with the End, Overworld and Nether factions, characters, the 45-question quiz and website features. What would you like to know?' },
    { keys: ['گروه','جناح','faction','team','end','overworld','nether'], fa: 'در این پروژه سه گروه اصلی داریم: End، Overworld و Nether. این تقسیم‌بندی و ترکیب اعضا بخشی از طراحی طرفداری UNSTABLE // ECHO است و نباید آن را اطلاعات رسمی یا قطعی دنیای اصلی دانست. برای دیدن معرفی‌ها، بخش گروه‌ها را در صفحه اصلی باز کن.', en: 'This project features three main factions: End, Overworld and Nether. Their grouping and member setup are fan-made project design, not official canon. Open the Factions section on the home page to explore them.' },
    { keys: ['آزمون','سوال','سؤال','quiz','question','نتیجه','امتیاز'], fa: 'آزمون سایت ۴۵ سؤال دارد و برای شناخت سبک بازی و تصمیم‌گیری تو طراحی شده است. پاسخ‌ها را با دقت انتخاب کن؛ نتیجه، یک پروفایل سرگرمی و تحلیلی است و ارزیابی قطعی مهارت واقعی نیست. از بخش آزمون در صفحه اصلی شروع کن.', en: 'The website quiz has 45 questions and is designed to describe your play style and decision-making. Choose answers carefully; the result is an entertainment-oriented profile, not a definitive measurement of real skill. Start from the Quiz section on the home page.' },
    { keys: ['شخصیت','کاراکتر','character','player','بازیکن','wemmbu','flamefrags','minetech'], fa: 'در بخش شخصیت‌ها می‌توانی پروفایل بازیکنان و چهره‌های مرتبط با پروژه را ببینی. اگر درباره شخصیت مشخصی سؤال داری، نامش را بنویس تا بر اساس اطلاعات ثبت‌شده در پروژه راهنمایی‌ات کنم؛ اگر اطلاعات کافی نداشته باشم حدس نمی‌زنم.', en: 'The Characters section contains profiles of players and figures represented in this project. Ask about a specific character by name; I’ll use the project information and won’t invent details when information is missing.' },
    { keys: ['ویدئو','ویدیو','video','تحلیل','analysis'], fa: 'بخش تحلیل ویدئو برای بررسی کلی ویدئوی گیم‌پلی در نظر گرفته شده است. این قابلیت به سرویس پردازش بک‌اند و ابزارهای موردنیاز آن وابسته است؛ اگر در دسترس نبود، می‌توانی فعلاً از آزمون و پروفایل شخصیت‌ها استفاده کنی.', en: 'The Video Analysis section is intended for high-level gameplay video review. It depends on the backend processing service and its required tools. If it is unavailable, you can still use the quiz and character profiles.' },
    { keys: ['سایت','راهنما','کجا','بخش','website','where','navigate','help'], fa: 'از منوی بالای صفحه می‌توانی به بخش‌های اصلی بروی: آزمون، شخصیت‌ها، گروه‌ها، تحلیل ویدئو و دستیار هوشمند. در موبایل ممکن است منو در بالای صفحه یا منوی جمع‌شونده نمایش داده شود.', en: 'Use the site navigation to reach the main sections: Quiz, Characters, Factions, Video Analysis and AI Assistant. On mobile, navigation may appear in a compact menu.' },
    { keys: ['سازنده','creator','hm_king','hm king','مالک','who made'], fa: 'UNSTABLE // ECHO یک پروژه طرفداری و تعاملی است که با نام HM_KING معرفی می‌شود.', en: 'UNSTABLE // ECHO is a fan-made interactive project credited to HM_KING.' },
    { keys: ['spoke','spokeishere','اسپو', 'اسپوک'], fa: 'Spoke (SpokeIsHere) یکی از شخصیت‌های مستقل در مدل فعلی UNSTABLE // ECHO است و در بخش پیش‌بینی نبرد هم به‌عنوان بازیکن تک‌نفره قابل انتخاب است. این یک چیدمان طرفداری پروژه است.', en: 'Spoke (SpokeIsHere) is included as an independent solo player in the current UNSTABLE // ECHO fan-made model and can be selected in Battle Forecast.' },
    { keys: ['نبرد','پیش بینی','پیش‌بینی','battle','forecast','matchup','who wins','کی میبره','کی می‌بره'], fa: 'برای مقایسه دو طرف، بخش War Room را باز کن و دو بازیکن یا گروه را انتخاب کن. آزمون ۴۵ سؤالی فقط سبک تصمیم‌گیری یک نفر را نشان می‌دهد؛ به‌تنهایی برای ساختن درصد برد معتبر کافی نیست. گزارش باید تعداد نفرات، شواهد و محدودیت‌ها را جداگانه توضیح دهد.', en: 'Open War Room and select two players or factions. The 45-question quiz describes one person’s decision style; by itself it cannot justify a win percentage. A responsible report should separate team size, available evidence and unknowns.' },
    { keys: ['رایگان','هزینه','پول','free','cost','price'], fa: 'اگر OpenAI روی سرور تنظیم نشده باشد، ECHO از راهنمای داخلی پروژه استفاده می‌کند؛ این حالت جایگزین یک مدل زبانی عمومی نیست.', en: 'When OpenAI is not configured on the server, ECHO uses the built-in project guide. This fallback is not a general-purpose language model.' }
  ];
  const match = answers.find(item => item.keys.some(key => q.includes(key)));
  if (match) return fa ? match.fa : match.en;
  return fa
    ? 'این پرسش خارج از راهنمای کوتاه داخلی من است. می‌توانم به‌جای حدس‌زدن، پاسخ را به سه بخش تقسیم کنم: اطلاعات ثبت‌شده در پروژه، تحلیل منطقی بر اساس داده‌های موجود، و مواردی که هنوز معلوم نیستند. اگر موضوعت درباره یک بازیکن، گروه یا قابلیت سایت است، نام دقیقش را بگو تا همین‌طور بررسی کنم.'
    : 'That question is outside my short built-in project guide. Rather than guessing, I can separate an answer into three parts: project facts, reasoned analysis from available evidence, and what remains unknown. Name the player, faction or feature and I’ll structure the answer that way.';
}

app.post('/api/chat', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (chatRate.get(ip) || []).filter(t => now - t < 60_000);
    if (recent.length >= 20) return res.status(429).json({ error: 'Too many messages. Please wait a minute and try again.' });
    recent.push(now);
    chatRate.set(ip, recent);
    if (chatRate.size > 2000) {
      for (const [key, values] of chatRate) if (!values.some(t => now - t < 60_000)) chatRate.delete(key);
    }
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 700) : '';
    if (!message) return res.status(400).json({ error: 'Write a message first.' });
    const language = ['en','fa','es','fr','de','ja','ko'].includes(req.body?.language) ? req.body.language : 'en';
    const languageNames = { en:'English', fa:'Persian', es:'Spanish', fr:'French', de:'German', ja:'Japanese', ko:'Korean' };
    if (!GEMINI_API_KEY) {
      return res.json({
        reply: echoLocalAnswer(message, language === 'fa' ? 'fa' : 'en') + (language === 'fa'
          ? '\n\nنکته: اتصال Gemini هنوز روی سرور فعال نشده؛ این پاسخ از راهنمای داخلی پروژه است.'
          : '\n\nNote: Gemini is not configured on the server yet; this answer uses the built-in project guide.'),
        mode: 'local-knowledge',
        provider: 'Google Gemini',
        aiReady: false
      });
    }
    try {
      const instructions = `You are ECHO, the AI guide for the fan-made UNSTABLE // ECHO website by HM_KING. Reply in ${languageNames[language]}. Be genuinely helpful and conversational. The project includes a 45-question character quiz, 36-character roster, AI/video lab, War Room, Echo Run arcade, global leaderboard, player ranks, moderated community comments, lore archive and vanilla .mcfunction starter blueprints. Rank thresholds are Unranked 0, Iron 17,000, Bronze 35,000, Silver 60,000, Gold 100,000, Platinum 160,000, Diamond 230,000, Champion 320,000 and Premium 400,000 arcade points. The leaderboard score is a player-reported arcade personal best and is not independently verified; playtime is estimated from active page heartbeats. Never describe a .mcfunction as a WorldEdit or Litematica schematic. Use project facts only when supported; clearly label fan-made details, inference and uncertainty. Never invent official character facts, statistics, releases or events. Do not claim you can change accounts, approve comments or edit the admin panel; explain the actual website controls instead. Give direct answers, practical examples and age-appropriate guidance.`;
      const reply = await callGemini(message, 60000, instructions);
      return res.json({ reply, mode: 'gemini', model: GEMINI_MODEL, provider: 'Google Gemini', aiReady: true });
    } catch (error) {
      console.error('Gemini chat error:', error.message);
      return res.status(502).json({ error: language === 'fa' ? 'Gemini پاسخ نداد. کلید، دسترسی مدل رایگان و گزارش‌های Render را بررسی کن.' : 'Gemini did not return a response. Check the API key, free-tier model access and Render logs.' });
    }
  } catch (error) {
    console.error('ECHO local chat error:', error);
    return res.status(500).json({ error: 'ECHO could not process this message.' });
  }
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Video is too large. Maximum size is 150 MB.' });
  res.status(err.message?.includes('Unsupported file type') ? 415 : 400).json({ error: err.message || 'Upload error.' });
});

loadSiteData().then(() => {
  app.listen(PORT, HOST, () => {
    console.log(`UNSTABLE // ECHO running at http://${HOST}:${PORT}`);
    console.log(`Gemini: ${GEMINI_API_KEY ? GEMINI_MODEL : 'not configured'}`);
  });
}).catch(error => {
  console.error('ECHO could not initialize its configured data store:', error.message);
  process.exit(1);
});
