'use strict';
/* SEO / 分享元数据回归：页面能打开不等于能被正确收录或分享。
   这里守三件容易在改版中掉的东西：
   1) 每个页面都有唯一标题、description、canonical；
   2) 可索引页有完整 Open Graph / Twitter 卡片，分享图真实存在且为 1200×630；
   3) 工具页明确 noindex，sitemap 只列可索引页，结构化数据可被 JSON.parse。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BASE = 'https://timnotcook.github.io/SAT-Math/';
const ALL = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();
const INDEXABLE = ['about.html', 'drill.html', 'exam.html', 'jiangyi.html', 'licenses.html', 'privacy.html', 'terms.html'];
const NOINDEX = ['404.html', 'history.html', 'offline.html', 'recover.html', 'reset.html', 'wrong.html'];
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const attr = (html, re) => { const m = html.match(re); return m ? m[1].trim() : ''; };
const meta = (html, key, value) => attr(html, new RegExp('<meta[^>]+' + key + '=["\']' + value + '["\'][^>]+content=["\']([^"\']*)["\']', 'i'));

function titleOf(html) {
  return attr(html, /<title[^>]*>([\s\S]*?)<\/title>/i).replace(/<[^>]+>/g, '').trim();
}
function descOf(html) {
  return meta(html, 'name', 'description');
}
function canonicalOf(html) {
  return attr(html, /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i);
}

test('每个页面都有标题、description 和语言声明', () => {
  assert.ok(ALL.length >= 14, '页面数量异常：' + ALL.length);
  for (const f of ALL) {
    const html = read(f);
    assert.ok(/<html[^>]+lang=/i.test(html), f + ' 缺 html lang');
    assert.ok(titleOf(html), f + ' 缺 title');
    assert.ok(descOf(html), f + ' 缺 meta description');
  }
});

test('可索引页标题唯一，canonical 指向自身，index 归一到 drill', () => {
  const titles = new Map();
  for (const f of INDEXABLE) {
    const html = read(f);
    const canon = canonicalOf(html);
    assert.strictEqual(canon, BASE + f, f + ' canonical 不是自身：' + canon);
    const t = titleOf(html);
    assert.ok(!titles.has(t), f + ' 与 ' + titles.get(t) + ' 标题重复：' + t);
    titles.set(t, f);
  }
  assert.strictEqual(canonicalOf(read('index.html')), BASE + 'drill.html', 'index 应归一到主练习页');
  assert.notStrictEqual(titleOf(read('index.html')), titleOf(read('drill.html')), 'index 与 drill 标题重复');
});

test('工具页 noindex，且仍有 canonical 防重复收录', () => {
  for (const f of NOINDEX) {
    const html = read(f);
    assert.match(html, /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i, f + ' 未 noindex');
    assert.strictEqual(canonicalOf(html), BASE + f, f + ' canonical 缺失或错误');
  }
});

test('可索引页 Open Graph / Twitter 卡片完整，分享图真实存在且为 1200×630', () => {
  const png = fs.readFileSync(path.join(ROOT, 'og', 'og-cover.png'));
  assert.strictEqual(png.readUInt32BE(16), 1200, 'og 图宽度不是 1200');
  assert.strictEqual(png.readUInt32BE(20), 630, 'og 图高度不是 630');
  for (const f of INDEXABLE.concat(['index.html'])) {
    const html = read(f);
    for (const [key, value] of [
      ['property', 'og:type'], ['property', 'og:site_name'], ['property', 'og:title'],
      ['property', 'og:description'], ['property', 'og:image'], ['property', 'og:image:width'],
      ['property', 'og:image:height'], ['property', 'og:image:alt'], ['property', 'og:locale'],
      ['name', 'twitter:card'], ['name', 'twitter:title'], ['name', 'twitter:description'], ['name', 'twitter:image'],
    ]) {
      assert.ok(meta(html, key, value), f + ' 缺 ' + value);
    }
    const img = meta(html, 'property', 'og:image');
    assert.ok(img.startsWith(BASE + 'og/og-cover.png'), f + ' og:image 地址异常：' + img);
    assert.match(meta(html, 'name', 'twitter:card'), /summary_large_image/);
  }
});

test('sitemap 只列可索引页，robots 引用 sitemap', () => {
  const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepStrictEqual(locs.sort(), INDEXABLE.map((f) => BASE + f).sort());
  const robots = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
  assert.match(robots, /Sitemap:\s*https:\/\/timnotcook\.github\.io\/SAT-Math\/sitemap\.xml/i);
  for (const f of NOINDEX) {
    assert.match(robots, new RegExp('Disallow:\\s*\\/' + f.replace('.', '\\.')), 'robots 未屏蔽 ' + f);
  }
});

test('drill 的结构化数据可解析，且声明了 WebSite / EducationalOrganization', () => {
  const html = read('drill.html');
  const m = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(m, '缺 JSON-LD');
  const data = JSON.parse(m[1]);
  const types = (data['@graph'] || []).map((x) => x['@type']);
  assert.ok(types.includes('WebSite'), 'JSON-LD 缺 WebSite');
  assert.ok(types.includes('EducationalOrganization'), 'JSON-LD 缺 EducationalOrganization');
  assert.strictEqual(data['@context'], 'https://schema.org');
});
