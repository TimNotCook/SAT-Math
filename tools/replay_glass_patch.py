#!/usr/bin/env python3
"""在上游 styles.css 基线上重放「深黑液态玻璃 + 错题强红标」补丁。
用法：先把 styles.css 恢复成 origin/main 版，再跑本脚本。"""
p='styles.css'; css=open(p,encoding='utf-8').read()
misses=[]
state={'css':css}
def rep(old,new,n=1):
    c=state['css'].count(old)
    if c!=n: misses.append(old[:70].replace('\n','\\n')); return
    state['css']=state['css'].replace(old,new)

rep('#0a0a0c','#050507',13); rep('#08080a','#030305',1)
rep('background:#131316!important','background:rgba(255,255,255,.04)!important',5)
rep('#131316','#0e0e13',6)
rep('background:#1c1c1e!important','background:rgba(255,255,255,.06)!important',5)
rep('#232327','rgba(255,255,255,.10)',4)
rep('#26262a','rgba(255,255,255,.09)',6)
rep('#141416','rgba(255,255,255,.04)',2)
rep('rgba(30,30,35,.72)','rgba(14,14,20,.55)',2)
rep('rgba(40,40,45,.86)','rgba(24,24,32,.72)',2)
rep('rgba(22,22,25,.94)','rgba(6,6,12,.66)',1)
rep('rgba(40,40,45,.55)','rgba(18,18,26,.55)',1)
rep('rgba(48,48,54,.92)','rgba(255,255,255,.10)',3)
rep('''  background:#12233f!important;
  border-color:#4d84ff!important;
  box-shadow:inset 0 0 0 1px #4d84ff!important}''',
'''  background:rgba(77,132,255,.14)!important;
  border-color:rgba(122,162,255,.85)!important;
  box-shadow:inset 0 0 0 1px rgba(77,132,255,.45),0 8px 28px rgba(77,132,255,.22)!important}''',1)
rep('''  background-image:radial-gradient(720px 400px at 86% -6%,rgba(120,140,180,.12),transparent 62%),
    radial-gradient(600px 360px at 4% 4%,rgba(80,90,120,.10),transparent 60%),
    linear-gradient(165deg,#0e0e13 0%,#050507 50%,#030305 100%)!important;''',
'''  background-image:radial-gradient(760px 420px at 88% -8%,rgba(77,132,255,.13),transparent 62%),
    radial-gradient(640px 380px at 2% 2%,rgba(139,92,246,.09),transparent 60%),
    linear-gradient(165deg,#0c0c12 0%,#050507 52%,#030305 100%)!important;''',1)
rep('''  background:rgba(255,255,255,.04)!important;
  border-bottom:1px solid rgba(255,255,255,.10)!important;
  -webkit-backdrop-filter:none!important;backdrop-filter:none!important}''',
'''  background:rgba(255,255,255,.04)!important;
  border-bottom:1px solid rgba(255,255,255,.10)!important;
  -webkit-backdrop-filter:blur(20px) saturate(150%)!important;backdrop-filter:blur(20px) saturate(150%)!important}''',1)
rep('''  background:rgba(255,255,255,.04)!important;
  -webkit-backdrop-filter:none!important;backdrop-filter:none!important}''',
'''  background:rgba(255,255,255,.04)!important;
  -webkit-backdrop-filter:blur(20px) saturate(150%)!important;backdrop-filter:blur(20px) saturate(150%)!important}''',1)
rep('''  background:rgba(255,255,255,.04)!important;
  border-top:1px solid rgba(255,255,255,.10)!important;
  box-shadow:none!important;
  -webkit-backdrop-filter:none!important;backdrop-filter:none!important}''',
'''  background:rgba(255,255,255,.04)!important;
  border-top:1px solid rgba(255,255,255,.10)!important;
  box-shadow:0 -10px 30px rgba(0,0,0,.35)!important;
  -webkit-backdrop-filter:blur(20px) saturate(150%)!important;backdrop-filter:blur(20px) saturate(150%)!important}''',1)
rep('  --ex-card:#15171c; --ex-soft:#1b1f27;  --ex-tint:#1c2433; --ex-line:#2a3040;',
    '  --ex-card:rgba(255,255,255,.05); --ex-soft:rgba(255,255,255,.08);  --ex-tint:rgba(255,255,255,.04); --ex-line:rgba(255,255,255,.12);',1)
rep('/*\n/* 只读条暗色版','/* 只读条暗色版',1)
rep('.drill-page-button:hover{background:#303036!important','.drill-page-button:hover{background:rgba(255,255,255,.12)!important',1)
rep('''  --paper:#fff;
  --bg:#fff;
  --wash:#f5f7fa;
  --line:#dfe6ef;
  --line-soft:#eef2f7;
  --line-strong:#c7d2e0;
  --blue:#1d4ed8;
  --blue-strong:#1e40af;
  --blue-soft:#eef4ff;
  --blue-line:#c7dbff;
  --bb-border:#e4eaf2;
  --bb-figure-tint:#f5f7fa;
  color:#1a1a1a!important}''',
'''  --paper:rgba(255,255,255,.05);
  --bg:rgba(255,255,255,.05);
  --wash:rgba(255,255,255,.04);
  --line:rgba(255,255,255,.12);
  --line-soft:rgba(255,255,255,.07);
  --line-strong:rgba(255,255,255,.18);
  --blue:#4d84ff;
  --blue-strong:#7aa2ff;
  --blue-soft:rgba(77,132,255,.14);
  --blue-line:rgba(122,162,255,.45);
  --bb-border:rgba(255,255,255,.12);
  --bb-figure-tint:#1c1c1e;
  color:#e8e8ea!important}''',1)
rep('''html[data-theme="dark"] body.jy-page .drill-question .drill-choice{
  background:#fff!important;
  border-color:#d7dde6!important;
  color:#1a1a1a!important}
html[data-theme="dark"] body.jy-page .drill-question .drill-choice:hover{
  background:#f5f7fa!important;
  border-color:#b9c6d8!important}''',
'''html[data-theme="dark"] body.jy-page .drill-question .drill-choice{
  background:rgba(255,255,255,.055)!important;
  border-color:rgba(255,255,255,.10)!important;
  color:#e8e8ea!important}
html[data-theme="dark"] body.jy-page .drill-question .drill-choice:hover{
  background:rgba(255,255,255,.10)!important;
  border-color:rgba(122,162,255,.45)!important}''',1)
rep('''  background:rgba(52,199,89,.12)!important;
  border-color:rgba(52,199,89,.38)!important}
''',
'''  background:rgba(52,199,89,.12)!important;
  border-color:rgba(52,199,89,.38)!important}

/* ==================== 错题强红标（2026-12-07 需求：答错的题一眼可见） ==================== */
html[data-theme="dark"] .drill-result-row.is-wrong,
html[data-theme="dark"] .rev-item.no{
  background:rgba(255,80,80,.10)!important;
  border-color:rgba(255,107,107,.45)!important;
  border-left:3px solid #ff6b6b!important;
  box-shadow:0 4px 18px rgba(255,80,80,.10)!important;
}
html[data-theme="dark"] .drill-result-row.is-wrong:hover,
html[data-theme="dark"] .rev-item.no:hover{background:rgba(255,80,80,.16)!important}
html[data-theme="dark"] .drill-result-row.is-wrong .drill-result-state{
  color:#ff8b8b!important;
  background:rgba(255,107,107,.16)!important;
  border:1px solid rgba(255,107,107,.40)!important;
  border-radius:999px!important;
  padding:3px 10px!important;
  font-weight:700!important;
}
html[data-theme="dark"] .drill-result-row.is-wrong .drill-result-num{color:#ffb4b4}
html[data-theme="dark"] .rev-item.no .badge{
  background:rgba(255,107,107,.18)!important;
  border:1px solid rgba(255,107,107,.42)!important;
  color:#ff8b8b!important;
  font-weight:700!important;
}
html[data-theme="dark"] body.exam-page #stage-review .pill.no{
  background:rgba(255,80,80,.16)!important;
  border:1px solid rgba(255,107,107,.45)!important;
  color:#ff8b8b!important;
}
html[data-theme="dark"] body .rev-chip.no{background:rgba(255,80,80,.16)!important;color:#ff8b8b!important}
''',1)
css=state['css']
css += '''
/* ==================== 深黑液态玻璃层（2026-12 爆改，仅 dark） ====================
   半透明卡（--ex-*/--paper 等 token 已在暗黑里玻璃化）+ backdrop blur + 内侧高光。
   规则一律不加 important 标记；位置在文件末尾，同特异性时后到先得。 */
[data-theme="dark"] .appbar,
[data-theme="dark"] .entry-tile,
[data-theme="dark"] .exam-panel,
[data-theme="dark"] .exam-preflight-item,
[data-theme="dark"] .wrong-card,
[data-theme="dark"] .drill-resume,
[data-theme="dark"] .drill-select-inner,
[data-theme="dark"] .rev-item,
[data-theme="dark"] .bb-modal,
[data-theme="dark"] #toast{
  -webkit-backdrop-filter:blur(22px) saturate(150%);
  backdrop-filter:blur(22px) saturate(150%);
  box-shadow:0 18px 44px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.06);
}
[data-theme="dark"] .appbar{box-shadow:0 10px 30px rgba(0,0,0,.35)}
[data-theme="dark"] .btn:not(.primary):not(.danger){
  -webkit-backdrop-filter:blur(10px);
  backdrop-filter:blur(10px);
}
'''
open(p,'w',encoding='utf-8').write(css)
print('MISSES:',misses if misses else 'none')
