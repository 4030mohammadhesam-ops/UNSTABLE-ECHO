'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('rift-explorer.html', 'utf8');
const scriptStart = html.indexOf('<script>');
const scriptEnd = html.indexOf('</script>', scriptStart);
assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, 'Rift Explorer must include its game script.');
const script = html.slice(scriptStart + 8, scriptEnd);
const mapsStart = script.indexOf('const maps=') + 'const maps='.length;
const mapsEnd = script.indexOf('];', mapsStart) + 1;
assert.ok(mapsStart >= 'const maps='.length && mapsEnd > mapsStart, 'Rift Explorer must define its three sectors.');
const maps = JSON.parse(script.slice(mapsStart, mapsEnd));
assert.equal(maps.length, 3, 'The expedition must contain three sectors.');

for (const [index, rows] of maps.entries()) {
  assert.equal(rows.length, 9, `Sector ${index + 1} must be 9 tiles high.`);
  assert.ok(rows.every(row => row.length === 13), `Sector ${index + 1} must be 13 tiles wide.`);
  const cells = rows.join('');
  assert.equal((cells.match(/S/g) || []).length, 1, 'Each sector needs one start.');
  assert.equal((cells.match(/E/g) || []).length, 1, 'Each sector needs one exit.');
  assert.equal((cells.match(/C/g) || []).length, 3, 'Each sector needs three fragments.');
  assert.equal((cells.match(/H/g) || []).length, 1, 'Each sector needs one moving pulse.');
  const startY = rows.findIndex(row => row.includes('S'));
  const start = [startY, rows[startY].indexOf('S')];
  const queue = [start], seen = new Set([start.join(',')]);
  while (queue.length) {
    const [y, x] = queue.shift();
    for (const [dy, dx] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const ny = y + dy, nx = x + dx, key = ny + ',' + nx;
      if (ny < 0 || ny >= rows.length || nx < 0 || nx >= rows[0].length || rows[ny][nx] === '#' || seen.has(key)) continue;
      seen.add(key); queue.push([ny,nx]);
    }
  }
  for (const target of ['E', 'C']) {
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
      if (rows[y][x] === target) assert.ok(seen.has(y + ',' + x), `Sector ${index + 1} contains an unreachable ${target} tile.`);
    }
  }
}
for (const id of ['board','primaryAction','restart','languageToggle','status','time','fragments']) {
  assert.ok(html.includes('id="' + id + '"'), `Missing game UI element: ${id}`);
}
for (const direction of ['up','left','down','right']) {
  assert.ok(html.includes('data-dir="' + direction + '"'), 'Touch direction control missing: ' + direction);
}
assert.ok(script.includes("localStorage.setItem('echoRiftBest'"), 'Best time must be browser-local.');
assert.ok(!script.includes('/api/shop/purchase') && !script.includes('walletPoints') && !script.includes('awardPoints'), 'Local game progress must not alter account economy.');

const homepage = fs.readFileSync('index.html', 'utf8');
assert.ok(homepage.includes('NEW GAME MODE · 02'), 'Homepage must promote the new mode.');
assert.ok(homepage.includes('id="rift-explorer"'), 'Homepage must include a dedicated game panel.');
assert.ok(homepage.includes('src="rift-explorer.html"'), 'Homepage must embed the playable game.');
assert.ok(homepage.includes('margin-top:76px'), 'The new game panel must have deliberate spacing.');

const shop = fs.readFileSync('shop.html', 'utf8');
assert.ok(shop.includes('Rift Explorer Emblem'), 'ECHO Market must preview the matching cosmetic.');
assert.ok(shop.includes('COMING SOON'), 'The unapproved points-priced cosmetic must not be purchasable yet.');

console.log('Rift Explorer checks passed: three reachable maps, objectives, touch controls, local-only progress, homepage embed and Market preview.');
