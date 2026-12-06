/* 06-010：发布工件曾经是 `.`，整个仓库（docs 122MB、test、tools、patches、
 * shots-live 截图、ci-ocr.log、AGENTS.md）都被推到 CDN，任何人都能匿名下载。
 * 这里钉住"只发布运行时"：工作流必须构建 _site 并上传它，构建脚本必须拒绝内部目录。
 */
const assert = require('node:assert');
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
  assert.equal(lock.packages['node_modules/terser'].version, '5.36.0', '锁文件 terser 版本漂移');
  assert.equal(lock.packages['node_modules/csso'].version, '5.0.5', '锁文件 csso 版本漂移');
  assert.ok(lock.packages[''].devDependencies.terser && lock.packages[''].devDependencies.csso, '锁文件缺压缩依赖声明');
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

/* ===== SEO / 分享元数据回归 =====
   页面能打开不等于能被正确收录或分享：标题、canonical、OG/Twitter 卡片、
   sitemap/robots 和结构化数据都需要在发布前钉住。 */
const SEO_BASE = 'https://timnotcook.github.io/SAT-Math/';
const SEO_ALL = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();
const SEO_INDEXABLE = ['about.html', 'drill.html', 'exam.html', 'jiangyi.html', 'licenses.html', 'privacy.html', 'terms.html'];
const SEO_NOINDEX = ['404.html', 'history.html', 'offline.html', 'recover.html', 'reset.html', 'wrong.html'];
const seoRead = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const seoAttr = (html, re) => { const m = html.match(re); return m ? m[1].trim() : ''; };
const seoMeta = (html, key, value) => seoAttr(html, new RegExp('<meta[^>]+' + key + '=["\']' + value + '["\'][^>]+content=["\']([^"\']*)["\']', 'i'));
const seoTitle = (html) => seoAttr(html, /<title[^>]*>([\s\S]*?)<\/title>/i).replace(/<[^>]+>/g, '').trim();
const seoDesc = (html) => seoMeta(html, 'name', 'description');
const seoCanonical = (html) => seoAttr(html, /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i);

test('SEO：每个页面都有标题、description 和语言声明', () => {
  assert.ok(SEO_ALL.length >= 14, '页面数量异常：' + SEO_ALL.length);
  for (const f of SEO_ALL) {
    const html = seoRead(f);
    assert.ok(/<html[^>]+lang=/i.test(html), f + ' 缺 html lang');
    assert.ok(seoTitle(html), f + ' 缺 title');
    assert.ok(seoDesc(html), f + ' 缺 meta description');
  }
});

test('SEO：可索引页标题唯一，canonical 指向自身，index 归一到 drill', () => {
  const titles = new Map();
  for (const f of SEO_INDEXABLE) {
    const html = seoRead(f);
    assert.strictEqual(seoCanonical(html), SEO_BASE + f, f + ' canonical 不是自身');
    const t = seoTitle(html);
    assert.ok(!titles.has(t), f + ' 与 ' + titles.get(t) + ' 标题重复：' + t);
    titles.set(t, f);
  }
  assert.strictEqual(seoCanonical(seoRead('index.html')), SEO_BASE + 'drill.html', 'index 应归一到主练习页');
  assert.notStrictEqual(seoTitle(seoRead('index.html')), seoTitle(seoRead('drill.html')), 'index 与 drill 标题重复');
});

test('SEO：工具页 noindex，且仍有 canonical 防重复收录', () => {
  for (const f of SEO_NOINDEX) {
    const html = seoRead(f);
    assert.match(html, /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i, f + ' 未 noindex');
    assert.strictEqual(seoCanonical(html), SEO_BASE + f, f + ' canonical 缺失或错误');
  }
});

test('SEO：可索引页 Open Graph / Twitter 卡片完整，分享图真实存在且为 1200×630', () => {
  const png = fs.readFileSync(path.join(ROOT, 'og', 'og-cover.png'));
  assert.strictEqual(png.readUInt32BE(16), 1200, 'og 图宽度不是 1200');
  assert.strictEqual(png.readUInt32BE(20), 630, 'og 图高度不是 630');
  for (const f of SEO_INDEXABLE.concat(['index.html'])) {
    const html = seoRead(f);
    for (const [key, value] of [
      ['property', 'og:type'], ['property', 'og:site_name'], ['property', 'og:title'],
      ['property', 'og:description'], ['property', 'og:image'], ['property', 'og:image:width'],
      ['property', 'og:image:height'], ['property', 'og:image:alt'], ['property', 'og:locale'],
      ['name', 'twitter:card'], ['name', 'twitter:title'], ['name', 'twitter:description'], ['name', 'twitter:image'],
    ]) {
      assert.ok(seoMeta(html, key, value), f + ' 缺 ' + value);
    }
    assert.ok(seoMeta(html, 'property', 'og:image').startsWith(SEO_BASE + 'og/og-cover.png'), f + ' og:image 地址异常');
    assert.match(seoMeta(html, 'name', 'twitter:card'), /summary_large_image/);
  }
});

test('SEO：sitemap 只列可索引页，robots 引用 sitemap', () => {
  const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepStrictEqual(locs.sort(), SEO_INDEXABLE.map((f) => SEO_BASE + f).sort());
  const robots = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
  assert.match(robots, /Sitemap:\s*https:\/\/timnotcook\.github\.io\/SAT-Math\/sitemap\.xml/i);
  for (const f of SEO_NOINDEX) {
    assert.match(robots, new RegExp('Disallow:\\s*\\/' + f.replace('.', '\\.')), 'robots 未屏蔽 ' + f);
  }
});

test('SEO：drill 的结构化数据可解析，且声明了 WebSite / EducationalOrganization', () => {
  const html = seoRead('drill.html');
  const m = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(m, '缺 JSON-LD');
  const data = JSON.parse(m[1]);
  const types = (data['@graph'] || []).map((x) => x['@type']);
  assert.ok(types.includes('WebSite'), 'JSON-LD 缺 WebSite');
  assert.ok(types.includes('EducationalOrganization'), 'JSON-LD 缺 EducationalOrganization');
  assert.strictEqual(data['@context'], 'https://schema.org');
});
