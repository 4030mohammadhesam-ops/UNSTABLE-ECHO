'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const frontendPath = path.join(__dirname, '..', 'index.html');
const frontendSource = require('node:fs').readFileSync(frontendPath, 'utf8');
assert.ok(
  frontendSource.includes('localStorage.setItem(bestKey,String(best));if(window.echoSyncScore)window.echoSyncScore(best);'),
  'HMKING45 reward must sync the 3,000,000-point best score to the server'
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
    DATA_FILE: path.join(tempDir, 'site-data.json')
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
    const registered = await call('/api/visitor/register', {
      method: 'POST',
      body: JSON.stringify({ visitorId, name: 'ECHO Test', bestScore: 450000 })
    });
    assert.equal(registered.response.status, 200);
    const profile = await call('/api/community/profile/' + visitorId);
    assert.equal(profile.data.rank.name, 'Premium');
    assert.equal(profile.data.rank.premium, true);
    assert.equal('ip' in profile.data, false);

    const rankCases = [
      { id: 'rank_test_000000000001', score: 16999, expected: 'Unranked' },
      { id: 'rank_test_000000000002', score: 17000, expected: 'Iron' },
      { id: 'rank_test_000000000003', score: 399999, expected: 'Champion' },
      { id: 'rank_test_000000000004', score: 400000, expected: 'Premium' },
      { id: 'rank_test_000000000005', score: 3000000, expected: 'Premium' }
    ];
    for (const item of rankCases) {
      const result = await call('/api/visitor/register', {
        method: 'POST',
        body: JSON.stringify({ visitorId: item.id, name: item.expected + ' Test', bestScore: item.score })
      });
      assert.equal(result.response.status, 200);
      const publicProfile = await call('/api/community/profile/' + item.id);
      assert.equal(publicProfile.data.rank.name, item.expected);
    }

    await call('/api/visitor/presence', { method: 'POST', body: JSON.stringify({ visitorId }) });
    await delay(1100);
    const heartbeat = await call('/api/visitor/presence', { method: 'POST', body: JSON.stringify({ visitorId }) });
    assert.equal(heartbeat.response.status, 200);
    assert.ok(heartbeat.data.playtimeSeconds >= 1);

    const sent = await call('/api/community/comments', {
      method: 'POST',
      body: JSON.stringify({ visitorId, text: 'A helpful community note.' })
    });
    assert.equal(sent.response.status, 201);
    const publicBeforeReview = await call('/api/community/comments');
    assert.equal(publicBeforeReview.data.comments.length, 0);
    const limited = await call('/api/community/comments', {
      method: 'POST',
      body: JSON.stringify({ visitorId, text: 'A second note too soon.' })
    });
    assert.equal(limited.response.status, 429);

    const login = await call('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: adminPassword })
    });
    assert.equal(login.response.status, 200);
    const auth = { Authorization: 'Bearer ' + login.data.token };
    const moderation = await call('/api/admin/comments', { headers: auth });
    assert.equal(moderation.data.pending, 1);
    const commentId = moderation.data.comments[0].id;
    const approved = await call('/api/admin/comments/' + commentId + '/moderate', {
      method: 'POST', headers: auth, body: JSON.stringify({ action: 'approve' })
    });
    assert.equal(approved.response.status, 200);
    const publicAfterReview = await call('/api/community/comments');
    assert.equal(publicAfterReview.data.comments.length, 1);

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
    assert.equal(restored.data.visitors, rankCases.length + 1);

    for (const id of [visitorId, ...rankCases.map(item => item.id)]) {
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
