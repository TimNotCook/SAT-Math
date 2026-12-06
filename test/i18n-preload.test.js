/* test/i18n-preload.test.js — 英文词典只在英文或模考时加载
 * 真正调用 split_i18n.split() 跑一遍：exam 页要带模考判断，普通页只保留英文判断。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('英文词典按语言/模考条件加载，普通页不预取', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'satmath-i18n-'));
  try {
    writeFileSync(join(tmp, 'i18n.js'), '(function(){var EN = {"a":"b"}; var PATS = [];})();\n');
    writeFileSync(join(tmp, 'exam.html'), '<script src="i18n.js?v=abc123"></script>\n');
    writeFileSync(join(tmp, 'index.html'), '<script src="i18n.js?v=abc123"></script>\n');
    const py = `import sys; sys.path.insert(0, ${JSON.stringify(join(ROOT, 'tools'))}); import split_i18n; split_i18n.split(${JSON.stringify(tmp)})`;
    execFileSync('python3', ['-c', py], { encoding: 'utf8' });
    const exam = readFileSync(join(tmp, 'exam.html'), 'utf8');
    const index = readFileSync(join(tmp, 'index.html'), 'utf8');
    assert.match(exam, /mode=mock/);
    assert.match(exam, /i18n-en\.js\?v=abc123/);
    assert.doesNotMatch(index, /mode=mock/);
    assert.match(index, /i18n-en\.js\?v=abc123/);
    assert.doesNotMatch(exam, /<link[^>]+rel="preload"/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
