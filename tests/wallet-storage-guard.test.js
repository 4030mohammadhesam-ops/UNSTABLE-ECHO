'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'echo-wallet-guard-'));
  const port = 19380 + Math.floor(Math.random() * 500);
  const adminPassword = 'echo-wallet-guard-test-password';
  const env = {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    ADMIN_PASSWORD: adminPassword,
    GEMINI_API_KEY: '',
    DATA_FILE: path.join(tempDir, 'site-data.json')
  };
  delete env.ECHO_TEST_ALLOW_EPHEMERAL_WALLET;
  delete env.ECHO_PERSISTENT_STORAGE_CONFIRMED;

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
    assert.equal(ready, true, 'server should start without persistent storage');
    const health = await call('/api/health');
    assert.equal(health.data.walletReady, false);
    assert.equal(health.data.storageMode, 'ephemeral-filesystem');

    const visitorId = 'wallet_guard_user_000001';
    const registered = await call('/api/visitor/register', {
      method: 'POST',
      body: JSON.stringify({ visitorId, name: 'Wallet Guard Test', bestScore: 0 })
    });
    assert.equal(registered.response.status, 200);
    const visitorAuth = { Authorization: 'Bearer ' + registered.data.accessToken };

    const catalog = await call('/api/shop/catalog');
    assert.equal(catalog.data.walletReady, false);

    const wallet = await call('/api/visitor/wallet/' + visitorId, { headers: visitorAuth });
    assert.equal(wallet.response.status, 200);
    assert.equal(wallet.data.walletReady, false);
    assert.equal(wallet.data.walletPoints, 0);

    const login = await call('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: adminPassword })
    });
    assert.equal(login.response.status, 200);
    const adminAuth = { Authorization: 'Bearer ' + login.data.token };

    const grant = await call('/api/admin/visitor/' + visitorId + '/action', {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({ action: 'wallet', amount: 25000 })
    });
    assert.equal(grant.response.status, 503);
    assert.equal(grant.data.code, 'WALLET_STORAGE_NOT_DURABLE');

    const purchase = await call('/api/shop/purchase', {
      method: 'POST',
      headers: visitorAuth,
      body: JSON.stringify({ visitorId, itemId: 'skin-notskrilley', requestId: 'guard_purchase_01' })
    });
    assert.equal(purchase.response.status, 503);
    assert.equal(purchase.data.code, 'WALLET_STORAGE_NOT_DURABLE');

    const after = await call('/api/visitor/wallet/' + visitorId, { headers: visitorAuth });
    assert.equal(after.data.walletPoints, 0);
    assert.equal(after.data.ownedItems.length, 0);
    console.log('ECHO wallet storage guard tests passed.');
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
