/* 意见箱归档：ntfy 缓存 12h，周更会漏；靠 feedback-archive 分支兜底。
   这里跑真脚本（离线 fixture），核对二次转义解析、附件地址、去重与 30 天裁剪，
   并锁住工作流的触发频率与推送目标。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = resolve(ROOT, 'tools/feedback_archive.py');

function payload(obj) {
  return JSON.stringify({ message: JSON.stringify(obj), time: obj.__time || 1797000000 });
}

function line(id, obj, extra = {}) {
  const msg = JSON.stringify(obj);
  return JSON.stringify({
    id,
    time: obj.__time || 1797000000,
    message: msg,
    attachment: extra.attachment || null,
  });
}

function run(dir, args) {
  return execFileSync('python3', [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' });
}

test('解析二次转义 payload，附件地址与过期时间一起留下', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbarch-'));
  try {
    const body = {
      kind: 'satmath-feedback', v: 3, at: '2026-12-11T14:39:54.654Z',
      page: 'drill.html', text: '这什么鬼', image: true,
    };
    const ndjson = [
      line('m4dllEr58LqL', body, {
        attachment: { url: 'https://ntfy.sh/file/m4dllEr58LqL.jpg', name: 'shot.jpg', expires: 1797010800 },
      }),
      line('test1', { kind: 'test', text: 'hello' }),
      'not json at all',
      line('test2', { foo: 1 }),
    ].join('\n');
    writeFileSync(join(dir, 'in.ndjson'), ndjson);
    run(dir, ['--input', 'in.ndjson', '--out', 'out.ndjson', '--quiet']);
    const rows = readFileSync(join(dir, 'out.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(rows.length, 1, '只应留下一条真反馈');
    const r = rows[0];
    assert.equal(r.id, 'm4dllEr58LqL');
    assert.equal(r.page, 'drill.html');
    assert.equal(r.text, '这什么鬼');
    assert.equal(r.image, true);
    assert.equal(r.attachment.url, 'https://ntfy.sh/file/m4dllEr58LqL.jpg');
    assert.equal(r.attachment.expires, 1797010800);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('重复抓到同一条不重复入库，同内容换 id 也认得', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbarch-'));
  try {
    const body = { kind: 'satmath-feedback', at: '2026-12-11T13:00:30.524Z', page: 'wrong.html', text: '统计不对' };
    writeFileSync(join(dir, 'in.ndjson'), [line('a', body), line('a', body), line('b', body)].join('\n'));
    run(dir, ['--input', 'in.ndjson', '--out', 'one.ndjson', '--quiet']);
    const first = readFileSync(join(dir, 'one.ndjson'), 'utf8').trim().split('\n');
    assert.equal(first.length, 1, '同一条与同内容不同 id 都该合成一条');
    // 第二轮：把上一版当 --merge 再抓一次，不应变多
    run(dir, ['--input', 'in.ndjson', '--out', 'two.ndjson', '--merge', 'one.ndjson', '--quiet']);
    assert.equal(readFileSync(join(dir, 'two.ndjson'), 'utf8').trim().split('\n').length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('超过 30 天的旧条目会被裁掉，保留窗口才对得上隐私说明', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbarch-'));
  try {
    const now = Math.floor(Date.now() / 1000);
    const old = { id: 'old', time: now - 40 * 86400, at: 'x', page: 'index.html', text: '旧' };
    const fresh = { id: 'new', time: now - 3600, at: 'y', page: 'index.html', text: '新' };
    writeFileSync(join(dir, 'prev.ndjson'), [old, fresh].map((r) => JSON.stringify(r)).join('\n'));
    writeFileSync(join(dir, 'in.ndjson'), '');
    run(dir, ['--input', 'in.ndjson', '--merge', 'prev.ndjson', '--out', 'out.ndjson', '--quiet']);
    const rows = readFileSync(join(dir, 'out.ndjson'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
    assert.deepEqual(rows.map((r) => r.id), ['new']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('工作流：6 小时一轮，只推 feedback-archive，绝不碰 main', () => {
  const wf = readFileSync(resolve(ROOT, '.github/workflows/feedback-archive.yml'), 'utf8');
  assert.match(wf, /cron:\s*'7 \*\/6 \* \* \*'/, '归档频率应是每 6 小时（小于 ntfy 的 12h 缓存）');
  assert.match(wf, /refs\/heads\/feedback-archive/, '没推到归档分支');
  assert.match(wf, /contents:\s*write/);
  assert.ok(!/HEAD:main|HEAD:refs\/heads\/main/.test(wf), '归档工作流不许直推 main');
  assert.match(wf, /feedback_archive\.py/, '工作流没调归档脚本');
});

test('隐私说明写清 ntfy 12h、附图 3h、归档 30 天三层', () => {
  const html = readFileSync(resolve(ROOT, 'privacy.html'), 'utf8');
  assert.match(html, /12 小时/, '中文页没写 ntfy 12 小时');
  assert.match(html, /3 小时/, '中文页没写附图 3 小时');
  assert.match(html, /30 天/, '中文页没写归档 30 天');
  assert.match(html, /feedback-archive|归档分支/, '中文页没说明归档去向');
  assert.ok(/12 hours/.test(html) && /3 hours/.test(html) && /30 days/.test(html), '英文页三层留存不全');
});
