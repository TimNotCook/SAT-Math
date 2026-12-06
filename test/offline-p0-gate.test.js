/* 03-009/015/016/017/018：reset 回收已废弃 OCR 引擎桶、清单缺失不激活、晚到响应校验、离线提示动态入口。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('03-009 reset 断网不清理，并回收已废弃的 OCR 引擎桶', () => {
  const s = read('reset.html');
  assert.match(s, /navigator\.onLine === false/, '断网仍会执行清理');
  assert.doesNotMatch(s, /indexOf\('satmath-engine'\) === 0\) continue/, '引擎桶仍被跳过');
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

test('03-016 页面只允许一层：SW 不再往 HTML 里注入补丁脚本', () => {
  const s = read('sw.js');
  assert.doesNotMatch(s, /injectHelpers/, 'SW 又回去改写 HTML 了');
  assert.doesNotMatch(s, /keycard\.js|polish\.js/, '又有运行时补丁脚本被塞进页面');
});

test('03-018 离线提示只列已缓存页面并给重试入口', () => {
  const s = read('sw.js');
  const fn = s.slice(s.indexOf('function offlineNotice()'));
  assert.match(fn, /c\.match\(BASE \+ x\[1\]\)/, '没有检查每个入口是否真有缓存');
  assert.match(fn, /可用|usable/, '没有区分可用入口');
  assert.match(fn, /联网后重试/, '没有就地重试');
  assert.match(fn, /offline\.html/, '没有离线包状态入口');
});

test('03-007 自动找回等 BigStore 的 IDB 键就绪后再扫', () => {
  const s = read('recover-boot.js');
  assert.match(s, /TD_BIG\.ready\(\).then\(start, start\)/, '没有等待 BigStore 就绪');
  assert.match(s, /function start\(\)/, '没有统一的启动入口');
});

test('本地 OCR 移除后，activate 回收所有历史引擎桶', () => {
  const s = read('sw.js');
  assert.doesNotMatch(s, /ENGINE_CACHE/, '不再维护新的引擎桶常量');
  assert.match(s, /if \(\/\^satmath-engine-\/\.test\(keys\[e0\]\)\)/, 'activate 没按前缀回收历史引擎桶');
  assert.match(s, /caches\.delete\(keys\[e0\]\)/, '历史引擎桶没有被删除');
});

test('03-008 recover 页加载 BigStore，等就绪后扫描，写主档不再绕过队列', () => {
  const s = read('recover.html');
  assert.match(s, /<script src="big-store\.js(?:\?v=[^"]*)?" defer><\/script>/, 'recover 仍未加载 BigStore');
  assert.match(s, /TD_BIG\.ready\(\)\.then\(start,start\)/, '没有等 BigStore 就绪再扫描');
  assert.match(s, /function start\(\)/, '没有统一的启动入口');
  assert.match(s, /TD_BIG\.enabled\(\)\) return Promise\.resolve\(true\)/, '仍无条件开第二条 IDB 写连接');
  assert.match(s, /function exportableKey\(k\)/, '找回页导出缺凭据过滤函数');
  assert.match(s, /k==='tdsat_auth_v1'/, '找回页导出又给登录会话留了口子');
  assert.match(s, /k\.indexOf\(LIVE\+'_recover_backup_'\)===0/, '找回页导出又给恢复副本留了口子');
  assert.match(s, /\^tdsat_\(anon\|snap\|ans_cloud\)_/, '找回页导出又给匿名凭据留了口子');
  assert.ok(s.includes('for(var i=0;i<localStorage.length;i++)'), '找回页又用 Object.keys(localStorage) 扫不到键');
  assert.ok(!s.includes('Object.keys(localStorage)'), '找回页又用 Object.keys(localStorage) 扫不到键');
});
