/* tools/lib/cdp-wait.mjs — 有界等待 Chrome DevTools 端口就绪。
 *
 * 事故（canary 47996354532，2026-12-08）：verify_site.mjs 启动 Chrome 后直接
 * fetch /json/version；Chrome 没起得来时只快速试了约 12.5 秒，随后仍拿一个
 * 拒绝连接的端口发请求，CI 直接红。看起来像线上坏了，其实只是浏览器启动慢。
 *
 * 这里返回成功或抛出带端口、耗时和最后错误原因的异常；是否换端口重试由调用方
 * 决定。单独成文件是为了能在没有 Chrome 的机器上单测等待逻辑。
 */
import { setTimeout as sleep } from 'timers/promises';

export async function waitForCdp(port, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 30000;
  const intervalMs = Number(opts.intervalMs) > 0 ? Number(opts.intervalMs) : 250;
  const started = Date.now();
  let last = null;
  do {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(Math.min(2000, timeoutMs)),
      });
      if (r.ok) return true;
      last = `HTTP ${r.status}`;
    } catch (e) {
      last = (e && (e.code || e.message)) || String(e);
    }
    if (Date.now() - started >= timeoutMs) break;
    await sleep(Math.min(intervalMs, Math.max(1, timeoutMs - (Date.now() - started))));
  } while (Date.now() - started < timeoutMs + intervalMs);
  throw new Error(`Chrome CDP 未在 ${timeoutMs}ms 内就绪（端口 ${port}：${last || '无响应'}）`);
}
