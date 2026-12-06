/* 部署后「新 HTML 配旧 JS」回归（离线更新错版本事故）。
 * 现场：push 之后打开 drill.html，页面是新的，脚本还是上一版；
 *       点一下按钮就报 undefined / 接口不存在，用户以为改动没上线。
 * 成因链：bump_assets.py 每次给 script/CSS 打 ?v=<内容哈希>，本意是"内容变了必须重取"；
 *        但 sw.js 的 cacheKey() 把全部查询串剥掉当缓存键，swr() 又"先回缓存、后台再刷"，
 *        于是 ?v= 对"这一次请求拿哪份"完全无效，首访必定命中上一版缓存。
 * 本文件锁住两条护栏：① 带 ?v= 的资源不得先回缓存；② 离线时仍必须能回缓存（不许因此变白屏）。 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ROOT = path.join(__dirname, '..');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const swrFn = sw.slice(sw.indexOf('function swr'), sw.indexOf('function missingAsset'));

test('带 ?v= 的资源请求能识别出版本号', () => {
  assert.ok(sw.includes('function hasVersionParam'), '缺少 hasVersionParam 判断');
  assert.ok(/searchParams\.get\('v'\)/.test(sw), '版本号判断必须读 ?v=，不能用别的前缀');
});

test('带版本号的请求先查同版本缓存，未命中再联网', () => {
  assert.ok(swrFn.includes('if (hasVersionParam(req))'), 'swr 未按版本号分流');
  assert.ok(swrFn.includes('var vkey = cacheKey(req, true)'), '版本号没有参与精确缓存键');
  const branch = swrFn.slice(swrFn.indexOf('if (hasVersionParam(req))'));
  assert.ok(branch.includes('var exactP = cacheP.then'), '版本分支没有先查同版本缓存');
  assert.ok(branch.includes('timedFetch(req, ASSET_TIMEOUT)'), '版本分支缓存未命中后没有联网');
  assert.ok(branch.indexOf('if (isOffline())') < branch.indexOf('return exactP.then'), '离线短路必须在网络请求之前');
  assert.ok(branch.includes('cachedP'), '网络失败后缺无版本离线包兜底');
  assert.ok(swrFn.includes('c.put(vkey, copy)'), '网络取到的新内容没有写回版本缓存');
});

test('带版本号时离线仍回缓存，不许因此打不开', () => {
  const branch = swrFn.slice(swrFn.indexOf('if (hasVersionParam(req))'));
  assert.ok(branch.includes('if (isOffline())'), '版本号分支缺离线短路，断网会直接 504');
  assert.match(branch, /if \(isOffline\(\)\) \{[\s\S]{0,260}?missingAsset\(req\)/, '版本号分支离线且无缓存时必须按资源类型给非空占位（审计 03-001），不能给空响应');
});

test('缓存写入同时保留无 query 键，离线导航才能命中', () => {
  assert.ok(swrFn.includes('var key = cacheKey(req);'), 'swr 不再保留无 query 兜底键，离线会整片 miss');
  assert.ok(swrFn.includes('c.put(key, copy)'), '联网刷新没有写无 query 副本');
  const cacheOne = sw.slice(sw.indexOf('async function cacheOne'), sw.indexOf('function notify'));
  assert.ok(cacheOne.includes('c.put(url'), 'cacheOne 必须以无 query 的 url 落盘');
  assert.ok(sw.includes('function coreAssetPath'), '缺少核心件判定');
  assert.ok(swrFn.includes('current && isCoreAsset(req) ? cachedP'), '同版本核心件没有复用无 query 副本');
  assert.ok(cacheOne.includes('if (!coreAssetPath(rel))'), 'cacheOne 仍给核心件写版本副本');
});

