/* 英文模式下讲义页仍会露出的静态/错误态中文：
   - 板块页底部「讲义板块」「返回讲义板块」是静态 HTML，i18n 需要精确词条；
   - 空板块、加载失败、保存失败、图片 fallback 是运行时拼出来的，
     MutationObserver 只能翻译词典里已有的整串。
   这里锁住这些词条，避免英文页面突然夹回中文。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const win = {};
new Function('window', fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8'))(win);
const t = win.__i18nT;
const CJK = (s) => /[\u4e00-\u9fff]/.test(s);

const SAMPLES = [
  '讲义板块',
  '返回讲义板块',
  '待录入',
  '该板块暂无小节数据。',
  '讲义题目没有加载成功，刷新页面再试。',
  '答案保存失败：本地存储不可写，刷新后本题会丢失',
  '题目配图',
  '正在载入讲义题目…',
];

test('讲义页静态与错误态文案在英文界面不留中文', () => {
  const bad = SAMPLES.map((s) => [s, t(s)]).filter(([, en]) => CJK(en));
  assert.deepEqual(bad, [], '这些讲义页文案没有英文：' + bad.map(([zh, en]) => zh + ' → ' + en).join(' / '));
});

test('讲义板块返回链接的英文是完整短语', () => {
  assert.equal(t('返回讲义板块'), 'Back to Lecture Review');
  assert.equal(t('讲义板块'), 'Lecture Review');
});
