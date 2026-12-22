/* 意见箱归档：ntfy 缓存 12h，周更会漏；靠 feedback-archive 分支兜底。
   这里跑真脚本（离线 fixture），核对二次转义解析、附件地址、去重与 30 天裁剪，
   并锁住工作流的触发频率与推送目标。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileP = promisify(execFile);
async function runAsync(dir, args) { return (await execFileP('python3', [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' })).stdout; }
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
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

test('带 [fb-selftest] 标记的自测消息不入归档', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbarch-'));
  try {
    const body = { kind: 'satmath-feedback', at: '2026-12-22T11:30:00.000Z', page: 'drill.html', text: '[fb-selftest] 端到端自测消息' };
    writeFileSync(join(dir, 'in.ndjson'), line('selftest1', body));
    run(dir, ['--input', 'in.ndjson', '--out', 'out.ndjson', '--quiet']);
    assert.equal(readFileSync(join(dir, 'out.ndjson'), 'utf8').trim(), '');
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

test('工作流：20 分钟一轮（小于附件 3h 有效期），只推 feedback-archive，绝不碰 main', () => {
  const wf = readFileSync(resolve(ROOT, '.github/workflows/feedback-archive.yml'), 'utf8');
  assert.match(wf, /cron:\s*'\*\/20 \* \* \* \*'/, '归档频率应是每 20 分钟（小于附件 3h 有效期，才能抢救附件）');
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

test('同一条反馈的文字消息与多条附件消息按指纹合并，不丢附件地址', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbarch-'));
  try {
    const body = { kind: 'satmath-feedback', v: 4, at: '2026-12-22T10:00:00.000Z', page: 'drill.html', text: '看图这里挤了', image: true };
    const lines = [
      line('txt-msg', body),
      line('att-msg-1', body, { attachment: { url: 'https://ntfy.envs.net/file/a.jpg', name: 'a.jpg', expires: 1797010800 } }),
      line('att-msg-2', body, { attachment: { url: 'https://ntfy.envs.net/file/b.jpg', name: 'b.jpg', expires: 1797010800 } }),
    ].join('\n');
    writeFileSync(join(dir, 'in.ndjson'), lines);
    run(dir, ['--input', 'in.ndjson', '--out', 'out.ndjson', '--quiet']);
    const rows = readFileSync(join(dir, 'out.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(rows.length, 1, '文字 + 两个附件只应合成一条反馈');
    assert.equal(rows[0].image, true);
    assert.equal(rows[0].attachment.url, 'https://ntfy.envs.net/file/a.jpg');
    assert.equal(rows[0].attachments.length, 2);
    assert.equal(rows[0].attachments[1].url, 'https://ntfy.envs.net/file/b.jpg');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* 起一个本地 HTTP 服务模拟 ntfy 源与 ntfy.sh 桥接收端：真跑 python 脚本联网抓取、
   下载图片、桥接，验证幂等、失败重试与魔数白名单（不触外网）。 */
async function withMockNtfy(fn) {
  const state = { bridgeAttempts: 0, bridgeSucceed: true, sourceLines: '', picBytes: null };
  // 1x1 红色像素 PNG（真实 PNG 魔数与数据）
  state.picBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.method === 'GET' && req.url === '/src') {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.end(state.sourceLines);
        return;
      }
      if (req.method === 'GET' && req.url === '/file/pic.jpg') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(state.picBytes);
        return;
      }
      if (req.method === 'POST' && req.url === '/bridge') {
        state.bridgeAttempts += 1;
        if (!state.bridgeSucceed) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 500 }));
          return;
        }
        state.lastBridge = JSON.parse(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'sh-' + state.bridgeAttempts, event: 'message' }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    await fn(base, state);
  } finally {
    srv.close();
  }
}

test('在线归档：附件图片落盘、桥接回 ntfy.sh 幂等不重复，桥接失败下轮自动重试', async () => {
  await withMockNtfy(async (base, state) => {
    const dir = mkdtempSync(join(tmpdir(), 'fbarch-live-'));
    try {
      const body = { kind: 'satmath-feedback', v: 4, at: '2026-12-22T11:00:00.000Z', page: 'wrong.html', text: '错题页按钮点不动', image: true };
      state.sourceLines = [
        line('envs-txt-1', body),
        line('envs-att-1', body, { attachment: { url: `${base}/file/pic.jpg`, name: 'shot.jpg', expires: 1797003600 } }),
      ].join('\n') + '\n';

      const args = [
        '--source', `${base}/src`,
        '--files-dir', 'files', '--file-prefix', `${base}/file/`,
        '--bridge', '--bridge-url', `${base}/bridge`, '--quiet',
      ];
      // 第 1 轮：桥接目标返回 500（ntfy.sh 抖动），归档与图片落盘仍应成功，但不标 bridged
      state.bridgeSucceed = false;
      await runAsync(dir, [...args, '--out', 'archive.ndjson']);
      let rows = readFileSync(join(dir, 'archive.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].bridged, false, '桥接 500 时不许标已桥接');
      assert.equal(state.bridgeAttempts, 1);
      assert.ok(rows[0].attachment.file && rows[0].attachment.file.startsWith('files/'));
      const files = readdirSync(join(dir, 'files'));
      assert.equal(files.length, 1);
      assert.ok(files[0].endsWith('.png'), '按真实魔数存成 .png');
      assert.ok(readFileSync(join(dir, 'files', files[0])).equals(state.picBytes), '落盘字节与源图一致');

      // 第 2 轮：桥接目标恢复 200，--merge 上一轮结果后自动补桥，只补一次
      state.bridgeSucceed = true;
      await runAsync(dir, [...args, '--merge', 'archive.ndjson', '--out', 'archive2.ndjson']);
      rows = readFileSync(join(dir, 'archive2.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
      assert.equal(rows.length, 1, '双轮合并仍是一条反馈');
      assert.equal(rows[0].bridged, true, '补桥成功后标 bridged');
      assert.equal(state.bridgeAttempts, 2, '上一轮失败的那条重试了一次');
      const inner = JSON.parse(state.lastBridge.message);
      assert.equal(inner.text, '错题页按钮点不动');
      assert.deepEqual(inner.links, [`${base}/file/pic.jpg`], '桥接消息带上附件链接供手机通知直接点开');

      // 第 3 轮：再跑一遍，不再重复桥接，文件也不重复
      await runAsync(dir, [...args, '--merge', 'archive2.ndjson', '--out', 'archive3.ndjson']);
      assert.equal(state.bridgeAttempts, 2, '已桥接的反馈绝不重复推送');
      assert.equal(readdirSync(join(dir, 'files')).length, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test('page 不在本站页面白名单的条目（探测/伪造）不入归档', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbarch-'));
  try {
    const base = { kind: 'satmath-feedback', v: 4, at: '2026-12-22T13:05:06.000Z', text: '巡检连通性探测（非用户反馈）' };
    const raw = [
      line('p1', { ...base, page: 'probe.html' }),          // 站点不存在这个页面 → 丢弃
      line('p2', { ...base, page: '/SAT-Math/drill.html' }),// 部署子路径上报，basename 命中 → 保留
      line('p3', { ...base, page: 'drill.html', text: '计时器停不下来' }),
    ].join('\n');
    writeFileSync(join(dir, 'in.ndjson'), raw);
    run(dir, ['--input', 'in.ndjson', '--out', 'out.ndjson', '--quiet']);
    const rows = readFileSync(join(dir, 'out.ndjson'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
    assert.equal(rows.length, 2, '伪造 page 的探测条目被丢掉，真实页面保留');
    assert.ok(!rows.some(r => r.page === 'probe.html'), 'probe.html 不该进公开归档');
    assert.ok(rows.some(r => r.page === '/SAT-Math/drill.html'), '部署在子路径时上报的路径要认');
    assert.ok(rows.some(r => r.text === '计时器停不下来'), '真实反馈完整保留');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
