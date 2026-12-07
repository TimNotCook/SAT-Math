/* 02-009：模考、单元抽查、不同抽查单元必须各存各的卷。
   旧实现只有一个 tdsat_exam_suite_session_v1，Unit 1 的卷会被 Unit 2 开考覆盖。
   这里锁三件事：键按模式+单元隔离、旧键只迁移同模式的卷、初始化顺序不再踩 TDZ。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');

test('会话键在 MODE / QUIZ_UNIT 初始化之后再计算，不能踩 TDZ', () => {
  const modeAt = SRC.indexOf('const MODE = MODE_REQUESTED;');
  const unitAt = SRC.indexOf('let QUIZ_UNIT = clamp(');
  const keyAt = SRC.indexOf('const KEY_SESSION_SCOPE = KEY_SESSION_BASE');
  assert.ok(modeAt > -1 && unitAt > -1 && keyAt > -1, 'exam.js 缺少 MODE/QUIZ_UNIT/KEY_SESSION 声明');
  assert.ok(keyAt > modeAt && keyAt > unitAt, 'KEY_SESSION 在 MODE/QUIZ_UNIT 之前初始化，会抛 ReferenceError');
  assert.ok(!/String\(MODE \|\| 'mock'\)/.test(SRC), '旧写法 `MODE ||` 在声明前执行，仍会踩 TDZ');
});

test('会话键按模式和抽查单元隔离，模考与抽查不再互覆盖', () => {
  assert.match(SRC, /const KEY_SESSION_SCOPE = KEY_SESSION_BASE[\s\S]{0,220}MODE === 'quiz'[\s\S]{0,80}'@u' \+ QUIZ_UNIT/,
    'KEY_SESSION_SCOPE 没有同时带模式和抽查单元');
  assert.match(SRC, /const KEY_SESSION = KEY_SESSION_SCOPE \+[\s\S]{0,160}'@o' \+ encodeURIComponent\(SESSION_OWNER\)/,
    '登录账号的会话键没有账号后缀，换账号会恢复别人的卷');
});

test('旧版单键只迁移同模式、同单元的卷，别的卷留在旧键等自己接手', () => {
  assert.match(SRC, /const legacyUnit = legacyMode === 'quiz' \? Number\(legacy && legacy\.unitId\) : null;/, '旧会话迁移没有校验 unitId');
  assert.match(SRC, /sameScope = legacyMode === String\(MODE\)[\s\S]{0,160}MODE !== 'quiz' \|\| legacyUnit === QUIZ_UNIT/, '旧会话迁移的 scope 判定不完整');
});

