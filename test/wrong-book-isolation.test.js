/* 错题本两类「假错题」回归（Tim 2026-11-30：「错题记录，记录了很多，不是我的错题」）：
 *
 * ① 判分把答对的题算错：判断题只认死板的 type==='mcq'，
 *    而讲义的图形选择题是 type: 'mcq-graph'（8 道四选一图题）。
 *    它们掉进网格卷分支 → gridEntry 解析字母失败 → 恒判错 → 答对也进错题本。
 *
 * ② 用户没有任何办法把「不属于自己」的记录剥掉：错题本按题 id 汇总，
 *    共享设备/换过账号后本机台账里躺着别人的作答，只能眼看着。
 *    现在给一条只改展示、不动作答与成绩的忽略名单，并保留恢复入口。
 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function graderSandbox() {
  const ctx = { console };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('grade-core.js'), ctx, { filename: 'grade-core.js' });
  vm.runInContext(read('data/jiangyi.js'), ctx, { filename: 'data/jiangyi.js' });
  vm.runInContext(read('data/questions.js'), ctx, { filename: 'data/questions.js' });
  return ctx;
}

test('图形选择题（mcq-graph）按选项判分，不再恒判错', () => {
  const ctx = graderSandbox();
  const list = (ctx.JY_BANK.questions || ctx.JY_BANK).filter((q) => q.type === 'mcq-graph');
  assert.ok(list.length >= 5, '讲义里应存在图形选择题');
  /* vm 里造出来的数组原型和本文件不同，deepStrictEqual 会误报，统一转成宿主数组 */
  const wrong = Array.prototype.map.call(
    Array.prototype.filter.call(list, (q) => !ctx.TDGrade.isCorrect(q, q.answer)), (q) => q.id);
  assert.deepStrictEqual(wrong, [], '图形选择题答对必须判对：' + wrong.join(' '));
  const q = list[0];
  assert.strictEqual(ctx.TDGrade.isCorrect(q, String(q.answer).toLowerCase()), true, '选项大小写不敏感');
});

test('题型判定按 mcq 前缀走，不是写死一个字符串', () => {
  const src = read('grade-core.js');
  assert.ok(/\/\^mcq/i.test(src), '缺少 /^mcq/ 前缀判定');
  assert.ok(!/if \(q\.type === 'mcq'\) return/.test(src), '不应残留写死 mcq 的分支');
});

test('讲义与主体题库用自身答案回填，不能大面积判错', () => {
  const ctx = graderSandbox();
  const std = (q) => {
    if (/^mcq/i.test(String(q.type || ''))) return q.answer;
    if (q.values && q.values.length > 1) return q.values.join(',');
    return String(q.answer).split(/ or |\|/)[0].split(',')[0].trim();
  };
  const jyArr = Array.prototype.filter.call(ctx.JY_BANK.questions || ctx.JY_BANK,
    (q) => !ctx.TDGrade.isCorrect(q, std(q)));
  assert.deepStrictEqual(Array.prototype.map.call(jyArr, (q) => q.id), [], '讲义题按答案回填全部应判对');
});

test('错题本有忽略名单：只隐去展示，不动作答与成绩', () => {
  const src = read('wrong-page.js');
  assert.ok(src.includes("tdsat_wrong_ignore_v1"), '缺少忽略名单 key');
  assert.ok(src.includes('function readIgnore') && src.includes('function writeIgnore'), '缺少读写函数');
  assert.ok(/Object\.keys\(ign\)\.length\?list\.filter/.test(src), 'collect() 未按忽略名单过滤');
  assert.ok(src.includes('data-ignore="'), '错题卡缺少「不是我的错题」按钮');
  assert.ok(src.includes('data-ignore-restore'), '缺少恢复入口（隐去后必须能撤回）');
  assert.ok(!/removeItem\('tdsat_progress_save_v1'\)/.test(src), '忽略名单不得顺手清进度');
});

test('忽略名单随云端档案同步（键前缀 tdsat_）', () => {
  const src = read('wrong-page.js');
  assert.ok(/'tdsat_wrong_ignore_v1'/.test(src), '忽略名单必须是 tdsat_ 前缀键，才会被进度同步带上');
  assert.ok(/TDSync\.notify\(IGNORE_KEY\)/.test(src), '写入后应通知同步');
});
