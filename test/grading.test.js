'use strict';
/* SAT-Math 判分回归测试（零外部依赖）
 *
 * 边界与参数顺序依据（读源码得出，不是猜）：
 *   app-core.js:211-213  acceptedValues(q).some(a => sameExact(a,x) || sameTol(a,x))
 *     - a = acceptedValues(q) 里的值 = 题库标准答案
 *     - x = parseNum(gridEntry(v)) = 学生填入的答案
 *   => sameTol(a, b) 的第一个参数是【标准答案】，第二个是【学生答案】。
 *   exam-core.js:120-121 的调用顺序与此处完全一致。
 * 所以 1% 容差的基准必须是第一个参数 a。若改成以 b（学生答案）为基准，
 * 「标准答案 100 / 学生 99」会被误判为错、「学生 101.01」会被误判为对。
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
const GRADE_SRC = fs.readFileSync(path.join(ROOT, 'grade-core.js'), 'utf8');

/* 判分唯一实现已抽到 grade-core.js（window.TDGrade）；本测试直接加载它，
   测到的就是线上真实的源码实现。app-core/exam-core 仅委托，不再各持拷贝。 */
function loadGradingHelpers() {
  const context = { Math, String, Number, Array, RegExp, isFinite, Object, window: {} };
  vm.createContext(context);
  vm.runInContext(GRADE_SRC, context, { filename: 'grade-core.js' });
  const G = context.window.TDGrade;
  assert.ok(G && G.isCorrect, 'grade-core.js 未能暴露 window.TDGrade');
  return G;
}
const G = loadGradingHelpers();

/* 完整加载 app-core.js 的冒烟沙箱：验证修复后的判分函数在真实装配路径里可用。 */
function loadFullApp() {
  const sandbox = {
    window: {
      TD_BANK: { questions: [], units: [] },
      addEventListener() {}
    },
    location: { search: '' },
    localStorage: {
      _v: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._v, k) ? this._v[k] : null; },
      setItem(k, v) { this._v[k] = String(v); }
    },
    URLSearchParams,
    URL,
    console
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  /* app-core.js 的判分块已委托到 window.TDGrade：先装载 grade-core.js 再跑全量装配。 */
  vm.runInContext(GRADE_SRC, sandbox, { filename: 'grade-core.js' });
  vm.runInContext(SRC, sandbox, { filename: 'app-core.js' });
  return sandbox.window.TD_APP;
}

/* ---------------- gridEntry ---------------- */
describe('gridEntry：答题卡 5/6 字符格规则', () => {
  const cases = [
    ['普通整数', '3500', '3500'],
    ['负分数', '-14/15', '-14/15'],
    ['小数', '12.5', '12.5'],
    ['空串拒绝', '', null],
    ['逗号拒绝', '3,500', null],
    ['美元符号拒绝', '$5', null],
    ['字母拒绝', '12a', null],
    ['5 位超限（6 位数字）', '123456', null],
    ['含负号 6 位超限（-123456）', '-123456', null],
    /* 单文本框 maxlength=6，学生多打一个尾随 0 属于常见误输入；数值等价，不能判错。 */
    ['尾随零超格 176.00', '176.00', '176'],
    ['尾随零超格 208.00', '208.00', '208'],
    ['负号尾随零 -176.00', '-176.00', '-176'],
    ['无小数的尾随零不动 1760', '1760', '1760'],
    ['答案本身 6 字符 0.0024 剥前导零', '0.0024', '.0024'],
    ['前导零剥掉 0.0625', '0.0625', '.0625'],
    ['负号带前导零但已在格内 -0.625', '-0.625', '-0.625'],
    ['null 输入', null, null],
    ['首尾空白被裁剪', '  3500  ', '3500'],
    /* 粘贴/输入法带出来的「看起来是负号」的字符：U+2212 减号、en/em dash、
       零宽字符、BOM。判分不能因为这些把对的答案判错。 */
    ['U+2212 减号', '\u22125', '-5'],
    ['en dash 负分数', '\u201314/15', '-14/15'],
    ['em dash', '\u20145', '-5'],
    ['零宽字符夹在中间', '5\u200b0', '50'],
    ['BOM 前缀', '\ufeff-5', '-5']
  ];
  for (const [label, input, expected] of cases) {
    test(label, () => assert.equal(G.gridEntry(input), expected));
  }
});

/* ---------------- parseNum ---------------- */
describe('parseNum：字符串 → 数值', () => {
  const cases = [
    ['整数 3500', '3500', 3500],
    ['负真分数 -14/15', '-14/15', -14 / 15],
    ['正分数 1/2', '1/2', 0.5],
    ['小数 .5', '.5', 0.5],
    ['Unicode 负号 −3', '−3', -3],
    ['En dash 负号 –3', '–3', -3],
    ['首尾空白', '  42  ', 42],
    ['空串 → null', '', null],
    ['非法文本 → null', 'abc', null],
    ['分母为 0 → null', '1/0', null],
    ['null 输入 → null', null, null]
  ];
  for (const [label, input, expected] of cases) {
    test(label, () => assert.equal(G.parseNum(input), expected));
  }
});

/* ---------------- acceptedValues ---------------- */
describe('acceptedValues：标准答案多解解析', () => {
  test('value 与 answer 的分隔多解全部纳入', () => {
    assert.deepEqual(Array.from(G.acceptedValues({ value: '0.5', answer: '1/2, .5 or 3/6' })), [0.5]);
  });
  test('无效答案被过滤，不留 null', () => {
    assert.deepEqual(Array.from(G.acceptedValues({ value: '', answer: 'abc; 1/0' })), []);
  });
  /* 回归：value 里写成等价形式串（题库真实形态）时，整串 parseNum 会失败，
     结果这道题任何输入都判错。value 必须按 [,;|] / or 拆开逐个解析。 */
  test('value 内的等价形式串（| 分隔）全部纳入', () => {
    assert.deepEqual(Array.from(G.acceptedValues({ value: '59/9 | 6.555 | 6.556', answer: null })),
      [59 / 9, 6.555, 6.556]);
  });
  test('value 内的 or 备选全部纳入', () => {
    assert.deepEqual(Array.from(G.acceptedValues({ value: '-192 or -204', answer: null })), [-192, -204]);
  });
  test('value 多解时，任一形式都能判对', () => {
    const q = { type: 'grid', value: '1/16 or .0625', answer: null };
    assert.equal(G.isCorrect(q, '1/16'), true);
    assert.equal(G.isCorrect(q, '.0625'), true);
    assert.equal(G.isCorrect(q, '.06'), false);
  });
});

/* ---------------- sameExact ---------------- */
describe('sameExact：精确比较的 1e-9 相对边界', () => {
  test('完全相同 → true', () => assert.equal(G.sameExact(1, 1), true));
  test('差值 5e-10（<= 1e-9）→ true', () => assert.equal(G.sameExact(1, 1 + 5e-10), true));
  test('差值 2e-9（> 1e-9）→ false', () => assert.equal(G.sameExact(1, 1 + 2e-9), false));
  test('大数 1000：容差按 1e-9*1000 放大，5e-7 → true', () =>
    assert.equal(G.sameExact(1000, 1000 + 5e-7), true));
  test('大数 1000：2e-6 超容差 → false', () =>
    assert.equal(G.sameExact(1000, 1000 + 2e-6), false));
  test('任一为空 → false', () => {
    assert.equal(G.sameExact(null, 1), false);
    assert.equal(G.sameExact(1, null), false);
  });
});

/* ---------------- sameBox：College Board 官方答题卡口径 ----------------
   官方 SAT Test Directions «Student-Produced Responses» 没有 1% 容差：
     · 正数 5 格 / 负数 6 格；
     · 2/3 认 2/3、.6666、.6667、0.666、0.667，不认 .66、.67、.666（没填满）；
     · 小数放不下时 truncate or round at the fourth digit；
     · 混合数必须化假分数（3 1/2 → 7/2 或 3.5）。
   调用约定：sameBox(标准答案值, 学生输入原文)。 */
const BOX_CASES = [
  /* —— 官方 Examples 表逐条 —— */
  ['2/3 认 2/3', 2 / 3, '2/3', true],
  ['2/3 认 .6666（4 位截断，填满 5 格）', 2 / 3, '.6666', true],
  ['2/3 认 .6667（4 位四舍五入）', 2 / 3, '.6667', true],
  ['2/3 认 0.666（3 位截断，前导 0 占格）', 2 / 3, '0.666', true],
  ['2/3 认 0.667（3 位四舍五入）', 2 / 3, '0.667', true],
  ['2/3 不认 .66（没填满）', 2 / 3, '.66', false],
  ['2/3 不认 0.66', 2 / 3, '0.66', false],
  ['2/3 不认 .67（3 位四舍五入但只打 2 位）', 2 / 3, '.67', false],
  ['2/3 不认 0.67', 2 / 3, '0.67', false],
  ['2/3 不认 .666（本该 0.666）', 2 / 3, '.666', false],
  ['3.5 认 3.50', 3.5, '3.50', true],
  ['3.5 认 7/2（混合数化假分数）', 3.5, '7/2', true],
  ['3.5 不认 3 1/2', 3.5, '3 1/2', false],
  ['-1/3 认 -.3333', -1 / 3, '-.3333', true],
  ['-1/3 认 -0.333（负号占一格后填满 6 格）', -1 / 3, '-0.333', true],
  ['-1/3 不认 -.33', -1 / 3, '-.33', false],
  /* —— 取消 1% 容差后的硬边界 —— */
  ['152 输 153 → 错（无百分比容差）', 152, '153', false],
  ['3500 输 3507 → 错', 3500, '3507', false],
  ['100 输 101 → 错', 100, '101', false],
  ['100 输 99 → 错', 100, '99', false],
  ['0.5 输 0.505 → 错', 0.5, '0.505', false],
  ['100 输 100 → 对', 100, '100', true],
  ['0 输 0 → 对', 0, '0', true],
  ['0 输 0.0001 → 错', 0, '0.0001', false],
  ['0.0625 输 .0625 → 对（前导零省略是等价写法）', 0.0625, '.0625', true],
  /* —— 格子打不满的真实形状：整数位吃掉格数后按 0 位小数舍入 —— */
  ['1234.5 输 1235 → 对（只装得下整数位）', 1234.5, '1235', true],
  ['1234.5 输 1234 → 对（同一精度的截断）', 1234.5, '1234', true],
  ['1234.5 输 1236 → 错', 1234.5, '1236', false],
  ['16.875 输 16.88 → 对（2 位填满）', 16.875, '16.88', true],
  ['16.875 输 16.9 → 错（本可打 16.88）', 16.875, '16.9', false],
  ['250/3 输 83.33 → 对', 250 / 3, '83.33', true],
  ['250/3 输 83.3 → 错（没填满）', 250 / 3, '83.3', false],
  ['空标准 → false', null, '5', false],
  ['空输入 → false', 5, null, false]
];

describe('sameBox：官方答题卡判定（登记位 + 截断/舍入）', () => {
  for (const [label, key, entry, expected] of BOX_CASES) {
    test(label, () => assert.equal(G.sameBox(key, entry), expected));
  }
});

/* 变异定向加固：证明上面的断言真能在缺陷注入后变红。 */
describe('变异加固：官方口径的四类畏惧缺陷必须被杀死', () => {
  const mutants = {
    '① 退回 1% 相对容差': (key, entry) =>
      key != null && entry != null &&
      Math.abs(key - Number(entry)) <= Math.abs(key) * 0.01 + 1e-9,
    '② 只认截断不认四舍五入（.6667 / 0.667 失守）': (key, entry) => {
      const exact = (a, b) => a != null && b != null && !Number.isNaN(b) &&
        Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
      if (entry == null) return false;
      if (exact(key, Number(entry))) return true;
      const dot = entry.indexOf('.');
      if (dot < 0) return false;
      const d = entry.length - dot - 1, p = Math.pow(10, d);
      return Math.abs(Math.trunc(key * p) / p - Number(entry)) <= 1e-9 * Math.max(1, Math.abs(entry));
    },
    '③ 不检查是否填满格子（.66 / .67 放行）': (key, entry) => {
      const exact = (a, b) => a != null && b != null && !Number.isNaN(b) &&
        Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
      if (entry == null) return false;
      if (exact(key, Number(entry))) return true;
      const dot = entry.indexOf('.');
      if (dot < 0) return false;
      const d = entry.length - dot - 1, p = Math.pow(10, d), x = Number(entry);
      return Math.abs(Math.trunc(key * p) / p - x) <= 1e-9 * Math.max(1, Math.abs(x)) ||
        Math.abs(Math.round(key * p) / p - x) <= 1e-9 * Math.max(1, Math.abs(x));
    }
  };
  for (const [name, mutant] of Object.entries(mutants)) {
    test(name, () => {
      const killed = BOX_CASES.filter(([, key, entry, expected]) => mutant(key, entry) !== expected);
      assert.ok(killed.length > 0, `变异体「${name}」未被任何用例杀死——断言无区分力`);
    });
  }
});

/* ---------------- isCorrect：端到端判分路径 ---------------- */
describe('isCorrect：从原始输入到判分结论', () => {
  const key100 = { type: 'grid', value: '100', answer: '' };
  test('标准 100 / 答 101 → 错（官方无 1% 容差）', () => assert.equal(G.isCorrect(key100, '101'), false));
  test('标准 100 / 答 101.01 → 错', () => assert.equal(G.isCorrect(key100, '101.01'), false));
  test('标准 100 / 答 99 → 错（旧 1% 容差在此放行，已废止）', () => assert.equal(G.isCorrect(key100, '99'), false));
  test('标准 100 / 答 100 → 对', () => assert.equal(G.isCorrect(key100, '100'), true));

  const key0 = { type: 'grid', value: '0', answer: '' };
  test('标准 0 / 答 0 → 对', () => assert.equal(G.isCorrect(key0, '0'), true));
  test('标准 0 / 答 0.0001 → 错', () => assert.equal(G.isCorrect(key0, '0.0001'), false));

  const keyNeg = { type: 'grid', value: '-5', answer: '' };
  test('标准 -5 / 答 U+2212 减号「−5」→ 对', () => assert.equal(G.isCorrect(keyNeg, '\u22125'), true));
  test('标准 -5 / 答 en dash「–5」→ 对', () => assert.equal(G.isCorrect(keyNeg, '\u20135'), true));
  test('标准 -5 / 答「+5」→ 错（SAT 不接受正号）', () => assert.equal(G.isCorrect(keyNeg, '+5'), false));
  const keyDual = { type: 'grid', values: ['-2', '3'] };
  test('双空：答「−2, 3」→ 对', () => assert.equal(G.isCorrect(keyDual, '\u22122, 3'), true));

  const keyHalf = { type: 'grid', value: '1/2', answer: '' };
  test('标准 1/2 / 答 .5 → 对', () => assert.equal(G.isCorrect(keyHalf, '.5'), true));
  test('标准 1/2 / 答 .5000 → 对（等价写法）', () => assert.equal(G.isCorrect(keyHalf, '.5000'), true));
  test('标准 1/2 / 答 0.505 → 错（旧 1% 容差放行，官方口径判错）', () =>
    assert.equal(G.isCorrect(keyHalf, '0.505'), false));
  test('标准 1/2 / 答 .5001 → 错', () => assert.equal(G.isCorrect(keyHalf, '0.5001'), false));

  const keyFrac = { type: 'grid', value: '-14/15', answer: '' };
  test('学生答分数形式 -14/15 → 对', () => assert.equal(G.isCorrect(keyFrac, '-14/15'), true));

  const mcq = { type: 'mcq', answer: 'B' };
  test('MCQ 大小写不敏感 → 对', () => assert.equal(G.isCorrect(mcq, ' b '), true));
  test('MCQ 选错 → 错', () => assert.equal(G.isCorrect(mcq, 'C'), false));
  test('非法答题卡输入 → 错', () => assert.equal(G.isCorrect(key100, '3,500'), false));
  test('空答案 → 错', () => assert.equal(G.isCorrect(key100, '   '), false));
});

/* ---------------- 双空 grid-in（官方两空题，如 JY2-014 p45 #1） ----------------
   原页两个下划线，答案串以 “第一空, 第二空” 存；两空都对才算对，不给部分分。 */
describe('双空 grid-in（values 数组）', () => {
  const dual = { type: 'grid', values: [250, 123.5], value: 250, answer: '第一空 250，第二空 123.5' };

  test('两空都对 → 对', () => assert.equal(G.isCorrect(dual, '250, 123.5'), true));
  test('第一空瞎填 248.5（旧容差放行）→ 错', () => assert.equal(G.isCorrect(dual, '248.5, 123.5'), false));
  test('只填一空 → 错（不给部分分）', () => assert.equal(G.isCorrect(dual, '250'), false));
  test('两空顺序颠倒 → 错', () => assert.equal(G.isCorrect(dual, '123.5, 250'), false));
  test('第二空 130（远离答案）→ 错', () => assert.equal(G.isCorrect(dual, '250, 130'), false));
  test('空串 → 错', () => assert.equal(G.isCorrect(dual, ' '), false));
  test('非法输入（字母）→ 错', () => assert.equal(G.isCorrect(dual, 'abc, 123.5'), false));
  test('分号分隔也认', () => assert.equal(G.isCorrect(dual, '250;123.5'), true));
});

/* ---------------- 完整装配冒烟 ---------------- */
describe('app-core.js 完整装配冒烟（vm 假 DOM 沙箱）', () => {
  const APP = loadFullApp();
  test('window.TD_APP 正常导出且 isCorrect 可用', () => {
    assert.equal(typeof APP.isCorrect, 'function');
    assert.equal(APP.isCorrect({ type: 'grid', value: '100', answer: '' }, '100'), true);
  });
  test('装配路径下零标准答案判分正确', () => {
    assert.equal(APP.isCorrect({ type: 'grid', value: '0', answer: '' }, '0'), true);
    assert.equal(APP.isCorrect({ type: 'grid', value: '0', answer: '' }, '0.0001'), false);
  });
});
