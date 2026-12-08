/* 讲义题库里的图形引用必须都能找到 spec：题库删题/删图时，不能只删
   data/jiangyi_figures.js 而留下 data/jiangyi.js 的 choiceFigures 引用。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

function load() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'data/jiangyi.js'), 'utf8'), box);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'data/jiangyi_figures.js'), 'utf8'), box);
  return { bank: box.window.JY_BANK || [], specs: box.window.JY_FIG && box.window.JY_FIG.specs || {} };
}

test('每道讲义题的 figure / choiceFigures 都有可渲染的 spec', () => {
  const { bank, specs } = load();
  assert.ok(bank.length > 200, '讲义题库没有载入');
  const missing = [];
  for (const q of bank) {
    const refs = [];
    if (q.figure && typeof q.figure === 'string' && !/^data:|images\/|\.(?:png|jpg|jpeg|webp|svg)$/i.test(q.figure)) refs.push([q.figure, q.id]);
    if (q.choiceFigures) {
      for (const [letter, v] of Object.entries(q.choiceFigures)) {
        if (v && v.vector) refs.push([String(v.vector).split('#')[0], q.id + ' / ' + letter]);
      }
    }
    for (const [id, where] of refs) {
      if (!Object.prototype.hasOwnProperty.call(specs, id)) missing.push(where + ' → ' + id);
    }
  }
  assert.deepStrictEqual(missing, [], '题库引用了不存在的讲义图 spec：\n' + missing.join('\n'));
});
