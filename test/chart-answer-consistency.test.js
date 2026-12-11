/* 图形与答案一致性守卫
   来由：2026-12-11 意见箱附图反馈 TD-12-19「图形错误」——原图三条线互不相交，
   答案却是两条线的交点 (-3/2, 7/2)，纯靠肉眼审核漏掉了。
   这类错不能只修一次，得让「图和答案对不上」在测试里直接变红。
   做法：从 data/figures.js 取出「绝对值和直线组成的方程组」这类图，
   按线段求交点，再对 data/questions.js 的答案选项坐标，必须恰好命中一个。 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

global.window = {};
require(path.join(__dirname, '..', 'data', 'figures.js'));
require(path.join(__dirname, '..', 'data', 'questions.js'));
require(path.join(__dirname, '..', 'data', 'text.js'));

const SPECS = global.window.TD_FIG_SPECS || {};
const BANK = global.window.TD_BANK || global.window.TD_QUESTIONS || {};
const TEXT = global.window.TD_TEXT || global.window.TD_CHOICE_TEXT || {};

function segInter(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return [a[0] + t * r[0], a[1] + t * r[1]];
}

function near(p, q) {
  return Math.abs(p[0] - q[0]) < 0.02 && Math.abs(p[1] - q[1]) < 0.02;
}

function flat(list) {
  if (!list) return [];
  if (Array.isArray(list)) return list;
  return Object.keys(list).map(k => list[k]);
}

test('带交点的方程组图：画出的交点必须等于正确选项的坐标', () => {
  const bad = [];
  const ids = Object.keys(SPECS).filter(id => {
    const sp = SPECS[id];
    return sp && sp.type === 'chart' && Array.isArray(sp.series) && sp.series.length >= 2;
  });
  for (const id of ids) {
    const sp = SPECS[id];
    const qs = flat(BANK[id] || BANK.find && BANK.find(q => q.id === id));
    const q = Array.isArray(BANK) ? BANK.find(x => x.id === id) : (BANK[id] || null);
    if (!q) continue;
    // 只查「求两条线交点」这类题：选项里出现成对坐标才算
    const opts = q.choices || q.options || (TEXT[id] && (TEXT[id].choices || TEXT[id])) || null;
    if (!opts) continue;
    const coords = [];
    const keys = Array.isArray(opts) ? opts.map((t, i) => [String.fromCharCode(65 + i), t]) : Object.keys(opts).map(k => [k, opts[k]]);
    for (const [k, v] of keys) {
      const m = String(v == null ? '' : v).match(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/);
      if (m) coords.push([k, [Number(m[1]), Number(m[2])]]);
    }
    if (coords.length < 2) continue;

    const pts = [];
    const lines = sp.series.filter(s => Array.isArray(s.points) && s.points.length === 2);
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const p = segInter(lines[i].points[0], lines[i].points[1], lines[j].points[0], lines[j].points[1]);
        if (p) pts.push(p);
      }
    }
    const answerKey = String(q.answer || '').trim().toUpperCase();
    const hit = coords.find(([, xy]) => pts.some(p => near(p, xy)));
    if (!hit) bad.push(`${id}: 图上没有交点对上任何一个选项坐标（交点 ${JSON.stringify(pts)}）`);
    else if (hit[0] !== answerKey) bad.push(`${id}: 图交点对应选项 ${hit[0]}，但答案键是 ${answerKey}`);
  }
  assert.deepStrictEqual(bad, [], '图形与答案不一致：\n' + bad.join('\n'));
});

test('TD-12-19 回归锚点：交点必须是 (-3/2, 7/2)，且别把 V 的顶点当解', () => {
  const sp = SPECS['TD-12-19'];
  assert.ok(sp, '缺 TD-12-19 的图形定义');
  const l = sp.series.filter(s => s.points && s.points.length === 2);
  /* 三条线两两相交，V 的两条臂会在顶点处「相交」，那是接合点不是解；
     统计端点被几条线共用，共用 ≥2 次的位置不算交点。 */
  const ends = new Map();
  const key = p => p[0] + ',' + p[1];
  for (const s of l) for (const p of s.points) ends.set(key(p), (ends.get(key(p)) || 0) + 1);
  const pts = [];
  for (let i = 0; i < l.length; i++)
    for (let j = i + 1; j < l.length; j++) {
      const p = segInter(l[i].points[0], l[i].points[1], l[j].points[0], l[j].points[1]);
      if (p && (ends.get(key(p)) || 0) < 2) pts.push(p);
    }
  assert.ok(Math.abs(pts.length - 1) < 1e-9, `TD-12-19 应只有唯一解，实际 ${pts.length} 个：${JSON.stringify(pts)}`);
  assert.ok(near(pts[0], [-1.5, 3.5]), `TD-12-19 交点应为 (-1.5, 3.5)，实际 ${JSON.stringify(pts[0])}`);
});
