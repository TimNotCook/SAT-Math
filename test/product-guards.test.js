/* test/product-guards.test.js — 两条产品级硬规则的闸门「真的会红」
 *
 * 用户对本站的两条硬要求：
 *   1) 同一时刻只允许一层交互性浮层；
 *   2) 无质量损失时体积只减不增。
 *
 * 对应闸门：tools/verify_one_layer.mjs（真浏览器数层数）、
 *           tools/size_budget.mjs（构建后比体积）。
 *
 * 这里不读源码猜行为：在临时目录造一套假产物，真跑体积闸门，
 * 断言「持平 → 过」「JS 涨 3% → 红」「--update 重设后 → 又过」。
 * 单层闸门要开浏览器，单测里不跑，改由 CI 的 PR 网关执行；
 * 这里只钉住它没被从 CI 摘掉。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const BUDGET = path.join(ROOT, 'tools/size_budget.mjs');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function makeSite(dir, { jsBytes, cssBytes }) {
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.js'), 'x'.repeat(jsBytes));
  fs.writeFileSync(path.join(dir, 'styles.css'), 'y'.repeat(cssBytes));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>t</title>');
  fs.writeFileSync(path.join(dir, 'logo.png'), Buffer.alloc(64, 1));
  return dir;
}

function run(args) {
  try {
    return { code: 0, out: execFileSync(process.execPath, [BUDGET, ...args], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' }) };
  } catch (e) {
    return { code: e.status, out: String(e.stdout || '') + String(e.stderr || '') };
  }
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'size-budget-'));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} });

test('体积闸门：与基线持平通过，JS 涨 3% 必红，--update 后重新通过', () => {
  const site = makeSite(path.join(TMP, 'site'), { jsBytes: 400_000, cssBytes: 80_000 });
  const base = path.join(TMP, 'baseline.json');

  /* 第一次跑没有基线 → 写基线并以 0 退出（不是直接判红） */
  const first = run(['--site', site, '--baseline', base]);
  assert.strictEqual(first.code, 0, `没有基线时应建立基线：${first.out}`);
  assert.ok(fs.existsSync(base), '基线文件没有写出来');

  /* 原样再跑：必须 PASS */
  const same = run(['--site', site, '--baseline', base]);
  assert.strictEqual(same.code, 0, `同一套产物应通过：${same.out}`);
  assert.match(same.out, /PASS 体积闸门/);

  /* JS 涨 3%（超过 1% 容差）：必须红，且指出是 js */
  fs.writeFileSync(path.join(site, 'a.js'), 'x'.repeat(412_000));
  const fat = run(['--site', site, '--baseline', base]);
  assert.strictEqual(fat.code, 1, `JS 涨 3% 必须失败：${fat.out}`);
  assert.match(fat.out, /js 原始体积/);
  assert.match(fat.out, /FAIL 体积闸门/);

  /* --update 明确重设后才允许再通过（逼人留下「为什么涨」的记录） */
  const upd = run(['--site', site, '--baseline', base, '--update']);
  assert.strictEqual(upd.code, 0, `--update 应重设基线：${upd.out}`);
  const after = run(['--site', site, '--baseline', base]);
  assert.strictEqual(after.code, 0, `重设后应通过：${after.out}`);
});

test('体积闸门：产物目录不存在时不是静默通过', () => {
  const r = run(['--site', path.join(TMP, 'nope'), '--baseline', path.join(TMP, 'b2.json')]);
  assert.strictEqual(r.code, 2, '没有产物目录应以 2 退出，而不是假装 PASS');
  assert.match(r.out, /没有找到产物目录/);
});

test('仓库里的基线是真的构建产物基线，不是空壳', () => {
  const base = JSON.parse(read('tools/size-baseline.json'));
  assert.ok(base.budget, '基线缺少 budget');
  for (const k of ['total', 'js', 'css', 'html', 'image', 'font', 'other']) {
    assert.ok(base.budget[k] && base.budget[k].raw > 0, `基线缺少 ${k} 的原始体积`);
  }
  assert.ok(base.budget.total.files > 50, '基线文件数明显不对，像被清空过');
  assert.ok(base.budget.total.raw > 1_000_000 && base.budget.total.raw < 8_000_000, '总原始体积不在合理区间');
});

test('单层浮层闸门与体积闸门仍被 CI 真正调用', () => {
  const ci = read('.github/workflows/pages-deploy.yml');
  assert.ok(ci.includes('node tools/size_budget.mjs --site _site'), 'CI 不再跑体积闸门');
  assert.ok(ci.includes('node tools/verify_one_layer.mjs'), 'CI 不再跑单层浮层闸门');
  const layers = ['td-acct-layer', 'fbPanel', 'questionNav', 'bbModalLayer', 'bbCalcPanel', 'tdScratchLayer', 'imgImportPanel'];
  const one = read('tools/verify_one_layer.mjs');
  for (const id of layers) assert.ok(one.includes(`'${id}'`), `单层闸门漏了 ${id}`);
});
