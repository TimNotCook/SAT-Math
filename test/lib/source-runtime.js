'use strict';
/* test/lib/source-runtime.js — 行为测试用的最小运行时工具。
 *
 * 这里允许读取源码，是为了把真实业务片段放进 Node 沙箱执行；断言针对的是
 * 执行后的返回值 / 状态，而不是源码里是否仍存在某段字符串。
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function readText(root, rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function defaultSandbox(extra = {}) {
  const sandbox = {
    console,
    Math,
    JSON,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    ArrayBuffer,
    Map,
    Set,
    Promise,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout,
    clearTimeout,
    localStorage: fakeStorage({}),
    window: {},
    document: {
      documentElement: { setAttribute() {}, getAttribute() { return null; } },
      body: { classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} },
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement() { return { setAttribute() {}, appendChild() {} }; },
    },
    ...extra,
  };
  sandbox.window = sandbox.window || {};
  return sandbox;
}

function fakeStorage(store = {}) {
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    _store: store,
  };
}

function runSource(code, extraSandbox = {}, filename = 'behavior-source.js') {
  const sandbox = defaultSandbox(extraSandbox);
  const context = vm.createContext(sandbox);
  vm.runInContext(code, context, { filename, displayErrors: true });
  return context;
}

function balancedClose(src, openChar, closeChar, openStart) {
  let depth = 0;
  let inString = null;
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;
  for (let i = openStart; i < src.length; i += 1) {
    const ch = src[i];
    const next = src[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i += 1; }
      continue;
    }
    if (inString) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === inString) inString = null;
      continue;
    }
    if (ch === '/' && next === '/') { inLineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i += 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { inString = ch; continue; }
    if (ch === openChar) depth += 1;
    if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error('片段括号未收口');
}

function balancedBlock(src, startMarker, openChar = '{', closeChar = '}') {
  const start = src.indexOf(startMarker);
  if (start < 0) throw new Error('找不到片段：' + startMarker);
  const open = src.indexOf(openChar, start);
  if (open < 0) throw new Error('找不到起始括号：' + startMarker);
  const close = balancedClose(src, openChar, closeChar, open);
  return src.slice(start, close + 1);
}

function blockBetween(src, startMarker, endMarker) {
  if (!endMarker) {
    const start = src.indexOf(startMarker);
    if (start < 0) throw new Error('找不到片段：' + startMarker);
    return src.slice(start);
  }
  const start = src.indexOf(startMarker);
  if (start < 0) throw new Error('找不到片段：' + startMarker);
  const end = src.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error('找不到片段收口：' + endMarker);
  return src.slice(start, end + endMarker.length);
}

function arrowConstBlock(src, marker) {
  const start = src.indexOf(marker);
  if (start < 0) throw new Error('找不到片段：' + marker);
  const arrow = src.indexOf('=>', start);
  if (arrow < 0) throw new Error('找不到箭头函数：' + marker);
  const open = src.indexOf('{', arrow);
  if (open < 0) return statementUntilSemicolon(src, marker);
  const close = balancedClose(src, '{', '}', open);
  return src.slice(start, close + 1) + ';';
}

function statementUntilSemicolon(src, marker) {
  const start = src.indexOf(marker);
  if (start < 0) throw new Error('找不到语句：' + marker);
  let inString = null;
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;
  for (let i = start; i < src.length; i += 1) {
    const ch = src[i];
    const next = src[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i += 1; }
      continue;
    }
    if (inString) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === inString) inString = null;
      continue;
    }
    if (ch === '/' && next === '/') { inLineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i += 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { inString = ch; continue; }
    if (ch === ';') return src.slice(start, i + 1);
  }
  throw new Error('语句未收口：' + marker);
}

function lineContaining(src, marker) {
  const lines = src.split('\n');
  const idx = lines.findIndex((line) => line.includes(marker));
  if (idx < 0) throw new Error('找不到行：' + marker);
  return lines[idx];
}

module.exports = {
  readText,
  runSource,
  balancedBlock,
  blockBetween,
  statementUntilSemicolon,
  arrowConstBlock,
  lineContaining,
  fakeStorage,
  defaultSandbox,
};
