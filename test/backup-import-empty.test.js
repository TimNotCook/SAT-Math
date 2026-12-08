/* 导入备份的结构校验必须拒绝“空壳”：这类文件结构对，但没有任何键，
   旧实现会返回 ok:true/imported:0，界面却说“已导入，正在刷新”。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'cloud-account.js'), 'utf8');
const start = source.indexOf('  function importLocalBackupText(text) {');
const end = source.indexOf('  function pickLocalBackup() {');
assert.ok(start >= 0 && end > start, '导入函数结构变了，测试需要同步');

function importer() {
  const storage = {
    data: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
    setItem(k, v) { this.data[k] = String(v); }
  };
  const fn = new Function('backupBlocked', 'localStorage',
    source.slice(start, end) + '\nreturn importLocalBackupText;')(() => false, storage);
  return { fn, storage };
}

test('空壳备份不再冒充“已导入”', () => {
  const { fn } = importer();
  for (const text of [
    JSON.stringify({ app: 'SAT-Math', keys: {} }),
    JSON.stringify({ app: 'SAT Math', localStorage: {} }),
    JSON.stringify({ app: 'SAT-Math', keys: { }, localStorage: { } })
  ]) {
    const r = fn(text);
    assert.equal(r.ok, false, '空壳备份被当成成功：' + text);
    assert.match(r.msg, /没有可导入的数据/, '空壳备份没有给出可理解的原因');
  }
});

test('有内容的备份仍可导入，两个导出入口的 app 标签都认', () => {
  for (const app of ['SAT-Math', 'SAT Math', 'sat math']) {
    const { fn, storage } = importer();
    const r = fn(JSON.stringify({ app, keys: { 'tdsat_app_v1': '{"sections":{}}' } }));
    assert.equal(r.ok, true, app + ' 的备份被拒收');
    assert.equal(r.imported, 1, app + ' 的备份没有写入');
    assert.equal(storage.getItem('tdsat_app_v1'), '{"sections":{}}');
  }
  const { fn } = importer();
  assert.equal(fn(JSON.stringify({ app: 'Other', keys: { 'tdsat_app_v1': 'x' } })).ok, false, '其他应用的备份被接收');
});
