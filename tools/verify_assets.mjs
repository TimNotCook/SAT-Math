#!/usr/bin/env node
/* tools/verify_assets.mjs — 静态资产/题库一致性自检（只读，零依赖）
 *
 * 五类断言：
 *   1) 六页本地引用（src/href）都存在，?v= 全站唯一
 *   2) 页面无重复 id
 *   3) Service Worker 的 VERSION 跟随构建令牌（satmath-<token>）
 *   4) 题库(data/questions.js) ↔ 文本层(data/text.js) 一一对应，无缺无孤
 *   5) 每道 mcq 要么有选项文本、要么有 figure 声明且裁图存在；题干/题图引用的图片文件必须存在
 *
 * 用法：node tools/verify_assets.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PAGES = ['index.html', 'drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html'];
const fails = [];
const notes = [];
const fail = (m) => fails.push(m);

/* ---------- 1/2. 页面引用、重复 id、?v= ---------- */
const tokens = new Map();
for (const page of PAGES) {
  const abs = path.join(ROOT, page);
  if (!fs.existsSync(abs)) { fail(`${page} 不存在`); continue; }
  const html = fs.readFileSync(abs, 'utf8');
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const r = m[1];
    if (/^(https?:|data:|#|mailto:)/.test(r)) continue;
    const [pth, qs] = r.split('?');
    if (!fs.existsSync(path.join(ROOT, pth))) fail(`${page} 引用不存在：${r}`);
    const v = new URLSearchParams(qs || '').get('v');
    /* 字体（fonts/*.woff2?v=f5）的版本号是字体自身的，不参与站点资产令牌：
       它的 ?v= 与 CSS @font-face 里必须逐字一致（tools/site_guard.mjs 校验），
       但不能把全站令牌搅成两个值。 */
    if (v && !pth.startsWith('fonts/')) { if (!tokens.has(pth)) tokens.set(pth, new Set()); tokens.get(pth).add(v); }
  }
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]);
  const dup = [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))];
  if (dup.length) fail(`${page} 重复 id：${dup.join(', ')}`);
}
for (const [f, s] of tokens) if (s.size > 1) fail(`${f} 的 ?v= 不一致：${[...s].join(' / ')}`);

/* ---------- 1a. 头部重复标签 / 外链 opener ----------
   两个 theme-color 时浏览器只认第一个，切主题后状态栏颜色不动；
   apple-touch-icon 重复是纯重复请求；target=_blank 缺 noreferrer 会泄露来源页。 */
const HEAD_PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
for (const page of HEAD_PAGES) {
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
  const themes = html.match(/<meta\b[^>]*name=["']theme-color["'][^>]*>/gi) || [];
  const apples = html.match(/<link\b[^>]*rel=["']apple-touch-icon["'][^>]*>/gi) || [];
  if (themes.length !== 1) fail(`${page} 的 theme-color 数量=${themes.length}（应恰好 1 条）`);
  if (apples.length > 1) fail(`${page} 的 apple-touch-icon 重复 ${apples.length} 条`);
  for (const m of html.matchAll(/<a\b[^>]*target=["']_blank["'][^>]*>/gi)) {
    const tag = m[0];
    if (!/rel=["'][^"']*noopener/.test(tag) || !/rel=["'][^"']*noreferrer/.test(tag)) fail(`${page} 外链缺少 noopener noreferrer：${tag.slice(0, 100)}`);
  }
}
{
  const chrome = fs.readFileSync(path.join(ROOT, 'site-chrome.js'), 'utf8');
  /* 公告分支允许 `var EN = isEn()` 这种局部变量；只有用了 EN 却没声明才红。 */
  if (/\bEN\b/.test(chrome) && !/\bvar\s+EN\s*=/.test(chrome)) fail('site-chrome.js 引用了未定义的 EN 全局（公告会静默失败）');
  const nf = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
  if (!/id=["']nfYear["']/.test(nf) || !/getFullYear\(\)/.test(nf)) fail('404.html 页脚年份没有动态更新');
}

/* ---------- 1b. 版本清单覆盖：带 ?v= 的每个 js 都必须进 bump_assets.py ----------
   项目吃过两次「文件改了但页面拿到旧缓存」的亏（supa-cloud.js 建了页面拿不到）。
   机制是 bump_assets.py 把被引用文件的内容摘要写进 ?v=，浏览器与 SW 都按 URL 缓存：
   某个 js 被 html 引用却不在 HASH_FILES / BUMP 里，改它版本号不动、缓存永不失效。 */
const bumpPy = fs.readFileSync(path.join(ROOT, 'bump_assets.py'), 'utf8');
const namesOf = (src) => [...String(src).matchAll(/'([^']+)'/g)].map((x) => x[1]);
const bumped = new Set(namesOf((bumpPy.match(/BUMP = \[([\s\S]*?)\]/) || [])[1]));
const hashed = new Set(namesOf((bumpPy.match(/HASH_FILES = \[([\s\S]*?)\]/) || [])[1]));
const referencedJs = [...tokens.keys()].filter((f) => f.endsWith('.js'));
const notBumped = referencedJs.filter((f) => !bumped.has(f));
if (notBumped.length) fail(`这些 js 带 ?v= 但没进 bump_assets.py 的 BUMP（改了不换版本）：${notBumped.join(', ')}`);
const notHashed = referencedJs.filter((f) => !hashed.has(f));
if (notHashed.length) fail(`这些 js 带 ?v= 但没进 HASH_FILES（改了不换版本）：${notHashed.join(', ')}`);
if (!notBumped.length && !notHashed.length) notes.push(`?v= 引用的 ${referencedJs.length} 个 js 都在版本清单里`);
const token = [...new Set([...tokens.values()].flatMap((s) => [...s]))];
if (token.length !== 1) fail(`全站 ?v= 不唯一：${token.join(' / ')}`);
else notes.push(`?v= 统一为 ${token[0]}`);

/* version.json 是给外部的「现在是哪一版」自检口，sw.js 的 VERSION 也跟它比。
   2026-11-29 真事故：bump 之后只提交了一部分文件，仓库里 version.json 还是旧值
   015d7d128508，页面 ?v= 与 sw.js 已是 eb80e6862d68 —— 线上自检口直接撒谎。 */
try {
  const vj = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  if (token[0] && String(vj.v || '') !== token[0]) {
    fail(`version.json v=${vj.v || '(空)'} 与页面 ?v=${token[0]} 不一致（多半是 bump 后没提交 version.json）`);
  } else if (token[0]) notes.push(`version.json = ${token[0]}`);
} catch (e) { fail('version.json 读不出 JSON：' + e.message); }

/* ---------- 3. Service Worker 版本 ---------- */
const swPath = path.join(ROOT, 'sw.js');
if (!fs.existsSync(swPath)) fail('sw.js 不存在');
else {
  const sw = fs.readFileSync(swPath, 'utf8');
  const ver = (sw.match(/var VERSION = '([^']+)';/) || [])[1];
  if (!ver) fail('sw.js 找不到 var VERSION');
  else if (token[0] && ver !== `satmath-${token[0]}`) fail(`sw.js VERSION=${ver} 未跟随构建令牌 satmath-${token[0]}（先跑 python3 bump_assets.py）`);
  else notes.push(`sw.js VERSION = ${ver}`);
  for (const f of [...sw.matchAll(/["']\.\/([^"']+)["']/g)].map((x) => x[1]).filter((x) => !x.endsWith('/')))
    if (!fs.existsSync(path.join(ROOT, f))) fail(`sw.js 预缓存文件不存在：${f}`);
  /* 语法级守卫：sw.js 一旦混进 git 冲突标记，浏览器注册直接 evaluation failed，
     整站离线缓存与旧缓存清理全哑——线上 2026-11-26 真发生过（提交 9bcf1bd 带进标记）。 */
  if (/^<<<<<<< /m.test(sw) || /^>>>>>>> /m.test(sw)) fail('sw.js 里有 git 冲突标记');
  else {
    try { new Function(sw); } catch (e) { fail(`sw.js 语法错误：${e.message}`); }
  }
}

/* ---------- 3b. 全站不许有 git 冲突标记 ---------- */
for (const f of fs.readdirSync(ROOT).filter((f) => /^\.(html|js|css)$/.test(path.extname(f) ? f : '') || /\.(html|js|css)$/.test(f))) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (/^<<<<<<< /m.test(src) && /^>>>>>>> /m.test(src)) fail(`${f} 里有 git 冲突标记`);
}

/* ---------- 4/5. 题库 ↔ 文本层 ---------- */
const ctx = { window: {}, console };
vm.createContext(ctx);
for (const f of ['data/questions.js', 'data/text.js', 'data/figures.js']) {
  if (!fs.existsSync(path.join(ROOT, f))) { fail(`${f} 不存在`); continue; }
  try { vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx); } catch (e) { fail(`${f} 执行报错：${e.message}`); }
}
const bank = ctx.window.TD_BANK;
const TEXT = ctx.window.TD_TEXT || {};
/* 选项图已全面矢量化：TD_CHOICE_GRAPHS[id][letter] 存在即视为该选项有图，不再要求裁图。 */
const CHOICE_GRAPHS = ctx.window.TD_CHOICE_GRAPHS || {};
const hasChoiceVector = (id, l) => !!(CHOICE_GRAPHS[id] && CHOICE_GRAPHS[id][l]);
if (!bank || !Array.isArray(bank.questions)) fail('data/questions.js 没产出 window.TD_BANK.questions');
else {
  const q = bank.questions;
  const ids = new Set(q.map((x) => x.id));
  const tIds = new Set(Object.keys(TEXT));
  const miss = [...ids].filter((id) => !tIds.has(id));
  const orph = [...tIds].filter((id) => !ids.has(id));
  if (miss.length) fail(`题库有 ${miss.length} 条没有文本层：${miss.slice(0, 5).join(', ')}`);
  if (orph.length) fail(`文本层有 ${orph.length} 条不在题库：${orph.slice(0, 5).join(', ')}`);
  if (ids.size !== q.length) fail(`题库 id 重复：${q.length} 条 / ${ids.size} 个唯一`);

  const seenImg = new Map();
  const checkImg = (src, where) => {
    if (!src || /^(http|data:)/.test(src)) return;
    const p = String(src).replace(/^\//, '');
    if (seenImg.has(p)) return;
    seenImg.set(p, where);
    if (!fs.existsSync(path.join(ROOT, p))) fail(`图片不存在：${where} → ${p}`);
  };
  const LETTERS = ['A', 'B', 'C', 'D'];
  let mcqBlank = 0, ansBad = 0;
  const figNoCrop = [];
  for (const it of q) {
    checkImg(it.image, it.id);
    const t = TEXT[it.id] || {};
    checkImg(t.image, `${it.id}.text`);
    if (it.type === 'mcq') {
      const ch = t.choices || {};
      const filled = LETTERS.filter((l) => String(ch[l] || '').trim());
      const figList = Array.isArray(t.figure) ? t.figure : [];
      const hasImg = !!(it.image || t.image);
      if (!filled.length && !figList.length && !hasImg) { mcqBlank++; fail(`mcq 既无选项文本也无题图：${it.id}`); }
      if (filled.length) {
        const idx = 'ABCD'.indexOf(String(it.answer).trim().charAt(0).toUpperCase());
        if (!(idx >= 0 && idx < filled.length)) { ansBad++; if (ansBad <= 5) fail(`mcq 答案越界：${it.id} answer=${it.answer} 有效选项=${filled.length}`); }
      }
      for (const l of figList) if (!hasImg && !hasChoiceVector(it.id, l)) figNoCrop.push(`${it.id}:${l}`);
    } else if (it.type === 'grid') {
      /* grid-in 的标准答案可以是 answer（字母无关）或 value（分数/小数/备选，见 grade-core.js acceptedValues） */
      const key = [it.answer, it.value].some((x) => x !== null && x !== undefined && String(x).trim() !== '');
      if (!key) { ansBad++; if (ansBad <= 5) fail(`grid 无标准答案（answer/value 皆空）：${it.id}`); }
    }
  }
  if (figNoCrop.length) fail(`figure 声明既无矢量图也无整图兜底：${figNoCrop.slice(0, 5).join(', ')}`);
  notes.push(`题库 ${q.length} 题（唯一 id ${ids.size}）；文本层 ${tIds.size} 条；引用图片 ${seenImg.size} 个；mcq 空选项 ${mcqBlank} / 答案异常 ${ansBad}`);
}

/* ---------- 输出 ---------- */
for (const n of notes) console.log('INFO ', n);
if (!fails.length) { console.log('\nPASS  静态自检全绿'); process.exit(0); }
console.log(`\nFAIL  ${fails.length} 项`);
for (const f of fails) console.log('  -', f);
process.exit(1);
