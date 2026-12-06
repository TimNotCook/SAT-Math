/* 05-xxx：选项图必须随题库分片一起发布。
 *
 * 发布版会把整册 data/figures.js 删掉，只发按单元切开的 fN.js。
 * 如果 fN.js 只带 TD_FIG_SPECS、漏掉 TD_CHOICE_GRAPHS，那么 U1-01 等
 * 5 道「选项是坐标图」的 MCQ 在线上只剩 A/B/C/D 四个空按钮。
 * 这里直接对一份临时数据跑 split_bank()，防止构建逻辑再次漏字段。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

test('选项图 TD_CHOICE_GRAPHS 随 fN.js 发布', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-choice-ship-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    for (const f of ['questions.js', 'text.js', 'figures.js']) {
      fs.copyFileSync(path.join(ROOT, 'data', f), path.join(tmp, 'data', f));
    }
    const py = [
      'import os,sys',
      `sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'tools'))})`,
      'import tools.build_site as b',
      `b.split_bank(${JSON.stringify(tmp)})`,
    ].join(';');
    execFileSync('python3', ['-c', py], { cwd: ROOT, encoding: 'utf8' });
    const ctx = { window: {} };
    vm.createContext(ctx);
    for (const f of ['f1.js', 'f2.js', 'f3.js', 'f4.js']) {
      const p = path.join(tmp, 'data', 'bank', f);
      assert.ok(fs.existsSync(p), '缺分片 ' + f);
      vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: p });
    }
    const graphs = ctx.window.TD_CHOICE_GRAPHS || {};
    for (const qid of ['U1-01', 'TD-22-14', 'TD-33-18', 'TD-33-19', 'SR-232']) {
      assert.ok(graphs[qid], `${qid} 的选项图没有随分片发布`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
