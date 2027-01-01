'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('rift-explorer.html', 'utf8');
const inline = html.match(/<script>([\\s\\S]*?)<\\/script>/i);
assert.ok(inline, 'Rift Explorer must include its game script.');
const mapMatch = inline[1].match(/const maps=(\\[[\\s\\S]*?\\]);/);
assert.ok(mapMatch, 'Rift Explorer must define its three sectors.');
const maps = JSON.parse(mapMatch[1]);
assert.equal(maps.length, 3, 'The expedition must contain three sectors.');
for (const [index, rows] of maps.entries()) {
  assert.equal(rows.length, 9, `Sector ${index + 1} must be 9 tiles high.`);
  assert.ok(rows.every(row => row.length === 13), `Sector ${index + 1} must be 13 tiles wide.`);
  const cells = rows.join('');
  assert.equal((cells.match(/S/g) || []).length, 1, 'Each sector needs one start.');
  assert.equal((cells.match(/E/g) || []).length, 1, 'Each sector needs one exit.');
  assert.equal((cells.match(/C/g) || []).length, 3, 'Each sector needs three fragments.');
  assert.equal((cells.match(/H/g) || []).length, 1, 'Each sector needs one moving pulse.');
  const start = [rows.findIndex(row => row.includes('S')), rows[rows.findIndex(row => row.includes('S'))].indexOf('S')];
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
    for (let y=0; y<rows.length; y++) for (let x=0; x<rows[y].length; x++) {
      if (rows[y][x] === target) assert.ok(seen.has(y+','+x), `Sector ${index+1} contains an unreachable ${target} tile.`);
    }
  }
}
for (const id of ['board','primaryAction','restart','languageToggle','status','time','fragments']) assert.ok(html.includes('id="'+id+'"'), `Missing game UI element: ${id}`);
assert.ok(html.includes('data-dir="up"') && html.includes('data-dir="left"') && html.includes('data-dir="down"') && html.includes('data-dir="right"'), 'Touch direction controls are required.');
assert.ok(inline[1].includes("localStorage.setItem('echoRiftBest'"), 'Best time must be browser-local.');
console.log('Rift Explorer checks passed: 3 reachable sectors, 9x13 maps, fragments, exit, pulse, touch controls and local-only best time.');
