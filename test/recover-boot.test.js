/* recover-boot.js —— 模考页 / 记录页的启动自动找回
 * 这套逻辑与 app-core 的 autoHealLostSections 同口径：只对启动时一条答案都没有的
 * 板块补缺，不覆盖已有作答。这里用最小 DOM/存储桩直接跑真文件，防止以后改崩。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'recover-boot.js'), 'utf8');

function boot(store, opts = {}) {
  const mem = Object.assign({}, store);
  const api = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: (k) => { delete mem[k]; },
  };
  // Object.keys(localStorage) 要能枚举出真实数据键，桩里的方法不能被当成键
  const localStorage = new Proxy(api, {
    ownKeys: () => Object.keys(mem),
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    get: (t, k) => (k in t ? t[k] : (k in mem ? mem[k] : undefined)),
  });
  const appended = [];
  const document = {
    body: { appendChild: (n) => appended.push(n) },
    documentElement: { lang: opts.lang || '' },
    getElementById: () => null,
    createElement: () => ({
      style: {}, textContent: '', attrs: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild() {}, addEventListener() {}, parentNode: null,
    }),
    querySelectorAll: () => [],
mounted: true,
  };
  const location = { search: opts.search || '' };
  const window = { localStorage, document, location, TD_BANK: opts.bank, console: { info() {}, debug() {}, warn() {} } };
  document.defaultView = window;
  window.window = window;
  vm.createContext(window);
  vm.runInContext(SRC, window);
  return { mem, window, appended };
}

const ans = (v, correct) => ({ v: v, correct: !!correct, ts: 1 });

test('空板块从快照 + 错题本 + 模考留档三处合回，并弹提示', () => {
  const D = { sections: { L1: { answers: {}, cursor: 0 } }, lang: 'zh' };
  const store = {
    tdsat_app_v1: JSON.stringify(D),
    tdsat_backup_1: JSON.stringify({ sections: { L1: { answers: { q1: ans('A', true) } } } }),
    tdsat_imported_wrong_v1: JSON.stringify({ items: [{ matchSec: 'L1', matchId: 'q2', given: 'C' }] }),
    tdsat_exam_suite_results_v1: JSON.stringify([{ date: 5, detail: [{ section: 'L1', id: 'q3', given: 'D', correct: false }] }]),
  };
  const { mem, appended } = boot(store, { bank: { all: { L1: 1 } } });
  const out = JSON.parse(mem.tdsat_app_v1);
  assert.deepStrictEqual(Object.keys(out.sections.L1.answers).sort(), ['q1', 'q2', 'q3']);
  assert.strictEqual(out.sections.L1.answers.q2.correct, false);
  assert.strictEqual(out.sections.L1.answers.q2.importSource, 'wrongbook');
  assert.strictEqual(out.sections.L1.answers.q3.importSource, 'exam');
  assert.strictEqual(appended.length, 1, '应弹一条找回提示');
  assert.match(appended[0].textContent, /找回 3 条/);
});

test('英文界面找回提示用英文，并让读屏播报', () => {
  const store = {
    tdsat_app_v1: JSON.stringify({ sections: { L1: { answers: {} } } }),
    tdsat_backup_1: JSON.stringify({ sections: { L1: { answers: { q1: ans('A', true) } } } }),
  };
  const { appended } = boot(store, { bank: { all: { L1: 1 } }, lang: 'en' });
  assert.strictEqual(appended.length, 1);
  assert.match(appended[0].textContent, /Restored 1 answer/);
  assert.strictEqual(appended[0].attrs.role, 'status');
  assert.strictEqual(appended[0].attrs['aria-live'], 'polite');
  assert.strictEqual(appended[0].attrs['aria-atomic'], 'true');
});

test('已有作答的板块一条都不动（只补空节）', () => {
  const D = { sections: { L2: { answers: { q9: ans('B', true) } } } };
  const store = {
    tdsat_app_v1: JSON.stringify(D),
    tdsat_backup_1: JSON.stringify({ sections: { L2: { answers: { q9: ans('A', false), q10: ans('C', true) } } } }),
  };
  const { mem, appended } = boot(store, { bank: { all: { L2: 1 } } });
  const out = JSON.parse(mem.tdsat_app_v1);
  assert.strictEqual(Object.keys(out.sections.L2.answers).length, 1);
  assert.strictEqual(out.sections.L2.answers.q9.v, 'B', '不能覆盖用户已有答案');
  assert.strictEqual(appended.length, 0, '没补就不该弹提示');
});

test('同一题多来源只取第一条，不重复计数', () => {
  const store = {
    tdsat_app_v1: JSON.stringify({ sections: { L3: { answers: {} } } }),
    tdsat_backup_1: JSON.stringify({ sections: { L3: { answers: { q1: ans('A', true) } } } }),
    tdsat_exam_suite_results_v1: JSON.stringify([{ date: 7, detail: [{ section: 'L3', id: 'q1', given: 'A', correct: true }] }]),
  };
  const { mem, appended } = boot(store, { bank: { all: { L3: 1 } } });
  const out = JSON.parse(mem.tdsat_app_v1);
  assert.strictEqual(Object.keys(out.sections.L3.answers).length, 1);
  assert.strictEqual(out.sections.L3.answers.q1.importSource, 'snapshot');
  assert.match(appended[0].textContent, /找回 1 条/);
});

test('两个页面都挂上了这个脚本，且模考页在 exam.js 之前注入', () => {
  const exam = fs.readFileSync(path.join(__dirname, '..', 'exam.html'), 'utf8');
  const history = fs.readFileSync(path.join(__dirname, '..', 'history.html'), 'utf8');
  assert.match(exam, /data-td-app src="recover-boot\.js/);
  assert.match(history, /data-td-app src="recover-boot\.js/);
  assert.ok(exam.indexOf('recover-boot.js') < exam.indexOf('src="exam.js'), '必须早于 exam.js');
  assert.ok(history.indexOf('recover-boot.js') < history.indexOf('src="history-page.js'), '必须早于 history-page.js');
});

test('找回页自己就能从导出的备份文件恢复（导出/导入在同一页闭环）', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'recover.html'), 'utf8');
  assert.match(s, /var EN = false, IDB = null;[\s\S]*?try \{ IDB = window\.indexedDB; \} catch \(e\) \{ \}/,
    '找回页必须先 try 探测 indexedDB，隐私模式 getter 会抛 SecurityError');
  assert.strictEqual((s.match(/window\.indexedDB/g) || []).length, 1, '只允许守卫里读一次全局 getter');
  assert.doesNotMatch(s, /indexedDB\.open/);
  assert.match(s, /IDB\.open\('tdsat_big_v1'/);
  assert.ok(/id="btnImport"/.test(s), '找回页缺「从备份文件恢复」入口');
  assert.ok(/id="backupPick"[^>]*type="file"|type="file"[^>]*id="backupPick"/.test(s), '缺文件选择框');
  /* 空机（本机没有可扫描记录）时 resultCard 是 hidden；导入入口若藏在里面，
     用户就永远点不到——这恰好是“换了设备/清了缓存”最需要它的时候。 */
  const importAt = s.indexOf('id="btnImport"');
  const resultAt = s.indexOf('id="resultCard"');
  assert.ok(importAt >= 0 && importAt < resultAt, '「从备份文件恢复」必须在 resultCard 之外，空机也要可见');
  /* 280/320 导入备份后记录表不能被时间列撑爆；#507 曾把 #508 的窄屏规则整段回退。 */
  assert.match(s, /th\{color:#667085;font-weight:500;white-space:nowrap\}/, '记录表表头必须不换行');
  assert.match(s, /td:nth-child\(2\),th:nth-child\(2\)\{white-space:nowrap\}/, '作答数列必须不换行');
  assert.match(s, /@media\(max-width:360px\)\{table\{table-layout:fixed\}/, '280/320 记录表必须固定布局');
  assert.match(s, /s\.store==='file'\?L\('备份文件'/, '导入的记录必须显示“备份文件”，不能露出 tdsat_app_v1');
  const imp = s.slice(s.indexOf('function importBackupFile'), s.indexOf('function exportAll'));
  assert.ok(imp.length > 200, '导入解析函数没找到');
  assert.ok(/addSource\('import:'\+k/.test(imp), '导入记录要带 import: 前缀，否则 restore 会把它当当前进度排除，导入变空操作');
  assert.ok(/data\.keys/.test(imp), '找回页不认设置页/文件夹备份的 keys 格式');
  assert.ok(/s\.store==='file'\?L\('备份文件'/.test(s), '导入来源应显示“备份文件”');
  /* 导入本身不许落盘：写入交给 restore()，才保住「只增不减 + 恢复前自动备份」。 */
  assert.ok(!/localStorage\.setItem/.test(imp), '导入不许直接写存储，必须走 restore()');
});

test('英文界面的 noteLine 不能吞掉 #recoverUrl（地址提示要完整保留）', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'recover.html'), 'utf8');
  /* noteLine 里有 <b id="recoverUrl">，末尾脚本再把当前地址写进去。
     若英文分支用 setT('noteLine', ...) 走 textContent，整个 <b> 会被删掉，
     句子就断在 "On an iPad with Safari use "，英文用户看不到网址。 */
  assert.ok(!/setT\('noteLine'/.test(s), '英文 noteLine 不能用 setT 覆盖，会删掉 #recoverUrl');
  assert.ok(/bb\.id\s*=\s*'recoverUrl'/.test(s), '英文分支要重新插入 #recoverUrl');
  assert.ok(/getElementById\('recoverUrl'\)\.textContent\s*=\s*location\.origin/.test(s), '末尾脚本要把当前地址写进 #recoverUrl');
});

test('恢复前备份必须拍「恢复前」，base 不能直接引用 live', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'recover.html'), 'utf8');
  /* 若 base=live||{}，合并会就地改 live，随后 JSON.stringify(live) 写下的
     “恢复前备份”其实是合并后的状态——回滚等于没回滚。实测过：备份里 3 题，
     恢复前只有 1 题。 */
  assert.ok(/var base=live\?JSON\.parse\(JSON\.stringify\(live\)\):\{sections:\{\}\}/.test(s),
    'base 必须深拷贝 live，否则「恢复前备份」备份的是合并后的数据');
  assert.ok(!/var base=live\|\|\{sections:\{\}\}/.test(s), '不能再直接引用 live');
});

test('找回页能回滚到上一次恢复前的备份（有入口、写入仍走 BigStore）', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'recover.html'), 'utf8');
  assert.ok(/id="undoCard"/.test(s), '缺回滚卡');
  assert.ok(/function listBackups\(\)/.test(s), '缺备份列表');
  assert.ok(/function rollbackTo\(btn\)/.test(s), '缺回滚动作');
  assert.ok(/LIVE\+'_pre_rollback_'\+Date\.now\(\)/.test(s), '回滚前必须再存一份当前进度');
  assert.ok(/writeBigStore\(preKey, curRaw\)/.test(s), '回滚前的备份也要进 BigStore，不能只写原生存储');
});

test('恢复备份不算「作答记录」：不进记录表，也不进导出包', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'recover.html'), 'utf8');
  /* 每次恢复都会写一份 tdsat_app_v1_recover_backup_<ts>。若它被当成记录，
     记录表和导出包会随每次恢复越滚越大，用户还会看到一堆自己没导过的“来源”。 */
  const fn = s.slice(s.indexOf('function exportableKey'), s.indexOf('function importBackupFile'));
  assert.ok(/k\.indexOf\(LIVE\+'_recover_backup_'\)===0/.test(fn), '恢复备份要排除在记录/导出之外');
  assert.ok(/k\.indexOf\(LIVE\+'_pre_rollback_'\)===0/.test(fn), '回滚前副本也要排除');
  const exportKey = new Function("var LIVE='tdsat_app_v1';" + fn + '; return exportableKey;')();
  for (const key of ['tdsat_app_v1_recover_backup_x', 'tdsat_app_v1_pre_rollback_x', 'tdsat_app_v1_bad_x', 'tdsat_progress_save_v1_bad_x', 'tdsat_anon_x', 'tdsat_snap_x', 'tdsat_ans_cloud_x']) {
    assert.equal(exportKey(key), false, '找回页实际仍会导出内部副本 ' + key);
  }
  assert.equal(exportKey('tdsat_app_v1'), true, '找回页误伤正常作答键');
  assert.equal(exportKey('tdpin_@@x'), true, '找回页把单题钉子也滤掉了');
  /* 回滚列表必须还能看到它们，否则这道过滤会把回滚入口也一起关掉。 */
  assert.ok(/function listBackups\(\)/.test(s), '回滚列表不能跟着被过滤掉');
});

test('恢复出来的进度带 savedAt，别在按时间比新旧时被当成 1970 年的旧数据', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'recover.html'), 'utf8');
  const fn = s.slice(s.indexOf('function restore('), s.indexOf('function exportableKey'));
  assert.ok(/if\(!base\.savedAt\)\s*base\.savedAt\s*=\s*Date\.now\(\)/.test(fn), '合并完要补 savedAt');
  assert.ok(fn.indexOf('base.savedAt') < fn.indexOf('payload=JSON.stringify(base)'), 'savedAt 要在序列化 payload 之前补上');
});

test('找回页导入单题钉子：导入只收集，恢复时才按时间戳写回', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'recover.html'), 'utf8');
  assert.match(s, /PIN_PREFIX='tdpin_@@'/, '找回页没有识别单题钉子前缀');
  assert.match(s, /function pinOf\(k,raw\)/, '找回页没有解析单题钉子');
  assert.match(s, /function pinDead\(raw\)/, '找回页没有识别带归属前缀的钉子墓碑');
  const d0 = s.indexOf('function pinDead');
  const d1 = s.indexOf('\n  }\n', d0) + 5;
  const pinDead = new Function(s.slice(d0, d1) + '; return pinDead;')();
  assert.equal(pinDead('#O##DEL#|1'), true, '空归属墓碑没识别');
  assert.equal(pinDead('#OB##DEL#|1'), true, '带归属墓碑没识别');
  assert.equal(pinDead('#O#B|1'), false, '正常钉子被当成墓碑');
  assert.match(s, /if\(k\.indexOf\(PIN_PREFIX\)===0\)\{ addPin\(k,raw,false\); continue; \}/,
    '本机扫描必须认出单题钉子，否则只有钉子的设备仍显示“没有找到记录”');
  const imp = s.slice(s.indexOf('function importBackupFile'), s.indexOf('function exportAll'));
  assert.match(imp, /addPin\(k,raw,true\)/, '导入备份没有收下单题钉子');
  assert.match(imp, /filePins\[k\]=1/, '导入备份没有统计单题钉子');
  assert.ok(!/localStorage\.setItem/.test(imp), '导入阶段不许直接写存储，必须等 restore()');
  const rest = s.slice(s.indexOf('function restore('), s.indexOf('function importBackupFile'));
  assert.match(rest, /pinBag\[k\]; if\(!ent \|\| !ent\.file\) return;/, '恢复时没有只写导入文件里的钉子');
  assert.match(rest, /localStorage\.setItem\(k,raw\)/, '恢复时没有把单题钉子写回');
  assert.match(rest, /inc\.ts>=oldPin\.ts/, '恢复时没有按时间戳保护本机更新的钉子');
});

test('恢复备份只留最近 5 份，别让内部副本无限吃存储', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'recover.html'), 'utf8');
  assert.ok(/var BACKUP_KEEP=5/.test(s), '要有明确保留上限');
  const fn = s.slice(s.indexOf('function pruneBackups'), s.indexOf('function listBackups'));
  assert.ok(/function deleteBigStore\(k\)/.test(s), '要有直删 IndexedDB 的能力（门面没接管时 removeItem 只删原生层）');
  assert.ok(/deleteBigStore\(x\.k\)/.test(fn), '超出上限的副本要真的删掉');
  assert.ok(/indexOf\(LIVE\+'_recover_backup_'\)/.test(fn) && /indexOf\(LIVE\+'_pre_rollback_'\)/.test(fn),
    '只清这两种内部副本，不许误伤作答记录');
  assert.ok(/function start\(\)\{ scan\(\); renderUndo\(\); pruneBackups\(\);/.test(s), '每次打开找回页顺手收敛一次');
  assert.ok(!/min-height:40px/.test(s), '回滚按钮不该比其它按钮矮');
});


test('recover.html 的 #recoverUrl 在源码里只有一个 id', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'recover.html'), 'utf8');
  const markup = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/gi, '');
  const ids = [...markup.matchAll(/\bid=["']recoverUrl["']/g)];
  assert.equal(ids.length, 1, 'recoverUrl 重复声明会让 getElementById 指向不确定的节点');
});
