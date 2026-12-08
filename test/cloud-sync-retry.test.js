/* 云端保存失败不能只弹一句“检查登录或网络”：
   - access token 被提前吊销（换 JWT secret / 踢会话 / 多标签轮换）时，401 要换票再试一次；
   - 多标签同时续期时，后到者不能把先到者刚写的新会话清掉；
   - 失败后要指数退避自动重试，联网后立刻补推，而不是等下一次作答。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const SUPA = fs.readFileSync(path.join(ROOT, 'supa-cloud.js'), 'utf8');
const ACCOUNT = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
const APP_CORE = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');

test('401 会先换票再重试一次 REST 请求', () => {
  assert.match(SUPA, /async function restAuthed\(/, '缺少统一换票重试封装');
  assert.match(SUPA, /if \(!e \|\| e\.status !== 401\) throw e;/, '非 401 被错误重试');
  assert.match(SUPA, /ensureFresh\(true\)/, '401 后没有强制刷新会话');
  assert.match(SUPA, /getArchive[\s\S]*?restAuthed\(/, 'getArchive 没走换票重试');
  assert.match(SUPA, /pushProgress[\s\S]*?restAuthed\(/, 'pushProgress 没走换票重试');
});

test('多标签续期失败时先复用别人刚写的新会话，不直接退出', () => {
  assert.match(SUPA, /var latest = loadSession\(\);/, '续期失败没有重新读共享会话');
  assert.match(SUPA, /latest\.refresh !== session\.refresh/, '没有识别别人刚换到的新 refresh token');
  assert.match(SUPA, /session = latest;[\s\S]*?refreshDead = false;/, '拿到新会话后没复位失效标记');
});

test('保存失败后有原因、按钮和指数退避自动重试', () => {
  assert.match(ACCOUNT, /__tdCloudLastError/, '失败原因没有留下诊断信息');
  /* 刷新前必须先等 big-store 落盘：大键走 IDB 异步队列，写完立刻 reload
     会把未提交事务掐掉，恢复/导入/登录刷新回来还是旧的。 */
  assert.match(ACCOUNT, /function reloadWhenDiskSettled[\s\S]{0,400}?TD_BIG\.flush/, '账号页刷新前没有等 IDB 落盘');
  assert.match(APP_CORE, /function reloadAfterFlush[\s\S]{0,400}?TD_BIG\.flush/, '答题页 hint/版本刷新前没有等 IDB 落盘');
  assert.doesNotMatch(ACCOUNT, /id = 'tdCloudFail'/, '又出现底部通栏红条（第二层浮层）');
  assert.match(ACCOUNT, /function scheduleCloudRetry\(/, '失败后没有自动重试');
  assert.match(ACCOUNT, /Math\.min\(cloudRetryDelay \* 2, 60000\)/, '没有指数退避上限');
  assert.match(ACCOUNT, /addEventListener\('online'/, '联网恢复后没有立即补推');
});

test('连接被中断时能区分代理/网络，并给出诊断与导出入口', () => {
  assert.match(ACCOUNT, /ERR_CONNECTION/, '没有识别 ERR_CONNECTION_CLOSED 这类连接中断');
  assert.match(ACCOUNT, /代理 \/ VPN \/ 安全 DNS \/ 扩展拦截/, '没有指出代理/扩展这个真实断点');
  assert.match(ACCOUNT, /function runCloudDiag\(/, '缺少网络诊断');
  assert.doesNotMatch(ACCOUNT, /tdCloudExport/, '导出入口又挂回通栏横幅');
  assert.match(ACCOUNT, /function exportLocalBackup\(/, '导出实现缺失');
  assert.match(ACCOUNT, /syncTitle\(true\)/, '失败时没有在标签页留下未同步标记');
  assert.match(ACCOUNT, /LOCAL_SNAPSHOT_EMPTY/, '本机配额写满时没有单独诊断');
});
