/* test/result-empty-guard.test.js — 拦「没有记录却装成考了 0 分」
 *
 * 背景：成绩页靠 ?result=1&sec=… 直接进入。本机没有这次练习的记录时
 * （换设备、清过缓存、从旧书签或别人分享的链接点进来），页面会把整卷按
 * 「全部未作答」算出一张 正确率 0% / 答对 0 的成绩单——看起来像考砸了。
 * 第 39 批在 renderResult 开头加了判定：没有记录就明确说明并给回头路。
 * 本测试锁住两件事：
 *   1. renderResult 先查 A.secState(sec, false)，没有记录时不再走 0% 统计；
 *   2. 无记录分支有明确文案（中英）和「从第 1 题重做」的出口。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(resolve(ROOT, 'drill.js'), 'utf8');

test('renderResult 先判断本机是否有记录', () => {
  const start = src.indexOf('function renderResult(sec)');
  assert.ok(start > 0, 'renderResult 不见了');
  const head = src.slice(start, start + 400);
  assert.match(head, /A\.secState\(sec,\s*false\)/, '没有先查本机记录，全未作答会被算成 0% 成绩单');
  assert.match(head, /renderResultNoRecord/, '没有走无记录分支');
});

test('无记录分支有明确说明与重做入口', () => {
  const start = src.indexOf('function renderResultNoRecord');
  assert.ok(start > 0, 'renderResultNoRecord 不见了');
  /* 截到下一个函数开头，避免把后面 renderResult 的正常统计代码误算进分支体 */
  const nextFn = src.indexOf('function renderResult(sec)', start);
  const body = src.slice(start, nextFn > start ? nextFn : start + 1800);
  assert.match(body, /没有这次练习的记录/, '缺中文说明');
  assert.match(body, /No record of this practice on this device/, '缺英文说明（英文界面不能只出中文）');
  assert.match(body, /A\.secUrl\(sec,\s*1\)/, '没有「从第 1 题重做」的链接');
  assert.doesNotMatch(body, /Math\.round\(right\s*\/\s*total/, '无记录分支里又算了一遍正确率');
});
