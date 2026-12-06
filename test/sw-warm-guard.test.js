/* test/sw-warm-guard.test.js — 锁「本地 OCR 不再复活、SW 不再预载 5.4MB 引擎」
 *
 * 2026-12-06 产品裁决：图片识别改为云端 VLM，匿名/离线不再回退本机 Tesseract。
 * 这样发布包从 8.3MB 降到约 2.8MB，也去掉了 650 行双引擎预处理逻辑。
 * 本测试锁死三件事：
 *   1. SW 不再出现 warmOcr / vendor/tesseract；
 *   2. 图片导入不再包含 localOcr / TESS_MIRRORS / 自动预热；
 *   3. 离线页只保留一个“补全离线包”入口，不再有“完整包（含 OCR）”。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sw = readFileSync(resolve(ROOT, 'sw.js'), 'utf8');
const img = readFileSync(resolve(ROOT, 'image-import.js'), 'utf8');

/* 只保留非注释的代码行，避免把「解释为什么别这么做」的注释当成违规 */
function codeOnly(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
}

test('SW activate 不再无条件预载识别引擎', () => {
  const code = codeOnly(sw);
  const start = code.indexOf("addEventListener('activate'");
  assert.ok(start >= 0, '找不到 activate 监听');
  const tail = code.slice(start);
  /* activate 的边界：下一个 listener（message / fetch / 其它）开始的地方。 */
  const cuts = ["addEventListener('message'", "addEventListener('fetch'", "addEventListener('sync'"]
    .map((k) => tail.indexOf(k)).filter((i) => i > 0);
  const end = cuts.length ? Math.min(...cuts) : -1;
  const activateBody = end > 0 ? tail.slice(0, end) : tail;
  assert.ok(!/warmOcr\s*\(/.test(activateBody), 'activate 里又出现 warmOcr() —— 全站首屏会多下 5.4MB');
});

test('本地 OCR 已移除，图片识别只走云端 VLM', () => {
  assert.doesNotMatch(img, /localOcr|TESS_MIRRORS|warmOcr|OCR_W2|probeOrder/, '本地 OCR 代码又长回来了');
  assert.doesNotMatch(sw, /vendor\/tesseract|warmOcr/, 'SW 又预载/缓存本地 OCR');
  assert.match(img, /ensureCloudSession[\s\S]*?callModelOnce/, '云端识别主链路不见了');
  assert.match(img, /用「用文字导入」/, '未登录/离线时必须给出文字导入兜底');
  assert.doesNotMatch(readFileSync(resolve(ROOT, 'offline.html'), 'utf8'), /完整包（含图片识别）/,
    '离线页又出现已删除的 OCR 完整包入口');
});


test('warmOffline 先打开当前缓存再写清单，弱网回退要复制清单', () => {
  const code = codeOnly(sw);
  const start = code.indexOf('async function warmOffline');
  assert.ok(start >= 0, '找不到 warmOffline');
  const openAt = code.indexOf('var c = await caches.open(VERSION)', start);
  const putManifestAt = code.indexOf('c.put(BASE + MANIFEST', start);
  assert.ok(openAt > start, 'warmOffline 应先 caches.open(VERSION)');
  assert.ok(putManifestAt > openAt, '清单写入必须发生在 c 打开之后，否则 c 还是 undefined');
  assert.match(sw, /cachedManifest\.clone\(\)/, '弱网回退拿到旧清单后要 clone 一份写进当前缓存');
});
