/* 03-009/015/016/017/018：reset 保留引擎桶、清单缺失不激活、晚到响应校验、离线提示动态入口。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('03-009 reset 断网不清理，且保留 OCR 引擎桶', () => {
  const s = read('reset.html');
  assert.match(s, /navigator\.onLine === false/, '断网仍会执行清理');
  assert.match(s, /indexOf\('satmath-engine'\) === 0\) continue/, '引擎桶仍被删除');
  assert.match(s, /indexOf\('satmath'\) === 0/, '清理范围没有限制在本站缓存');
});

test('03-017 manifest 缺失时不 skipWaiting 接管', () => {
  const s = read('sw.js');
  assert.match(s, /var manifestOk = false/, '没有记录清单是否成功');
  assert.match(s, /if \(!manifestOk\) return;/, '清单缺失仍激活半成品');
  assert.match(s, /manifest-missing/, '没有标记安装不完整');
});

test('03-015 网络晚到 HTML 先校验再回写', () => {
  const s = read('sw.js');
  assert.match(s, /pageIsBroken\(copy\.clone\(\)\)\.then[\s\S]{0,120}?if \(!bad\) openRead/, '晚到响应仍无条件覆盖缓存');
});

test('03-016 缓存 HTML 离线回退也注入增强脚本', () => {
  const s = read('sw.js');
  assert.match(s, /if \(!bad\) return injectHelpers\(m\)/, '离线缓存 HTML 没有补挂脚本');
});

test('03-018 离线提示只列已缓存页面并给重试入口', () => {
  const s = read('sw.js');
  const fn = s.slice(s.indexOf('function offlineNotice()'), s.indexOf('function injectHelpers'));
  assert.match(fn, /c\.match\(BASE \+ x\[1\]\)/, '没有检查每个入口是否真有缓存');
  assert.match(fn, /可用|usable/, '没有区分可用入口');
  assert.match(fn, /联网后重试/, '没有就地重试');
  assert.match(fn, /offline\.html/, '没有离线包状态入口');
});
