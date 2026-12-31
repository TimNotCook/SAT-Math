'use strict';
/* 换行分隔的联立式选项（2026-12-31）
 *
 * 讲义里有三道题的选择项原书是「左侧大括号 + 上下两行」：
 *   JY1-016  x = 3 / y = 5
 *   JY1-036  7.35d + 6.2s ≤ 300 / d ≥ 2s
 *   JY1-045  y < x / y ≤ 4
 * 题库把它们存成带 `\n` 的一行串。以前 fmtChoice 只认 ";" 和 "→" 分段，换行原样
 * 交给 fmtMath；官考皮肤又把 .drill-choice-text 设成 white-space:normal，换行被折叠，
 * 于是 "7.35d + 6.2s ≤ 300" 与 "d ≥ 2s" 连成 "≤ 300 d ≥ 2s"，选项看起来像错题。
 * 这里锁：这三道题必须走系统分支（大括号 + 两条），且普通两行文案不被误套。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadWindow(file) {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  return ctx.window;
}

const FIG = loadWindow('figures.js').TD_FIG;
const JYBANK = loadWindow('data/jiangyi.js').JY_BANK;
const BY_ID = Object.fromEntries(JYBANK.map((q) => [q.id, q]));

const NL_SYSTEMS = ['JY1-016', 'JY1-036', 'JY1-045'];

/* fmtMath 会把 < > 等转成实体，比较前先还原，免得断言被转义骗过 */
function decode(html) {
  return String(html)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&ge;/g, '≥').replace(/&le;/g, '≤').replace(/&nbsp;/g, ' ');
}

test('换行分隔的联立式选项渲染成大括号 + 两条式子', () => {
  for (const id of NL_SYSTEMS) {
    const q = BY_ID[id];
    assert.ok(q, `${id} 不在讲义题库里`);
    const LETTERS = ['A', 'B', 'C', 'D'];
    for (let i = 0; i < 4; i++) {
      const L = LETTERS[i];
      const raw = Array.isArray(q.choices) ? q.choices[i] : q.choices[L];
      assert.ok(/\n/.test(raw), `${id} ${L} 原始数据应含换行：${JSON.stringify(raw)}`);
      const html = FIG.fmtChoice(raw, id);
      assert.match(html, /td-choice-system/, `${id} ${L} 应是联立式`);
      assert.match(html, /td-choice-brace/, `${id} ${L} 应带大括号`);
      assert.equal((html.match(/td-choice-eq/g) || []).length, 2, `${id} ${L} 应是两条式子`);
      // 两行顺序不能颠倒或合并：第一行 = 换行前，第二行 = 换行后
      const parts = raw.split('\n').map((x) => x.trim());
      const eqs = [...html.matchAll(/class="td-choice-eq">([\s\S]*?)<\/span>/g)].map((m) => m[1]);
      assert.equal(eqs.length, 2, `${id} ${L} 解析出的式子数不对`);
      const t0 = decode(eqs[0].replace(/<[^>]+>/g, '')).trim();
      const t1 = decode(eqs[1].replace(/<[^>]+>/g, '')).trim();
      const norm = (x) => decode(x).replace(/\s+/g, '');
      assert.ok(norm(t0).startsWith(norm(parts[0]).slice(0, 4)) || norm(t0).includes(norm(parts[0])),
        `${id} ${L} 第一条式子不对：${t0} vs ${parts[0]}`);
      assert.ok(t1.length > 0 && t1 !== t0, `${id} ${L} 第二条式子不对：${t1}`);
    }
  }
});

test('JY1-036 的两行不会被拼成一行（"300 d ≥ 2s" 这种读法必须消失）', () => {
  const ch = BY_ID['JY1-036'].choices;
  const html = FIG.fmtChoice(Array.isArray(ch) ? ch[0] : ch.A, 'JY1-036');
  const plain = decode(html).replace(/<[^>]+>/g, '|');
  assert.match(plain, /300\|+\s*d\s*≥\s*2s/, `第一条应以 300 结束、第二条以 d ≥ 2s 开头：${plain}`);
  assert.ok(!/300\s+d\s*≥/.test(plain), '不许把 300 与 d 拼在同一行');
});

test('普通两行文案不被误套成大括号（没有比较符就退回 fmtMath）', () => {
  const samples = [
    'Some option text\nwith a second line',
    'none of the above\n(no equation)',
  ];
  for (const raw of samples) {
    const html = FIG.fmtChoice(raw, 'FAKE-001');
    assert.ok(!/td-choice-system/.test(html), `不该套大括号：${JSON.stringify(raw)}`);
  }
});

test('一行里带比较符但只有一行的选项保持原样', () => {
  const html = FIG.fmtChoice('x + y ≤ 10', 'FAKE-002');
  assert.ok(!/td-choice-system/.test(html));
});
