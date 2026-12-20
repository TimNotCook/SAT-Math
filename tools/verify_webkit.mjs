#!/usr/bin/env node
/* tools/verify_webkit.mjs — Safari/WebKit 兼容性静态闸。
 *
 * 为什么是静态闸：本地 WPE/WebKitGTK 起不来（缺 GTK4/GStreamer 系统库，apt 被内网
 * 代理挡在 80 端口），GitHub Actions 的 compat-probe 才是真跑引擎的地方。PR 里能
 * 稳定拦住回归的只有静态扫描：谁新写了一个没有兜底的 :has()/dvh/可选链，就在合并
 * 前变红，而不是等 iOS 用户反馈白屏。
 *
 * 基线为什么用指纹而不是行号：第一版按「文件:行号」记录基线，任何一次第 10 行的
 * 改动都会把后面几百条 :has() 全部顶成"新引入"——上线 5 天后实测 632 条假红，闸门
 * 等于失效。现在按「特性 id + 归一化后的整行内容」取 sha1 指纹：行号漂移不算新增，
 * 同一条规则被复制到第二处（count 变大）仍然算新增。
 *
 * 退出码：
 *   0 = 通过：每条命中都能指到兜底，或在基线里（= 已确认的历史用法）
 *   1 = 发现基线外的高风险用法（新引入且无兜底）
 *   2 = 工具自身错误（读不到源码、证据文件损坏等）
 *
 * 用法：
 *   node tools/verify_webkit.mjs                  # 闸门模式（CI / PR 用这个）
 *   node tools/verify_webkit.mjs --verbose        # 额外打印每条命中的上下文
 *   node tools/verify_webkit.mjs --accept         # 只认领本次新出现的指纹（PR 首选，diff 只多几行）
 *   node tools/verify_webkit.mjs --write-evidence # 整体重固化基线（发布口径大改时才用）
 *   node tools/verify_webkit.mjs --locate         # 核对每条兜底指针还能定位到真实代码行
 *   node tools/verify_webkit.mjs --json           # 机器可读输出
 */

import { execFileSync } from 'child_process';
import { readFileSync, existsSync, readdirSync, writeFileSync } from 'fs';
import { createHash } from 'crypto';
import { join, relative } from 'path';
import { fileURLToPath } from 'url';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
const evidencePath = join(root, 'tools', 'verify_webkit-evidence.json');
const args = process.argv.slice(2);
const VERBOSE = args.includes('--verbose');
const WRITE = args.includes('--write-evidence');
/* 只认领本次新出现的指纹：PR 里 diff 只有几行，不会把 718 条基线整体重排，
   避免两个 PR 各自 --write-evidence 造成整文件冲突。 */
const ACCEPT = args.includes('--accept');
/* 把证据里每条兜底指针重新定位到当前源码行：行号可以漂，指纹不能丢。
   任何一条定位不到，说明兜底代码被删/被改，退出 1。 */
const LOCATE = args.includes('--locate');
const AS_JSON = args.includes('--json');

/* 只看真正发布的根目录源码。test/ 里的断言字符串、tools/ 里的扫描器自身、
   vendor 与构建产物都不代表用户浏览器会执行的代码。 */
const EXCLUDED = /^(vendor|test|data|tools|docs|_site|node_modules|COORD)\//;

const FEATURES = [
  {
    id: 'has',
    label: ':has() 选择器',
    iosSafari: '15.4',
    source: 'MDN BCD 8.1.13 / css.selectors.has',
    pattern: /:has\(/,
    fallback: 'none',
    risk: 'iOS 15.4 以下整条规则被丢弃：浮层打开时隐藏离线角标、答题页布局微调失效；排版/遮挡风险，不影响判分与存档。',
  },
  {
    id: 'is',
    label: ':is() 选择器',
    iosSafari: '14',
    source: 'MDN BCD 8.1.13 / css.selectors.is',
    pattern: /:is\(/,
    fallback: 'none',
    risk: 'iOS 14 以下不识别；当前全部与 :has() 组合使用，风险随之。',
  },
  {
    id: 'where',
    label: ':where() 选择器',
    iosSafari: '14',
    source: 'MDN BCD 8.1.13 / css.selectors.where',
    pattern: /:where\(/,
    fallback: 'none',
    risk: '当前源码未使用；保留规则防止后续引入。',
  },
  {
    id: 'container',
    label: '容器查询 @container / container-type',
    iosSafari: '16',
    source: 'MDN BCD 8.1.13 / css.at-rules.container / css.properties.container-type',
    pattern: /@container\b|container-type\s*:/,
    fallback: 'none',
    risk: 'iOS 16 以下不生效；当前源码未使用。',
  },
  {
    id: 'aspectRatio',
    label: 'aspect-ratio',
    iosSafari: '15',
    source: 'MDN BCD 8.1.13 / css.properties.aspect-ratio',
    pattern: /aspect-ratio\s*:/,
    fallback: 'none',
    risk: '旧 Safari 忽略该属性，元素退回内容高度。',
  },
  {
    id: 'backdropFilter',
    label: 'backdrop-filter',
    iosSafari: '9（-webkit- 前缀）/ 18（无前缀）',
    source: 'MDN BCD 8.1.13 / css.properties.backdrop-filter',
    pattern: /(^|[\s;{])backdrop-filter\s*:/,
    fallback: 'prefix',
    risk: '无 -webkit- 前缀时旧 Safari 不显示毛玻璃，只剩底色（内容仍可读）。',
  },
  {
    id: 'viewportUnit',
    label: 'dvh / svh / lvh 视口单位',
    iosSafari: '15.4',
    source: 'Safari 15.4 Release Notes（Apple / WebKit，dvh 随 15.4 落地）',
    pattern: /\d(?:dvh|svh|lvh)\b/,
    fallback: 'viewport',
    risk: 'iOS 15.4 以下整条声明被丢弃：底栏贴底、计算器面板高度会失效。',
  },
  {
    id: 'colorMix',
    label: 'color-mix()',
    iosSafari: '16.2',
    source: 'MDN BCD 8.1.13 / css.types.color.color-mix',
    pattern: /color-mix\(/,
    fallback: 'none',
    risk: '旧 Safari 忽略该颜色，回退到规则里的既有背景。',
  },
  {
    id: 'textWrap',
    label: 'text-wrap: balance / pretty',
    iosSafari: '17.4',
    source: 'MDN BCD 8.1.13 / css.properties.text-wrap',
    pattern: /text-wrap\s*:/,
    fallback: 'none',
    risk: '旧 Safari 按普通换行处理，可能留孤字，不丢内容。',
  },
  {
    id: 'contentVisibility',
    label: 'content-visibility',
    iosSafari: '18',
    source: 'MDN BCD 8.1.13 / css.properties.content-visibility',
    pattern: /content-visibility\s*:/,
    fallback: 'none',
    risk: '旧 Safari 不跳过屏外渲染，首帧更慢，不丢内容。',
  },
  {
    id: 'inset',
    label: 'inset 简写定位',
    iosSafari: '14.5',
    source: 'MDN BCD 8.1.13 / css.properties.inset',
    pattern: /[\s;{]inset\s*:/,
    fallback: 'none',
    risk: '旧 Safari 不识别 inset，浮层/遮罩失去定位（可能挡住页面）。',
  },
  {
    id: 'focusVisible',
    label: ':focus-visible',
    iosSafari: '15.4',
    source: 'MDN BCD 8.1.13 / css.selectors.focus-visible',
    pattern: /:focus-visible/,
    fallback: 'none',
    risk: '旧 Safari 不显示键盘焦点环；触屏不受影响，键盘用户可访问性下降。',
  },
  {
    id: 'inputmode',
    label: 'inputmode 属性',
    iosSafari: '12.2',
    source: 'MDN BCD 8.1.13 / html.global_attributes.inputmode',
    pattern: /inputmode\s*=/,
    fallback: 'none',
    risk: '旧系统不弹数字键盘，仍可手动输入。',
  },
  {
    id: 'optionalChain',
    label: '可选链 ?.',
    iosSafari: '13.4',
    source: 'MDN BCD 8.1.13 / javascript.operators.optional_chaining',
    pattern: /\?\./,
    fallback: 'none',
    risk: 'iOS 13.4 以下整段脚本 SyntaxError（页面功能全停），是硬红线。',
  },
  {
    id: 'intl',
    label: 'Intl API',
    iosSafari: '10',
    source: 'MDN BCD 8.1.13 / javascript.builtins.Intl',
    pattern: /Intl\./,
    fallback: 'none',
    risk: '旧系统缺具体子 API 时会抛异常，需按子特性单独核对。',
  },
  {
    id: 'globalThis',
    label: 'globalThis',
    iosSafari: '12.2',
    source: 'MDN BCD 8.1.13 / javascript.builtins.globalThis',
    pattern: /\bglobalThis\b/,
    fallback: 'guard',
    risk: '旧 Safari 无 globalThis，须有 window/this 回退。',
  },
  {
    id: 'resizeObserver',
    label: 'ResizeObserver',
    iosSafari: '13.4',
    source: 'MDN BCD 8.1.13 / api.ResizeObserver',
    pattern: /ResizeObserver/,
    fallback: 'guard',
    risk: '旧 Safari 无该构造器，调用即抛错；须先判断存在。',
  },
  {
    id: 'pointerEvent',
    label: 'Pointer Events（pointerdown/up/move）',
    iosSafari: '13',
    source: 'MDN BCD 8.1.13 / api.PointerEvent',
    pattern: /pointerdown|pointerup|pointermove/,
    fallback: 'none',
    risk: 'iOS 12 及以下不触发；若只挂 pointer 事件而无 touch/click 兜底，按钮点不动。',
  },
  {
    id: 'matchMedia',
    label: 'matchMedia',
    iosSafari: '5',
    source: 'MDN BCD 8.1.13 / api.Window.matchMedia',
    pattern: /matchMedia\(/,
    fallback: 'guard',
    risk: '极旧浏览器无该 API，须先判断。',
  },
  {
    id: 'clipboard',
    label: 'Clipboard API',
    iosSafari: '13.4（异步）/ clipboardData（事件内）',
    source: 'MDN BCD 8.1.13 / api.Navigator.clipboard',
    pattern: /navigator\.clipboard|clipboardData/,
    fallback: 'guard',
    risk: '旧 Safari 无异步剪贴板，须有存在性判断或降级为手动选择。',
  },
  {
    id: 'requestAnimationFrame',
    label: 'requestAnimationFrame',
    iosSafari: '7',
    source: 'MDN BCD 8.1.13 / api.Window.requestAnimationFrame',
    pattern: /requestAnimationFrame/,
    fallback: 'guard',
    risk: '极旧浏览器只有 webkit 前缀，无兜底时动画/滚动校正不执行。',
  },
];

const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 16);
/* 归一化：先抹掉构建期易变物，再压空白。
   bump_assets.py 在 CI 里给每个资源写 ?v=<内容哈希>；这些哈希随构建变化，若把
   整行原文当指纹，同一行 boot skeleton 会被认成"新引入"——2026-12-16 主线
   (#928 合并后) 实测 5 条假红，正好卡住发布。 */
const norm = (line) =>
  line
    .replace(/\?v=[0-9a-f]{4,}/gi, '?v=*')
    .replace(/\s+/g, ' ')
    .trim();
const fingerprint = (id, line) => sha(id + '\u0000' + norm(line));

function sourceFiles() {
  const out = [];
  for (const ext of ['css', 'html', 'js']) {
    for (const d of readdirSync(root, { withFileTypes: true })) {
      if (!d.isFile() || !d.name.endsWith('.' + ext)) continue;
      if (EXCLUDED.test(d.name)) continue;
      out.push(d.name);
    }
  }
  return out.sort();
}

/* 注释里的 :has() 不是代码（styles.css 有大段解释性注释）。
   把注释替换成同长度空白，行号保持不变。 */
function stripComments(src, file) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  if (file.endsWith('.css')) return src.replace(/\/\*[\s\S]*?\*\//g, blank);
  if (file.endsWith('.js')) {
    return src
      .replace(/\/\*[\s\S]*?\*\//g, blank)
      .replace(/(^|[^:\\])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
  }
  if (file.endsWith('.html')) return src.replace(/<!--[\s\S]*?-->/g, blank);
  return src;
}

function loadEvidence() {
  if (!existsSync(evidencePath)) return { meta: {}, features: {} };
  try {
    return JSON.parse(readFileSync(evidencePath, 'utf8'));
  } catch (e) {
    console.error('❌ 证据文件损坏：' + e.message);
    process.exit(2);
  }
}

/* 兜底判定：只看这条命中自己能不能指到一处真实的替代实现。
   判不出来就老实说"无兜底"——宁可让负责人补一行，也不假装它安全。 */
function classify(feature, line, lines, idx) {
  if (feature.fallback === 'prefix') {
    const from = Math.max(0, idx - 2);
    const hit = lines.slice(from, idx + 3).findIndex((l) => /-webkit-backdrop-filter\s*:/.test(l));
    if (hit >= 0) return { status: 'prefix', ref: from + hit + 1 };
  }
  if (feature.fallback === 'viewport') {
    /* 兜底只有两种写法算数：紧邻的 100vh 声明，或一条 @supports 探测 dvh 的分支。 */
    const from = Math.max(0, idx - 2);
    const vhLine = lines.slice(from, Math.min(lines.length, idx + 4)).findIndex((l) => /\b100vh\b/.test(l));
    if (vhLine >= 0) return { status: 'vh', ref: from + vhLine + 1 };
    const supports = lines.findIndex((l) => /@supports[^{]*dvh/.test(l));
    if (supports >= 0) return { status: 'supports', ref: supports + 1 };
  }
  if (feature.fallback === 'guard') {
    const from = Math.max(0, idx - 3);
    const win = lines.slice(from, idx + 4).join('\n');
    const guarded =
      /typeof\s+(?:window\.)?(?:ResizeObserver|globalThis|matchMedia|requestAnimationFrame)/.test(win) ||
      /window\.(?:ResizeObserver|matchMedia|requestAnimationFrame)\b/.test(win) ||
      /navigator\.clipboard\s*&&/.test(win) ||
      /if\s*\(\s*navigator\.clipboard\s*\)/.test(win) ||
      /clipboardData/.test(win) ||
      /try\s*\{/.test(win) ||
      /requestAnimationFrame\s*\|\|/.test(win);
    if (guarded) return { status: 'guard', ref: idx + 1 };
  }
  return { status: 'none', ref: null };
}

function scan() {
  const files = sourceFiles();
  const result = new Map();
  for (const f of FEATURES) result.set(f.id, { feature: f, hits: [] });

  for (const file of files) {
    const raw = readFileSync(join(root, file), 'utf8');
    const stamped = stripComments(raw, file).split('\n');
    const original = raw.split('\n');
    for (let i = 0; i < stamped.length; i++) {
      const line = stamped[i];
      if (!line.trim()) continue;
      for (const f of FEATURES) {
        if (!f.pattern.test(line)) continue;
        const fb = classify(f, line, stamped, i);
        if (fb.ref != null) fb.refText = norm(stamped[fb.ref - 1] || '');
        result.get(f.id).hits.push({
          file,
          line: i + 1,
          fp: fingerprint(f.id, line),
          text: norm(original[i]).slice(0, 200),
          fallback: fb,
        });
      }
    }
  }
  return { files, result };
}

function currentRevision() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function buildEvidence({ files, result }, runtime) {
  const features = {};
  for (const [id, { feature, hits }] of result) {
    const base = new Map();
    const fallback = [];
    for (const h of hits) {
      if (h.fallback.status === 'none') {
        const prev = base.get(h.fp);
        if (prev) prev.count += 1;
        else base.set(h.fp, { fp: h.fp, count: 1, sample: h.text, file: h.file, line: h.line });
      } else {
        /* 只存行号会随编辑烂掉：2026-12-16 实测 49 条兜底指针里 25 条指到了无关行。
           存下兜底行自己的指纹，--locate 才能随时重新定位到真实行号。 */
        fallback.push({
          fp: sha('fb\u0000' + (h.fallback.refText || '')),
          kind: h.fallback.status,
          file: h.file,
          line: h.line,
          refFile: h.file,
          refLine: h.fallback.ref,
          refSample: (h.fallback.refText || '').slice(0, 160),
        });
      }
    }
    features[id] = {
      label: feature.label,
      iosSafari: feature.iosSafari,
      source: feature.source,
      risk: feature.risk,
      fallback,
      baseline: [...base.values()].sort((a, b) => (a.fp < b.fp ? -1 : 1)),
    };
  }
  return {
    meta: {
      generatedAt: new Date().toISOString().slice(0, 10),
      baseRevision: currentRevision(),
      scannedFiles: files.length,
      keying: 'sha1(特性id + 归一化整行)；行号漂移不算新增，同一条规则新增副本会变红。',
      note: 'baseline = 已确认的"无显式兜底"历史用法（file/line 只是生成时的位置，会随编辑漂移，不作判据）。新增一条就必须在源码补兜底，或明确执行 --write-evidence 承认它。',
    },
    runtimeProbe: runtime,
    features,
  };
}

/* 本地 WebKit 只在装齐系统库的机器上跑得起来；跑不起来就如实标 blocked，
   不许写成通过。真正的引擎级回归在 CI 的 compat-probe（npx playwright install webkit）。 */
function runtimeProbe() {
  const bundle = process.env.TD_WEBKIT_BUNDLE || '/home/user/pw-browsers/webkit-2388';
  const runner = join(bundle, 'pw_run.sh');
  if (!existsSync(runner)) {
    return { status: 'not-available', detail: '本机无 WebKit 运行包，引擎级回归由 CI compat-probe 覆盖。' };
  }
  try {
    const version = execFileSync(runner, ['--version'], {
      encoding: 'utf8',
      timeout: 15000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    return { status: 'binary-ok', version, detail: '二进制可启动；页面级回归用 tools/verify_webkit_live.mjs。' };
  } catch (e) {
    const raw = String(e.stderr || e.message || '');
    const msg =
      raw.split('\n').find((l) => /cannot open shared object|error while loading|ENOENT|ETIMEDOUT/.test(l)) ||
      raw.split('\n')[0] ||
      '未知原因';
    return { status: 'blocked', detail: msg.trim().slice(0, 240) };
  }
}

function judge({ result }, evidence) {
  const violations = [];
  const stats = [];
  for (const [id, { feature, hits }] of result) {
    const recorded = new Map((evidence.features?.[id]?.baseline || []).map((b) => [b.fp, b]));
    const seen = new Map();
    let fallbackCount = 0;
    for (const h of hits) {
      if (h.fallback.status !== 'none') { fallbackCount += 1; continue; }
      seen.set(h.fp, (seen.get(h.fp) || 0) + 1);
      const base = recorded.get(h.fp);
      if (!base) violations.push({ kind: 'new', feature: id, fp: h.fp, file: h.file, line: h.line, text: h.text });
      else if (seen.get(h.fp) > base.count) {
        violations.push({ kind: 'duplicate', feature: id, fp: h.fp, file: h.file, line: h.line, text: h.text, baselineCount: base.count });
      }
    }
    stats.push({ id, label: feature.label, ios: feature.iosSafari, total: hits.length, baseline: recorded.size, fallback: fallbackCount });
  }
  return { violations, stats };
}

function locate() {
  const evidence = loadEvidence();
  const files = sourceFiles();
  const cache = new Map();
  const linesOf = (f) => {
    if (!cache.has(f)) cache.set(f, stripComments(readFileSync(join(root, f), 'utf8'), f).split('\n').map(norm));
    return cache.get(f);
  };
  let missing = 0;
  let total = 0;
  for (const [id, f] of Object.entries(evidence.features || {})) {
    for (const x of f.fallback || []) {
      total += 1;
      const at = linesOf(x.file).findIndex((l) => sha('fb\u0000' + l) === x.fp);
      if (at < 0) {
        missing += 1;
        console.error(`  ✗ [${id}] 兜底行已不在了：${x.file}:${x.refLine}（当时的行：${x.refSample || '—'}）`);
      } else if (VERBOSE) {
        console.log(`  · [${id}] 兜底 ${x.file}:${at + 1}（命中 ${x.file}:${x.line}）${linesOf(x.file)[at].slice(0, 90)}`);
      }
    }
  }
  console.log(`兜底指针：${total} 条，可定位 ${total - missing} 条，失效 ${missing} 条`);
  if (missing) process.exit(1);
}

function main() {
  if (LOCATE) { locate(); return; }
  const scanned = scan();
  const runtime = runtimeProbe();

  if (WRITE) {
    const next = buildEvidence(scanned, runtime);
    writeFileSync(evidencePath, JSON.stringify(next, null, 2) + '\n');
    const n = Object.values(next.features).reduce((a, f) => a + f.baseline.length, 0);
    console.log(`✅ 已固化基线：${n} 条（${relative(root, evidencePath)}）`);
    return;
  }

  const evidence = loadEvidence();
  const { violations, stats } = judge(scanned, evidence);

  if (ACCEPT) {
    if (!violations.length) {
      console.log('✅ 没有基线外的用法，无需认领。');
      return;
    }
    /* 就地改已加载的证据对象：不重建、不重排未受影响的特性，
       这样 PR diff 只有真正新增的那几行。 */
    const seenCount = new Map();
    for (const v of violations) {
      /* h.text 是截断后的展示文本（≤120 字），拿它算指纹永远对不上扫描期的整行哈希，
         --accept 会变成「认领了但下回照样红」。直接用扫描期已经算好的 h.fp。 */
      const fp = v.fp || fingerprint(v.feature, v.text);
      const f = (evidence.features[v.feature] ||= { label: v.feature, baseline: [], fallback: [] });
      f.baseline ||= [];
      const at = f.baseline.findIndex((b) => b.fp === fp);
      const n = (seenCount.get(fp) || 0) + 1;
      seenCount.set(fp, n);
      if (at >= 0) {
        f.baseline[at].count = Math.max(f.baseline[at].count || 1, n);
        f.baseline[at].line = v.line;
        f.baseline[at].file = v.file;
      } else {
        f.baseline.push({ fp, count: 1, sample: v.text, file: v.file, line: v.line });
        f.baseline.sort((a, b) => (a.fp < b.fp ? -1 : 1));
      }
    }
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2) + '\n');
    console.log(`✅ 已认领 ${violations.length} 条新用法（其余基线原样保留）：`);
    for (const v of violations) console.log(`   + [${v.feature}] ${v.file}:${v.line} ${v.text}`);
    return;
  }

  if (AS_JSON) {
    console.log(JSON.stringify({ meta: evidence.meta, runtime, stats, violations }, null, 2));
    process.exit(violations.length ? 1 : 0);
  }

  console.log(`WebKit/Safari 静态兼容扫描：${scanned.files.length} 个根目录源文件`);
  console.log(`基线：${evidence.meta?.generatedAt || '无'} @ ${String(evidence.meta?.baseRevision || '无').slice(0, 8)}`);
  console.log(`运行时：${runtime.status}${runtime.version ? ' — ' + runtime.version : ''}${runtime.detail ? '（' + runtime.detail + '）' : ''}`);
  console.log('');
  const pad = (v, n) => String(v).padEnd(n);
  for (const s of stats) {
    console.log(`${pad(s.id, 20)} iOS ${pad(s.ios, 30)} 命中 ${String(s.total).padStart(3)}（兜底 ${String(s.fallback).padStart(3)} / 基线 ${String(s.baseline).padStart(3)}）`);
    if (VERBOSE) {
      for (const h of scanned.result.get(s.id).hits.slice(0, 3)) {
        const ref = h.fallback.status === 'none' ? '无兜底' : `兜底 ${h.file}:${h.fallback.ref}`;
        console.log(`    · ${h.file}:${h.line} [${ref}] ${h.text}`);
      }
    }
  }

  if (violations.length) {
    console.log('');
    console.error(`❌ WebKit 兼容闸失败：${violations.length} 条基线外的高风险用法`);
    for (const v of violations.slice(0, 60)) {
      const why = v.kind === 'duplicate' ? `同一规则第 ${v.baselineCount + 1} 次出现` : '新引入';
      console.error(`  ✗ [${v.feature}] ${v.file}:${v.line}（${why}）${v.text}`);
    }
    if (violations.length > 60) console.error(`  …还有 ${violations.length - 60} 条`);
    console.error('\n处理方式二选一：');
    console.error('  1) 补兜底：@supports / 100vh 回退 / typeof 判断（首选，老设备也能用）');
    console.error('  2) 明确认领：node tools/verify_webkit.mjs --accept   # 只追加本次新指纹，diff 只多几行');
    process.exit(1);
  }
  console.log('\n✅ 通过：没有基线外的高风险用法（静态闸，不等于 iOS Safari 真机通过）。');
}

main();
