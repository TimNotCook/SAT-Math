/* test/sw-warm-guard.test.js — 拦「Service Worker 又给全站预载识别引擎」
 *
 * 背景：activate 里曾经无条件 warmOcr()，注释理由是「错题页首次贴图不用等」。
 * 但 SW 是全站的：打开 index/history/jiangyi 任何一个页面都会激活它，
 * 于是每个用户首屏后台都在拉 5.4MB（tesseract 内核 3.9MB + 语言包 1.34MB），
 * 和首屏资源抢带宽；而绝大多数人从不点"图片识别导入"。
 * 实测（服务端请求日志）：改前 index.html 60 秒内 4 个 tesseract 请求；现在首页和错题页
 * 打开都不再拉这 5.4MB，只有真正走本地 OCR 时才按需加载。
 *
 * 所以本测试锁两件事：
 *   1. activate 的非注释代码里不许再出现 waitUntil(warmOcr(...))；
 *   2. 图片导入页不许再有任何自动预热：进页、hover、打开面板、自检都不下载 OCR 内核；
 *      只有云端识别不可用、真正走本地识别时才按需加载。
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

test('图片导入不再自动预下载 OCR 内核', () => {
  assert.ok(!/function prewarm|intentPrewarm|autoPrewarmOnLoad|autoSelfTest/.test(img),
    '图片导入又出现自动预热/自检：打开面板就会白下 5.4MB');
  assert.ok(!/warm-ocr/.test(img), '页面仍会要求 SW 预热 OCR');
  assert.match(img, /localOcr\s*\(/, '本地 OCR 兜底入口不见了');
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
