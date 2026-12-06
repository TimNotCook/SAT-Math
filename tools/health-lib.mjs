/* 自检脚本的纯函数：从页面 HTML 提取本地资源版本令牌，拼 Supabase 健康端点。
   分开是为了让 test/ 能在不联网的情况下锁住这两个曾经出过事的行为：
   - 旧实现用 /\?v=([0-9a-f]{6,})/ 扫全文，把 og:image 的 ?v=20261206 也当成资源令牌；
   - Supabase 主机在 cloud-config / CSP / firebase / vercel 里都带 z，只有 health.mjs 漏了。 */

export function extractVersionTokens(html) {
  const out = [];
  const re = /\b(?:src|href)="([^"]+?)\?v=([0-9a-f]{6,})(?:[^"]*)"/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const path = m[1];
    if (/^(?:[a-z]+:)?\/\//i.test(path)) continue;   // 只认本站相对资源
    out.push(m[2]);
  }
  return [...new Set(out)];
}

export function supabaseAuthHealthUrl(base) {
  return String(base || '').replace(/\/+$/, '') + '/auth/v1/health';
}

export function supabaseUrlFromConfig(source) {
  const m = String(source || '').match(/\burl\s*:\s*['"]([^'"]+)['"]/);
  return m ? m[1] : '';
}
