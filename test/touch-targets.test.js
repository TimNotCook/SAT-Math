/* 05-003：iPad 粗指针下，作答页翻页键/位置键/工具键与公告关闭键不得低于 44px。
   这条只锁触屏断点，桌面端紧凑尺寸保持原样。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'app.css'), 'utf8');
const CHROME = fs.readFileSync(path.join(ROOT, 'site-chrome.css'), 'utf8');

test('作答页粗指针：翻页键与位置键抬到 44px', () => {
  assert.match(APP, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]{0,900}?\.drill-page-button\{width:44px!important;min-width:44px!important;height:44px!important\}/,
    '缺少粗指针下 .drill-page-button 的 44px 规则');
  assert.match(APP, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]{0,900}?\.drill-position-button\{height:44px!important;min-height:44px!important\}/,
    '缺少粗指针下 .drill-position-button 的 44px 规则');
});

test('作答页粗指针：标记/工具/隐藏计时键不低于 44px', () => {
  assert.match(APP, /\.drill-mark-button,[\s\S]{0,180}?\.exam-tool-link,[\s\S]{0,180}?\.exam-action-button,[\s\S]{0,180}?\.exam-hide-timer\{min-height:44px!important\}/,
    '工具键没有统一抬到 44px');
});

test('公告关闭键粗指针下为 44×44', () => {
  assert.match(CHROME, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]{0,200}?\.td-notice-x\{width:44px;height:44px\}/,
    '公告关闭键仍低于 44px 触控目标');
});
