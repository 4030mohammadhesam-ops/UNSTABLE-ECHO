const express = require('express');
const multer = require('multer');
const ffmpegPath = require('ffmpeg-static');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_FRAMES = 8;
const ANALYSIS_TIMEOUT_MS = 8 * 60 * 1000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.7-flash';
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
    const allowed = mime.startsWith('video/') || supportedExtensions.has(ext);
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
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.resolve(__dirname)));
app.get('/api/health', async (_req, res) => {
  res.json({ ok: true, chatReady: true, chatEngine: GEMINI_API_KEY ? 'Gemini AI with local knowledge fallback' : 'local knowledge fallback', videoAIReady: Boolean(GEMINI_API_KEY), videoEngine: GEMINI_API_KEY ? GEMINI_MODEL : 'not configured', ffmpegReady: Boolean(ffmpegPath && fs.existsSync(ffmpegPath)), maxUploadMB: 150, supportedVideoExtensions: ['mp4','m4v','mov','webm','mkv','avi','wmv','flv','mpeg','mpg','m2v','3gp','3g2','ts','mts','m2ts','vob','ogv'], maxFrames: MAX_FRAMES });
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
  // Spread up to eight frames across the full clip instead of inspecting only its opening seconds.
  const rate = duration && duration > 0 ? Math.min(1, MAX_FRAMES / duration) : 0.25;
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-i', input, '-vf', `fps=${rate.toFixed(6)},scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2`, '-frames:v', String(MAX_FRAMES), '-q:v', '7', path.join(outDir, 'frame-%02d.jpg')];
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    child.stderr.on('data', chunk => error += chunk.toString());
    child.on('error', () => reject(new Error('Could not start FFmpeg. Reinstall backend dependencies with npm install.')));
    child.on('close', code => code === 0 ? resolve() : reject(new Error(error || `FFmpeg exited with ${code}`)));
  });
}

async function callGemini(parts, timeoutMs = ANALYSIS_TIMEOUT_MS) {
  if (!GEMINI_API_KEY) throw new Error('Video AI is not configured. Add GEMINI_API_KEY to the Render environment variables.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
      signal: controller.signal,
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.25, maxOutputTokens: 1800 } })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error?.message || `Gemini returned HTTP ${response.status}.`);
    const answer = (payload.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
    if (!answer) throw new Error('Gemini returned an empty response.');
    return answer;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('AI analysis timed out. Try a shorter clip.');
    throw error;
  } finally { clearTimeout(timer); }
}
async function analyzeVideoFrames(images, language = 'en') {
  const prompt = language === 'fa'
    ? 'ویدئوی گیم‌پلی Minecraft را فقط بر اساس فریم‌های نمونه‌برداری‌شده بررسی کن. گزارش فارسی با تیترهای کوتاه بده: اتفاقات قابل مشاهده، روند کلی، تعامل بازیکنان، لحظه‌های مهم و محدودیت‌ها. درباره رویدادهای خارج از فریم‌ها حدس نزن و در صورت ناکافی بودن شواهد صریح بگو.'
    : 'Review this Minecraft gameplay using only the sampled frames. Write a concise structured report: visible events, broad sequence, player interactions, notable moments, and limitations. Do not guess about events outside the frames; state when evidence is insufficient.';
  const parts = [{ text: prompt }];
  for (const data of images) parts.push({ inline_data: { mime_type: 'image/jpeg', data } });
  return callGemini(parts);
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

function buildPrompt(quiz, hasVideo) {
  const m = quiz.matchup;
  return `You are a cautious Minecraft PvP and team-matchup analyst for a fan-made Unstable // ECHO website.

MATCHUP (user-provided provisional structure):
- Side being evaluated: ${m.side} (${m.sideCount} player${m.sideCount === 1 ? '' : 's'})
- Opponent: ${m.opponent} (${m.opponentCount} player${m.opponentCount === 1 ? '' : 's'})
- Overall stated model size: 64 slots = three groups of 20 (End, Overworld, Nether) plus four independent players (Wemmbu, FlameFrags, MineTech, Spoke).
- The user has NOT supplied the identities, equipment, stats, or skill levels of the other group members. Do not invent them. Do not assume the three groups have known canon names or known strength rankings.

PLAYER QUIZ EVIDENCE:
${JSON.stringify({ player: quiz.name, answers: quiz.answers }, null, 2)}

${hasVideo ? 'VIDEO EVIDENCE: You are given at most eight still frames sampled across the full clip. They are sparse samples, not continuous footage. Describe only what is visibly supported. Do not infer exact hit rates, reaction times, hidden inventory, audio, chat, or unseen events.' : 'NO VIDEO WAS PROVIDED. Use only the player’s quiz answers. Quiz answers describe one player’s preferred style, NOT the ability of an entire 20-player group.'}

TASK:
Estimate only a cautious, evidence-based chance range for the selected side to win this matchup. Do not output an exact percentage. Use ONLY one of these win_range values: "35-40", "40-45", "45-55", "55-60", "60-65", "over-65", or "insufficient_data".
- Default to "45-55" when both sides are equal-sized and there is no reliable comparative evidence.
- Do not award a group a strong advantage from one person's quiz answers.
- A solo player against a 20-player group must reflect the major numerical disadvantage unless the prompt contains extraordinary, directly visible evidence; never assume a solo player can beat 20 players.
- Use "over-65" only if the visible evidence strongly and repeatedly supports it. Otherwise stay within narrower ranges.
- Confidence must be "low", "medium", or "high". With quiz-only evidence or a single POV video, confidence should normally be low.
- If the video does not show enough of the fight, return "insufficient_data" rather than guessing.
- Give 2 to 4 short evidence points, clearly separating visible facts from quiz-based tendencies. Mention that the other group members are unknown.

Return ONLY valid JSON with this exact shape:
{"win_range":"45-55","confidence":"low","side":"End","opponent":"Overworld","summary":"Short explanation.","evidence":["Evidence point 1","Evidence point 2"],"limitations":"What cannot be established from the available evidence."}`;
}

async function askOllama(quiz, images = []) {
  const prompt = buildPrompt(quiz, images.length > 0);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS);
  try {
    const response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ model: MODEL, stream: false, format: 'json', keep_alive: '10m', messages: [{ role: 'user', content: prompt, ...(images.length ? { images } : {}) }] })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Ollama returned HTTP ${response.status}. Check that the model is installed.`);
    const content = payload.message?.content;
    if (!content) throw new Error('The local AI model returned an empty response. Check the Ollama terminal and available memory.');
    let forecast;
    try { forecast = JSON.parse(content); }
    catch { throw new Error('The local model did not return valid JSON. Try again after restarting Ollama.'); }
    const allowed = new Set(['35-40', '40-45', '45-55', '55-60', '60-65', 'over-65', 'insufficient_data']);
    if (!allowed.has(forecast.win_range)) forecast.win_range = 'insufficient_data';
    if (!['low', 'medium', 'high'].includes(forecast.confidence)) forecast.confidence = 'low';
    forecast.side = quiz.matchup.side;
    forecast.opponent = quiz.matchup.opponent;
    forecast.evidence = Array.isArray(forecast.evidence) ? forecast.evidence.slice(0, 4).map(x => String(x).slice(0, 350)) : [];
    forecast.summary = String(forecast.summary || 'Not enough comparative evidence.').slice(0, 700);
    forecast.limitations = String(forecast.limitations || 'The full rosters and unseen gameplay are unknown.').slice(0, 700);
    return forecast;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Local AI analysis timed out after eight minutes. Try a shorter video or check Ollama performance.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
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

app.post('/api/predict', async (req, res) => {
  try {
    const quiz = cleanQuiz(req.body);
    if (quiz.answers.length !== 45 || quiz.answers.some(a => !a.answer)) return res.status(400).json({ error: 'Answer all 45 questions before requesting a forecast.' });
    if (quiz.matchup.side === quiz.matchup.opponent) return res.status(400).json({ error: 'Choose two different sides.' });
    const forecast = buildQuizOnlyForecast(quiz);
    res.json({ forecast, source: 'quiz answers only', engine: 'local deterministic rules' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Forecast failed.' });
  }
});

app.post('/api/analyze', upload.single('video'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a valid video file first.' });
  const workDir = path.join(os.tmpdir(), `unstable-echo-${crypto.randomUUID()}`);
  try {
    if (!GEMINI_API_KEY) throw new Error('AI video analysis is not configured on Render yet.');
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) throw new Error('FFmpeg is unavailable on this server.');
    fs.mkdirSync(workDir, { recursive: true });
    await runFfmpeg(req.file.path, workDir);
    const files = fs.readdirSync(workDir).filter(f => f.endsWith('.jpg')).sort();
    if (!files.length) throw new Error('No frames could be extracted. The video codec may not be supported.');
    const images = files.slice(0, MAX_FRAMES).map(file => fs.readFileSync(path.join(workDir, file)).toString('base64'));
    const language = req.body?.language === 'fa' ? 'fa' : 'en';
    const analysis = await analyzeVideoFrames(images, language);
    res.json({ ok: true, analysis, framesAnalysed: images.length, model: GEMINI_MODEL });
  } catch (err) {
    console.error('Video analysis failed:', err);
    res.status(503).json({ error: err.message || 'Video analysis failed.' });
  } finally {
    if (req.file?.path) fs.rmSync(req.file.path, { force: true });
    fs.rmSync(workDir, { recursive: true, force: true });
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
    { keys: ['رایگان','هزینه','پول','free','cost','price'], fa: 'نسخه فعلی ECHO Local رایگان است و برای پاسخ‌های دانش‌محور از API پولی خارجی استفاده نمی‌کند. پاسخ‌ها بر اساس راهنمای داخلی پروژه هستند و مثل یک مدل زبانی عمومی، دانش نامحدود ندارند.', en: 'The current ECHO Local version is free and does not use a paid external AI API. Its answers come from the project’s built-in knowledge and are not as open-ended as a general language model.' }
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
    const language = req.body?.language === 'en' ? 'en' : 'fa';
    let reply = '';
    let mode = 'local-knowledge';
    if (GEMINI_API_KEY) {
      try {
        reply = await callGemini([{ text: `You are ECHO, the helpful assistant for the fan-made UNSTABLE // ECHO website by HM_KING. Reply in ${language === 'fa' ? 'Persian' : 'English'}. Distinguish project facts from uncertainty and never invent character facts. Keep responses concise and age-appropriate. User message: ${message}` }], 45000);
        mode = 'gemini';
      } catch (error) { console.error('Gemini chat fallback:', error.message); }
    }
    if (!reply) reply = echoLocalAnswer(message, language);
    return res.json({ reply, mode, free: false });
  } catch (error) {
    console.error('ECHO local chat error:', error);
    return res.status(500).json({ error: 'ECHO could not process this message.' });
  }
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Video is too large. Maximum size is 150 MB.' });
  res.status(err.message?.includes('Unsupported file type') ? 415 : 400).json({ error: err.message || 'Upload error.' });
});

app.listen(PORT, HOST, () => {
  console.log(`UNSTABLE // ECHO running at http://${HOST}:${PORT}`);
  console.log(`Gemini AI: ${GEMINI_API_KEY ? GEMINI_MODEL : 'not configured'}`);
});
