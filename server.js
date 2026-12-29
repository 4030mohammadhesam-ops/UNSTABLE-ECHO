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
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const MODEL = process.env.OLLAMA_MODEL || 'qwen2.5vl:3b';
const MAX_BYTES = 150 * 1024 * 1024;
const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const allowed = file.mimetype.startsWith('video/') || ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'].includes(ext);
    cb(allowed ? null : new Error('Unsupported file type. Choose an MP4, MOV, WebM, MKV or AVI video.'), allowed);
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
  let ollama = false;
  let modelInstalled = false;
  let ollamaError = '';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
    ollama = true;
    const data = await response.json();
    modelInstalled = Array.isArray(data.models) && data.models.some(item => item.name === MODEL || item.name?.startsWith(`${MODEL}:`));
  } catch (error) {
    ollamaError = error.name === 'AbortError' ? 'Ollama health check timed out.' : error.message;
  }
  res.json({ ok: true, chatReady: Boolean(CHAT_API_URL && CHAT_API_KEY && CHAT_MODEL), chatEngine: 'hosted chat API', model: MODEL, engine: 'local Ollama', ollama, modelInstalled, ffmpegReady: Boolean(ffmpegPath && fs.existsSync(ffmpegPath)), maxUploadMB: 150, maxFrames: MAX_FRAMES, ollamaError });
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

function cleanQuiz(raw) {
  const q = raw && typeof raw === 'object' ? raw : {};
  const answers = Array.isArray(q.answers) ? q.answers.slice(0, 45).map((a, i) => ({
    question: String(a?.question || `Question ${i + 1}`).slice(0, 500),
    answer: String(a?.answer || '').slice(0, 500),
    trait: Number.isInteger(Number(a?.trait)) && Number(a?.trait) >= 0 && Number(a?.trait) <= 5 ? Number(a.trait) : -1,
    battleTag: ['tactics','combat','adaptation','coordination','preparation'].includes(a?.battleTag) ? a.battleTag : null
  })) : [];
  const m = q.matchup && typeof q.matchup === 'object' ? q.matchup : {};
  const validSides = new Set(['End', 'Overworld', 'Nether', 'Wemmbu', 'FlameFrags', 'MineTech']);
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
- Overall stated model size: 63 slots = three groups of 20 (End, Overworld, Nether) plus three independent players (Wemmbu, FlameFrags, MineTech).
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
  const traitLabels = ['strategy and analysis', 'action and combat initiative', 'creativity and improvisation', 'leadership and coordination', 'loyalty and support', 'exploration and discovery'];
  const counts = [0, 0, 0, 0, 0, 0];
  for (const item of quiz.answers) if (item.trait >= 0 && item.trait < counts.length) counts[item.trait]++;
  const ranked = counts.map((n, i) => ({ n, label: traitLabels[i] })).sort((a, b) => b.n - a.n);
  const top = ranked.slice(0, 2);
  let win_range = '45-55';
  let summary = `The selected matchup is ${side} (${sideCount}) versus ${opponent} (${opponentCount}). The quiz indicates this player's strongest tendencies are ${top.map(x => x.label).join(' and ')}, but it does not measure either full roster.`;
  let evidence = [
    `Top quiz tendency: ${top[0].label} (${top[0].n} answer signals).`,
    `Second tendency: ${top[1].label} (${top[1].n} answer signals).`,
    'No verified roster statistics, equipment data or comparative match footage were supplied.'
  ];
  if (sideCount === opponentCount) {
    win_range = '45-55';
    summary += ' Both sides have equal listed size, so the estimate stays neutral while their rosters remain unknown.';
  } else if (sideCount < opponentCount) {
    win_range = '35-40';
    summary += ' The selected side has a major numerical disadvantage; the quiz cannot establish that one player can overcome it.';
    evidence.unshift(`Numerical difference: ${side} has ${sideCount} listed player(s), compared with ${opponent} at ${opponentCount}.`);
  } else {
    win_range = '60-65';
    summary += ' The selected side has the numerical advantage, but unknown roster quality prevents a confident conclusion.';
    evidence.unshift(`Numerical difference: ${side} has ${sideCount} listed player(s), compared with ${opponent} at ${opponentCount}.`);
  }
  return {
    win_range,
    confidence: 'low',
    side,
    opponent,
    summary,
    evidence: evidence.slice(0, 4),
    limitations: 'This is a cautious, rule-based estimate, not a measured prediction. The quiz describes one player only; it cannot establish the skills of all 20 faction members, the opponent roster, gear, alliances or current server conditions.'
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
    const quiz = cleanQuiz(JSON.parse(req.body.quiz || '{}'));
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) throw new Error('FFmpeg is missing. In the backend folder, run npm install again.');
    if (quiz.answers.length !== 45 || quiz.answers.some(a => !a.answer)) throw new Error('Answer all 45 questions before requesting a combined forecast.');
    if (quiz.matchup.side === quiz.matchup.opponent) throw new Error('Choose two different sides.');
    fs.mkdirSync(workDir, { recursive: true });
    await runFfmpeg(req.file.path, workDir);
    const files = fs.readdirSync(workDir).filter(f => f.endsWith('.jpg')).sort();
    if (!files.length) throw new Error('No frames could be extracted from this video.');
    const images = files.slice(0, MAX_FRAMES).map(f => fs.readFileSync(path.join(workDir, f)).toString('base64'));
    const forecast = await askOllama(quiz, images);
    res.json({ forecast, framesAnalysed: images.length, model: MODEL, privacy: 'Processed locally; no cloud AI service used.' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Local analysis failed.' });
  } finally {
    if (req.file?.path) fs.rmSync(req.file.path, { force: true });
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});


const CHAT_API_URL = process.env.CHAT_API_URL || '';
const CHAT_API_KEY = process.env.CHAT_API_KEY || '';
const CHAT_MODEL = process.env.CHAT_MODEL || '';
const chatRate = new Map();
const CHAT_SYSTEM = `You are ECHO AI, the helpful guide inside UNSTABLE // ECHO, a fan-made Unstable SMP-inspired website created by HM_KING.
Answer in the language the visitor uses (Persian or English). Be concise, friendly, accurate, and clear.
Your knowledge scope: this website has a 45-question gameplay-style quiz, character profiles, three fan-made factions named End, Overworld, and Nether, a War Room, optional gameplay video analysis, and Echo Run.
The faction structure of 20 members each and the independent-player representation are fan-made project assumptions, not official canon. Never present fan-made details as official facts.
If asked about a character or event not covered by the provided context, say you are not certain instead of inventing details.
Help visitors navigate the website and understand quiz results. Do not claim to see a user's quiz answers unless they share them in the conversation.
Do not request passwords, API keys, personal contact details, or sensitive personal information. Do not claim to perform actions you cannot perform.`;

app.post('/api/chat', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (chatRate.get(ip) || []).filter(t => now - t < 60_000);
    if (recent.length >= 12) return res.status(429).json({ error: 'Too many messages. Please wait a minute and try again.' });
    recent.push(now);
    chatRate.set(ip, recent);
    if (chatRate.size > 2000) {
      for (const [key, values] of chatRate) if (!values.some(t => now - t < 60_000)) chatRate.delete(key);
    }

    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 700) : '';
    const language = req.body?.language === 'en' ? 'English' : 'Persian';
    if (!message) return res.status(400).json({ error: 'Write a message first.' });
    if (!CHAT_API_URL || !CHAT_API_KEY || !CHAT_MODEL) {
      return res.status(503).json({ error: 'ECHO AI model service is not configured on the server yet.' });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const upstream = await fetch(CHAT_API_URL, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${CHAT_API_KEY}`, 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: CHAT_MODEL,
          temperature: 0.45,
          max_tokens: 500,
          messages: [
            { role: 'system', content: CHAT_SYSTEM + `\\nRespond in ${language} unless the visitor clearly writes in another language.` },
            { role: 'user', content: message }
          ]
        })
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        console.error('ECHO AI provider error:', upstream.status);
        return res.status(502).json({ error: 'The AI provider could not complete this request. Please try again later.' });
      }
      const reply = data.choices?.[0]?.message?.content;
      if (typeof reply !== 'string' || !reply.trim()) return res.status(502).json({ error: 'The AI provider returned an empty response.' });
      res.json({ reply: reply.trim().slice(0, 5000), model: CHAT_MODEL });
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    const timedOut = error.name === 'AbortError';
    res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'The AI request timed out. Try again.' : 'The AI service is temporarily unavailable.' });
  }
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Video is too large. Maximum size is 150 MB.' });
  res.status(err.message?.includes('Unsupported file type') ? 415 : 400).json({ error: err.message || 'Upload error.' });
});

app.listen(PORT, HOST, () => {
  console.log(`UNSTABLE // ECHO running at http://${HOST}:${PORT}`);
  console.log(`Local AI model: ${MODEL} (Ollama at ${OLLAMA_URL})`);
});
