/* 模考首帧语言守门：intro-ready 只代表题库到位，不代表 i18n 已切英文。
   1280 实测会先亮 400ms 中文「考试说明 / 开始前 30 秒」，所以英文未就绪时
   必须用整屏 "Preparing your test…" 占位盖住；data-lang=en 后自动撤掉。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'exam.html'), 'utf8');

test('模考英文未就绪时整屏占位挡住静态中文', () => {
  assert.match(html, /html:not\(\[data-lang="en"\]\) body\.exam-page\.is-mock\.intro-ready #stage-intro::before/,
    '缺少 data-lang 未就绪时的整屏占位规则');
  assert.match(html, /content:"Preparing your test…"/, '占位文案必须是英文');
  assert.match(html, /#stage-intro>\*\{visibility:hidden!important\}/,
    '占位期间必须隐藏 stage-intro 的中文子节点');
});

test('模考非隶属声明与 Privacy/Terms 入口不被页脚缺失吞掉', () => {
  assert.match(html, /Independent practice test\. Not affiliated with or endorsed by College Board\./);
  assert.match(html, /class="mock-legal-links"/);
  assert.match(html, /body\.exam-page:not\(\.is-mock\) \.mock-legal\{display:none!important\}/,
    '法务行只能在模考页出现，抽查页交给站点页脚');
});
