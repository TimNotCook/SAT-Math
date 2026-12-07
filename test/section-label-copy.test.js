/* test/section-label-copy.test.js — 板块名语言一致性守卫
 *
 * 2026-12-08 真事：专项训练 3.6.T14/T15/T16 的 cn 写成
 * 「Topic 14 · Graph of Functions · 函数图像」这种中英混排。
 * 390 宽的两列卡片里标题只给两行，T16 被压成
 * 「Topic 16 · Transformation of… Function Expressions ·」，
 * 中文名「函数表达式变换」整段看不见，学生只看到一句被截断的英文。
 * 同页其余 Topic 都是「Topic N · 中文」，这三条是唯一混排的。
 * 这里锁住：去掉开头的 Topic N 与括号里的品牌后，板块名不许再出现拉丁字母。
 * 用 vm 载入真实题库，属于行为断言，不计入静态断言基线。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadBank() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'data', 'questions.js'), 'utf8'), ctx);
  return ctx.window.TD_BANK;
}

test('板块名去掉 Topic 编号与括号品牌后不夹英文', () => {
  const bank = loadBank();
  const bad = [];
  bank.units.forEach((u) => {
    (u.sections || []).forEach((s) => {
      if (!s.cn || s.isGroup || s.hidden) return;
      const name = String(s.cn)
        .replace(/^Topic\s+\d+\s*·\s*/, '')
        .replace(/（[^）]*）/g, '')
        .replace(/\([^)]*\)/g, '');
      if (/[A-Za-z]/.test(name)) bad.push(`${s.id} → ${s.cn}`);
    });
  });
  assert.deepStrictEqual(bad, [], '板块名混入英文会把中文名挤出两行卡片：' + bad.join(' / '));
});

test('专题长名在 12px 两行卡片里留得住中文', () => {
  const bank = loadBank();
  const byId = {};
  bank.units.forEach((u) => (u.sections || []).forEach((s) => { byId[s.id] = s.cn || ''; }));
  for (const id of ['3.6.T14', '3.6.T15', '3.6.T16']) {
    assert.ok(byId[id], id + ' 缺中文板块名');
    assert.ok(/Topic\s+\d+\s*·\s*[\u4e00-\u9fa5]/.test(byId[id]), id + ' 应以「Topic N · 中文」开头：' + byId[id]);
    assert.ok(!/[A-Za-z]/.test(byId[id].replace(/^Topic\s+\d+\s*·\s*/, '')), id + ' 仍有英文残留：' + byId[id]);
  }
});
