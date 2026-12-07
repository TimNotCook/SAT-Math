/* 云 SDK 是运行时才插入的 <script>，不像页面脚本那样天然带 ?v=。
   如果它永远请求同一个裸路径，SDK 升级后浏览器和 Service Worker 会继续吃旧版。
   这份守卫要求：版本令牌由 cloud-config.js 从自身脚本 URL 取出，
   三个加载点都把它拼到 vendor 路径后面。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

test('云 SDK 从同源 vendor 加载时携带全站版本令牌', () => {
  const cfg = fs.readFileSync(path.join(ROOT, 'cloud-config.js'), 'utf8');
  assert.match(cfg, /document\.currentScript[\s\S]*?TD_ASSET_VERSION/,
    'cloud-config 没有从自己的 ?v= 提取版本令牌');
  assert.match(cfg, /TD_SDK_LOCAL\s*=\s*'vendor\/cloud\/workbuddy-cloud-sdk\.js'/,
    'cloud-config 没有生成带版本的 SDK 地址');

  for (const file of ['answer-cloud.js', 'draft-cloud.js', 'image-import.js']) {
    const js = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(js, /TD_SDK_LOCAL/,
      `${file} 没复用带版本的云 SDK 地址`);
  }
});
