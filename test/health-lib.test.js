'use strict';
/* 健康自检曾经连续假失败：主机少一个 z、OG 图 query 被当成资源令牌。
   这里锁住两个纯函数和配置文件主机一致性，避免每天的红灯又被误判成线上故障。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('只提取 src/href 的本站资源令牌，忽略 OG content 与外链', async () => {
  const { extractVersionTokens } = await import('../tools/health-lib.mjs');
  const html = [
    '<meta property="og:image" content="https://x/og/og-cover.png?v=20261206">',
    '<link rel="stylesheet" href="styles.css?v=abc123">',
    '<script src="app.js?v=def456&x=1"></script>',
    '<script src="https://cdn.example/x.js?v=deadbeef"></script>',
    '<link rel="preload" as="font" href="fonts/x.woff2?v=f5">',
  ].join('');
  assert.deepEqual(extractVersionTokens(html), ['abc123', 'def456']);
});

test('Supabase 健康端点拼在 /auth/v1/health，不再拿 publishable key 读 progress 表', async () => {
  const { supabaseAuthHealthUrl } = await import('../tools/health-lib.mjs');
  assert.equal(supabaseAuthHealthUrl('https://x.supabase.co/'), 'https://x.supabase.co/auth/v1/health');
});

test('health.mjs 的 Supabase 主机与 cloud-config 完全一致', async () => {
  const { supabaseUrlFromConfig } = await import('../tools/health-lib.mjs');
  const health = read('tools/health.mjs');
  const config = supabaseUrlFromConfig(read('cloud-config.js'));
  const m = health.match(/const SUPA_URL\s*=\s*['"]([^'"]+)['"]/);
  assert.ok(config, 'cloud-config.js 找不到 supabase.url');
  assert.ok(m, 'health.mjs 找不到 SUPA_URL');
  assert.equal(m[1], config);
  assert.match(health, /supabaseAuthHealthUrl\(SUPA_URL\)/, 'health.mjs 必须走认证健康端点');
  assert.doesNotMatch(health, /SUPA_URL\}\/rest\/v1\/progress/, 'health.mjs 不应再读受 RLS 保护的 progress 表');
});
