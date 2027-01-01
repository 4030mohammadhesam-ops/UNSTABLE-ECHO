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
let siteData = { visitors: {}, audit: [], comments: [], reports: [], news: [] };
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


const RANK_PERKS = {
  iron: { dailyBonus: 100, title: 'Iron Initiate', titleFa: 'پیشگام آهنی', features: ['Iron emblem on your ECHO profile and leaderboard', 'Claim 100 ECHO POINTS once per UTC day'], featuresFa: ['نشان اختصاصی Iron در پروفایل و جدول کاربران', 'دریافت روزانه ۱۰۰ امتیاز ECHO، روزی یک‌بار'] },
  bronze: { dailyBonus: 150, title: 'Bronze Vanguard', titleFa: 'پیشتاز برنزی', features: ['Bronze nameplate and profile emblem', 'Claim 150 ECHO POINTS once per UTC day'], featuresFa: ['نشان و پلاک نام اختصاصی Bronze', 'دریافت روزانه ۱۵۰ امتیاز ECHO، روزی یک‌بار'] },
  silver: { dailyBonus: 250, title: 'Silver Vanguard', titleFa: 'پیشتاز نقره‌ای', features: ['Silver profile frame and rank card', 'Exclusive Silver title beside your rank', 'Claim 250 ECHO POINTS once per UTC day'], featuresFa: ['قاب نقره‌ای اختصاصی برای کارت رنک پروفایل', 'عنوان ویژه Silver کنار رنک', 'دریافت روزانه ۲۵۰ امتیاز ECHO، روزی یک‌بار'] },
  gold: { dailyBonus: 400, title: 'Gold Elite', titleFa: 'نخبه طلایی', features: ['Gold-lit profile nameplate and rank card', 'Exclusive Gold title and leaderboard accent', 'Claim 400 ECHO POINTS once per UTC day'], featuresFa: ['پلاک نام و کارت رنک با جلوه طلایی', 'عنوان ویژه Gold و جلوه اختصاصی در جدول کاربران', 'دریافت روزانه ۴۰۰ امتیاز ECHO، روزی یک‌بار'] },
  platinum: { dailyBonus: 650, title: 'Platinum Ascendant', titleFa: 'اوج‌گیر پلاتینیوم', features: ['Special Platinum crest and profile frame', 'Distinct Platinum highlight in the community leaderboard', 'Claim 650 ECHO POINTS once per UTC day'], featuresFa: ['نشان پلاتینیوم با قاب و جلوه ویژه', 'برجسته‌سازی اختصاصی Platinum در جدول کاربران', 'دریافت روزانه ۶۵۰ امتیاز ECHO، روزی یک‌بار'] },
  diamond: { dailyBonus: 900, title: 'Diamond Elite', titleFa: 'نخبه الماسی', features: ['Diamond aura around your profile rank card', 'Exclusive crystal title and leaderboard styling', 'Claim 900 ECHO POINTS once per UTC day'], featuresFa: ['هاله الماسی اطراف کارت رنک پروفایل', 'عنوان کریستالی و ظاهر اختصاصی در جدول کاربران', 'دریافت روزانه ۹۰۰ امتیاز ECHO، روزی یک‌بار'] },
  champion: { dailyBonus: 1300, title: 'Champion', titleFa: 'قهرمان', features: ['Champion crown emblem and prestige profile frame', 'Champion title treatment across the community', 'Claim 1,300 ECHO POINTS once per UTC day'], featuresFa: ['نشان تاج Champion و قاب پرستیژ پروفایل', 'نمایش عنوان قهرمانی در بخش‌های جامعه', 'دریافت روزانه ۱٬۳۰۰ امتیاز ECHO، روزی یک‌بار'] },
  premium: { dailyBonus: 1800, title: 'Premium Sovereign', titleFa: 'فرمانروای پریمیوم', features: ['Legendary gold-violet crown and premium profile aura', 'Exclusive Premium showcase card and title', 'Claim 1,800 ECHO POINTS once per UTC day'], featuresFa: ['تاج افسانه‌ای طلایی-بنفش و هاله پریمیوم پروفایل', 'کارت نمایشی و عنوان انحصاری Premium', 'دریافت روزانه ۱٬۸۰۰ امتیاز ECHO، روزی یک‌بار'] }
};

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
  { id: 'skin-wemmbu', name: 'Wemmbu', price: 200000, tier: 'INVISIBLE KNIGHT', medal: 'INVISIBLE KNIGHT MEDAL' },
  { id: 'skin-wembo', name: 'Wembo', price: 145000, tier: 'UNSTABLE / SHADOW RUNNER', medal: 'SHADOW RUNNER MEDAL', description: 'Unstable character skin entry with a full 3D preview and PNG texture.' },
  { id: 'skin-minetech', name: 'MineTech', price: 125000, tier: 'UNSTABLE / REDSTONE TECH', medal: 'REDSTONE TECH MEDAL', description: 'A technology-focused character skin entry for the Unstable collection.' },
  { id: 'skin-rekrap2', name: 'Rekrap2', price: 135000, tier: 'UNSTABLE / EXPLORER', medal: 'FRONTIER EXPLORER MEDAL' },
  { id: 'skin-minutetech', name: 'MinuteTech', price: 132000, tier: 'UNSTABLE / ENGINEER', medal: 'PRECISION ENGINEER MEDAL' },
  { id: 'skin-branzy', name: 'Branzy', price: 128000, tier: 'UNSTABLE / BUILDER', medal: 'MASTER BUILDER MEDAL' },
  { id: 'skin-princezam', name: 'PrinceZam', price: 152000, tier: 'UNSTABLE / ROYAL', medal: 'ROYAL CREST MEDAL' },
  { id: 'skin-vitalasy', name: 'Vitalasy', price: 142000, tier: 'UNSTABLE / VOYAGER', medal: 'VOID VOYAGER MEDAL' },
  { id: 'skin-spepticle', name: 'Spepticle', price: 138000, tier: 'UNSTABLE / SCOUT', medal: 'FRONTIER SCOUT MEDAL' },
  { id: 'skin-yellowool', name: 'YelloWool', price: 118000, tier: 'UNSTABLE / WOOL ARTISAN', medal: 'WOOL ARTISAN MEDAL' },
  { id: 'skin-ashswagg', name: 'Ashswagg', price: 148000, tier: 'UNSTABLE / CHRONICLER', medal: 'ECHO CHRONICLER MEDAL' },
  { id: 'rank-iron', type: 'rank', name: 'Iron Rank', price: 15000, tier: 'RANK UPGRADE / IRON', medal: 'PERMANENT RANK ACCESS', rankId: 'iron', rankLevel: 1, description: 'Permanent Iron rank access, unless an administrator sets a manual rank.' },
  { id: 'rank-bronze', type: 'rank', name: 'Bronze Rank', price: 30000, tier: 'RANK UPGRADE / BRONZE', medal: 'PERMANENT RANK ACCESS', rankId: 'bronze', rankLevel: 2, description: 'Permanent Bronze rank access, unless an administrator sets a manual rank.' },
  { id: 'rank-silver', type: 'rank', name: 'Silver Rank', price: 50000, tier: 'RANK UPGRADE / SILVER', medal: 'PERMANENT RANK ACCESS', rankId: 'silver', rankLevel: 3, description: 'Permanent Silver rank access, unless an administrator sets a manual rank.' },
  { id: 'rank-gold', type: 'rank', name: 'Gold Rank', price: 80000, tier: 'RANK UPGRADE / GOLD', medal: 'PERMANENT RANK ACCESS', rankId: 'gold', rankLevel: 4, description: 'Permanent Gold rank access, unless an administrator sets a manual rank.' },
  { id: 'rank-platinum', type: 'rank', name: 'Platinum Rank', price: 130000, tier: 'RANK UPGRADE / PLATINUM', medal: 'PERMANENT RANK ACCESS', rankId: 'platinum', rankLevel: 5, description: 'Permanent Platinum rank access, unless an administrator sets a manual rank.' },
  { id: 'rank-diamond', type: 'rank', name: 'Diamond Rank', price: 190000, tier: 'RANK UPGRADE / DIAMOND', medal: 'PERMANENT RANK ACCESS', rankId: 'diamond', rankLevel: 6, description: 'Permanent Diamond rank access, unless an administrator sets a manual rank.' },
  { id: 'rank-champion', type: 'rank', name: 'Champion Rank', price: 260000, tier: 'RANK UPGRADE / CHAMPION', medal: 'PERMANENT RANK ACCESS', rankId: 'champion', rankLevel: 7, description: 'Permanent Champion rank access, unless an administrator sets a manual rank.' },
  { id: 'rank-premium', type: 'rank', name: 'Premium Rank', price: 350000, tier: 'RANK UPGRADE / PREMIUM', medal: 'PERMANENT RANK ACCESS', rankId: 'premium', rankLevel: 8, description: 'Permanent Premium rank access, unless an administrator sets a manual rank.' },
  { id: 'schem-unstable-nexus', type: 'schematic', name: 'Unstable Nexus', price: 120000, tier: 'UNSTABLE / FLAGSHIP BUILD', medal: 'CENTRAL FACTION HUB', format: 'Sponge .schem · WorldEdit', description: 'A large multi-faction meeting hub with deepslate, crying obsidian and an amethyst core.', downloadUrl: 'https://raw.githubusercontent.com/4030mohammadhesam-ops/UNSTABLE-ECHO/main/blueprints/unstable-nexus.schem', dimensions: '17 × 10 × 17' },
  { id: 'schem-faction-hall', type: 'schematic', name: 'Unstable Faction Hall', price: 85000, tier: 'UNSTABLE / FACTION BUILD', medal: 'FACTION MEETING HALL', format: 'Sponge .schem · WorldEdit', description: 'A central hall with four coloured faction markers and a shared meeting platform.', downloadUrl: 'https://raw.githubusercontent.com/4030mohammadhesam-ops/UNSTABLE-ECHO/main/blueprints/faction-hall.schem', dimensions: '15 × 8 × 15' },
  { id: 'schem-nether-bastion', type: 'schematic', name: 'Nether Bastion', price: 62000, tier: 'NETHER / DEFENSIVE ARCHITECTURE', medal: 'BLACKSTONE FACTION HUB', format: 'Sponge .schem · WorldEdit', description: 'A compact blackstone faction bastion with corner towers and a central hall.', downloadUrl: 'https://raw.githubusercontent.com/4030mohammadhesam-ops/UNSTABLE-ECHO/main/blueprints/nether-bastion.schem', dimensions: '15 × 8 × 15' },
  { id: 'schem-end-observatory', type: 'schematic', name: 'End Observatory', price: 52000, tier: 'END / EXPLORATION BUILD', medal: 'PURPUR OBSERVATORY', format: 'Sponge .schem · WorldEdit', description: 'An End-themed observatory with purpur framing and an amethyst core.', downloadUrl: 'https://raw.githubusercontent.com/4030mohammadhesam-ops/UNSTABLE-ECHO/main/blueprints/end-observatory.schem', dimensions: '13 × 10 × 13' },
  { id: 'schem-overworld-outpost', type: 'schematic', name: 'Overworld Outpost', price: 38000, tier: 'OVERWORLD / STARTER BASE', medal: 'OAK AND STONE OUTPOST', format: 'Sponge .schem · WorldEdit', description: 'A starter base combining oak, stone brick, storage and a compact porch.', downloadUrl: 'https://raw.githubusercontent.com/4030mohammadhesam-ops/UNSTABLE-ECHO/main/blueprints/overworld-outpost.schem', dimensions: '13 × 7 × 13' },
  { id: 'schem-echo-grand-citadel', type: 'schematic', name: 'Echo Grand Citadel', price: 285000, tier: 'UNSTABLE / FLAGSHIP MEGA BUILD', medal: 'GRAND CITADEL BLUEPRINT', format: 'Sponge .schem · WorldEdit', description: 'A large multi-level citadel with four corner towers, central halls and a faction crest courtyard.', dimensions: '39 × 22 × 39', packKey: 'echo-grand-citadel.schem' },
  { id: 'schem-unstable-portal-sanctum', type: 'schematic', name: 'Unstable Portal Sanctum', price: 235000, tier: 'UNSTABLE / PORTAL COMPLEX', medal: 'PORTAL KEEPER MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A monumental portal chamber with a crying-obsidian frame and amethyst focal point.', dimensions: '31 × 18 × 31', packKey: 'unstable-portal-sanctum.schem' },
  { id: 'schem-echo-royal-library', type: 'schematic', name: 'Echo Royal Library', price: 210000, tier: 'UNSTABLE / KNOWLEDGE HALL', medal: 'ARCHIVE MASTER MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A large archive hall with tall bookshelf galleries and a central enchanting chamber.', dimensions: '35 × 19 × 29', packKey: 'echo-royal-library.schem' },
  { id: 'schem-nether-forge-complex', type: 'schematic', name: 'Nether Transit Hub', price: 225000, tier: 'NETHER / PORTAL TRANSIT', medal: 'NETHER WAYFINDER MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A large Nether-themed portal sanctuary with a framed central gateway and layered blackstone architecture.', dimensions: '33 × 17 × 33', packKey: 'nether-transit-hub.schem' },
  { id: 'schem-end-crystal-observatory', type: 'schematic', name: 'End Crystal Observatory', price: 265000, tier: 'THE END / SKY OBSERVATORY', medal: 'END SKYWATCHER MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A tall End observatory with a glass viewing chamber and beacon core.', dimensions: '35 × 24 × 35', packKey: 'end-crystal-observatory.schem' },
  { id: 'schem-unstable-vault-of-echoes', type: 'schematic', name: 'Unstable Vault of Echoes', price: 245000, tier: 'UNSTABLE / TREASURY', medal: 'VAULT KEEPER MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A secure-looking obsidian treasury chamber with a gold centrepiece and layered walls.', dimensions: '29 × 16 × 29', packKey: 'unstable-vault-of-echoes.schem' },
  { id: 'schem-faction-capital-market', type: 'schematic', name: 'Faction Capital Market', price: 198000, tier: 'UNSTABLE / ECONOMY DISTRICT', medal: 'CAPITAL TRADER MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A broad market hall with repeated stall rows and a central trading avenue.', dimensions: '41 × 18 × 33', packKey: 'faction-capital-market.schem' },
  { id: 'schem-sky-island-airship-dock', type: 'schematic', name: 'Sky Island Airship Dock', price: 255000, tier: 'OVERWORLD / SKY PORT', medal: 'SKY PORT AUTHORITY MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A large elevated docking platform with corner towers and a wide central landing deck.', dimensions: '39 × 20 × 31', packKey: 'sky-island-airship-dock.schem' },
  { id: 'schem-four-faction-council', type: 'schematic', name: 'Four Faction Council', price: 230000, tier: 'UNSTABLE / DIPLOMACY HALL', medal: 'COUNCIL ARCHITECT MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A four-sided council complex designed for faction meetings and server events.', dimensions: '37 × 18 × 37', packKey: 'four-faction-council.schem' },
  { id: 'schem-overworld-emerald-garden', type: 'schematic', name: 'Overworld Emerald Garden', price: 168000, tier: 'OVERWORLD / LANDMARK', medal: 'EMERALD GARDEN MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A large landscaped courtyard with an emerald-pattern floor and framed perimeter.', dimensions: '35 × 15 × 35', packKey: 'overworld-emerald-garden.schem' },
  { id: 'schem-nether-obsidian-citadel', type: 'schematic', name: 'Nether Obsidian Citadel', price: 295000, tier: 'NETHER / MEGA CITADEL', medal: 'OBSIDIAN CROWN MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A massive blackstone and obsidian stronghold with four corner towers and a broad footprint.', dimensions: '39 × 22 × 35', packKey: 'nether-obsidian-citadel.schem' },
  { id: 'schem-end-voidwatch-tower', type: 'schematic', name: 'End Voidwatch Tower', price: 220000, tier: 'THE END / WATCHTOWER', medal: 'VOIDWATCH MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A tall End-themed tower with a glass observation level and purpur accents.', dimensions: '29 × 28 × 29', packKey: 'end-voidwatch-tower.schem' },
  { id: 'schem-echo-community-arena', type: 'schematic', name: 'Echo Community Event Plaza', price: 240000, tier: 'UNSTABLE / COMMUNITY LANDMARK', medal: 'COMMUNITY GATHERING MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A spacious emerald-accented community plaza for gatherings, announcements and server celebrations.', dimensions: '37 × 18 × 37', packKey: 'echo-community-event-plaza.schem' },
  { id: 'schem-unstable-frontier-outpost', type: 'schematic', name: 'Unstable Frontier Outpost', price: 158000, tier: 'OVERWORLD / FRONTIER BASE', medal: 'FRONTIER SETTLER MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A substantial frontier base with corner towers, a sheltered central yard and layered walls.', dimensions: '31 × 15 × 31', packKey: 'unstable-frontier-outpost.schem' },
  { id: 'schem-echo-ancient-archive', type: 'schematic', name: 'Echo Ancient Archive', price: 248000, tier: 'UNSTABLE / ANCIENT KNOWLEDGE', medal: 'ANCIENT ARCHIVIST MEDAL', format: 'Sponge .schem · WorldEdit', description: 'A large archive structure with tall shelving walls and a central knowledge chamber.', dimensions: '33 × 20 × 31', packKey: 'echo-ancient-archive.schem' }
];
for (const item of SHOP_CATALOG) if (item.type === 'rank' && RANK_PERKS[item.rankId]) Object.assign(item, RANK_PERKS[item.rankId]);
const SHOP_ITEMS = new Map(SHOP_CATALOG.map(item => [item.id, item]));
function rankDetails(rank, level, manual = false, purchased = false) {
  const next = RANKS[level + 1] || null;
  const perks = RANK_PERKS[rank.id] || { dailyBonus: 0, title: '', titleFa: '', features: [], featuresFa: [] };
  return { id: rank.id, name: rank.name, min: rank.min, nextMin: next?.min || null, level, ...perks, premium: rank.id === 'premium', manual, purchased };
}
function rankForScore(value) {
  const score = Math.max(0, Math.floor(Number(value) || 0));
  let level = 0;
  for (let i = 0; i < RANKS.length; i++) if (score >= RANKS[i].min) level = i;
  return rankDetails(RANKS[level], level, false, false);
}
function rankForVisitor(visitor) {
  const overrideId = typeof visitor?.rankOverride === 'string' ? visitor.rankOverride : '';
  const overrideLevel = RANKS.findIndex(rank => rank.id === overrideId);
  if (overrideLevel >= 0) return rankDetails(RANKS[overrideLevel], overrideLevel, true, false);
  const earned = rankForScore(visitor?.score);
  const purchasedLevel = RANKS.findIndex(rank => rank.id === visitor?.purchasedRank);
  if (purchasedLevel > earned.level) return rankDetails(RANKS[purchasedLevel], purchasedLevel, false, true);
  return earned;
}

function rankRewardForVisitor(visitor) {
  const overrideId = typeof visitor?.rankOverride === 'string' ? visitor.rankOverride : '';
  const overrideLevel = RANKS.findIndex(rank => rank.id === overrideId);
  if (overrideLevel > 0) return rankDetails(RANKS[overrideLevel], overrideLevel, true, false);
  const purchasedLevel = RANKS.findIndex(rank => rank.id === visitor?.purchasedRank);
  return purchasedLevel > 0 ? rankDetails(RANKS[purchasedLevel], purchasedLevel, false, true) : null;
}

function normalizeSiteData(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Stored ECHO data is invalid.');
  return {
    visitors: parsed.visitors && typeof parsed.visitors === 'object' && !Array.isArray(parsed.visitors) ? parsed.visitors : {},
    audit: Array.isArray(parsed.audit) ? parsed.audit.slice(-500) : [],
    comments: Array.isArray(parsed.comments) ? parsed.comments.slice(-2000) : [],
    reports: Array.isArray(parsed.reports) ? parsed.reports.slice(-180) : [],
    news: Array.isArray(parsed.news) ? parsed.news.slice(-300) : []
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
    const write = saveQueue.catch(() => {}).then(async () => {
      // Snapshot only when this write reaches the front of the queue. This prevents
      // concurrent requests from persisting stale snapshots over newer changes.
      const snapshot = JSON.stringify(siteData);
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
    rank: rankForVisitor(visitor), rankOverride: RANKS.some(rank => rank.id === visitor.rankOverride) ? visitor.rankOverride : '', purchasedRank: RANKS.some(rank => rank.id === visitor.purchasedRank) ? visitor.purchasedRank : ''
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
  if (!visitor) visitor = siteData.visitors[id] = { id, name, nameChangesUsed: 0, createdAt: now, lastSeen: now, visits: 0, banned: false, score: 0, skin: '', tests: [], walletPoints: 0, ownedShopItems: [], walletTransactions: [], purchasedRank: '' };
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
  if (!RANKS.some(rank => rank.id === visitor.purchasedRank)) visitor.purchasedRank = '';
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
  const rank = rankForVisitor(visitor);
  const rewardRank = rankRewardForVisitor(visitor);
  const now = new Date();
  const todayUtc = now.toISOString().slice(0, 10);
  const nextResetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    walletReady: WALLET_STORAGE_READY,
    walletPoints: Math.max(0, Math.floor(Number(visitor.walletPoints) || 0)),
    rank,
    dailyBonus: { amount: rewardRank?.dailyBonus || 0, claimedToday: visitor.lastRankBonusDate === todayUtc, date: todayUtc, nextResetAt, rankId: rewardRank?.id || '', rankName: rewardRank?.name || '' },
    purchasedRank: RANKS.some(rankItem => rankItem.id === visitor.purchasedRank) ? visitor.purchasedRank : '',
    ownedItems,
    transactions: (Array.isArray(visitor.walletTransactions) ? visitor.walletTransactions : []).slice(-20).reverse()
  });
});

app.post('/api/shop/daily-bonus', async (req, res) => {
  const id = typeof req.body?.visitorId === 'string' ? req.body.visitorId.slice(0, 80) : '';
  const visitor = siteData.visitors[id];
  if (!visitor) return res.status(404).json({ error: 'Visitor registration was not found.' });
  if (visitor.banned) return res.status(403).json({ banned: true, error: 'Access restricted.' });
  if (!verifyVisitorToken(visitor, bearerToken(req))) return res.status(401).json({ error: 'A valid visitor access token is required.' });
  if (!WALLET_STORAGE_READY) return res.status(503).json({ error: 'Daily rewards are paused until durable storage is configured.', code: 'WALLET_STORAGE_NOT_DURABLE' });

  const now = new Date();
  const todayUtc = now.toISOString().slice(0, 10);
  const rank = rankRewardForVisitor(visitor);
  const bonusAmount = Math.max(0, Math.floor(Number(rank?.dailyBonus) || 0));
  const nextResetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
  if (!rank || !bonusAmount) return res.status(403).json({ error: 'Purchase a rank upgrade or ask an administrator to assign a rank to activate daily ECHO POINTS rewards.' });
  if (visitor.lastRankBonusDate === todayUtc) {
    return res.status(409).json({ error: 'Your daily rank reward has already been claimed. Try again after 00:00 UTC.', dailyBonus: { amount: bonusAmount, claimedToday: true, date: todayUtc, nextResetAt } });
  }

  visitor.walletPoints = Math.max(0, Math.min(1_000_000_000, Math.floor(Number(visitor.walletPoints) || 0)));
  const credited = Math.min(bonusAmount, 1_000_000_000 - visitor.walletPoints);
  if (credited <= 0) return res.status(409).json({ error: 'Your ECHO POINTS wallet is at its maximum balance.' });
  visitor.walletPoints += credited;
  visitor.lastRankBonusDate = todayUtc;
  visitor.walletTransactions = Array.isArray(visitor.walletTransactions) ? visitor.walletTransactions : [];
  const transaction = {
    id: crypto.randomUUID(),
    requestId: 'rank_daily_' + todayUtc + '_' + rank.id,
    type: 'rank_bonus',
    itemId: 'rank-daily-bonus-' + rank.id,
    itemName: rank.name + ' Daily Rank Bonus',
    amount: credited,
    balanceAfter: visitor.walletPoints,
    at: now.toISOString()
  };
  visitor.walletTransactions.push(transaction);
  visitor.walletTransactions = visitor.walletTransactions.slice(-100);
  visitor.lastSeen = now.toISOString();
  if (!await saveSiteData(res)) return;
  res.status(201).json({ ok: true, bonusPoints: credited, walletPoints: visitor.walletPoints, rank, dailyBonus: { amount: bonusAmount, claimedToday: true, date: todayUtc, nextResetAt }, transaction });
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
  if ((item.type || 'skin') === 'rank') {
    const targetLevel = RANKS.findIndex(rank => rank.id === item.rankId);
    const manualLevel = visitor.rankOverride ? rankForVisitor(visitor).level : 0;
    const purchasedLevel = RANKS.findIndex(rank => rank.id === visitor.purchasedRank);
    const currentEntitlementLevel = Math.max(manualLevel, purchasedLevel);
    if (targetLevel < 1) return res.status(400).json({ error: 'This rank item is not configured correctly.' });
    if (currentEntitlementLevel >= targetLevel) {
      return res.status(409).json({ error: 'You already own this rank tier or a higher rank entitlement.' });
    }
  }
  if (visitor.walletPoints < item.price) return res.status(402).json({ error: 'Not enough ECHO POINTS.', required: item.price, balance: visitor.walletPoints });
  const now = new Date().toISOString();
  visitor.walletPoints -= item.price;
  visitor.ownedShopItems.push(item.id);
  if ((item.type || 'skin') === 'rank') visitor.purchasedRank = item.rankId;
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

  // Presence pings are frequent. Persist playtime at most once per minute instead
  // of rewriting the entire Supabase state row on every heartbeat.
  const lastPersisted = Number(visitor.lastPresencePersistAt || 0);
  if (now - lastPersisted >= 60_000) {
    visitor.lastPresencePersistAt = now;
    if (!await saveSiteData(res)) return;
  }
  res.json({ ok: true, playtimeSeconds: Number(visitor.playtimeSeconds || 0) });
});

app.get('/api/community/leaderboard', (_req, res) => {
  const rankOrder = new Map(RANKS.map((rank, index) => [rank.id, index]));
  const players = Object.values(siteData.visitors)
    .filter(visitor => !visitor.banned)
    .sort((a, b) => {
      const rankDifference = (rankOrder.get(rankForVisitor(b).id) ?? 0) - (rankOrder.get(rankForVisitor(a).id) ?? 0);
      return rankDifference || Number(b.score || 0) - Number(a.score || 0) || Number(b.playtimeSeconds || 0) - Number(a.playtimeSeconds || 0);
    })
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


function cleanNewsText(value, max) {
  return String(value || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}
function safeNewsImage(value) {
  const candidate = cleanNewsText(value, 1000);
  if (!candidate) return '';
  try {
    const parsed = new URL(candidate);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.toString() : '';
  } catch {
    return '';
  }
}
function buildNewsArticle(body, previous = null) {
  const title = cleanNewsText(body?.title, 120);
  const summary = cleanNewsText(body?.summary, 360);
  const content = cleanNewsText(body?.content, 12000);
  const changeList = value => {
    const entries = Array.isArray(value) ? value : String(value || '').split(/\r?\n/);
    return entries.map(entry => cleanNewsText(entry, 180)).filter(Boolean).slice(0, 20);
  };
  const added = changeList(body?.added);
  const improved = changeList(body?.improved);
  const fixed = changeList(body?.fixed);
  if (!title || !content) return { error: 'A news title and article body are required.' };
  const allowedCategories = new Set(['UPDATE', 'PATCH NOTES', 'COMMUNITY', 'EVENT', 'NOTICE']);
  const categoryValue = cleanNewsText(body?.category, 24).toUpperCase();
  const category = allowedCategories.has(categoryValue) ? categoryValue : 'UPDATE';
  const rawDate = cleanNewsText(body?.publishAt, 40);
  const publishTime = rawDate ? Date.parse(rawDate) : Date.now();
  if (!Number.isFinite(publishTime)) return { error: 'Choose a valid publication date and time.' };
  const now = Date.now();
  let status = ['draft', 'scheduled', 'published'].includes(body?.status) ? body.status : 'draft';
  if (status === 'published' && publishTime > now) status = 'scheduled';
  if (status === 'scheduled' && publishTime <= now) status = 'published';
  return {
    article: {
      id: previous?.id || crypto.randomUUID(),
      title,
      summary: summary || content.slice(0, 240),
      content,
      added,
      improved,
      fixed,
      category,
      imageUrl: safeNewsImage(body?.imageUrl),
      featured: body?.featured === true,
      status,
      publishAt: new Date(publishTime).toISOString(),
      createdAt: previous?.createdAt || new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      author: 'HM_KING'
    }
  };
}

app.get('/api/news', (_req, res) => {
  const now = Date.now();
  const items = (Array.isArray(siteData.news) ? siteData.news : [])
    .filter(item => item.status !== 'draft' && Date.parse(item.publishAt || item.createdAt) <= now)
    .sort((a, b) => Date.parse(b.publishAt || b.createdAt) - Date.parse(a.publishAt || a.createdAt))
    .slice(0, 100);
  res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  res.json({ items });
});

app.get('/api/admin/news', adminAuth, (_req, res) => {
  const now = Date.now();
  const items = (Array.isArray(siteData.news) ? siteData.news : [])
    .map(item => item.status === 'scheduled' && Date.parse(item.publishAt || '') <= now ? { ...item, status: 'published' } : item)
    .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt));
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items, total: items.length, published: items.filter(item => item.status === 'published').length, drafts: items.filter(item => item.status === 'draft').length, scheduled: items.filter(item => item.status === 'scheduled').length });
});

app.post('/api/admin/news', adminAuth, async (req, res) => {
  const result = buildNewsArticle(req.body || {});
  if (result.error) return res.status(400).json({ error: result.error });
  siteData.news = (Array.isArray(siteData.news) ? siteData.news : []).concat(result.article).slice(-300);
  siteData.audit.push({ name: 'News', action: 'news-create-' + result.article.status, at: new Date().toISOString() });
  siteData.audit = siteData.audit.slice(-500);
  if (!await saveSiteData(res)) return;
  res.status(201).json({ ok: true, article: result.article });
});

app.post('/api/admin/news/:id', adminAuth, async (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const index = siteData.news.findIndex(item => item.id === id);
  if (index < 0) return res.status(404).json({ error: 'News article not found.' });
  const result = buildNewsArticle(req.body || {}, siteData.news[index]);
  if (result.error) return res.status(400).json({ error: result.error });
  siteData.news[index] = result.article;
  siteData.audit.push({ name: result.article.title, action: 'news-update-' + result.article.status, at: new Date().toISOString() });
  siteData.audit = siteData.audit.slice(-500);
  if (!await saveSiteData(res)) return;
  res.json({ ok: true, article: result.article });
});

app.post('/api/admin/news/:id/action', adminAuth, async (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const index = siteData.news.findIndex(item => item.id === id);
  if (index < 0) return res.status(404).json({ error: 'News article not found.' });
  const action = String(req.body?.action || '');
  if (action === 'delete') {
    const [removed] = siteData.news.splice(index, 1);
    siteData.audit.push({ name: removed.title, action: 'news-delete', at: new Date().toISOString() });
  } else if (action === 'publish') {
    siteData.news[index].status = Date.parse(siteData.news[index].publishAt) > Date.now() ? 'scheduled' : 'published';
    siteData.news[index].updatedAt = new Date().toISOString();
    siteData.audit.push({ name: siteData.news[index].title, action: 'news-publish', at: new Date().toISOString() });
  } else if (action === 'draft') {
    siteData.news[index].status = 'draft';
    siteData.news[index].updatedAt = new Date().toISOString();
    siteData.audit.push({ name: siteData.news[index].title, action: 'news-unpublish', at: new Date().toISOString() });
  } else {
    return res.status(400).json({ error: 'Unknown news action.' });
  }
  siteData.audit = siteData.audit.slice(-500);
  if (!await saveSiteData(res)) return;
  res.json({ ok: true });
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
  const moderatedCommentName = String(siteData.comments[index]?.name || 'Comment').slice(0, 24);
  if (action === 'delete') siteData.comments.splice(index, 1);
  else if (action === 'approve' || action === 'hide') siteData.comments[index].status = action === 'approve' ? 'approved' : 'hidden';
  else return res.status(400).json({ error: 'Unknown moderation action.' });
  siteData.audit.push({ name: moderatedCommentName, action: 'comment-' + action, at: new Date().toISOString() });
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
      (incoming.reports !== undefined && !Array.isArray(incoming.reports)) ||
      (incoming.news !== undefined && !Array.isArray(incoming.news))) {
    return res.status(400).json({ error: 'Invalid ECHO backup file.' });
  }
  if (Object.keys(incoming.visitors).length > 100_000 ||
      (Array.isArray(incoming.comments) && incoming.comments.length > 2_000) ||
      (Array.isArray(incoming.audit) && incoming.audit.length > 500) ||
      (Array.isArray(incoming.reports) && incoming.reports.length > 180) ||
      (Array.isArray(incoming.news) && incoming.news.length > 300)) {
    return res.status(413).json({ error: 'Backup exceeds the supported data limits.' });
  }
  siteData = {
    visitors: incoming.visitors,
    comments: (Array.isArray(incoming.comments) ? incoming.comments : []).slice(-2000),
    audit: (Array.isArray(incoming.audit) ? incoming.audit : []).slice(-500),
    reports: (Array.isArray(incoming.reports) ? incoming.reports : []).slice(-180),
    news: (Array.isArray(incoming.news) ? incoming.news : []).slice(-300)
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
  if (attempts.length >= 10) return res.status(429).json({ error: 'Too many login attempts. Wait 15 minutes and try again.', code: 'ADMIN_LOGIN_RATE_LIMITED' });
  attempts.push(now);
  adminLoginAttempts.set(loginKey, attempts);
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Admin login is not configured. Set ADMIN_PASSWORD in the Render environment.', code: 'ADMIN_LOGIN_NOT_CONFIGURED' });
  const supplied = Buffer.from(String(req.body?.password || ''));
  const expected = Buffer.from(ADMIN_PASSWORD);
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ error: 'Incorrect admin password.', code: 'ADMIN_INVALID_PASSWORD' });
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
    if (!Number.isFinite(delta) || Math.abs(delta) > 1_000_000_000) return res.status(400).json({ error: 'Score change must be between -1,000,000,000 and 1,000,000,000.' });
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
  res.json({ ok: true, provider: 'Google Gemini', chatReady: Boolean(GEMINI_API_KEY), chatConfigured: Boolean(GEMINI_API_KEY), chatEngine: GEMINI_API_KEY ? GEMINI_MODEL : 'built-in guide only', videoAIReady: Boolean(GEMINI_API_KEY && ffmpegPath && fs.existsSync(ffmpegPath)), videoAIConfigured: Boolean(GEMINI_API_KEY && ffmpegPath && fs.existsSync(ffmpegPath)), videoEngine: GEMINI_API_KEY ? GEMINI_MODEL : 'not configured', communityReady: true, commentsRequireApproval: true, adminLoginConfigured: Boolean(ADMIN_PASSWORD), storageMode: SUPABASE_CONFIGURED ? 'supabase-postgres' : (DATA_FILE.startsWith('/var/data/') ? 'persistent-disk-path-configured' : 'ephemeral-filesystem'), walletReady: WALLET_STORAGE_READY, rankThresholds: RANKS.map(({ id, name, min }) => ({ id, name, min })), ffmpegReady: Boolean(ffmpegPath && fs.existsSync(ffmpegPath)), maxUploadMB: 150, supportedVideoExtensions: ['mp4','m4v','mov','webm','mkv','avi','wmv','flv','mpeg','mpg','m2v','3gp','3g2','ts','mts','m2ts','vob','ogv'], maxFrames: MAX_FRAMES });
});

function probeVideoMetadata(input) {
  return new Promise(resolve => {
    const fallback = { duration: null, width: null, height: null, codec: 'unverified', reportedFps: null };
    const child = spawn(ffmpegPath, ['-hide_banner', '-i', input], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => stderr += chunk.toString());
    child.on('error', () => resolve(fallback));
    child.on('close', () => {
      const durationMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      const videoLine = stderr.split(/\r?\n/).find(line => /\bVideo:/.test(line)) || '';
      const dimensions = videoLine.match(/(\d{2,5})x(\d{2,5})/);
      const codecMatch = videoLine.match(/\bVideo:\s*([^,\s]+)/);
      const fpsMatch = videoLine.match(/,\s*(\d+(?:\.\d+)?)\s*fps\b/i);
      resolve({
        duration: durationMatch ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3]) : null,
        width: dimensions ? Number(dimensions[1]) : null,
        height: dimensions ? Number(dimensions[2]) : null,
        codec: codecMatch ? codecMatch[1] : 'unverified',
        reportedFps: fpsMatch ? Number(fpsMatch[1]) : null
      });
    });
  });
}

async function runFfmpeg(input, outDir) {
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) throw new Error('FFmpeg binary is unavailable. Reinstall dependencies with npm install inside backend.');
  const metadata = await probeVideoMetadata(input);
  const duration = metadata.duration;
  const rate = duration && duration > 0 ? Math.min(VIDEO_SAMPLE_FPS, MAX_FRAMES / duration) : 1;
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-i', input, '-vf', `fps=${rate.toFixed(6)},scale=768:768:force_original_aspect_ratio=decrease:force_divisible_by=2`, '-frames:v', String(MAX_FRAMES), '-q:v', '3', path.join(outDir, 'frame-%03d.jpg')];
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    child.stderr.on('data', chunk => error += chunk.toString());
    child.on('error', () => reject(new Error('Could not start FFmpeg. Reinstall backend dependencies with npm install.')));
    child.on('close', code => code === 0 ? resolve({ rate, ...metadata }) : reject(new Error(error || `FFmpeg exited with ${code}`)));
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

app.post('/api/predict', (req, res) => {
  if (req.is('multipart/form-data')) {
    return res.status(410).json({ error: 'Video uploads for matchup comparison are unavailable. Use Video Lab for technical recording-quality review.' });
  }
  try {
    const quiz = cleanQuiz(req.body);
    if (quiz.answers.length !== 45 || quiz.answers.some(answer => !answer.answer)) {
      return res.status(400).json({ error: 'Answer all 45 questions before requesting a profile.' });
    }
    if (quiz.matchup.side === quiz.matchup.opponent) {
      return res.status(400).json({ error: 'Choose two different sides.' });
    }
    const forecast = buildQuizOnlyForecast(quiz);
    return res.json({ forecast, source: 'quiz answers only', engine: 'local deterministic rules', requiresVideoForCombatComparison: true });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Could not process the quiz profile.' });
  }
});

async function analyzeMinecraftGameplayFrames(frames, language = 'en', media = {}) {
  const timeline = frames.map((frame, i) => 'Frame ' + (i + 1) + ' — video time ' + frame.timestamp.toFixed(2) + ' seconds').join('\n');
  const resolution = media.width && media.height ? media.width + 'x' + media.height : 'not verified';
  const focusOptions = new Set(['auto', 'survival', 'building', 'elytra', 'interface']);
  const focus = focusOptions.has(media.focus) ? media.focus : 'auto';
  const focusNames = { auto: 'Auto detect Minecraft gameplay', survival: 'Survival and exploration', building: 'Building and world design', elytra: 'Elytra travel and flight', interface: 'HUD, inventory and menus' };
  const metadata = [
    'Duration: ' + (Number.isFinite(media.duration) ? media.duration.toFixed(2) + ' seconds' : 'not verified'),
    'Source resolution (technical metadata only): ' + resolution,
    'Container/codec label: ' + String(media.codec || 'not verified'),
    'Source-reported frame rate (metadata only): ' + (Number.isFinite(media.reportedFps) ? media.reportedFps + ' fps' : 'not verified'),
    'Sampled frames: ' + frames.length,
    'Sampling rate: ' + (Number.isFinite(media.rate) ? media.rate.toFixed(3) + ' frames per second' : 'not verified'),
    'Requested review focus: ' + focusNames[focus]
  ].join('\n');
  const prompt = language === 'fa'
    ? 'تو تحلیل‌گر دقیق ویدئوهای گیم‌پلی Minecraft هستی. تمرکز این بررسی روی محتوای خود Minecraft و عناصر بصری قابل مشاهده است، نه صرفاً کیفیت ضبط. بخش‌های مبارزه را ارزیابی نکن و درباره روش‌ها، ابزارها، نتیجه‌ها یا مهارت رزمی چیزی ننویس؛ آن قسمت‌ها را از تحلیل کنار بگذار. اطلاعات فنی فایل:\n' + metadata + '\n\nفریم‌های نمونه به ترتیب زمانی:\n' + timeline + '\n\nفقط بر اساس شواهد واقعی فریم‌ها گزارش فارسی بساز و این بخش‌ها را پوشش بده: ۱) خلاصه نوع گیم‌پلی قابل تشخیص: بقا، اکتشاف، ساخت‌وساز، منو/اینونتوری، پیمایش یا پرواز؛ ۲) نسخه Minecraft فقط در صورت مشاهده نوشته واضح نسخه در عنوان بازی یا صفحه اطلاعات/debug؛ در غیر این صورت «تأیید نشد»؛ ۳) خوانایی HUD و عناصر وضعیتی که واقعاً دیده می‌شوند، مانند قلب سلامت، زره، گرسنگی، نوار تجربه و اکسیژن زیر آب؛ فقط خوانایی و قابل‌مشاهده‌بودن را توصیف کن؛ ۴) وضعیت منو و اینونتوری و خوانایی رابط، بدون تحلیل یا توصیف کاربرد آیتم‌ها؛ ۵) حرکت و پیمایش غیررزمی در محیط، پیوستگی مسیر و پرواز الایترا فقط اگر واقعاً در فریم‌ها دیده می‌شود؛ ۶) محیط، بیوم، بلوک‌ها، ساخت‌وساز و تغییر صحنه‌ها با زمان تقریبی فریم؛ ۷) مشخصات فنی فایل مانند رزولوشن و FPS اعلام‌شده را جدا از ارزیابی گیم‌پلی ذکر کن؛ ۸) شواهد، محدودیت‌ها و میزان اطمینان. نمودار شش‌محوره باید فقط این موارد را از ۱ تا ۵ بسنجد: خوانایی HUD، دیده‌شدن نوار وضعیت، خوانایی رابط/اینونتوری، پیوستگی پیمایش، خوانایی مسیر‌یابی محیط، و قابل‌مشاهده‌بودن پرواز الایترا. ۵ یعنی شواهد واضح‌تر؛ اگر موردی در ویدئو وجود ندارد یا قابل مشاهده نیست مقدار خنثی ۳ بده و آن را در گزارش توضیح بده. وضوح تصویر، تاری، نور و کدک امتیاز مهارت یا گیم‌پلی نیستند و نباید محورهای اصلی نمودار باشند. هیچ امتیاز کلی برای مهارت بازیکن نساز. از نسخه 1.21.11 فقط وقتی نام دقیق آن در تصویر خواناست استفاده کن و از ظاهر آیتم یا محیط نسخه را حدس نزن. FPS واقعی، تأخیر شبکه یا رویدادهای بین فریم‌های نمونه را حدس نزن. هر نتیجه را به شماره فریم وصل کن و اگر شواهد کافی نیست بنویس «قابل تشخیص نیست». در انتهای گزارش دقیقاً یک خط با این قالب اضافه کن: ECHO_MINECRAFT_RADAR: hud=4, status=4, interface=3, traversal=4, navigation=4, elytra=3. مقادیر باید با متن گزارش هماهنگ باشند. سپس یک خط JSON معتبر با این قالب اضافه کن: ECHO_MINECRAFT_META: {"detectedVersion":"1.21.11 or not verified","versionSource":"visible title screen, debug label, or not visible","activity":"short observed activity label"}. مقدار detectedVersion فقط نسخه‌ای باشد که دقیقاً در تصویر خوانده شده؛ در غیر این صورت not verified. در پایان یک خط JSON دیگر اضافه کن: ECHO_VIDEO_EVIDENCE: {"confidence":72,"evidence":[{"frame":1,"observation":"توضیح مستقیم چیزی که در فریم ۱ واقعاً دیده می‌شود"}],"limitations":["اتفاقات بین فریم‌ها قابل تأیید نیست"]}. confidence عدد صحیح ۰ تا ۱۰۰، evidence حداکثر ۵ مورد با شماره فریم واقعی، observation فقط مشاهده مستقیم غیررزمی و limitations محدودیت‌های واقعی باشند. هیچ چیزی جعل نکن.'
    : 'You are a precise Minecraft gameplay video reviewer. The task is Minecraft-first: inspect visible game content and interface, not just recording quality. Do not evaluate combat portions or describe methods, tools, outcomes or combat skill; exclude those portions. Extracted file metadata:\n' + metadata + '\n\nChronological sampled frames:\n' + timeline + '\n\nWrite an evidence-led report with these sections: 1) Identify visible non-combat gameplay category: survival, exploration, building, menu/inventory, traversal or flight; 2) Minecraft version only when the exact version label is clearly readable on a title screen or debug/information display, otherwise say not verified; 3) HUD and readable status indicators actually visible, such as health hearts, armor, hunger, experience and underwater air; describe visibility only; 4) menu/inventory state and interface readability without describing item usage; 5) non-combat movement and world traversal, route continuity, and Elytra flight only when genuinely visible; 6) world context, biome, blocks, builds and scene changes with approximate frame timestamps; 7) file metadata such as resolution and source-reported FPS in a separate technical note, not as gameplay performance; 8) evidence, limitations and confidence. The six-axis radar must rate only: HUD readability, status visibility, inventory/interface readability, traversal continuity, world navigation, and visible Elytra travel. Use integer values 1–5, where 5 means clearer evidence. Use neutral 3 when a category is absent or not observable, and explain that limitation. Image sharpness, blur, lighting and codec are not gameplay-skill metrics and must not be the main radar. Do not create an overall player skill score. Do not infer Minecraft 1.21.11 from item or environment appearance; only report the exact version when its label is legible in-frame. Never infer actual FPS, network latency or events between sampled frames. Tie each finding to a frame number and write not identifiable when evidence is insufficient. At the end append exactly one machine-readable line: ECHO_MINECRAFT_RADAR: hud=4, status=4, interface=3, traversal=4, navigation=4, elytra=3. Keep values consistent with the report. Then append one valid JSON line: ECHO_MINECRAFT_META: {"detectedVersion":"1.21.11 or not verified","versionSource":"visible title screen, debug label, or not visible","activity":"short observed activity label"}. detectedVersion must be the exact version visibly read, otherwise not verified. Finally append one JSON line: ECHO_VIDEO_EVIDENCE: {"confidence":72,"evidence":[{"frame":1,"observation":"A direct description of what is genuinely visible in sampled frame 1"}],"limitations":["Events between sampled frames cannot be confirmed"]}. confidence must be an integer 0–100; evidence must contain at most 5 items referring to actual sampled frame numbers; observations must be direct non-combat observations; limitations must be genuine. Never invent content.';
  const content = [{ type: 'input_text', text: prompt }];
  for (const frame of frames) content.push({ type: 'input_image', image_url: 'data:image/jpeg;base64,' + frame.base64, detail: 'high' });
  const instructions = language === 'fa'
    ? 'گزارش را فقط فارسی، دقیق و مبتنی بر شواهد Minecraft بنویس. صحنه‌های مبارزه را نادیده بگیر و هیچ تحلیل مهارت رزمی ارائه نکن. مشخصات فایل را از شاخص‌های گیم‌پلی جدا نگه دار؛ اطلاعات ناموجود را جعل نکن.'
    : 'Write a precise, evidence-based Minecraft report in English. Ignore combat scenes and do not assess combat skill. Keep file metadata separate from gameplay indicators; never invent missing information.';
  return callGemini([{ role: 'user', content }], ANALYSIS_TIMEOUT_MS, instructions, 2600);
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
    const focusOptions = new Set(['auto', 'survival', 'building', 'elytra', 'interface']);
    const focus = focusOptions.has(req.body?.focus) ? req.body.focus : 'auto';
    const rawAnalysis = await analyzeMinecraftGameplayFrames(frames, language, { ...media, rate: media.rate, focus });
    const radarMatch = rawAnalysis.match(/ECHO_MINECRAFT_RADAR:\s*hud=([1-5]),\s*status=([1-5]),\s*interface=([1-5]),\s*traversal=([1-5]),\s*navigation=([1-5]),\s*elytra=([1-5])/i);
    const gameplayRadar = radarMatch ? {
      hudReadability: Number(radarMatch[1]),
      statusVisibility: Number(radarMatch[2]),
      interfaceReadability: Number(radarMatch[3]),
      movementContinuity: Number(radarMatch[4]),
      worldNavigation: Number(radarMatch[5]),
      elytraTravel: Number(radarMatch[6])
    } : null;
    const metaLine = rawAnalysis.match(/^ECHO_MINECRAFT_META:\s*(\{.*\})\s*$/im);
    let minecraftMeta = null;
    if (metaLine) {
      try {
        const parsed = JSON.parse(metaLine[1]);
        const detectedVersion = String(parsed.detectedVersion || 'not verified').trim().slice(0, 24);
        minecraftMeta = {
          detectedVersion: /^\d+\.\d+(\.\d+)?$/.test(detectedVersion) ? detectedVersion : 'not verified',
          versionSource: String(parsed.versionSource || 'not visible').trim().slice(0, 100),
          activity: String(parsed.activity || 'not identifiable').trim().slice(0, 100)
        };
      } catch {}
    }
    const evidenceLine = rawAnalysis.match(/^ECHO_VIDEO_EVIDENCE:\s*(\{.*\})\s*$/im);
    let evidenceReport = null;
    if (evidenceLine) {
      try {
        const parsed = JSON.parse(evidenceLine[1]);
        const confidence = Number(parsed.confidence);
        if (Number.isInteger(confidence) && confidence >= 0 && confidence <= 100 && Array.isArray(parsed.evidence) && Array.isArray(parsed.limitations)) {
          const evidence = parsed.evidence.slice(0, 5).flatMap(item => {
            const frameNumber = Number(item.frame);
            const frame = Number.isInteger(frameNumber) && frameNumber >= 1 && frameNumber <= frames.length ? frames[frameNumber - 1] : null;
            const observation = String(item.observation || '').trim().slice(0, 240);
            return frame && observation ? [{ frame: frameNumber, timestamp: Number(frame.timestamp.toFixed(2)), observation }] : [];
          });
          evidenceReport = { confidence, evidence, limitations: parsed.limitations.slice(0, 5).map(item => String(item).trim().slice(0, 220)).filter(Boolean) };
        }
      } catch {}
    }
    const analysis = rawAnalysis
      .replace(/^ECHO_MINECRAFT_RADAR:.*$/gim, '')
      .replace(/^ECHO_MINECRAFT_META:.*$/gim, '')
      .replace(/^ECHO_VIDEO_EVIDENCE:.*$/gim, '')
      .trim();
    res.json({
      ok: true, analysis, gameplayRadar, minecraftMeta, evidenceReport, focus,
      reviewType: 'minecraft_gameplay',
      framesAnalysed: frames.length,
      durationSeconds: media.duration,
      samplingFps: media.rate,
      videoInfo: {
        width: media.width, height: media.height,
        resolution: media.width && media.height ? media.width + 'x' + media.height : null,
        codec: media.codec, reportedFps: media.reportedFps
      },
      model: GEMINI_MODEL,
      provider: 'Google Gemini',
      versionEvidence: 'A version is reported only when its exact label is clearly visible in a sampled frame.'
    });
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
