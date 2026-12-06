/* 每天一次的自检：站点能不能开、资源是不是同一版、关键能力在不在、云端能不能连。
   只依赖 node 自带 fetch，跑在 GitHub Actions 里，不需要密钥之外的任何东西。 */
import { extractVersionTokens, supabaseAuthHealthUrl } from './health-lib.mjs';

const BASE = process.env.SAT_BASE || 'https://timnotcook.github.io/SAT-Math';
const SUPA_URL = 'https://ofsnrzfmjqyrmkvdwnbo.supabase.co';
const SUPA_KEY = 'sb_publishable_lUmLQYeK0WBOh3BfTb9OXA_pxX_wjbp';

const fails = [];
const notes = [];

function timeout(ms) {
  try { return AbortSignal.timeout(ms); } catch (e) { return undefined; }
}

async function getText(url, tries = 3) {
  let err = null;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { redirect: 'follow', headers: { 'cache-control': 'no-cache' }, signal: timeout(15000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } catch (e) { err = e; await new Promise(s => setTimeout(s, 2000)); }
  }
  throw err;
}

const stamp = Date.now();
const ver = JSON.parse(await getText(`${BASE}/version.json?cb=${stamp}`));
if (!ver || typeof ver.v !== 'string' || !ver.v) fails.push('version.json 没有 v');
notes.push(`令牌 ${ver.v}`);

const html = await getText(`${BASE}/drill.html?v=${ver.v}&cb=${stamp}`);
const uniq = extractVersionTokens(html);
if (!uniq.length) fails.push('drill.html 没有资源令牌');
else if (uniq.some(t => t !== ver.v)) fails.push(`drill.html 令牌 ${uniq.join(',')} 与 version.json ${ver.v} 不一致`);

/* 法务页不是主流程，但“上线必须齐全”是硬性要求。
   页脚由 site-chrome.js 注入（drill.html 源码里没有 href），所以先查注入器，
   再逐个请求页面本体，防止文件被构建漏掉却仍然 404。 */
const legalPages = ['about.html', 'privacy.html', 'terms.html', 'licenses.html'];
const chrome = await getText(`${BASE}/site-chrome.js?v=${ver.v}&cb=${stamp}`);
for (const page of legalPages) {
  if (!chrome.includes(`href="${page}"`)) fails.push(`site-chrome.js 缺法务入口 ${page}`);
}
for (const page of legalPages) {
  try {
    const body = await getText(`${BASE}/${page}?cb=${stamp}`, 1);
    if (!body.includes('<h1')) fails.push(`${page} 没有一级标题`);
  } catch (e) {
    fails.push(`${page} 打不开：` + (e && e.message || e));
  }
}

const must = [
  ['answer-cloud.js', 'anonBoot', '自动建匿名账号'],
  ['answer-cloud.js', 'shrink', '防回退'],
  ['cloud-account.js', 'cloudprev_1_v1', '云端上一版'],
  ['app-core.js', 'tdpin_@@', '单题钉子'],
  ['sw.js', 'answer-cloud', 'answer-cloud 走网络优先'],
];
for (const [file, needle, label] of must) {
  const txt = await getText(`${BASE}/${file}?v=${ver.v}&cb=${stamp}`);
  if (!txt.includes(needle)) fails.push(`${file} 缺 ${label}（找不到 ${needle}）`);
}

try {
  /* 不能用 publishable/anon key 去读 progress 表：RLS 会直接 401
     “permission denied for table progress”，线上实际正常也会被误报。
     认证服务的 /health 只验证域名、网络与 API 进程，不需要任何用户数据。 */
  const r = await fetch(supabaseAuthHealthUrl(SUPA_URL), {
    headers: { apikey: SUPA_KEY },
    signal: timeout(15000),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const body = await r.json();
  if (!body || body.name !== 'GoTrue') throw new Error('响应不是 Supabase Auth 健康检查');
  notes.push(`云端认证可读（${body.name}${body.version ? ' ' + body.version : ''}）`);
} catch (e) {
  fails.push('云端连不上：' + (e && e.message || e));
}

console.log(notes.map(n => '· ' + n).join('\n'));
if (fails.length) {
  console.error('自检失败：\n' + fails.map(f => '  - ' + f).join('\n'));
  process.exit(1);
}
console.log('自检通过');
