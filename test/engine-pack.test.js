'use strict';
/* 识别引擎必须“小”：语言包裁到只留 LSTM 部件后约 1.34MB。
   谁把整包（2.95MB，其中 71% 是英文词典 dawg）塞回来，
   首装下载会立刻反弹到 4.6MB——这条守住它。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PACK = path.join(ROOT, 'vendor', 'tesseract', 'eng.traineddata.gz');
const SRC = fs.readFileSync(path.join(ROOT, 'image-import.js'), 'utf8');

test('语言包是裁剪版（<2MB），且体积与代码里登记的字节数一致', () => {
  const size = fs.statSync(PACK).size;
  assert.ok(size > 500 * 1024, '语言包小于 500KB，八成是坏文件');
  assert.ok(size < 2 * 1024 * 1024, `语言包 ${size} 字节，超过了 2MB —— 词典 dawg 又被塞回来了`);
  const m = SRC.match(/eng\.traineddata\.gz',\s*(\d+)/);
  assert.ok(m, 'image-import.js 里找不到语言包字节数登记');
  assert.strictEqual(Number(m[1]), size, '代码里登记的语言包字节数与实际文件不一致（进度条会算错）');
});

test('引擎总字节数与各文件登记值自洽', () => {
  const m = SRC.match(/var ENGINE_TOTAL = ([0-9 +]+);/);
  assert.ok(m, '找不到 ENGINE_TOTAL');
  const sum = m[1].split('+').map(s => Number(s.trim())).reduce((a, b) => a + b, 0);
  const files = [...SRC.matchAll(/vendor\/tesseract\/[^']*',\s*(\d+)/g)].map(x => Number(x[1]));
  assert.ok(files.length >= 3, 'ENGINE_FILES 登记不全');
  const head = SRC.match(/var ENGINE_FILES = \[([\s\S]*?)\];/)[1];
  const listed = [...head.matchAll(/',\s*(\d+)/g)].map(x => Number(x[1]));
  assert.strictEqual(sum, listed.reduce((a, b) => a + b, 0), 'ENGINE_TOTAL 与 ENGINE_FILES 之和不一致');
});
