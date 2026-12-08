/* 06-010：发布工件曾经是 `.`，整个仓库（docs 122MB、test、tools、patches、
 * shots-live 截图、ci-ocr.log、AGENTS.md）都被推到 CDN，任何人都能匿名下载。
 * 这里钉住"只发布运行时"：工作流必须构建 _site 并上传它，构建脚本必须拒绝内部目录。
 */
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const deploy = fs.readFileSync(path.join(ROOT, '.github/workflows/pages-deploy.yml'), 'utf8');
const build = fs.readFileSync(path.join(ROOT, 'tools/build_site.py'), 'utf8');

test('06-010：pages-deploy 上传的是 _site，不再是整个仓库', () => {
  assert.match(deploy, /python3 tools\/build_site\.py/, '构建步骤没有生成精简工件');
  assert.match(deploy, /path: '_site'/, "upload-pages-artifact 仍在传 '.'");
  assert.ok(!/path: '\.'/.test(deploy), "还留着一处 path: '.'");
  assert.match(deploy, /发布工件混入内部文件/, '工件缺内部文件泄漏检查');
});

test('06-010：构建脚本的禁止清单覆盖 docs/test/tools/patches/截图', () => {
  for (const p of ["'docs/'", "'test/'", "'tools/'", "'patches/'", "'shots-live'", "'.github/'"]) {
    assert.ok(build.includes(p), '禁止清单缺 ' + p);
  }
  assert.match(build, /--check/, '构建脚本没有只校验不写入的模式');
});

test('06-010：离线清单里的运行时文件都真实存在，公告也在发布范围里', () => {
  const out = execFileSync('python3', ['tools/build_site.py', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /发布清单 OK/, '发布清单校验失败：' + out.slice(0, 200));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'offline-manifest.json'), 'utf8'));
  assert.ok(manifest.includes('drill.html') && manifest.includes('data/bank/meta.js') && manifest.includes('data/bank/u1.js'),
    '离线清单缺核心页面/题库分片');
  assert.ok(!manifest.includes('data/questions.js'),
    '整册题库又进了离线预缓存：发布版已拆成 data/bank/*.js，整册在 _site 里根本不存在');
  assert.ok(build.includes("'notice.json'"), '公告 notice.json 没进发布范围（每页会 404）');
});

test('06-010：_site 与构建产物不入库', () => {
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignore, /^_site\/$/m, '_site 没被 gitignore，构建后工作区会脏');
});

test('发布件收尾必须尝试进阶压缩，且 CI 装得上对应依赖', () => {
  assert.match(build, /advanced_minify\(OUT\)/, '构建收尾没有调用进阶压缩');
  const adv = fs.readFileSync(path.join(ROOT, 'tools/advanced_minify.mjs'), 'utf8');
  assert.match(adv, /terser/, '进阶压缩没有用 terser 处理 JS');
  assert.match(adv, /csso/, '进阶压缩没有用 csso 处理 CSS');
  assert.match(adv, /htmlFilesIn/, '进阶压缩漏掉了 HTML 内联样式/脚本');
  assert.match(adv, /minifyInlineHtml/, 'HTML 内联块没有语义级压缩');
  assert.match(adv, /jsFilesIn\(join\(root, 'data'\)\)/, '进阶压缩漏掉了题库/讲义分片');
  assert.match(deploy, /npm ci --ignore-scripts --no-audit --no-fund/, 'CI 没有按锁文件安装压缩依赖，发布件会静默退回基础压缩');
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  assert.equal(lock.packages['node_modules/terser'].version, '5.51.4', '锁文件 terser 版本漂移');
  assert.equal(lock.packages['node_modules/csso'].version, '5.0.5', '锁文件 csso 版本漂移');
  assert.ok(lock.packages[''].devDependencies.terser && lock.packages[''].devDependencies.csso, '锁文件缺压缩依赖声明');
  assert.match(build, /inject_seo\(OUT\)/, '构建没有注入 SEO / 分享元数据');
  assert.match(build, /check_seo\(OUT\)/, '构建没有自检 SEO / 分享元数据');
});

test('题干去重只删 TD_TEXT 已备份的那一份，且构建后硬校验覆盖', () => {
  assert.match(build, /safe_ids/, '构建没有先确认 TD_TEXT 是否真有题干');
  assert.match(build, /check_stem_coverage/, '构建没有题干覆盖硬校验');
  const vm = require('node:vm');
  const ctx = { window: {} };
  vm.createContext(ctx);
  for (const f of ['data/questions.js', 'data/text.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  const bank = ctx.window.TD_BANK.questions || [];
  const text = ctx.window.TD_TEXT || {};
  const missing = bank.filter((q) => !String(q.stem || '').trim() && !String((text[q.id] || {}).stem || '').trim());
  assert.equal(missing.length, 0, '源题库里已有题没有题干：' + missing.slice(0, 5).map((q) => q.id).join(', '));
});

test('构建校验 MCQ 选项覆盖，不再允许空壳选项发布', () => {
  assert.match(build, /check_choice_coverage/, '构建没有 MCQ 选项覆盖硬校验');
  const vm = require('node:vm');
  const ctx = { window: {} };
  vm.createContext(ctx);
  for (const f of ['data/questions.js', 'data/text.js', 'data/figures.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  const bank = ctx.window.TD_BANK.questions || [];
  const text = ctx.window.TD_TEXT || {};
  const graphs = ctx.window.TD_CHOICE_GRAPHS || {};
  const missing = bank.filter((q) => {
    if (String(q.type || '').toLowerCase() !== 'mcq') return false;
    const t = text[q.id] || {};
    const choices = Object.values(t.choices || {}).filter((v) => String(v).trim());
    return choices.length < 2 && !graphs[q.id] && !(t.figure || []).length;
  });
  assert.equal(missing.length, 0, '源题库里有 MCQ 没有可渲染选项：' + missing.slice(0, 5).map((q) => q.id).join(', '));
});

test('SEO 注入器给发布件补齐 canonical、分享卡片和 JSON-LD', () => {
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sat-seo-'));
  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
  assert.ok(pages.length >= 14, '页面数量异常：' + pages.length);
  for (const f of pages) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    /* 源码只留 title/description/canonical；分享卡统一由 seo_meta.py 注入，
       免得十四份文件各自漂移（history 的 og:title 就曾和页面标题对不上）。 */
    assert.doesNotMatch(src, /<meta[^>]+(?:property|name)=["'](?:og|twitter):/i, f + ' 源码里不该手写 og/twitter 标签');
    fs.copyFileSync(path.join(ROOT, f), path.join(tmp, f));
  }
  execFileSync('python3', ['tools/seo_meta.py', tmp], { cwd: ROOT, encoding: 'utf8' });
  const privatePages = new Set(['404.html', 'history.html', 'offline.html', 'recover.html', 'reset.html', 'wrong.html']);
  for (const f of pages) {
    const html = fs.readFileSync(path.join(tmp, f), 'utf8');
    assert.match(html, /<link[^>]+rel=["']canonical["']/i, f + ' 缺 canonical');
    if (privatePages.has(f)) {
      assert.doesNotMatch(html, /og:image["']/i, f + ' 私页不应带 og:image');
      assert.doesNotMatch(html, /name=["']twitter:card["']/i, f + ' 私页不应带 twitter:card');
      continue;
    }
    assert.match(html, /property=["']og:image:alt["'][^>]+content=["']SAT Math 站封面["']/i, f + ' 缺 og:image:alt 或 alt 与封面内容不符');
    assert.match(html, /name=["']twitter:card["']/i, f + ' 缺 twitter:card');
    assert.match(html, /name=["']twitter:image:alt["']/i, f + ' 缺 twitter:image:alt');
  }
  const index = fs.readFileSync(path.join(tmp, 'index.html'), 'utf8');
  assert.match(index, /<title>SAT Math · 练习入口<\/title>/, 'index 标题没有唯一化');
  assert.match(index, /og:url["'][^>]+content=["']https:\/\/timnotcook\.github\.io\/SAT-Math\/drill\.html/i, 'index og:url 没有归一到 drill');
  const og = index.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i);
  assert.ok(og, 'index 缺 og:image');
  const ogHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'og/og-cover.png'))).digest('hex').slice(0, 8);
  assert.ok(og[1].endsWith('og-cover.png?v=' + ogHash), 'og:image 没有按图片内容哈希换版本');
  const drill = fs.readFileSync(path.join(tmp, 'drill.html'), 'utf8');
  const m = drill.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(m, 'drill 缺 JSON-LD');
  const data = JSON.parse(m[1]);
  const types = (data['@graph'] || []).map((x) => x['@type']);
  assert.ok(types.includes('WebSite') && types.includes('EducationalOrganization'), 'JSON-LD 类型不全');
});
