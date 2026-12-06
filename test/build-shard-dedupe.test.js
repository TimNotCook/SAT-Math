/* 分片去重只能省字节，不能少一条数据：
 * split_bank() 把同一单元里完全相同的 TD_TEXT / TD_FIG_SPECS 值折叠成运行时别名。
 * 用真实源数据跑一遍构建，逐个键核对最终对象与源文件完全一致。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

function canon(value) {
  if (Array.isArray(value)) return value.map(canon);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canon(value[key]);
    return out;
  }
  return value;
}

test('分片去重后 TD_TEXT / TD_FIG_SPECS 一条不少且值不变', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-shard-dedupe-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    for (const file of ['questions.js', 'text.js', 'figures.js']) {
      fs.copyFileSync(path.join(ROOT, 'data', file), path.join(tmp, 'data', file));
    }
    const py = [
      'import sys',
      `sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'tools'))})`,
      'import tools.build_site as b',
      `b.split_bank(${JSON.stringify(tmp)})`,
    ].join(';');
    execFileSync('python3', ['-c', py], { cwd: ROOT, encoding: 'utf8' });

    const srcCtx = { window: {} };
    vm.createContext(srcCtx);
    for (const file of ['text.js', 'figures.js']) {
      vm.runInContext(fs.readFileSync(path.join(ROOT, 'data', file), 'utf8'), srcCtx);
    }

    const shardCtx = { window: {} };
    vm.createContext(shardCtx);
    for (let unit = 1; unit <= 4; unit++) {
      for (const prefix of ['t', 'f']) {
        const file = path.join(tmp, 'data', 'bank', prefix + unit + '.js');
        assert.ok(fs.existsSync(file), '缺分片 ' + file);
        vm.runInContext(fs.readFileSync(file, 'utf8'), shardCtx);
      }
    }

    for (const name of ['TD_TEXT', 'TD_FIG_SPECS', 'TD_CHOICE_GRAPHS']) {
      const before = JSON.stringify(canon(srcCtx.window[name] || {}));
      const after = JSON.stringify(canon(shardCtx.window[name] || {}));
      assert.equal(after, before, name + ' 去重后与源数据不一致');
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
