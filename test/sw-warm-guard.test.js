/* test/sw-warm-guard.test.js — 拦「Service Worker 又给全站预载识别引擎」
 *
 * 背景：activate 里曾经无条件 warmOcr()，注释理由是「错题页首次贴图不用等」。
 * 但 SW 是全站的：打开 index/history/jiangyi 任何一个页面都会激活它，
 * 于是每个用户首屏后台都在拉 5.4MB（tesseract 内核 3.9MB + 语言包 1.34MB），
 * 和首屏资源抢带宽；而绝大多数人从不点"图片识别导入"。
 * 实测（服务端请求日志）：改前 index.html 60 秒内 4 个 tesseract 请求，改后 0 个；
 * wrong.html 仍有 4 个（image-import.js 的 autoPrewarmOnLoad 在页面加载时预热）。
 *
 * 所以本测试锁两件事：
 *   1. activate 的非注释代码里不许再出现 waitUntil(warmOcr(...))；
 *   2. 错题页的页内预热（autoPrewarmOnLoad）必须还在，否则就是"省了流量、慢了识别"。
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
  /* activate 的边界：下一个 listener（message / fetch / 其它）开始的地方。
     不能只切到 fetch —— message 里本来就有 warmOcr()（页面主动要求预热那条通道），切错了会误报。 */
  const cuts = ["addEventListener('message'", "addEventListener('fetch'", "addEventListener('sync'"]
    .map((k) => tail.indexOf(k)).filter((i) => i > 0);
  const end = cuts.length ? Math.min(...cuts) : -1;
  const activateBody = end > 0 ? tail.slice(0, end) : tail;
  assert.ok(!/warmOcr\s*\(/.test(activateBody), 'activate 里又出现 warmOcr() —— 全站首屏会多下 5.4MB');
});

test('错题页不再自动预拉引擎：打开导入面板才预热', () => {
  /* 5.4MB（3.9MB wasm + 1.3MB 语言包）不该在「只是来翻错题」时白付。
     页内自动预热被移除；但打开面板那一刻必须立刻开始，别让人贴完图再等 15 秒。 */
  assert.ok(!/autoPrewarmOnLoad/.test(img), '自动预热复活了：一进错题页就下 5.4MB');
  assert.match(img, /open:\s*function[\s\S]{0,400}?prewarm\(\)/, '打开导入面板必须触发预热');
  assert.match(img, /postMessage\(\s*\{\s*type:\s*'warm-ocr'/, "'warm-ocr' 消息通道不见了，SW 无法被页面要求预热");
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
