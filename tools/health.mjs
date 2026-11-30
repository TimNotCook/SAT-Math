/* 每天一次的自检：站点能不能开、资源是不是同一版、关键能力在不在、云端能不能连。
   只依赖 node 自带 fetch，跑在 GitHub Actions 里，不需要密钥之外的任何东西。 */
const BASE = process.env.SAT_BASE || 'https://timnotcook.github.io/SAT-Math';
const SUPA_URL = 'https://ofsnrfmjqyrmkvdwnbo.supabase.co';
const SUPA_KEY = 'sb_publishable_lUmLQYeK0WBOh3BfTb9OXA_pxX_wjbp';

const fails = [];
const notes = [];

async function getText(url, tries = 3) {
  let err = null;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { redirect: 'follow', headers: { 'cache-control': 'no-cache' } });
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
const refs = [...html.matchAll(/\?v=([0-9a-f]{6,})/g)].map(m => m[1]);
const uniq = [...new Set(refs)];
if (!uniq.length) fails.push('drill.html 没有资源令牌');
else if (uniq.some(t => t !== ver.v)) fails.push(`drill.html 令牌 ${uniq.join(',')} 与 version.json ${ver.v} 不一致`);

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
  const r = await fetch(`${SUPA_URL}/rest/v1/progress?select=updated_at&limit=1`, {
    headers: { apikey: SUPA_KEY, authorization: 'Bearer ' + SUPA_KEY },
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const rows = await r.json();
  notes.push(`云端可读，样本 ${Array.isArray(rows) ? rows.length : 0} 行`);
} catch (e) {
  fails.push('云端连不上：' + (e && e.message || e));
}

console.log(notes.map(n => '· ' + n).join('\n'));
if (fails.length) {
  console.error('自检失败：\n' + fails.map(f => '  - ' + f).join('\n'));
  process.exit(1);
}
console.log('自检通过');
