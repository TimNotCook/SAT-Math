/* test/en-jiangyi-section-names.test.js
 *
 * 2026-11-28 巡检：讲义页页脚是「2.2 散点图与表格图像 · p45 #1」这种拼串，
 * 靠 i18n 词块表整段替换。教材目录的小节名与练习页 20 个板块名不完全同形
 * （「散点图与表格图像」vs「散点图与统计图表」），缺词条时英文界面整行留中文。
 * 这里把讲义 24 个小节名逐个过一遍，缺一条就红。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const win = {};
new Function('window', fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8'))(win);
const t = win.__i18nT;

const CJK = s => /[\u4e00-\u9fff]/.test(s);

/* 讲义页四个板块（JY1…JY4）在数据里声明的小节名 */
const SECTIONS = [
  '比率、比例、百分比与单位换算',
  '散点图与表格图像',
  '数据分析：集中趋势与离散程度',
  '调查、观察性研究与实验',
  '样本统计推断与误差范围',
  '等价表达式：因式分解与分离',
  '运算：指数与根式、有理式、多项式',
  '求解：二次、根式、分式方程与非线性方程组',
  '图像：二次、指数与多项式函数',
  '非线性函数的建立与解读',
  '三角形、全等与相似',
  '圆',
];
/* 已经在词典里的其余小节名，同样不该漏 */
const ALSO = [
  '线性方程与函数图像', '一元线性方程求解', '线性函数与方程解读',
  '线性方程与不等式应用题', '线性不等式与图像', '绝对值与方程',
  '比率、百分比与单位换算', '散点图与统计图表', '线性与指数关系',
  '概率与条件概率', '数据分析：集中与离散',
  '指数、根式与多项式运算', '二次、根式与分式方程', '二次与多项式函数图像',
  '函数记号与变换', '非线性函数建模与解读', '直线与角', '面积与体积',
  '三角函数与单位圆',
];

test('讲义小节名在英文界面都有英文', () => {
  const miss = SECTIONS.concat(ALSO).filter(cn => {
    const en = t(cn);
    return en === cn || CJK(en);
  });
  assert.deepEqual(miss, [], '这些讲义小节名没有英文：' + miss.join(' / '));
});

test('页脚整串（编号 + 小节名 + 页码题号）翻完不留中文', () => {
  const samples = [
    '2.2 散点图与表格图像 · p45 #1',
    '2.1 比率、比例、百分比与单位换算 · p39 #1',
    '4.5 圆 · p121 #3',
  ];
  const bad = samples.filter(s => CJK(t(s)));
  assert.deepEqual(bad, [], '页脚仍有中文：' + bad.map(s => s + ' → ' + t(s)).join(' / '));
});

test('单字「圆」不进词块表：含圆的长说法不许被拆坏', () => {
  assert.strictEqual(t('三角函数与单位圆'), 'Trigonometry and the Unit Circle');
  assert.strictEqual(t('单位圆'), 'Unit Circle');
  assert.strictEqual(t('圆的方程'), 'Equation of a Circle');
});
