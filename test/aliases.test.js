/* 重复题干 alias 与内容缺口台账的守门测试：
   - aliases 不许有链（alias 指向的还得是 canonical）
   - alias 双方都得真实存在于题库/讲义
   - canonical 优先级不许倒挂（U > JY > TD > SP/SR）
   - content-gaps 的状态只允许四档 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
function load(file, key) {
  const sandbox = { window: {} };
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  new Function('window', src)(sandbox.window);
  return sandbox.window[key];
}

const ALIAS = load('data/aliases.js', 'TD_ALIAS');
const BANK = load('data/questions.js', 'TD_BANK').questions;
const TEXT = load('data/text.js', 'TD_TEXT');
const JYBANK = fs.existsSync(path.join(ROOT, 'data/jiangyi.js')) ? load('data/jiangyi.js', 'JY_BANK') : [];
const ids = new Set([...BANK.map(q => q.id), ...JYBANK.map(q => q.id)]);

function rank(id) {
  /* R03-/R04-（03/04 册逐字重录）与 U 同级：同组并列时按 id 字典序取 R 为 canonical
     （"R03-…" < "U2-…"）——这样旧 U2 卷、旧 SP2 录的副本都归到新录，且 rank 不倒挂。 */
  if (/^R\d\d-/.test(id)) return 0;
  if (/^U\d/.test(id)) return 0;
  if (/^JY4-/.test(id)) return 3;   /* JY4 = Unit4 教材原题子组，正式家在 TD 教材侧 */
  if (/^JY/.test(id)) return 1;
  if (/^TD/.test(id)) return 2;
  return 3;
}

test('alias 无链、双方都在题库里', () => {
  for (const [from, to] of Object.entries(ALIAS)) {
    assert.ok(ids.has(from), `alias 源不存在：${from}`);
    assert.ok(ids.has(to), `alias 目标不存在：${to}`);
    assert.ok(!ALIAS[to], `alias 成链：${from} -> ${to} -> ${ALIAS[to]}（目标必须是 canonical）`);
  }
});

/* Unit 4 那 9 道已从题目侧撤出、改挂讲义复习 JY4「教材原题」子组（练习册 P200–207）。
   口径（Tim 2026-11-25）：8 道 dup 的 canonical 一律回 TD 教材侧，U4 副本标 dup；
   所以 U4 → TD 是**唯一允许**的优先级倒挂，其他倒挂一律报错。 */
const JY4_ALLOW = /^U4-0\d$/;

test('canonical 优先级不倒挂（JY4 教材原题例外）', () => {
  for (const [from, to] of Object.entries(ALIAS)) {
    if (JY4_ALLOW.test(from)) {
      assert.ok(/^TD-4[12]-/.test(to), `JY4 教材原题只能归并到 TD-41/42：${from} -> ${to}`);
      continue;
    }
    assert.ok(rank(to) <= rank(from), `优先级倒挂：${from}(${rank(from)}) -> ${to}(${rank(to)})`);
  }
});

test('content-gaps 状态四档且 id 存在', () => {
  const f = path.join(ROOT, 'data/content-gaps.json');
  if (!fs.existsSync(f)) return;
  const gaps = JSON.parse(fs.readFileSync(f, 'utf8')).gaps;
  const allowed = ['已修复', '已定案、不补', '待修', '待核', '原页缺印', '已核无缺'];
  for (const g of gaps) {
    assert.ok(allowed.includes(g.status), `状态非法：${g.id} ${g.status}`);
    assert.ok(ids.has(g.id), `缺口指向的题不存在：${g.id}`);
  }
});


test('所有同题干副本都已归并（dup-splits 明确拆分的组除外）', () => {
  const norm = s => String(s || '')
    .replace(/[\u2018\u2019\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const splits = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dup-splits.json'), 'utf8')).sets;
  const groups = new Map();
  const add = (q) => {
    const stem = norm((TEXT[q.id] || {}).stem || q.stem);
    if (!stem) return;
    const arr = groups.get(stem) || [];
    arr.push(q.id);
    groups.set(stem, arr);
  };
  BANK.forEach(add);
  JYBANK.forEach(add);
  let checked = 0;
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    /* dup-splits 里明确拆开的题各自成家，不要求互相 alias。 */
    if (splits.some(set => ids.some(id => set.includes(id)))) continue;
    const canon = new Set(ids.map(id => {
      let to = id, guard = 0;
      while (ALIAS[to] && guard++ < 8) to = ALIAS[to];
      return to;
    }));
    assert.strictEqual(canon.size, 1, `同题干未归并：${ids.join('、')}`);
    checked++;
  }
  assert.ok(checked > 0, '测试前提：题库里应有可检查的同题干组');
});

test('同题干但选项数值不同的变体不得归并', () => {
  /* 题干同为通用问法（如“For the exponential function f…”）时，单靠题干会把
     不同数字变体误并；这里锁住两道已确认的变体，防止重生成时再犯。 */
  assert.strictEqual(ALIAS['TD-33-16'], undefined, 'TD-33-16 与 JY3-097 选项数值不同，不能 alias');
  assert.strictEqual(ALIAS['JY2-049'], undefined, 'JY2-049 与 R03-123 直方图变体不同，不能 alias');
  const byId = new Map([...BANK, ...JYBANK].map(q => [q.id, q]));
  const q = byId.get('TD-33-16'); const j = byId.get('JY3-097');
  assert.ok(q && j, '两道变体题都应存在');
  assert.notDeepStrictEqual((TEXT[q.id] || {}).choices, Object.fromEntries(j.choices.map((v, i) => ['ABCD'[i], v])));
});

test('alias 双方都有具体选项时，纯数值正确答案必须一致', () => {
  const byId = new Map([...BANK, ...JYBANK].map(q => [q.id, q]));
  const choicesOf = (q) => {
    const t = TEXT[q.id] || {};
    const c = t.choices || (Array.isArray(q.choices) && q.choices.length >= 4
      ? Object.fromEntries(q.choices.map((v, i) => ['ABCD'[i], v])) : null);
    if (!c) return null;
    const vals = Object.values(c).filter(v => String(v || '').trim());
    return vals.length >= 2 ? c : null;
  };
  for (const [from, to] of Object.entries(ALIAS)) {
    const a = byId.get(from), b = byId.get(to);
    if (!a || !b) continue;
    const ac = choicesOf(a), bc = choicesOf(b);
    if (!ac || !bc) continue;
    const av = Number(String(ac[a.answer] == null ? '' : ac[a.answer]).replace(/[,$\s]/g, ''));
    const bv = Number(String(bc[b.answer] == null ? '' : bc[b.answer]).replace(/[,$\s]/g, ''));
    if (Number.isFinite(av) && Number.isFinite(bv)) {
      assert.strictEqual(av, bv, `alias 正确答案数值不同：${from}=${av} -> ${to}=${bv}`);
    }
  }
});

test('alias 双方的数值答案不能相差超过 0.5%', () => {
  const byId = new Map([...BANK, ...JYBANK].map(q => [q.id, q]));
  const numeric = (q) => {
    let v = q.value;
    if (v == null) v = q.answer;
    const s = String(v == null ? '' : v).trim().replace(/,/g, '');
    return /^[+-]?\d+(?:\.\d+)?$/.test(s) ? Number(s) : null;
  };
  for (const [from, to] of Object.entries(ALIAS)) {
    const a = numeric(byId.get(from)), b = numeric(byId.get(to));
    if (a == null || b == null) continue;
    const tolerance = Math.max(1e-4, Math.abs(b) * 0.005);
    assert.ok(Math.abs(a - b) <= tolerance, `alias 数值答案不一致：${from}=${a} -> ${to}=${b}`);
  }
});
