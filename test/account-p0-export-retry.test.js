/* 04-005 导出不带匿名凭据；04-008 草稿失败后台重试；04-009 busy 期间 dirty 必须补传。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('04-005 本机备份排除匿名凭据与云答案缓存', () => {
  const s = read('cloud-account.js');
  const block = s.slice(s.indexOf('var BACKUP_SKIP'), s.indexOf('function runCloudDiag'));
  assert.match(block, /tdsat_mail_wait_v1/, '没有排除待确认邮箱');
  for (const key of ['tdsat_fb_queue_v1', 'tdsat_owner_device_v1', 'tdsat_owner_stamped_v1', 'tdsat_auth_notice_v1',
    'tdsat_ans_journal_v1', 'tdsat_ans_shadow_v1', 'tdsat_cloud_backup_v1', 'tdsat_recovery_v1',
    'tdsat_boot_retry_v1', 'tdsat_write_probe__', 'tdsat_signup_guard_v1', 'tdsat_signup_human_v1', 'tdsat_units_hint_v1']) {
    assert.ok(block.includes(key), '设置导出/导入没有排除隐私/内部键 ' + key);
  }
  const rescue = read('recover.html');
  assert.match(rescue, /function exportableKey\(k\)/, '找回页导出没有统一的凭据过滤');
  assert.match(rescue, /k==='tdsat_auth_v1'/, '找回页导出仍会打包登录会话');
  assert.match(rescue, /k==='tdsat_mail_wait_v1'/, '找回页导出仍会打包待确认邮箱');
  for (const key of ['tdsat_guest_owner_v1', 'tdsat_owner_device_v1', 'tdsat_owner_stamped_v1', 'tdsat_fb_queue_v1', 'tdsat_auth_notice_v1',
    'tdsat_ans_journal_v1', 'tdsat_ans_shadow_v1', 'tdsat_cloud_backup_v1', 'tdsat_recovery_v1',
    'tdsat_boot_retry_v1', 'tdsat_write_probe__', 'tdsat_signup_guard_v1', 'tdsat_signup_human_v1', 'tdsat_units_hint_v1']) {
    assert.ok(rescue.includes("k==='" + key + "'") || rescue.includes("k==='" + key + "' ||"), '找回页导出仍会打包身份/待发/内部键 ' + key);
  }
  assert.match(rescue, /\^tdsat_\(anon\|snap\|ans_cloud\)_/, '找回页导出仍会打包匿名凭据/快照/云缓存');
  assert.match(rescue, /workbuddy-cloud\./, '找回页导出仍会打包 OAuth/PKCE 临时状态');
  assert.match(rescue, /tdsat_ans_journal_v1/, '找回页导出仍会打包答案日志');
  assert.match(rescue, /tdsat_cloud_backup_v1/, '找回页导出仍会打包云端上一版');
  assert.match(rescue, /k\.indexOf\('_bad_'\)>=0/, '找回页导出仍会打包坏档留底');
  assert.match(rescue, /k==='tdsat_units_hint_v1'\) return false/, '找回页导出仍会打包派生单元索引');
  assert.match(rescue, /tdsat_\(draft_v1_\|draft_vec_v1_\|draft_index_v1\|draft_vec_index_v1\|scratch_\)/, '找回页导出仍会打包草稿/笔迹');
  assert.match(rescue, /派生单元索引不是作答/, '找回页没有说明为什么排除派生索引');
  const folder = read('folder-backup.js');
  assert.match(folder, /function skipKey\(k\)/, '文件夹自动备份没有统一的凭据过滤');
  assert.ok(folder.includes('tdsat_mail_wait_v1: 1'), '文件夹自动备份仍会打包待确认邮箱');
  const settings = read('cloud-account.js');
  assert.match(settings, /tdsatFolderBackup/, '设置里没有文件夹备份入口');
  assert.match(settings, /folderApi\.disable/, '文件夹备份没有关闭入口');
  assert.match(settings, /current account only|只写当前账号/, '文件夹备份说明没有说明只写当前账号');
  assert.match(folder, /async function disable\(\)/, '文件夹备份没有关闭 API');
  assert.match(folder, /function layerOpen\(\)/, '文件夹备份没有统一的浮层判断');
  assert.match(folder, /classList\.add\('is-on'\)/, '备份提示没有可被 CSS 识别的可见态');
  assert.match(folder, /classList\.remove\('is-on'\)/, '备份提示隐藏后没有撤掉可见态');
  assert.match(folder, /#fbPanel\[data-open="1"\]/, '备份错误 chip 会压到意见箱上');
  assert.match(folder, /lastError = L\('备份失败：'/, '写盘失败没有记录 lastError');
  assert.match(folder, /var wrote = await writeNow\(true\)/, '启用后没有检查首次写盘结果');
  assert.match(folder, /if \(!wrote\)/, '首次写盘失败仍会显示“已启用”');
  assert.match(folder, /supported: supported\(\)/, 'state 没有暴露浏览器支持状态');
  assert.match(folder, /function fingerprint\(v\)/, '签名没有内容指纹，同长度改动会漏备份');
  assert.match(folder, /sig\.push\(k \+ ':' \+ fingerprint\(v\)\)/, '签名仍只看长度');
  assert.doesNotMatch(folder, /v\.length > 2000000/, '文件夹备份仍会静默丢弃 2MB 以上的答案');
  assert.match(folder, /if \(!payload\.n\)/, '空备份会覆盖已有文件');
  assert.match(folder, /var retryAt = 0;/, '备份失败没有退避状态，会每 6 秒重试');
  assert.match(folder, /retryAt = Date\.now\(\) \+ Math\.min\(30000/, '备份失败没有指数退避');
  assert.match(folder, /if \(Date\.now\(\) < retryAt\) return;/, 'tick 没有跳过退避期');
  assert.match(folder, /keys: payload\.keys/, '文件夹备份不是可导入的 keys 结构');
  assert.match(folder, /var lastGoodCount = null/, '备份没有旧文件作答量基线，空壳会覆盖旧答案');
  assert.match(folder, /function mergeState\(/, '备份没有旧答案合并逻辑');
  assert.match(folder, /curCount < lastGoodCount/, '当前作答更少时没有保护旧备份');
  assert.match(folder, /var lastGoodKeys = null/, '备份没有缓存旧键，钉子/模考记录会丢');
  assert.match(folder, /function missingOldKeys\(/, '备份没有检查旧备份里缺失的键');
  assert.match(folder, /function handleKey\(\) \{ return HANDLE_KEY \+ '@' \+ accountTag\(\)/, '文件夹句柄没有按账号隔离');
  assert.match(folder, /LEGACY_HANDLE_KEY/, '没有旧全局句柄的迁移逻辑');
  assert.doesNotMatch(folder, /dbGet\(HANDLE_KEY\)/, '文件夹备份仍直接读全局句柄，B 会继承 A 的目录');
  assert.match(folder, /td:auth-changed/, '切号后没有立刻停掉上一账号的文件夹备份');
  assert.match(folder, /LEGACY_FILE_NAME/, '旧版固定文件名没有迁移读取逻辑');
  assert.match(folder, /fileName\(\)/, '备份文件没有按账号命名');
  assert.match(folder, /document\.visibilityState === 'hidden'/, '切走前没有强制落盘，最后一题可能丢');
  assert.match(folder, /function pinCount\(keys\)/, '文件夹备份没有把单题钉子当作可用作答');
  assert.match(folder, /body\.indexOf\('#DEL#'\) !== 0/, '文件夹备份把带归属前缀的墓碑算成了答案');
  assert.match(folder, /var pinN = pinCount\(payload\.keys\)/, '写盘前没有统计单题钉子');
  assert.match(folder, /if \(curCount < lastGoodCount \|\| \(!curCount && !pinN\)\)/, '有钉子时仍被空壳判断拦住');
  const p0 = folder.indexOf('function pinCount');
  const p1 = folder.indexOf('\n  }\n', p0) + 5;
  const pinCount = new Function(folder.slice(p0, p1) + '; return pinCount;')();
  assert.equal(pinCount({ 'tdpin_@@1.1@@q1': '#O#B|1' }), 1, '新格式钉子没算作答');
  assert.equal(pinCount({ 'tdpin_@@1.1@@q1': '#O##DEL#|1' }), 0, '带归属前缀的墓碑被算成作答');
  assert.equal(pinCount({ 'tdpin_@@1.1@@q1': 'B|1' }), 1, '旧格式钉子没算作答');
  assert.doesNotMatch(folder, /data: payload\.data/, '文件夹备份仍在写无法导入的 data 结构');
  for (const key of ['tdsat_cloud_backup_v1', 'tdsat_signup_human_v1', 'tdsat_guest_owner_v1', 'tdsat_owner_device_v1', 'tdsat_owner_stamped_v1', 'tdsat_fb_queue_v1', 'tdsat_auth_notice_v1', 'tdsat_ans_shadow_v1', 'tdsat_units_hint_v1']) {
    assert.ok(folder.includes(key + ': 1'), '文件夹备份没有排除内部/凭据键 ' + key);
  }
  /* tdpin_@@ 是作答本身，前缀不是 tdsat_：如果只按前缀放行，主状态写盘
     失败时仅剩的单题钉子会被所有备份静默丢掉。 */
  const cloudBlock = settings.slice(settings.indexOf('function backupBlocked'), settings.indexOf('function exportLocalBackup'));
  assert.match(cloudBlock, /if \(k\.indexOf\('tdpin_@@'\) === 0\) return false;[\s\S]*?if \(k\.indexOf\('tdsat_'\) !== 0\) return true;/, '设置备份把单题钉子当内部键丢掉了');
  const cloudSkipMatch = settings.match(/var BACKUP_SKIP_RE = (\/[^\n]+\/);/);
  assert.ok(cloudSkipMatch, '设置备份缺少统一的内部历史副本排除规则');
  const cloudSkipRe = new Function('return ' + cloudSkipMatch[1])();
  for (const key of ['tdsat_snap_x', 'tdsat_anon_x', 'tdsat_ans_cloud_x', 'tdsat_app_v1_recover_backup_x', 'tdsat_app_v1_pre_rollback_x', 'tdsat_app_v1_bad_x', 'tdsat_progress_save_v1_bad_x']) {
    assert.ok(cloudSkipRe.test(key), '设置备份没有排除内部历史副本 ' + key);
  }
  assert.ok(!cloudSkipRe.test('tdsat_app_v1'), '设置备份的排除规则误伤了正常作答键');
  const cloudFn = new Function(settings.slice(settings.indexOf('var BACKUP_SKIP'), settings.indexOf('function exportLocalBackup')) + '; return backupBlocked;')();
  assert.equal(cloudFn('tdpin_@@x'), false, '设置备份把单题钉子当内部键丢掉了');
  assert.equal(cloudFn('tdsat_app_v1'), false, '设置备份误伤正常作答键');
  assert.equal(cloudFn('tdsat_units_hint_v1'), true, '设置备份仍会带出派生单元索引');
  for (const key of ['tdsat_draft_v1_q1', 'tdsat_draft_vec_v1_q1', 'tdsat_draft_index_v1', 'tdsat_scratch_drill_q1']) {
    assert.equal(cloudFn(key), true, '设置备份仍会带出草稿/笔迹 ' + key);
  }
  for (const key of ['tdsat_app_v1_recover_backup_x', 'tdsat_app_v1_pre_rollback_x', 'tdsat_app_v1_bad_x', 'tdsat_progress_save_v1_bad_x']) {
    assert.equal(cloudFn(key), true, '设置备份实际仍会导出内部副本 ' + key);
  }
  const folderBlock = folder.slice(folder.indexOf('function skipKey'), folder.indexOf('var dbp'));
  assert.match(folderBlock, /if\(k\.indexOf\('tdpin_@@'\) === 0\) return false;[\s\S]*?if\(k\.indexOf\('tdsat_'\) !== 0 \|\| EXCLUDE\[k\]\) return true;/, '文件夹备份把单题钉子当内部键丢掉了');
  const skipMatch = folder.match(/var SKIP_RE = (\/[^\n]+\/);/);
  assert.match(folder, /var DRAFT_RE = \/\^tdsat_\(draft_v1_\|draft_vec_v1_\|draft_index_v1\|draft_vec_index_v1\|scratch_\)\//, '文件夹备份没有排除草稿/笔迹');
  assert.ok(skipMatch, '文件夹备份缺少统一的内部键排除规则');
  const skipRe = new Function('return ' + skipMatch[1])();
  for (const key of ['tdsat_snap_x', 'tdsat_anon_x', 'tdsat_ans_cloud_x', 'tdsat_app_v1_recover_backup_x', 'tdsat_app_v1_pre_rollback_x', 'tdsat_app_v1_bad_x', 'tdsat_progress_save_v1_bad_x']) {
    assert.ok(skipRe.test(key), '文件夹备份没有排除内部历史副本 ' + key);
  }
  assert.ok(!skipRe.test('tdsat_app_v1'), '排除规则误伤了正常作答键');
  const folderSkipKey = new Function(folder.slice(folder.indexOf('var EXCLUDE'), folder.indexOf('var dbp')) + '; return skipKey;')();
  for (const key of ['tdsat_draft_v1_q1', 'tdsat_draft_vec_v1_q1', 'tdsat_draft_index_v1', 'tdsat_scratch_drill_q1']) {
    assert.equal(folderSkipKey(key), true, '文件夹备份实际仍会写草稿/笔迹 ' + key);
  }
  assert.equal(folderSkipKey('tdsat_app_v1'), false, '排除草稿误伤了正常作答键');
  assert.match(settings, /'tdsat_fb_queue_v1': 1/, '云同步仍会打包反馈待发队列');
  assert.match(settings, /'tdsat_mail_wait_v1': 1/, '云同步仍会打包待确认邮箱');
  assert.match(settings, /var unsupported = !!\(st && st\.supported === false\)/, '设置页没有识别浏览器不支持');
  assert.match(settings, /folderChoose\.disabled = !folderApi \|\| unsupported/, '不支持的浏览器仍能点选择文件夹');
  assert.match(settings, /btn\.setAttribute\('aria-controls', 'td-acct-layer'\)/, '设置入口没有 aria-controls');
  assert.match(settings, /layer\.id = 'td-acct-layer'/, '设置层没有稳定 id');
  assert.match(rescue, /for\(var i=0;i<localStorage\.length;i\+\+\)/, '找回页没有按 key(i) 枚举，BigStore 门面下会漏掉全部作答');
  assert.doesNotMatch(rescue, /Object\.keys\(localStorage\)/, '找回页又用 Object.keys 枚举门面，只会拿到方法名');
  assert.match(rescue, /if\(!k\|\|!exportableKey\(k\)\) continue;/, '找回页扫描仍把凭据键当备份源');
  assert.match(rescue, /!exportableKey\(r\.k\)/, '找回页 IndexedDB 扫描仍把凭据键当备份源');
  assert.match(rescue, /k\.indexOf\('tdsat'\)!==0\|\|!exportableKey\(k\)/, '体检报告仍列出凭据键名');
  assert.match(s, /expBtn\.onclick = exportLocalBackup/, '导出函数没有接到设置面板，用户只能从控制台摸');
  const lic = read('licenses.html');
  assert.match(lic, /许可全文如下：/, '中文许可页没有指向实际可见的全文');
  assert.match(lic, /Permission to use, copy, modify, and\/or distribute this software/, '中文许可页缺少 ISC 许可正文');
  assert.match(lic, /Lucide Contributors 2022/, '中文许可页缺少 Lucide 版权行');
});

test('04-008 草稿上传失败后有后台重试，队列挤出有事件', () => {
  const s = read('draft-cloud.js');
  assert.match(s, /function armRetry\(\)/, '没有重试定时器');
  assert.match(s, /retryTimer = setTimeout/, '没有设置重试定时器');
  assert.match(s, /retryDelay = Math\.min\(600000, retryDelay \* 2\)/, '没有失败退避');
  assert.match(s, /td-draft-evicted/, '队列挤出仍是静默丢弃');
  assert.match(s, /if \(failed \|\| Object\.keys\(readOutbox\(\)\)\.length > ids\.length\) armRetry\(\)/, '失败/剩余队列没有排重试');
});

test('04-009 上传期间的新答案会重新置 dirty 并补传', () => {
  const s = read('answer-cloud.js');
  assert.match(s, /function armDirtyRetry\(\)/, '没有 dirty 补传调度');
  assert.match(s, /var text = packText\(\);[\s\S]{0,220}?dirty = false;[\s\S]{0,120}?busy = true;/, '取走文本后没有先清 dirty，上传期间新答案会被吞');
  assert.match(s, /armDirtyRetry\(\);/, '传完后没有检查 dirty');
});

test('04-006 注册断网后二次登录撞未确认，必须切到确认信分支', () => {
  const s = read('cloud-account.js');
  const block = s.slice(s.indexOf('if (netFail && SB && SB.signInPassword)'), s.indexOf('setError(friendlyError(e, email));', s.indexOf('if (netFail && SB && SB.signInPassword)')));
  assert.match(block, /auth\/email-not-confirmed/, '未确认错误没有单独识别');
  assert.match(block, /loginMode = 'password'/, '没有切回登录页');
  assert.match(block, /needConfirm = true/, '没有置待确认状态');
  assert.match(block, /不要重复注册/, '没有防止重复注册的提示');
});

test('04-010 启动拉资料非 401 失败时保留本地会话用户', () => {
  const s = read('supa-cloud.js');
  const boot = s.slice(s.indexOf('u = await raw(\'/auth/v1/user\''), s.indexOf('async function token()'));
  assert.match(boot, /if \(!u && session\.user\) u = session\.user/, '断网时把 session.user 清空导致界面退回未登录');
  assert.match(boot, /e\.status !== 401[\s\S]{0,120}?scheduleRetry/, '非 401 失败没有保留登录态重试');
});

test('04-013 备份有导入入口，且导入跳过凭据键', () => {
  const s = read('cloud-account.js');
  assert.match(s, /function importLocalBackupText/, '没有导入解析函数');
  assert.match(s, /obj\.localStorage/, '设置导入不认找回页导出的 localStorage 格式');
  assert.match(s, /take\(obj\.indexedDB\)/, '设置导入漏掉找回页导出的 IndexedDB 段');
  assert.match(s, /pickLocalBackup/, '没有选择文件入口');
  assert.match(s, /tdsat_anon_|tdsat_auth_v1/, '导入没有排除凭据键');
  assert.match(s, /导入本机备份/, '设置面板没有导入入口');
  const at = s.indexOf('function pickLocalBackup');
  const imp = s.slice(at, at + 3000);
  assert.match(imp, /reloadSoon\(/, '导入完成后没有走「落盘再刷新」');
  assert.doesNotMatch(imp, /setTimeout\(function \(\) \{ try \{ location\.reload/, '导入后仍定时直接刷新，IDB 事务会被掐掉');
});

test('04-011 清 hash 不再用整页 replace 冲掉未落盘会话', () => {
  const s = read('supa-cloud.js');
  const fn = s.slice(s.indexOf('function scrubHash()'), s.indexOf('function takeAuthNotice'));
  assert.ok(!/location\.replace\(clean\)/.test(fn), '仍用 location.replace 重载');
  assert.match(s, /var saved = saveSession\(\{[\s\S]{0,220}?if \(!saved\)/, '没有检查会话落盘结果');
});

test('03-006 草稿队列按字节淘汰，单条超大拒存', () => {
  const s = read('draft-cloud.js');
  assert.match(s, /MAX_OUTBOX_BYTES/, '没有队列字节水位');
  assert.match(s, /MAX_ITEM_BYTES/, '没有单条硬上限');
  assert.match(s, /outboxBytes\(ob\) > MAX_OUTBOX_BYTES/, '淘汰仍只看条数');
  assert.match(s, /td-draft-too-large/, '超大草稿静默丢弃');
});

test('04-007 云端进度条件写：基线不一致返回冲突并重拉合并一次', () => {
  const supa = read('supa-cloud.js');
  assert.match(supa, /pushProgress: async function \(payload, baseUpdatedAt\)/, 'pushProgress 没有接收基线版本');
  assert.match(supa, /updated_at=eq\.' \+ encodeURIComponent/, '没有按基线更新时间做条件更新');
  assert.match(supa, /PROGRESS_CONFLICT/, '冲突没有专用错误码');
  const cloud = read('cloud-account.js');
  assert.match(cloud, /ePush\.code !== 'PROGRESS_CONFLICT'/, '调用方没有识别冲突');
  assert.match(cloud, /var mergedFresh = mergeLocalWithCloud\(fresh\.payload\)/, '冲突后没有重新合并云端');
});

test('04-008 失败草稿优先保留，整队失败时拒收新草稿', () => {
  const s = read('draft-cloud.js');
  assert.match(s, /meta\.fails/, '没有记录失败次数');
  assert.match(s, /function noteFail/, '失败没有回写条目状态');
  assert.match(s, /fa !== fb\) return fa - fb/, '淘汰没有优先挑未尝试条目');
  assert.match(s, /td-draft-full/, '整队失败时没有明确告知');
});

test('导出备份只带当前账号作答，不把共享设备上别人的记录打包', () => {
  const s = read('cloud-account.js');
  const start = s.indexOf('function ownedBackupValue');
  const end = s.indexOf('/* 一键导出本机全部作答', start);
  assert.ok(start > 0 && end > start, '没有找到导出过滤函数');
  const fn = new Function('window', 'foreignScopedSession',
    s.slice(start, end) + '; return ownedBackupValue;');
  const TD_OWNER = { current: () => 'B', mine: (x) => { const o = x && (x.o == null ? x.owner : x.o); return !o || o === 'B'; } };
  const prevOwner = globalThis.TD_OWNER;
  globalThis.TD_OWNER = TD_OWNER;
  const owned = fn({ TD_OWNER }, (k) => /@oA$/.test(k));
  const app = JSON.parse(owned('tdsat_app_v1', JSON.stringify({
    sections: { '1.1': { answers: { a: { o: 'A', v: 1 }, b: { o: 'B', v: 2 }, c: { v: 3 }, d: { owner: 'A', v: 4 } } } }
  })));
  assert.deepStrictEqual(Object.keys(app.sections['1.1'].answers).sort(), ['b', 'c'], '导出仍带别人的练习答案');
  const res = JSON.parse(owned('tdsat_exam_suite_results_v1', JSON.stringify([
    { o: 'A', score: 1 }, { o: 'B', score: 2 }, { score: 3 }
  ])));
  assert.deepStrictEqual(res.map((x) => x.score), [2, 3], '导出仍带别人的成绩');
  assert.strictEqual(owned('tdpin_@@1.1@@q1', '#OA#1|1'), undefined, '导出仍带别人的单题钉子');
  assert.strictEqual(owned('tdpin_@@1.1@@q1', '#OB#1|1'), '#OB#1|1', '误删当前账号的单题钉子');
  assert.strictEqual(owned('tdsat_exam_suite_session_v1@mock@oA', '{}'), undefined, '导出仍带别人的模考会话');
  assert.strictEqual(owned('tdsat_exam_suite_session_v1@mock@oB', '{"startedAt":1}'), '{"startedAt":1}', '误删当前账号的模考会话');
  if (prevOwner === undefined) delete globalThis.TD_OWNER; else globalThis.TD_OWNER = prevOwner;
});

test('找回页导出也按当前账号过滤，不把同设备别人的答案打包', () => {
  const s = read('recover.html');
  const start = s.indexOf('function ownerIdentity');
  const end = s.indexOf('/* 从「导出完整备份」', start);
  assert.ok(start > 0 && end > start, '找回页没有导出过滤函数');
  const fn = new Function('localStorage', 'parse',
    s.slice(start, end) + '; return ownedBackupValue;');
  const store = {
    tdprofile_v1: JSON.stringify({ owner: 'B' }),
    tdsat_owner_device_v1: 'A'
  };
  store.getItem = (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null;
  const owned = fn(store, JSON.parse);
  const app = JSON.parse(owned('tdsat_app_v1', JSON.stringify({
    sections: { '1.1': { answers: { a: { o: 'A', v: 1 }, b: { o: 'B', v: 2 }, c: { v: 3 } } } }
  })));
  assert.deepStrictEqual(Object.keys(app.sections['1.1'].answers).sort(), ['b', 'c'], '找回页导出仍带别人的练习答案');
  assert.strictEqual(owned('tdpin_@@1.1@@q1', '#OA#1|1'), undefined, '找回页导出仍带别人的单题钉子');
  assert.strictEqual(owned('tdpin_@@1.1@@q1', '#OB#1|1'), '#OB#1|1', '找回页误删当前账号的单题钉子');
  assert.strictEqual(owned('tdsat_exam_suite_session_v1@mock@oA', '{}'), undefined, '找回页导出仍带别人的模考会话');
});

test('文件夹自动备份只收集当前账号，不把同设备别人的答案写进同步盘', () => {
  const s = read('folder-backup.js');
  const start = s.indexOf('function ownerIdentity');
  const end = s.indexOf('async function readBackupKeys', start);
  assert.ok(start > 0 && end > start, '文件夹备份没有导出归属过滤函数');
  const fn = new Function('localStorage', s.slice(start, end) + '; return { ownedRaw, ownedKeys };');
  const store = {
    tdprofile_v1: JSON.stringify({ owner: 'B' }),
    tdsat_owner_device_v1: 'A'
  };
  store.getItem = (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null;
  const { ownedRaw, ownedKeys } = fn(store);
  const app = JSON.parse(ownedRaw('tdsat_app_v1', JSON.stringify({
    sections: { '1.1': { answers: { a: { o: 'A', v: 1 }, b: { o: 'B', v: 2 }, c: { v: 3 }, d: { owner: 'A', v: 4 } } } }
  })));
  assert.deepStrictEqual(Object.keys(app.sections['1.1'].answers).sort(), ['b', 'c'], '文件夹备份仍收集别人的练习答案');
  assert.strictEqual(ownedRaw('tdpin_@@1.1@@q1', '#OA#1|1'), undefined, '文件夹备份仍收集别人的单题钉子');
  assert.strictEqual(ownedRaw('tdpin_@@1.1@@q1', '#OB#1|1'), '#OB#1|1', '文件夹备份误删当前账号的单题钉子');
  assert.strictEqual(ownedRaw('tdsat_exam_suite_session_v1@mock@oA', '{}'), undefined, '文件夹备份仍收集别人的模考会话');
  const kept = ownedKeys({ 'tdsat_app_v1': JSON.stringify({ sections: {} }), 'tdpin_@@x': '#OA#1|1' });
  assert.ok(kept.tdsat_app_v1 && !kept['tdpin_@@x'], 'ownedKeys 没有过滤旧备份里的别人钉子');
});

test('文件夹句柄与文件名按当前账号分键，B 不会继承 A 的目录', () => {
  const s = read('folder-backup.js');
  const start = s.indexOf('function ownerIdentity');
  const end = s.indexOf('async function pickDir', start);
  assert.ok(start > 0 && end > start, '文件夹备份没有按账号生成句柄键');
  const fn = new Function('localStorage', "var HANDLE_KEY = 'tdBackupDir';" + s.slice(start, end) + '; return { handleKey, fileName };');
  const store = { tdprofile_v1: JSON.stringify({ owner: 'A' }) };
  store.getItem = (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null;
  assert.strictEqual(fn(store).handleKey(), 'tdBackupDir@A');
  assert.strictEqual(fn(store).fileName(), 'SAT-Math-答案备份@A.json');
  store.tdprofile_v1 = JSON.stringify({ owner: 'B' });
  assert.strictEqual(fn(store).handleKey(), 'tdBackupDir@B');
  assert.strictEqual(fn(store).fileName(), 'SAT-Math-答案备份@B.json');
  store.tdprofile_v1 = JSON.stringify({ owner: 'guest' });
  assert.strictEqual(fn(store).handleKey(), 'tdBackupDir@guest');
  assert.strictEqual(fn(store).fileName(), 'SAT-Math-答案备份@guest.json');
});

test('找回页导出按钮明确只导出当前账号，不再写“完整备份”', () => {
  const h = read('recover.html');
  assert.match(h, /id="btnExport">导出当前账号备份<\/button>/, '中文按钮仍写“导出完整备份”');
  assert.match(h, /setT\('btnExport', 'Export current account backup'\)/, '英文按钮仍写 full backup');
  assert.match(read('privacy.html'), /找回页「导出当前账号备份」/, '隐私页仍把导出写成完整设备备份');
});
