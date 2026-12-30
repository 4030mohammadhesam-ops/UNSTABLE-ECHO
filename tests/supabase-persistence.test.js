'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  let stored = null;
  const secret = 'local-supabase-test-secret';
  const db = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    if (req.headers.apikey !== secret || req.headers.authorization) {
      res.writeHead(401).end('unauthorized');
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET' && req.url.startsWith('/rest/v1/echo_state')) {
      res.end(JSON.stringify(stored ? [stored] : []));
      return;
    }
    if (req.method === 'POST' && req.url.startsWith('/rest/v1/echo_state')) {
      const row = JSON.parse(raw);
      assert.equal(row.id, 'main');
      stored = row;
      res.writeHead(201).end();
      return;
    }
    res.writeHead(404).end('not found');
  });
  await new Promise(resolve => db.listen(0, '127.0.0.1', resolve));
  const dbPort = db.address().port;
  const supabaseUrl = 'http://127.0.0.1:' + dbPort;
  const startEcho = async () => {
    const port = 20000 + Math.floor(Math.random() * 20000);
    const env = {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      ADMIN_PASSWORD: 'echo-supabase-test-admin',
      GEMINI_API_KEY: '',
      SUPABASE_URL: supabaseUrl,
      SUPABASE_SERVICE_ROLE_KEY: secret
    };
    delete env.DATA_FILE;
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
      return { response, data: await response.json().catch(() => ({})) };
    };
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const { response } = await call('/api/health');
        if (response.ok) { ready = true; break; }
      } catch {}
      if (child.exitCode !== null) break;
      await delay(100);
    }
    assert.equal(ready, true, 'ECHO should start with the configured Supabase store. Logs: ' + logs);
    return { child, call, logs: () => logs };
  };

  let first;
  let second;
  try {
    first = await startEcho();
    const health = await first.call('/api/health');
    assert.equal(health.data.storageMode, 'supabase-postgres');
    assert.equal(health.data.walletReady, true);
    const registered = await first.call('/api/visitor/register', {
      method: 'POST',
      body: JSON.stringify({ visitorId: 'supabase_test_user_0001', name: 'Persistent ECHO User', bestScore: 456789 })
    });
    assert.equal(registered.response.status, 200);
    assert.ok(registered.data.accessToken);
    assert.equal(stored.payload.visitors.supabase_test_user_0001.score, 0, 'registration must not trust a client-reported score');
    const visitorAuth = { Authorization: 'Bearer ' + registered.data.accessToken };
    const scoreSaved = await first.call('/api/visitor/score', {
      method: 'POST', headers: visitorAuth,
      body: JSON.stringify({ visitorId: 'supabase_test_user_0001', bestScore: 456789 })
    });
    assert.equal(scoreSaved.response.status, 200);
    assert.equal(stored.payload.visitors.supabase_test_user_0001.score, 456789);
    first.child.kill('SIGTERM');
    await delay(250);
    first = null;

    second = await startEcho();
    const leaderboard = await second.call('/api/community/leaderboard');
    assert.equal(leaderboard.response.status, 200);
    assert.equal(leaderboard.data.players[0].name, 'Persistent ECHO User');
    assert.equal(leaderboard.data.players[0].score, 456789);
    console.log('ECHO Supabase persistence tests passed.');
  } catch (error) {
    if (first) console.error(first.logs());
    if (second) console.error(second.logs());
    throw error;
  } finally {
    if (first) first.child.kill('SIGTERM');
    if (second) second.child.kill('SIGTERM');
    await new Promise(resolve => db.close(resolve));
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
