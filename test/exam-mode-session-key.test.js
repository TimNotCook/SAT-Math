'use strict';
/* 02-009：模考、单元抽查、不同抽查单元必须各存各的卷。 */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');

function sessionContext(search, owner) {
  const setup = [
    h.balancedBlock(src, 'function clamp(n, lo, hi)'),
    h.balancedBlock(src, 'function ownerNow()'),
    h.statementUntilSemicolon(src, 'const KEY_SESSION_BASE ='),
    h.statementUntilSemicolon(src, 'const KEY_SESSION_LEGACY ='),
    h.statementUntilSemicolon(src, 'const QP = new URLSearchParams'),
    h.statementUntilSemicolon(src, 'const MODE_REQUESTED ='),
    h.statementUntilSemicolon(src, 'const MODE = MODE_REQUESTED;'),
    h.statementUntilSemicolon(src, 'let QUIZ_UNIT = clamp('),
    h.lineContaining(src, "if (QP.get('unit') != null"),
    h.statementUntilSemicolon(src, 'const KEY_SESSION_SCOPE ='),
    h.statementUntilSemicolon(src, 'const SESSION_OWNER = ownerNow();'),
    h.statementUntilSemicolon(src, 'const KEY_SESSION ='),
    'globalThis.MODE = MODE;',
    'globalThis.QUIZ_UNIT = QUIZ_UNIT;',
    'globalThis.KEY_SESSION_SCOPE = KEY_SESSION_SCOPE;',
    'globalThis.KEY_SESSION = KEY_SESSION;',
  ].join('\n');

  return h.runSource(setup, {
    location: { search },
    window: { TD_OWNER: { current: () => owner } },
  }, 'exam-session-key.js');
}

test('会话键在 MODE / QUIZ_UNIT 初始化之后再计算，不能踩 TDZ', () => {
  const ctx = sessionContext('?mode=quiz&unit=2', 'guest');
  assert.equal(ctx.MODE, 'quiz');
  assert.equal(ctx.QUIZ_UNIT, 2);
  assert.match(ctx.KEY_SESSION_SCOPE, /^tdsat_exam_suite_session_v1@quiz@u2$/);
});

test('会话键按模式和抽查单元隔离，模考与抽查不再互覆盖', () => {
  const mock = sessionContext('', 'guest');
  assert.equal(mock.KEY_SESSION_SCOPE, 'tdsat_exam_suite_session_v1@mock');
  assert.equal(mock.KEY_SESSION, mock.KEY_SESSION_SCOPE);

  const quiz = sessionContext('?mode=quiz&unit=2', 'u_123');
  assert.equal(quiz.KEY_SESSION_SCOPE, 'tdsat_exam_suite_session_v1@quiz@u2');
  assert.equal(quiz.KEY_SESSION, quiz.KEY_SESSION_SCOPE + '@o' + encodeURIComponent('u_123'));
});

test('旧版单键只迁移同模式、同单元的卷，别的卷留在旧键等自己接手', () => {
  const legacyCheck = (mode, unitId, currentMode, currentUnit) => {
    const ctx = sessionContext(`?mode=${currentMode}${currentMode === 'quiz' ? `&unit=${currentUnit}` : ''}`, 'guest');
    const legacy = { mode, unitId };
    const code = [
      h.statementUntilSemicolon(src, 'const legacyMode ='),
      h.statementUntilSemicolon(src, 'const legacyUnit ='),
      h.statementUntilSemicolon(src, 'const sameScope ='),
      'globalThis.sameScope = sameScope;',
    ].join('\n');
    const scoped = h.runSource(code, { MODE: ctx.MODE, QUIZ_UNIT: ctx.QUIZ_UNIT, legacy }, 'legacy-scope.js');
    return scoped.sameScope;
  };

  assert.equal(legacyCheck('quiz', 2, 'quiz', 2), true);
  assert.equal(legacyCheck('quiz', 3, 'quiz', 2), false);
  assert.equal(legacyCheck('quiz', 2, 'mock', null), false);
  assert.equal(legacyCheck('mock', null, 'mock', null), true);
});
