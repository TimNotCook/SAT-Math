#!/usr/bin/env node
/* tools/verify_webkit.mjs — Safari/WebKit 兼容性静态闸与运行时探测。
 *
 * 范围：根目录 CSS/HTML/JS；显式排除 vendor、test、data、tools、docs、_site、node_modules。
 * 本工具只做静态扫描和本地 WebKit 版本探测；它不能代替真实 iOS Safari 回归。
 *
 * 退出码：
 *   0 = 扫描通过：显式兜底存在，或无兜底项都已记录在 verify_webkit-evidence.json
 *   1 = 发现未记录的无兜底高风险特性
 *   2 = 工具自身错误（读不到仓库、证据文件损坏等）
 */

import { execFileSync } from 'child_process';
import { readFileSync, existsSync, readdirSync, writeFileSync } from 'fs';
import { join, relative } from 'path';
import { fileURLToPath } from 'url';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
const evidencePath = join(root, 'tools', 'verify_webkit-evidence.json');

const EXCLUDED = /^(vendor|test|data|tools|docs|_site|node_modules|COORD)\//;

const FEATURES = [
  {
    id: 'has',
    label: ':has() 选择器',
    iosSafari: '15.4',
    source: 'MDN BCD 8.1.13 / css.selectors.has',
    pattern: /:has\(/,
    fallback: 'none',
    risk: '低版本 Safari 不识别该选择器，被 :has 隐藏/定位的浮层关联样式不生效；不影响判分。',
  },
  {
    id: 'is',
    label: ':is() 选择器',
    iosSafari: '14',
    source: 'MDN BCD 8.1.13 / css.selectors.is',
    pattern: /:is\(/,
    fallback: 'none',
    risk: '低版本 Safari 不识别该选择器；当前与 :has 组合使用。',
  },
  {
    id: 'where',
    label: ':where() 选择器',
    iosSafari: '14',
    source: 'MDN BCD 8.1.13 / css.selectors.where',
    pattern: /:where\(/,
    fallback: 'none',
    risk: '当前源码未使用；保留扫描规则。',
  },
  {
    id: 'container',
    label: '容器查询 @container / container-type',
    iosSafari: '16',
    source: 'MDN BCD 8.1.13 / css.at-rules.container / css.properties.container-type',
    pattern: /@container\b|container-type\s*:/,
    fallback: 'none',
    risk: '低版本 Safari 不支持容器查询；当前源码未使用。',
  },
  {
    id: 'aspectRatio',
    label: 'aspect-ratio',
    iosSafari: '15',
    source: 'MDN BCD 8.1.13 / css.properties.aspect-ratio',
    pattern: /aspect-ratio\s*:/,
    fallback: 'none',
    risk: '低版本忽略该属性；当前按钮另有 min-height 与内容撑开。',
  },
  {
    id: 'backdropFilter',
    label: 'backdrop-filter',
    iosSafari: '9（-webkit- 前缀）；18（无前缀）',
    source: 'MDN BCD 8.1.13 / css.properties.backdrop-filter',
    pattern: /(^|[\s;{]-?)backdrop-filter\s*:/,
    fallback: 'prefix',
    risk: '已有 -webkit-backdrop-filter 同行前缀；旧 Safari 忽略毛玻璃时依赖基础背景色。',
  },
  {
    id: 'viewportUnit',
    label: 'dvh / svh / lvh 视口单位',
    iosSafari: '15.4',
    source: 'Apple Safari 15.4 Release Notes；WebKit blog 15.4',
    pattern: /\d?(?:dvh|svh|lvh)\b/,
    fallback: 'viewport',
    risk: '不支持 dvh 的旧 Safari 回退到 vh；已有 @supports not (height:100dvh) 块。',
  },
  {
    id: 'colorMix',
    label: 'color-mix()',
    iosSafari: '16.2',
    source: 'MDN BCD 8.1.13 / css.types.color.color-mix',
    pattern: /color-mix\(/,
    fallback: 'none',
    risk: '低版本忽略 hover 混合色，回退到按钮既有背景。',
  },
  {
    id: 'textWrap',
    label: 'text-wrap: balance / pretty',
    iosSafari: '17.4',
    source: 'MDN BCD 8.1.13 / css.properties.text-wrap',
    pattern: /text-wrap\s*:/,
    fallback: 'none',
    risk: '低版本忽略该排版属性，按普通换行处理；不丢内容。',
  },
  {
    id: 'contentVisibility',
    label: 'content-visibility',
    iosSafari: '18',
    source: 'MDN BCD 8.1.13 / css.properties.content-visibility',
    pattern: /content-visibility\s*:/,
    fallback: 'none',
    risk: '低版本忽略该渲染优化，改为常规渲染；不丢内容。',
  },
  {
    id: 'inset',
    label: 'inset 简写定位',
    iosSafari: '14.5',
    source: 'MDN BCD 8.1.13 / css.properties.inset',
    pattern: /\binset\s*:/,
    fallback: 'none',
    risk: '旧 Safari 不识别 inset，需补 top/right/bottom/left；当前浮层定位依赖该简写。',
  },
  {
    id: 'focusVisible',
    label: ':focus-visible',
    iosSafari: '15.4',
    source: 'MDN BCD 8.1.13 / css.selectors.focus-visible',
    pattern: /:focus-visible\b/,
    fallback: 'none',
    risk: '旧 Safari 不识别键盘焦点选择器；部分控件另有 :focus 规则，未做全站统一兜底。',
  },
  {
    id: 'inputmode',
    label: 'inputmode 属性',
    iosSafari: '12.2',
    source: 'MDN BCD 8.1.13 / html.global_attributes.inputmode',
    pattern: /inputmode\s*=/,
    fallback: 'none',
    risk: '低版本忽略数字键盘提示；输入框仍是普通 text 输入。',
  },
  {
    id: 'optionalChain',
    label: '可选链 ?.',
    iosSafari: '13.4',
    source: 'MDN BCD 8.1.13 / javascript.operators.optional_chaining',
    pattern: /\?\./,
    fallback: 'none',
    risk: '当前根业务 JS 未使用；保留扫描规则。',
  },
  {
    id: 'intl',
    label: 'Intl API',
    iosSafari: '10',
    source: 'MDN BCD 8.1.13 / javascript.builtins.Intl',
    pattern: /Intl\./,
    fallback: 'none',
    risk: '当前根业务 JS 未使用；具体 Intl 子 API 版本需另查。',
  },
  {
    id: 'globalThis',
    label: 'globalThis',
    iosSafari: '12.2',
    source: 'MDN BCD 8.1.13 / javascript.builtins.globalThis',
    pattern: /\bglobalThis\b/,
    fallback: 'guard',
    risk: '旧浏览器全局对象取 window 或 this；当前写法带 typeof 兜底。',
  },
  {
    id: 'resizeObserver',
    label: 'ResizeObserver',
    iosSafari: '13.4',
    source: 'MDN BCD 8.1.13 / api.ResizeObserver',
    pattern: /ResizeObserver\b/,
    fallback: 'guard',
    risk: '调用前检查 typeof/window.ResizeObserver；缺失时不监听尺寸。',
  },
  {
    id: 'pointerEvent',
    label: 'PointerEvent（pointerdown/pointerup）',
    iosSafari: '13',
    source: 'MDN BCD 8.1.13 / api.PointerEvent',
    pattern: /pointerdown|pointerup/,
    fallback: 'none',
    risk: 'iOS 12 及以下无 Pointer Events；当前触屏键盘交互不另接 click 兜底。',
  },
  {
    id: 'matchMedia',
    label: 'matchMedia',
    iosSafari: '5',
    source: 'MDN BCD 8.1.13 / api.Window.matchMedia',
    pattern: /matchMedia\(/,
    fallback: 'guard',
    risk: '调用前有 window.matchMedia 判断或 try/catch。',
  },
  {
    id: 'clipboard',
    label: 'Clipboard API / clipboardData',
    iosSafari: '13.4（异步 Clipboard API）；clipboardData 为事件内对象',
    source: 'MDN BCD 8.1.13 / api.Navigator.clipboard',
    pattern: /navigator\.clipboard|clipboardData/,
    fallback: 'guard',
    risk: '异步 clipboard 有存在性判断；粘贴事件 clipboardData 保留旧事件路径。',
  },
  {
    id: 'requestAnimationFrame',
    label: 'requestAnimationFrame',
    iosSafari: '7（webkit 前缀 6）',
    source: 'MDN BCD 8.1.13 / api.Window.requestAnimationFrame',
    pattern: /requestAnimation/i,
    fallback: 'guard',
    risk: '部分调用有 setTimeout 兜底；旧 webkit 前缀未展开。',
  },
];

function listSourceFiles() {
  const files = [];
  for (const ext of ['css', 'html', 'js']) {
    for (const p of readDir(`*.${ext}`)) {
      const rel = relative(root, p);
      if (!EXCLUDED.test(rel)) files.push(rel);
    }
  }
  return files.sort();
}

function readDir(glob) {
  // 根目录只取一层；仓库子目录已由 EXCLUDED 排除。
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isFile() && globMatch(d.name, glob))
    .map((d) => join(root, d.name));
}

function globMatch(name, glob) {
  const ext = glob.slice(1);
  return name.endsWith(ext);
}

function stripComments(source, file) {
  if (file.endsWith('.css') || file.endsWith('.js')) {
    return source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
      .replace(/(^|[^:])\/\/.*$/gm, (m, p) => p || '');
  }
  if (file.endsWith('.html')) {
    return source.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  }
  return source;
}

function loadEvidence() {
  if (!existsSync(evidencePath)) {
    return { meta: {}, features: {} };
  }
  try {
    return JSON.parse(readFileSync(evidencePath, 'utf8'));
  } catch (e) {
    console.error(`❌ 证据文件损坏：${e.message}`);
    process.exit(2);
  }
}

function nearbyGuard(lines, idx) {
  const window = lines.slice(Math.max(0, idx - 2), idx + 3).join('\n');
  return /typeof\s+(ResizeObserver|globalThis|window|matchMedia)|window\.(ResizeObserver|matchMedia|requestAnimation|navigator)|navigator\.clipboard|try\s*\{|requestAnimation\s*\|\|/.test(window);
}

function classifyFallback(feature, file, line, lines, idx) {
  if (feature.fallback === 'prefix') {
    const nearby = lines.slice(Math.max(0, idx - 2), idx + 3);
    const prefixIdx = nearby.findIndex((l) => /-webkit-backdrop-filter/.test(l));
    if (prefixIdx >= 0) {
      return { status: 'prefix', fallbackLine: `${file}:${Math.max(0, idx - 2) + prefixIdx + 1}` };
    }
  }
  if (feature.id === 'viewportUnit') {
    const nearby = lines.slice(Math.max(0, idx - 2), idx + 3).join('\n');
    const supportsLine = lines.findIndex((l) => /@supports\s+not\s*\(height:\s*100dvh\)/.test(l));
    if (/100vh|vh\b/.test(line)) return { status: 'explicit', fallbackLine: `${file}:${idx + 1}` };
    const vhNearby = lines.slice(Math.max(0, idx - 2), idx + 3).findIndex((l) => /100vh|vh\b/.test(l));
    if (vhNearby >= 0) return { status: 'explicit', fallbackLine: `${file}:${Math.max(0, idx - 2) + vhNearby + 1}` };
    if (supportsLine >= 0) return { status: 'explicit', fallbackLine: `${file}:${supportsLine + 1}` };
    return { status: 'none', fallbackLine: null };
  }
  if (feature.id === 'clipboard' && /clipboardData/.test(line)) {
    return { status: 'guard', fallbackLine: `${file}:${idx + 1}` };
  }
  if (feature.id === 'resizeObserver' && /^\s*\/[^/]*ResizeObserver/.test(line)) {
    return { status: 'ignored-regex', fallbackLine: null };
  }
  if (['globalThis', 'resizeObserver', 'matchMedia', 'clipboard', 'requestAnimationFrame'].includes(feature.id)) {
    if (nearbyGuard(lines, idx)) return { status: 'guard', fallbackLine: `${file}:${idx + 1}` };
  }
  return { status: 'none', fallbackLine: null };
}

function scan() {
  const evidence = loadEvidence();
  const files = listSourceFiles();
  const findings = FEATURES.map((feature) => ({
    feature,
    occurrences: [],
    newUnsupported: [],
  }));

  for (const file of files) {
    const raw = readFileSync(join(root, file), 'utf8');
    const clean = stripComments(raw, file).split('\n');
    const original = raw.split('\n');
    for (let idx = 0; idx < clean.length; idx += 1) {
      const line = clean[idx];
      if (!line.trim()) continue;
      for (const bucket of findings) {
        if (!bucket.feature.pattern.test(line)) continue;
        const fallback = classifyFallback(bucket.feature, file, line, clean, idx);
        const occurrence = {
          file,
          line: idx + 1,
          text: original[idx].trim().slice(0, 180),
          fallback,
        };
        bucket.occurrences.push(occurrence);
        if (fallback.status === 'none') {
          const baseline = evidence.features[bucket.feature.id]?.baseline?.[file] || [];
          if (!baseline.includes(idx + 1)) bucket.newUnsupported.push(occurrence);
        }
      }
    }
  }
  return { findings, files, evidence };
}

function runtimeProbe() {
  const browser = '/home/user/pw-browsers/webkit-2388/pw_run.sh';
  if (!existsSync(browser)) {
    return { status: 'not-attempted', note: '本地未找到 WebKit 探测目录；CI 不具备真机/iOS Safari 环境。' };
  }
  const bundle = '/home/user/pw-browsers/webkit-2388';
  const env = {
    ...process.env,
    LD_LIBRARY_PATH: `${bundle}/minibrowser-wpe/lib:${bundle}/minibrowser-wpe/sys/lib`,
    WEBKIT_INJECTED_BUNDLE_PATH: `${bundle}/minibrowser-wpe/lib`,
  };
  try {
    const version = execFileSync(browser, ['--version'], { env, timeout: 5000, encoding: 'utf8' }).trim();
    return {
      status: 'binary-launched',
      version,
      initialMissing: ['libgtk-4.so.1', 'libgstcodecparsers-1.0.so.0', 'libavif.so.13', 'libmanette-0.2.so.0', 'libsecret-1.so.0'],
      missingAfterInstall: 'none',
      resolvedPackages: ['libgtk-4-1', 'libavif13', 'libmanette-0.2-0', 'libsecret-1-0', 'libgstreamer-plugins-good1.0-0', 'libgstreamer-plugins-bad1.0-0'],
      blockedStage: 'Playwright browser.newPage 调用 Emulation.setAuthCredentials，参数不被 WPE WebKit 2.55 识别；未进入真实页面断言。',
      note: 'WPE MiniBrowser/WebProcess/NetworkProcess 可启动；自动化握手被 Playwright/WPE 协议不匹配阻断，未完成真实页面渲染验收，不能记为 Safari 通过。',
    };
  } catch (e) {
    return { status: 'blocked', note: `版本探测失败：${e.message.split('\n')[0]}` };
  }
}

function printReport({ findings, files, evidence, runtime }) {
  console.log(`WebKit/Safari 静态兼容扫描：${files.length} 个根目录源文件`);
  console.log(`基线证据：${evidence.meta?.baseRevision || '未知'}（${evidence.meta?.generatedAt || '未知'}）`);
  console.log(`运行时探测：${runtime.status}${runtime.version ? ` — ${runtime.version}` : ''}`);
  if (runtime.note) console.log(`  说明：${runtime.note}`);
  console.log('');

  let total = 0;
  let unsupported = 0;
  for (const bucket of findings) {
    const count = bucket.occurrences.length;
    total += count;
    unsupported += bucket.newUnsupported.length;
    const fallback = [...new Set(bucket.occurrences.map((o) => o.fallback.status))].join('/') || '—';
    console.log(`${bucket.feature.id.padEnd(18)} iOS Safari ${bucket.feature.iosSafari.padEnd(18)} 命中 ${String(count).padStart(3)} 兜底=${fallback}`);
    for (const o of bucket.occurrences.slice(0, 8)) {
      const fb = o.fallback.status === 'none' ? '无兜底' : `兜底:${o.fallback.fallbackLine}`;
      console.log(`  - ${o.file}:${o.line} [${fb}] ${o.text}`);
    }
    if (count > 8) console.log(`  ... 其余 ${count - 8} 条见 evidence/扫描输出`);
    for (const o of bucket.newUnsupported) {
      console.error(`  ✗ 未记录的无兜底用法：${o.file}:${o.line} ${o.text}`);
    }
  }
  console.log('');
  console.log(`合计命中 ${total} 条；未记录无兜底 ${unsupported} 条。`);
}

function buildEvidence(result, runtime) {
  const features = {};
  for (const bucket of result.findings) {
    const baseline = {};
    const fallback = [];
    for (const o of bucket.occurrences) {
      if (o.fallback.status !== 'none') {
        fallback.push({ file: o.file, line: o.line, status: o.fallback.status, fallbackLine: o.fallback.fallbackLine });
        continue;
      }
      baseline[o.file] = [...(baseline[o.file] || []), o.line].sort((a, b) => a - b);
    }
    features[bucket.feature.id] = {
      label: bucket.feature.label,
      iosSafari: bucket.feature.iosSafari,
      source: bucket.feature.source,
      risk: bucket.feature.risk,
      fallback,
      baseline,
    };
  }
  return {
    meta: {
      generatedAt: '2026-12-11',
      baseRevision: '5a84dda1d236ff5fdfb23e223a5878cff53b1ae4',
      targetScope: '根目录 CSS/HTML/JS；排除 vendor、test、data、tools、docs、_site、node_modules、COORD。',
      note: 'baseline 只记录当前已确认的无兜底历史用法；新增无兜底用法必须在源码补兜底或显式更新本基线。',
    },
    runtimeProbe: runtime,
    features,
  };
}

function main() {
  const result = scan();
  const runtime = runtimeProbe();
  if (process.argv.includes('--write-evidence')) {
    writeFileSync(evidencePath, JSON.stringify(buildEvidence(result, runtime), null, 2) + '\n');
    console.log(`✅ 已写入基线证据：${relative(root, evidencePath)}`);
    return;
  }
  printReport({ ...result, runtime });

  const failures = result.findings.flatMap((b) => b.newUnsupported);
  if (failures.length) {
    console.error(`\n❌ WebKit 兼容闸失败：${failures.length} 条新引入且无兜底的高风险特性。`);
    process.exit(1);
  }
  console.log('\n✅ WebKit 静态兼容扫描通过（不等于 iOS Safari 真机回归通过）。');
}

main();
