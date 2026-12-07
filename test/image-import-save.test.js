/* APP().save() 现在会返回写盘成败。图片导入不能继续“调完就当写成功”，
   否则配额满/只读时用户看到“已导入”，刷新记录却没了。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const JS = fs.readFileSync(path.join(__dirname, '..', 'image-import.js'), 'utf8');

test('自动导入检查 APP().save() 返回值，并把失败写进结果与提示', () => {
  assert.match(JS, /var localWriteFailed = !APP\(\)\.save\(\);[\s\S]*?本机进度写入失败/,
    'importChecked 仍把 APP().save() 当永远成功');
  assert.match(JS, /res && res\.localWriteFailed[\s\S]*?本机进度写入失败/,
    '识别结束的汇总消息没有带上写盘失败提示');
});

test('撤销导入和手动单题导入也会提示写盘失败', () => {
  assert.match(JS, /removed\.push[\s\S]*?savedUndo = APP\(\)\.save\(\)[\s\S]*?st2\.answers\[x\.q\] = x\.a/, '撤销写盘失败后没有把内存里的导入记录恢复');
  assert.match(JS, /撤销没有生效[\s\S]*?再点一次/, '撤销写盘失败仍显示已撤销');
  assert.match(JS, /savedOne[\s\S]*?刷新后这道题可能丢失/, '手动导入写盘失败仍只显示已导入');
});


test('图片识别不再打包 Tesseract：发布包不出现本地 OCR 资源或预取清单', () => {
  assert.doesNotMatch(JS, /vendor\/tesseract|tesseract|localOcr|TESS_MIRRORS/, '本地 OCR 代码或资源引用又回来了');
  assert.match(JS, /function ocrImage[\s\S]*?ensureCloudSession[\s\S]*?callModelOnce/, '云端识别主链路不完整');
  assert.match(JS, /用「用文字导入」/, '未登录/离线时没有文字导入兜底');
});

test('多题拆分与常规导入共用同一个撤销批次，不会一道各开一批', () => {
  assert.match(JS, /function importChecked\(keepBatch\)[\s\S]*?if \(!keepBatch\) beginBatch\(\);/, 'importChecked 仍无条件清空批次');
  assert.match(JS, /function importSingle\(qid, keepBatch\)[\s\S]*?if \(!keepBatch\) beginBatch\(\);/, 'importSingle 仍每道题各开一批');
  assert.match(JS, /salvageMulti[\s\S]*?beginBatch\(\);[\s\S]*?importSingle\(c\.id, true\)/, '多题拆分没有共用一个撤销批次');
  assert.match(JS, /salvageMulti\(\)[\s\S]*?importChecked\(true\)/, '常规导入仍会清掉多题拆分刚记下的批次');
});

test('一张图拆多题的写盘失败会一路传到最终提示，不再只报“已写入”', () => {
  assert.match(JS, /function salvageMulti\(\)[\s\S]*?localWriteFailed = false[\s\S]*?localWriteFailed = true[\s\S]*?return \{ added: added, localWriteFailed: localWriteFailed \}/, 'salvageMulti 没有收集单题写盘失败');
  assert.match(JS, /salvageSaveFailed[\s\S]*?本机进度写入失败/, '最终提示没有把拆题写盘失败带上');
});

test('视觉模型只走云端，不再保留本地 OCR 镜像/worker 分支', () => {
  assert.doesNotMatch(JS, /TESS_FAST|TESS_MIRRORS|probeOrder|OCR_W2|warmOcr2/, '本地 OCR 镜像/双 worker 分支又长回来了');
  assert.doesNotMatch(JS, /cdn\.jsdelivr/, '又引回被 CSP 拦掉的 jsDelivr');
  assert.match(JS, /MODEL_CHAIN/, '云端视觉模型回落链不见了');
});

test('输入框/可编辑区粘贴图片不被导入器抢走', () => {
  const seg = JS.slice(JS.indexOf("document.addEventListener('paste'"), JS.indexOf("/* 从访达/桌面把截图拖进页面"));
  assert.match(seg, /var editing = isEditableTarget\(e\.target\)/, '粘贴处理没有复用可编辑区判断');
  assert.match(seg, /if \(files\.length\) \{\s*if \(editing\) return;/, '输入框里粘贴图片仍会被 acceptFiles 抢走');
  assert.match(seg, /if \(editing\) return;[\s\S]*?var flat = txt/, '输入框里的文字粘贴被导入器接管');
});

test('拖图到输入框/意见箱不会被页面导入', () => {
  const seg = JS.slice(JS.indexOf("['dragenter', 'dragover']"), JS.indexOf("var sel = $('imgimpModel')"));
  assert.match(JS, /function isEditableTarget\(el\)/, '缺少统一的可编辑区判断');
  assert.match(seg, /dropEffect = blocked \? 'none' : 'copy'/, '拖图到输入框仍显示可复制并继续导入');
  assert.match(seg, /if \(isEditableTarget\(e\.target\)\) \{ e\.preventDefault\(\); return; \}/, '拖到意见箱/邮箱仍会在后面打开图片导入');
});
