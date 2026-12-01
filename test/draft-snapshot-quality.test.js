'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('草稿图按墨迹裁紧并放大到长边 1200，提高字迹可读性', () => {
  const sp = read('scratch-pad.js');
  assert.match(sp, /先把笔迹按矢量/);
  assert.match(sp, /1200 \/ sw/);
  assert.match(sp, /toDataURL\('image\/jpeg', 0\.82\)/);
  assert.match(sp, /function paintSharp\(c, st, W, H, unit\)/);
  assert.match(sp, /不再 drawImage 主画布/);
  assert.match(sp, /list\.forEach\(function \(st\) \{ paintSharp/);
});