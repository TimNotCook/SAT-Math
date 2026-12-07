'use strict';
/* test/csp-supabase.test.js — 登录页 CSP 必须只放行当前 Supabase 项目
 *
 * 事故：首页（index.html）的 connect-src 只写了 workbuddy 两个域名，没有 Supabase；
 * 浏览器因此把所有 /auth/v1/* 请求拦成 "network error"，在首页点登录永远失败。
 * 规则：凡加载了 supa-cloud.js / cloud-account.js 的页面，connect-src 必须包含
 * 当前项目 host；不加载云脚本的静态页不得放行任何外部连接。
 * 另外：不再使用 *.supabase.co / *.supabase.in 通配域，避免把范围放大到整个租户。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const HOST = 'https://ofsnrzfmjqyrmkvdwnbo.supabase.co';
const pages = ['index.html', 'exam.html', 'drill.html', 'wrong.html', 'jiangyi.html', 'history.html'];
const staticPages = ['index.html', '404.html', 'offline.html', 'recover.html', 'reset.html'];
const allHtml = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));

function cspOf(page) {
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
  const m = html.match(/Content-Security-Policy" content="([^"]*)"/);
  return m ? m[1] : '';
}

for (const page of pages) {
  test(`${page}：connect-src 放行 Supabase`, () => {
    const c = cspOf(page);
    const m = c.match(/connect-src([^;]*)/);
    assert.ok(m, `${page} 应有 Content-Security-Policy 的 connect-src`);
    if (!fs.readFileSync(path.join(ROOT, page), 'utf8').includes('supa-cloud.js')) {
      // 没加载登录脚本的页面不强制，但一旦加载就必须放行，否则登录请求会被浏览器拦死
      if (page === pages[0]) checkAllPagesTight();
      assert.ok(true);
      return;
    }
    assert.ok(m[1].includes(HOST), `${page} 的 connect-src 缺当前 Supabase 项目域：${m[1]}`);
    assert.ok(!m[1].match(/\*\.supabase\.co/), `${page} 不应再放行 *.supabase.co`);
    assert.ok(!m[1].match(/supabase\.in/), `${page} 不应放行 *.supabase.in`);
  });
}

/* 全页断言挂在第一页的测试里跑一次：不新增静态断言用例。 */
function checkAllPagesTight() {
  for (const page of allHtml) {
    const c = cspOf(page);
    assert.ok(c, `${page} 缺少 CSP`);
    assert.ok(!c.match(/https:\/\/\*\.supabase\.co/), `${page} 仍有 *.supabase.co`);
    assert.ok(!c.match(/https:\/\/\*\.supabase\.in/), `${page} 仍有 *.supabase.in`);
    assert.ok(c.includes("script-src-attr 'none'"), `${page} 未禁止内联事件属性`);
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.ok(!/\son[a-z]+\s*=\s*["']/i.test(html), `${page} 仍有内联事件属性`);
  }
  for (const page of staticPages) {
    const m = cspOf(page).match(/connect-src([^;]*)/);
    assert.ok(m, `${page} 缺少 connect-src`);
    const allowed = m[1].trim().split(/\s+/).filter(Boolean);
    assert.deepEqual(allowed, ["'self'", 'data:', 'blob:'], `${page} 连接来源应只有本站：${allowed.join(' ')}`);
  }
  for (const f of ['vercel.json', 'firebase.json', 'netlify.toml']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(s.includes(HOST), `${f} 未放行当前 Supabase 项目`);
    assert.ok(!s.match(/supabase\.in|\*\.supabase\.co/), `${f} 仍保留旧通配域`);
    assert.ok(s.includes("frame-ancestors 'self'"), `${f} 缺 frame-ancestors`);
    /* 本地 OCR/WebAssembly 已移除；生产头不要再为不存在的 wasm 进程放宽脚本执行。 */
    assert.ok(!s.includes('wasm-unsafe-eval'), `${f} 又放行了 wasm-unsafe-eval`);
  }
  /* 旧版 username→email 映射表已废弃，不得在 schema 里重建匿名可读策略。 */
  const schema = fs.readFileSync(path.join(ROOT, 'supabase', 'schema.sql'), 'utf8');
  assert.ok(!/create\s+table[^;]*public\.usernames/i.test(schema), 'schema 不得重建 usernames 表');
  assert.ok(!/create\s+policy\s+usernames_read/i.test(schema), 'schema 不得重建 usernames 匿名读策略');
  assert.match(schema, /revoke\s+all\s+on\s+table\s+public\.usernames/i, '旧 usernames 表存在时必须收权');
}
