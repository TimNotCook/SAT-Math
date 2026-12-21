/* test/tools-hygiene.test.js — 回归脚本仓库卫生
 *
 * 背景：tools/ 一度堆到 103 个脚本，其中 43 个是「写完跑一次就再没人碰」的
 * 一次性真机探针（含一个会直接改 exam.js 解冲突的临时脚本）。它们不被任何
 * workflow、package.json、文档或其它脚本引用，等于既不在跑、也没人知道怎么跑。
 * 2026-12-21 清掉 6298 行，这里钉两条闸门防止再堆回来：
 *   ① 脚本总数只降不升；
 *   ② 每个脚本都必须有入口（被 CI / npm scripts / 文档 / 其它脚本提到）。
 *
 * 口径说明：这里用 execSync 取跟踪清单（顺带满足「用真实进程而不是读源码
 * 字符串断言」的取向），只看「有没有入口」，不判断脚本内容对不对。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const TOOLS = path.join(ROOT, 'tools');

/* 2026-12-21：103 → 60（删 43 个零引用探针后）。只许降，不许再涨。
   同日 +1：main 侧新并进来的 tools/dead_code_guard.mjs（死物体检，已在 CI 静态层跑），
   所以现值 61。要加新脚本仍须先合并或删掉等量的旧脚本。
   同日 +1 → 62：tools/css_shots.mjs（改 CSS 前后逐字节比对 24 张截图，
   是 !important 治理唯一的验收手段，见 COORD/audits/2026-12-21-important-audit.md）。 */
const MAX_SCRIPTS = 62;
const MAX_VERIFY = 22;

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (/\.(mjs|js|py|sh)$/.test(ent.name)) out.push(p);
  }
  return out;
}

const scripts = walk(TOOLS);
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

test('tools 脚本数量只降不升', () => {
  assert.ok(scripts.length <= MAX_SCRIPTS,
    `tools 下已有 ${scripts.length} 个脚本（上限 ${MAX_SCRIPTS}）。要加新脚本请先合并或删掉等量的旧脚本。`);
  const verify = scripts.filter((f) => /\/verify_[^/]+\.mjs$/.test(f));
  assert.ok(verify.length <= MAX_VERIFY,
    `verify_*.mjs 有 ${verify.length} 个（上限 ${MAX_VERIFY}）：一次性探针不要提交，结论写进测试或 COORD/audits。`);
});

test('每个 tools 脚本都有入口：CI / npm scripts / 文档 / 其它脚本', () => {
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
  const files = tracked.filter((f) => fs.existsSync(path.join(ROOT, f)))
    .filter((f) => /\.(mjs|js|py|sh|json|yml|yaml|md)$/.test(f));
  const corpus = files.map((f) => ({ f, s: fs.readFileSync(path.join(ROOT, f), 'utf8') }));
  const orphan = [];
  for (const p of scripts) {
    const base = path.basename(p);
    const stem = base.replace(/\.\w+$/, '');
    const stemRe = new RegExp('(^|[^\\w-])' + stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\.\\w+)?([^\\w-]|$)');
    const hit = corpus.some((c) => c.f !== rel(p) && (c.s.includes(base) || stemRe.test(c.s)));
    if (!hit) orphan.push(rel(p));
  }
  assert.deepEqual(orphan, [],
    '这些脚本没有任何入口（CI / npm scripts / tools/README.md / 其它脚本都没提到），要么接线，要么删掉：\n  ' + orphan.join('\n  '));
});

test('tools 里不许留会改产品文件的临时脚本', () => {
  /* 历史事故：tools/fix_conflict_markers.py 会直接重写 exam.js 解冲突标记，
     留在仓库里等于给「手滑跑一下」准备了一把剪刀。 */
  const offenders = scripts.filter((p) => {
    const s = fs.readFileSync(p, 'utf8');
    return /io\.open\([^)]*['"]exam\.js['"]/.test(s) || /writeFileSync\([^)]*['"](?:exam|drill)\.js['"]/.test(s);
  }).map(rel);
  assert.deepEqual(offenders, [], '这些脚本会直接改产品源码：' + offenders.join(', '));
});
