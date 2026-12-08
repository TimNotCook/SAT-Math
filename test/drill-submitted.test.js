'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'drill.js'), 'utf8');

test('练习页：submitted 是字符串 "false" 时不能直接跳成绩页', () => {
  assert.match(src, /function isTrueFlag/, '缺 submitted 真值归一');
  assert.match(src, /var done = isTrueFlag\(saved\.submitted\)/, '小节磁贴仍用 truthy 判已交卷');
  assert.ok(!/var done = !!saved\.submitted/.test(src), '!! 会把字符串 false 当已交卷');
  /* 交卷前就开着的另一个标签，内存里还是「没交卷」：只查内存就能继续改答案，
     成绩还能被改高。写之前必须先问磁盘。 */
  const core = fs.readFileSync(path.join(__dirname, '..', 'app-core.js'), 'utf8');
  assert.match(core, /var cur = secIn\(S, id, false\)[\s\S]*?secStateDisk\(id\)[\s\S]*?isRightFlag\(diskCur\.submitted\)/, '数据层只查内存，旧标签仍能写已交卷的答案');
  assert.match(src, /async function toggleChoice\(letter\) \{[\s\S]*?await lockedElsewhere\(\)/, '选项点击没有落笔前查盘');
  assert.match(src, /function diskSubmitted\(sec\) \{[\s\S]*?TD_BIG\.getItem/, '缺跨标签磁盘查询');
});
