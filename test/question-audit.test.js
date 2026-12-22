/* 题库抄写体检：TD-23-24 那种「答案算对、题干抄反」的错误，普通单测抓不到，
   这里在 CI 的 test 环节直接扫全库。三类硬检查：
     A 参数顺序：同一题出现两个「increase of x by N」时，第一问必须 N=1，
       选项指数必须是 1/第二参数（例如 f 每 x+1 涨 p%，g 要每 x+1/4 涨 p% ⇒ k(1.83^x)^4）。
       —— 这正是 TD-23-24 抄反的那处。
     B 选项结构：mcq 必须恰好 4 个选项、不重复、答案字母在选项范围内（图选项题跳过）。
     C 双源漂移：data/text.js 与 data/questions.js 同一题数字 token 不一致（一边含另一边时跳过）。
   全部为 0 才算通过；任何一条命中都会带上题号把 CI 判红。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* 题库是浏览器脚本（window.TD_BANK / window.TD_TEXT），用 vm 直接求值最贴近线上 */
function load(overrides = {}) {
  const ctx = { window: {} };
  vm.createContext(ctx);
  for (const [file, src] of Object.entries({
    'data/questions.js': null,
    'data/text.js': null,
    ...overrides,
  })) {
    const code = src ?? fs.readFileSync(path.join(ROOT, file), 'utf8');
    vm.runInContext(code, ctx);
  }
  return { bank: ctx.window.TD_BANK || {}, text: ctx.window.TD_TEXT || {}, graphs: ctx.window.TD_CHOICE_GRAPHS || {} };
}

const numsOf = (s) =>
  [...new Set(String(s || '').match(/(?<![\d.])(\d+\s*\/\s*\d+|\d+\.\d+|\d+%)(?![\d.])/g) || [])]
    .map((x) => x.replace(/\s+/g, ''))
    .sort()
    .join(',');

function audit({ bank, text, graphs }) {
  const out = { total: 0, A: [], B: [], C: [] };
  const qs = Array.isArray(bank) ? bank : bank.questions || [];
  out.total = qs.length;
  for (const q of qs) {
    const t = text[q.id];
    /* A 参数顺序 */
    const src = String(q.stem || '');
    const anchors = [...src.matchAll(/increase of x by\s+([0-9./]+)/g)]
      .map((m) => m[1].replace(/\s+/g, '').replace(/[.]+$/, ''));
    if (anchors.length >= 2) {
      const [a1, a2] = anchors;
      const expectPow = a1 === '1' ? (() => {
        const inv = a2.split('/');
        return inv.length === 2 ? Number(inv[1]) / Number(inv[0]) : 1 / Number(a2);
      })() : null;
      /* 只校验「正确答案」的指数：干扰项本来就该写错，不然题目没意义 */
      const picked = String(t?.choices?.[q.answer] || '');
      const pow = /\)\s*\^\s*\{?\s*([0-9./]+)\s*\}?\s*$/.exec(picked);
      let powOk = true;
      if (pow && expectPow) {
        const v = pow[1].split('/');
        const n = v.length === 2 ? Number(v[1]) / Number(v[0]) : Number(v[0]);
        powOk = Math.abs(n - expectPow) < 1e-9;  /* n = v[1]/v[0] */
      }
      if (a1 !== '1' || (pow && !powOk)) {
        out.A.push({ id: q.id, anchors, picked, expectPow });
      }
    }
    /* B 选项结构 */
    const figChoices = (t?.figure || q.figure || []).map(String);
    const isFigureOptions = ['A', 'B', 'C', 'D'].every((k) => figChoices.includes(k)) || !!graphs[q.id];
    if (q.type === 'mcq' && !isFigureOptions && !q.choicesAreFigures) {
      const keys = Object.keys(t?.choices || q.choices || {});
      const vals = Object.values(t?.choices || q.choices || {}).map((x) => String(x).trim());
      if (keys.length !== 4 || new Set(vals).size !== vals.length || !keys.includes(q.answer)) {
        out.B.push({ id: q.id, keys, answer: q.answer });
      }
    }
    /* C 双源漂移 */
    if (t && t.stem && q.stem) {
      const a = numsOf(t.stem);
      const b = numsOf(q.stem);
      if (a && b && a !== b) {
        const sa = new Set(a.split(','));
        const sb = new Set(b.split(','));
        const subset = [...sa].every((x) => sb.has(x)) || [...sb].every((x) => sa.has(x));
        if (!subset) out.C.push({ id: q.id, text: a, bank: b });
      }
    }
  }
  return out;
}

test('题库体检：参数顺序 / 选项结构 / 双源数字 全部为 0', () => {
  const r = audit(load());
  assert.ok(r.total > 1000, `只读到 ${r.total} 题，题库没加载全`);
  assert.deepEqual(r.A.map((x) => x.id), [], '有题目的两处参数抄反了：答案和题干不是同一份题');
  assert.deepEqual(r.B.map((x) => x.id), [], '选项数量/重复/答案越界');
  assert.deepEqual(r.C.map((x) => x.id), [], '同一题两处题干里的数字不一致');
});

test('题库体检能真的抓到 TD-23-24 那种参数反写', () => {
  const r = audit(
    load({
      'data/questions.js':
        'window.TD_BANK={units:[],questions:[{"id":"X-1","type":"mcq","answer":"B","stem":' +
        JSON.stringify(
          'f(x) = k(1.83)^{x}\nThe function f is defined by the given equation, where k is a constant. ' +
            'The value of f(x) increases by p% for every increase of x by 1/4. For which of the following ' +
            'functions, where k is a constant, does the value of g(x) increase by p% for every increase of x by 1?',
        ) +
        '}]};',
      'data/text.js':
        'window.TD_TEXT={"X-1":{"choices":{"A":"g(x)=k(1.83^x)^{1/4}","B":"g(x)=k(1.83^x)^4",' +
        '"C":"g(x)=k(1.83)^{x+1/4}","D":"g(x)=k(1.83)^{x-1/4}"},"figure":[],"type":"mcq"}};',
    }),
  );
  assert.equal(r.A.length, 1, '体检没抓到参数反写的题');
  assert.equal(r.A[0].id, 'X-1');
  assert.equal(r.A[0].anchors[0], '1/4');
});
