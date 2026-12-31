(function(){
 'use strict';
 try{document.documentElement.classList.add('wrong-shell');}catch(e){}
 var A=window.TD_APP;
 /* 题库/核心脚本没出来（弱网、缓存旧资源）时别让整页崩成一张白纸：
    给一句能照做的提示，口径与 index/drill 的降级文案一致。 */
 if(!A){
   var emptyHost=document.getElementById('wrongList');
   if(emptyHost){emptyHost.innerHTML='<div class="empty-panel"><h2>'+TT('题目数据没有加载成功','Question data could not load')+'</h2><p>'+TT('通常是网络中断或浏览器缓存了旧资源导致的。请先刷新页面重试；若仍失败，请强制刷新（Mac：Cmd+Shift+R）清掉旧缓存后再试。','This is usually a dropped connection or an old cached file. Refresh first; if it still fails, force-refresh (Mac: Cmd+Shift+R) to clear the old cache.')+'</p></div>';}
   return;
 }
 /* 题面文本可能比本页晚到（按需拉题库）：先占住同一个对象，t*.js 的
   Object.assign 会灌进这里，别在加载前抄一个空对象当快照。 */
window.TD_TEXT=window.TD_TEXT||{};
var esc=A.esc,T=window.TD_TEXT;
 /* 错题页过去只做中文：英文界面一旦有错题，就会露出「显示 12 道 · 含历史错题与已订正记录」
    「第 5 题」「你的答案」这些中文。这里统一按界面语言出文案。 */
 function isEn() {
   var w = typeof window !== 'undefined' ? window : globalThis;
   try {
     var i = w.TDI18n;
     if (i && typeof i.get === 'function') return i.get() === 'en';
   } catch (e) { }
   try {
     var ls = w.localStorage && w.localStorage.getItem('tdsat_lang');
     if (ls) return String(ls).toLowerCase().indexOf('en') === 0;
   } catch (e) { }
   try {
     return /^en/.test(String(w.document.documentElement.getAttribute('lang') || '').toLowerCase());
   } catch (e) { return false; }
 }
 function TT(zh,en){return isEn()?en:zh;}
 /* 错题页没有全局 toast：手工记错题、照片失败的提示原来用 alert，
   会打断整页并弹浏览器默认框。这里给一条可自动消失、读屏可播报的轻提示。 */
 var noteTimer=null;
 function notice(msg){
   try{
     if(!document.body)return;
     var n=document.getElementById('tdWrongNote');
     if(!n){
       n=document.createElement('div');
       n.id='tdWrongNote';n.setAttribute('role','status');n.setAttribute('aria-live','polite');
       n.style.cssText='position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:var(--z-toast,80);'+
         'max-width:min(92vw,560px);background:#0f2744;color:#fff;border-radius:999px;padding:10px 16px;'+
         'font:13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif;'+
         'box-shadow:0 8px 24px rgba(15,39,68,.24);text-align:center;pointer-events:none';
       document.body.appendChild(n);
     }
     n.textContent=msg;n.style.display='block';
     if(noteTimer)clearTimeout(noteTimer);
     noteTimer=setTimeout(function(){if(n)n.style.display='none';},5000);
   }catch(e){}
 }
 function unitName(u){return esc(isEn()?(u.en||u.cn):u.cn);}
 /* Render ^{...} superscripts as real <sup> (same typography as the exam pages). */
 /* 错题回顾的题干、选项、正确答案都用同一套数学排版：分数叠起来、根号带横线、
   上下标正常，而不是把 3/4 印成一行斜杠、√2 印成一个孤零零的符号。
   渲染器本来就在 figures.js（做题页/模考页用的 TD_FIG.fmtMath），错题页也加载了它，
   直接复用，别在这里维护第二个半成品（以前这里的正则是「只认 ^{}」，所以分数全裸着）。 */
function mathfmt(s){
  var raw = String(s==null?'':s);
  try {
    if (window.TD_FIG && typeof window.TD_FIG.fmtMath === 'function') return window.TD_FIG.fmtMath(raw);
  } catch (e) { }
  var e = raw.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  return e.replace(/\^\{([^{}]*)\}/g,'<sup>$1</sup>');
}
 /* 导入错题来自历史 JSON / 云端合并：stem 可能是对象、数组或数字，不能直接
    .trim()。只把字符串/数字当正文，数组拼成一行，其余当缺省。 */
 function plainText(v){
   if(v==null)return'';
   if(Array.isArray(v))return v.filter(function(x){return typeof x==='string'||typeof x==='number';}).join(' ');
   if(typeof v==='object'||typeof v==='boolean')return'';
   return String(v);
 }
 /* 中文界面里的英文题干：整页 lang=zh-CN，读屏会按中文音读英文数学题。
    只有「有英文字母且没有汉字」时才标 en；导入的中文题干、缺省文案保持中文。 */
 function stemLangAttr(s){
   var t=String(s==null?'':s);
   return /[A-Za-z]/.test(t)&&!/[\u3400-\u9fff]/.test(t)?' lang="en"':'';
 }
 /* 成绩档案里的 correct 可能是布尔、1/0 或字符串；只把明确真值当答对。 */
 /* 布尔在存档里出现过 True/False、"1"/"0" 这些写法（Python 导出、旧版本），
    统一归一化再判，别让大写 False 漏进错题本。 */
 function boolOf(v){
   if(v===true||v===1)return true;
   if(v===false||v===0)return false;
   if(typeof v==='string'){var s=v.trim().toLowerCase();
     if(s==='true'||s==='1')return true;
     if(s==='false'||s==='0')return false;}
   return null;
 }
 function isRight(v){return boolOf(v)===true;}
 function isWrong(v){return boolOf(v)===false;}
 function isTrueFlag(v){return boolOf(v)===true;}

 function plainChoices(v){
   var out={};
   if(Array.isArray(v)){v.forEach(function(x,i){out[String.fromCharCode(65+i)]=plainText(x);});return out;}
   if(v&&typeof v==='object'){Object.keys(v).forEach(function(k){out[k]=plainText(v[k]);});}
   return out;
 }
 /* Render the question's figure (graph/table/diagram) when one is registered,
    so 错题回顾 shows the same visual as 单元练习 / 单元抽查 / 模考.
    Uses the shared window.TD_FIG.showFigure — never throws if absent. */
 function figHtml(q){
   /* 讲义题（JY1-…）的矢量 spec 不在 TD_FIG 里，先走 JY_FIG；
      否则错题回顾里带图的讲义题只剩空白。 */
   var jk=q&&(q.figure||(window.JY_FIG&&window.JY_FIG.specs[q.id]?q.id:''));
   if(jyFigFail&&jk&&!window.JY_FIG)return '<div class="td-figure wrong-figure">'+TT('图加载失败','Figure failed')+' <button type="button" class="link-btn" data-jyfig-retry="1">'+TT('重试','Retry')+'</button></div>';
   if(jk&&window.JY_FIG){
     try{var j=window.JY_FIG.render(jk);
       if(j)return '<div class="td-figure wrong-figure">'+j+'</div>';}catch(e){}
   }
   if(!q||!window.TD_FIG)return '';
   try{var f=window.TD_FIG.showFigure(q);return f||'';}catch(e){return '';}
 }
 /* 讲义图 spec 只在错题本里真有 JY 题时补拉（44KB）：放这里而不是
    bank-loader 的全局清单里，避免每页都多带一份。 */
 function ensureJyFig(){
   if(window.JY_FIG||!window.__TD_JY_NEED)return;
   var v=window.__TD_BANK_V||'',s=document.createElement('script');
   s.src='data/jiangyi_figures.js'+(v?'?v='+v:'');
   s.onload=function(){jyFigFail=false;try{all=collect();render();}catch(e){}};
   s.onerror=function(){jyFigFail=true;try{all=collect();render();}catch(e){}};
   (document.head||document.documentElement).appendChild(s);
 }
 var jyFigFail=false;
 document.addEventListener('click',function(e){
   var b=e.target.closest('[data-jyfig-retry]');if(!b)return;
   b.disabled=1;ensureJyFig();
 });
 A.nav('wrong');
 var activeUnit=parseInt(A.URL.get('unit')||'0',10); if(activeUnit<1||activeUnit>4)activeUnit=0;
 function load(k){try{return JSON.parse(localStorage.getItem(k))||[];}catch(e){return[];}}
 /* 只认数组：成绩仓库被云端/旧版写成对象时，直接 .forEach 会抛错→整页空白 */
 function loadArr(k){var v=load(k);return Array.isArray(v)?v:[];}
 /* 成绩记录内部的 detail 也可能被写成对象/字符串：这里同样只认数组。 */
 function asArr(v){return Array.isArray(v)?v:[];}
 /* ===== 错题 JSON 导入 =====
    AI 转录的错题先尝试与题库中的同一道题对齐（按 id，其次按题干归一化）；
    命中时写入该题所在 section 的 secState.answers，的身份与题库题目完全一致，
    未命中时作为独立「导入错题」记录保存在 IMPORT_KEY，仅在本页展示。 */
 var IMPORT_KEY='tdsat_imported_wrong_v1',IMPORT_MARK='imported_wrong_json_v1';
 /* 错题本忽略名单（见 collect() 末尾）。键是题目 id，值记一份时间和来源，
   便于以后排查"这条到底是谁的"。 */
 var IGNORE_KEY='tdsat_wrong_ignore_v1';
 function readIgnore(){try{var v=JSON.parse(localStorage.getItem(IGNORE_KEY));return(v&&typeof v==='object'&&!Array.isArray(v))?v:{};}catch(e){return{};}}
 function writeIgnore(d){try{localStorage.setItem(IGNORE_KEY,JSON.stringify(d));if(window.TDSync)try{window.TDSync.notify(IGNORE_KEY)}catch(e){}return true;}catch(e){return false;}}
 function feedback(msg){var el=document.getElementById('importFeedback');if(el)el.textContent=msg||'';}
 function readImport(){
  try{
    var d=JSON.parse(localStorage.getItem(IMPORT_KEY));
    /* 旧版导入仓库可能直接存成数组；统一包成 {items:[...]}，否则下一次导入
       会把旧数组当空仓库，整批旧错题被覆盖丢失。 */
    if(Array.isArray(d))return{items:d};
    return d&&typeof d==='object'?d:{items:[]};
  }catch(e){return{items:[]};}
}
 function writeImport(d){try{localStorage.setItem(IMPORT_KEY,JSON.stringify(d));if(window.TDSync)try{window.TDSync.notify(IMPORT_KEY)}catch(e2){}return true;}catch(e){return false;}}
 function normStem(s){return String(s==null?'':s).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g,'');}
 function pick(){
   /* 对象/函数字段不能当成「有内容」：否则 {stem:{...}, question:'真实题干'}
      会先取到对象，把后面合法的 question 丢掉。数组仍保留（plainText 会拼行）。 */
   for(var i=0;i<arguments.length;i++){
     var v=arguments[i];
     if(v==null||typeof v==='function')continue;
     if(typeof v==='object'&&!Array.isArray(v))continue;
     if(String(v).trim()!=='')return v;
   }
   return '';
 }
 function bankIndex(){
   var byId={},byStem={};
   A.SECS.forEach(function(s){(A.CATALOG[s]||[]).forEach(function(q){
     if(!q||!q.id)return;
     byId[String(q.id).toLowerCase()]={q:q,sec:s};
     var k=normStem((T[q.id]||{}).stem||q.stem||'');
     if(k&&!byStem[k])byStem[k]={q:q,sec:s};
   });});
   return{byId:byId,byStem:byStem};
 }
 function matchItem(it,idx){
   var raw=String(pick(it.id,it.qid,it.questionId)||'').trim().toLowerCase();
   if(raw&&idx.byId[raw])return idx.byId[raw];
   var k=normStem(pick(it.stem,it.question,it.text,it.prompt));
   return(k&&idx.byStem[k])||null;
 }
 function normalizeItem(raw){
   var it=raw||{},ch=it.choices||it.options||{};
   if(typeof ch==='string'){try{ch=JSON.parse(ch);}catch(e){ch={};}}
   /* choices 被写成字符串 "null"/"true"/"123" 时，JSON.parse 后不是对象，
      Object.keys(null) 会直接 TypeError，整次导入失败。 */
   if(!ch||typeof ch!=='object')ch={};
   var type=plainText(pick(it.type,Object.keys(ch).length?'mcq':'grid')).toLowerCase();
   if(type!=='grid')type='mcq';
   var ans=pick(it.answer,it.correct,it.answerKey,it.correctAnswer);
   return{
     id:plainText(pick(it.id,it.qid,it.questionId)),
     stem:plainText(pick(it.stem,it.question,it.text,it.prompt)),
     choices:plainChoices(ch),type:type,answer:plainText(ans),
     value:it.value!=null?plainText(it.value):(type==='grid'?num(ans):null),
     source:plainText(pick(it.source,it.from,it.page)),
     topic:plainText(pick(it.topic)),
     given:plainText(pick(it.given,it.userAnswer,it.yourAnswer,it.chosen,it.selected))
   };
 }
function importData(data){
  if(!data)throw new Error('JSON 内容为空');
  var items=Array.isArray(data)?data:asArr(data.items||data.questions||data.records||data.wrong);
  if(!Array.isArray(items)||!items.length)throw new Error('JSON 中没有 items 数组');
  var store=readImport();if(!Array.isArray(store.items))store.items=[];
  var idx=bankIndex(),seen={},now=Date.now(),added=0,written=0,readOnly=0,created=0;
  var pending=[],retried=0;
  /* 旧存档/云端合并可能把 items 写成 [null, ...]：先剔掉非对象条目，
     否则下一次导入在 x.key 处直接 TypeError，整次导入失败。 */
  store.items=store.items.filter(function(x){return x&&typeof x==='object';});
  store.items.forEach(function(x){var k=x.key||(x.matchId?'i:'+x.matchId:'s:'+normStem(x.stem));if(k)seen[k]=true;
    /* 上次错题仓库写成功、本机作答落盘失败时，条目会带 localPending。
       重试导入同一份 JSON 时不能因为 key 已存在就直接判重复：否则本机
       答案永远补不回来。这里把它重新排进 pending，写盘成功后再摘标记。 */
    if(x.localPending){
      var ps=A.secState(x.matchSec,false),pc=ps?ps.answers[x.matchId]:null;
      if(x.matchId&&x.matchSec&&!pc){pending.push({sec:x.matchSec,q:x.matchId,v:x.given,rec:x});retried++;}
      /* 本机其实已经有这条作答（多来自答案日志的启动补救）：把标记摘掉并落盘，
         否则每次重导同一份 JSON 都会再报一遍「上次没写进去」。 */
      else if(x.localPending){x.localPending=false;}
    }});
  items.forEach(function(raw){
    var it=normalizeItem(raw),m=matchItem(it,idx);
    var key=m?'i:'+m.q.id:(normStem(it.stem)?'s:'+normStem(it.stem):(it.id?'i:'+it.id.toLowerCase():''));
    if(!key||seen[key])return;
    seen[key]=true;
    var rec={key:key,id:it.id,stem:it.stem,choices:it.choices,type:it.type,answer:it.answer,
      value:it.value,source:it.source,topic:it.topic,given:it.given,
      matchId:m?m.q.id:null,matchSec:m?m.sec:null,importedAt:now,o:ownerNow()};
    if(m){
      var st0=A.secState(m.sec,false),cur=st0?st0.answers[m.q.id]:null;
      if(cur){
        /* 错题记录只增不改：该题已有任何作答记录（真实作答或此前导入），一律不覆盖，
           仅作为只读记录追加展示，原作答数据原封不动。 */
        rec.readOnly=true;readOnly++;
      }else{
        /* 该题此前没有任何作答记录：新增一条导入错题（纯追加）。
           先记在内存里，等错题仓库真的写盘成功再落本机进度——
           否则仓库写失败时，本机已经多了一条用户没见过的作答。 */
        rec.localPending=true;
        pending.push({sec:m.sec,q:m.q.id,v:it.given,rec:rec});
        written++;
      }
    }
    if(!rec.matchId)created++;
    store.items.push(rec);added++;
  });
  store.title=plainText(pick(data.title,store.title))||'导入错题';
  store.importedAt=now;
  if(!writeImport(store))throw new Error('localStorage 写入失败');
  var localWriteFailed=false;
  pending.forEach(function(x){
    var st=A.secState(x.sec,true);
    if(!st)return;
    st.answers[x.q]={v:x.v,correct:false,ts:now,importSrc:IMPORT_MARK};
    st.completed=A.stats(x.sec).completed;
  });
  if(pending.length){try{if(!A.save())localWriteFailed=true;}catch(e){localWriteFailed=true;}}
  if(!localWriteFailed&&pending.length){
    pending.forEach(function(x){if(x.rec)x.rec.localPending=false;});
    writeImport(store);
  }
  var msg='已导入 '+added+' 道：新增错题 '+written+' 道 · 已有作答仅只读展示 '+readOnly+' 道（未改动）· 未匹配 '+created+' 道';
  if(retried)msg+=' · 重试补写上次未落盘 '+retried+' 道';
  if(localWriteFailed)msg='错题仓库已保存，但本机作答写入失败（这些题刷新后会从本机进度里消失）';
  all=collect();render();feedback(msg);
  return{added:added,written:written,readOnly:readOnly,created:created,message:msg};
}
/* 讲义复习（JY1-001 这类题）不在 TD_BANK 里：只有 jiangyi-core.js 载入时才查得到。
   这样错题回顾能收讲义的错，又不会把 JY 混进 CATALOG / 现有 20 个板块。 */
function questionById(id){
  /* 重复题干归并（口径见 docs/bank-duplicates.md）：副本 id 先换成 canonical，
     同一道题只在错题本里记一笔。data/aliases.js 由 tools/dup_groups.mjs --alias 生成。 */
  var alias = window.TD_ALIAS || {};
  var cid = alias[String(id)] || String(id);
  var q=A.BANK.questions.find(function(x){return x.id===cid;});
  if(!q&&window.TD_JY&&window.TD_JY.BY_ID)q=window.TD_JY.BY_ID[cid];
  return q;
}
function topic(q){return String(q.topic||'').replace(/\s*·\s*第\s*\d+\s*题\s*$/,'').trim()||A.SECTION_CN[q.section]||'综合';}
 /* topic 常是「1.5 由图像反推不等式」这种带小节号的标签。先把小节号拆出来，
    再把后半截交给 i18n；整串丢进 t() 会因为 EN 表没有这个组合而漏翻。 */
 function topicEn(q){
   var raw=topic(q);
   if(!isEn())return raw;
   var m=/^(\d+(?:\.\d+)?(?:\.T\d+)?)\s+(.+)$/.exec(raw);
   var prefix=m?m[1]:'', tail=m?m[2]:raw, tr=tail;
   try{if(window.__i18nT)tr=window.__i18nT(tail);}catch(e){}
   if(prefix&&tr!==tail)return prefix+' '+tr;
   if(/[\u4e00-\u9fff]/.test(tr))return prefix||TT('综合','Mixed');
   return prefix?prefix+' '+tr:tr;
 }
 function analysisTitle(t){
   t=String(t==null?'':t);
   if(!isEn())return t;
   var parts=t.split(' · ');
   if(parts.length>1){
     var head=parts.shift();
     try{if(window.__i18nT)head=window.__i18nT(head);}catch(e){}
     return head+' · '+topicEn({topic:parts.join(' · ')});
   }
   var v=t;
   try{if(window.__i18nT)v=window.__i18nT(t);}catch(e){}
   return /[\u4e00-\u9fff]/.test(v)?TT('题目信息','Question info'):v;
 }
 function sourceEn(s){
   var v=String(s==null?'':s).trim();
   if(!isEn())return v;
   var map={'单元练习':'Unit Practice','模考':'Practice Test','题目练习':'Practice','真题练习':'Practice','导入错题':'Imported mistake','讲义':'Lecture'};
   if(map[v])return map[v];
   try{if(window.__i18nT)return window.__i18nT(v);}catch(e){}
   return v;
 }
function add(map,q,given,source,date,first){
  /* first = 第一次错时写的答案（app-core 从 2026-12-11 起在台账里存 firstV）。
     台账本体记的是「最后一次错的答案」：先选 A 又改成 B 才交，v=B、firstV=A。
     卡片上「首答」要的是 A，别把 B 当首答印出去。 */
   /* dup = 与教材板块同题干的精编重题（如 U4-02 ↔ TD-41-02），只留在板块里练习，
      不重复进错题本。 */
   if(q&&q.dup)return;
   /* 题目没进内存（旧记录/题库分片缺失）时不要拿 null 去拼卡片：空 q 会在
      排序和渲染时抛异常，整页错题本变成白屏。 */
   /* 订正过的题再错（模考/抽查/讲义/导入）也必须重新进错题本：以前这里按
      已订正直接 return，漏记的新错题在错题本里完全看不见。是否「已订正」
      统一交给 collect() 末尾按时间戳判（答对的时间晚于最后一次错才算出师）。 */
   if(!q||q.id==null)return;
   /* 存档里的作答/来源可能是对象：直接 String() 会把 [object Object] 印到
      「你的答案」和来源行，统一先过 plainText 降级。 */
   var gv=plainText(given),sv=plainText(source),d=Number(date)||0;
   var x=map[q.id]||{q:q,attempts:0,sources:[],date:0,given:'',corrected:false,lastWrong:0};
   x.attempts++; if(x.sources.indexOf(sv)<0)x.sources.push(sv);
   if(d>=x.date){x.date=d;x.given=gv||x.given;x.source=sv;}
   if(d>(x.lastWrong||0))x.lastWrong=d;
   x.corrected=false;
   var fv=plainText(first);
   if(fv&&!x.first)x.first=fv;
   if(sv==='单元练习'){x.practiceWrong=true;}
   map[q.id]=x;
 }
 /* 2026-11-16: 历史作答记录里的 correct 是「作答当时」按当时的答案判定的。
    若题库答案后来被修正（如 T13 的 11 处错答案），旧记录会出现
    「你的答案 A / 正确答案 A」却仍算错的矛盾。这里统一用当前题库答案
    + 权威判分函数 A.isCorrect 复核：现在判为正确的记录不再算错题。 */
 function stillWrong(q, given){
   if(A.stillWrong)return A.stillWrong(q,given);
   if(!q)return true;
   if(A.isCorrect)return !A.isCorrect(q,given);
   var g=String(given==null?'':given).trim();
   if(!g)return true;
   if(q.type==='mcq'){var av=q.answer==null?q.value:q.answer;return g.toUpperCase()!==String(av==null?'':av).trim().toUpperCase();}
   var a=num(g),b=num(q.value);
   return !(a!==null&&b!==null&&Math.abs(a-b)<=Math.max(Math.abs(b)*.01,1e-9));
 }
 /* 归属判定：错题本只收这个账号自己做的；租户/换账号留下的别人的记录
    不进卡片（也不静默消失，顶部会写明「另有 N 条来自其他账号」）。 */
 var lastOthers=0;
 function ownerNow() {
   try {
     var o = (window.TD_OWNER && window.TD_OWNER.current) ? String(window.TD_OWNER.current() || '') : '';
     return o === 'guest' ? '' : o;
   } catch (e) { return ''; }
 }
 function dkey(k){try{return (window.TD_OWNER&&TD_OWNER.draftKey)?TD_OWNER.draftKey(k):k;}catch(e){return k;}}
 function ownOf(a){return (window.TD_OWNER&&TD_OWNER.of)?TD_OWNER.of(a):'';}
 function ownMine(a){return (window.TD_OWNER&&TD_OWNER.mine)?TD_OWNER.mine(a):true;}
 function collect(){
   var map={},others=0;
   /* 抽查/模考答题时会把作答同时写进练习态（importSrc='exam'），成绩仓库里
      还有同一条 detail。两个来源各记一次，错题本会印「2 次记录」，用户实际
      只交了一次卷。先列出成绩仓库里已出现的作答，练习态里同题同值的 exam
      副本跳过，只由成绩仓库记这一次。 */
   var examSeen={};
   loadArr('tdsat_exam_suite_results_v1').forEach(function(r){if(!r||typeof r!=='object'||isTrueFlag(r.void)||!ownMine(r))return;
     asArr(r.detail).forEach(function(d){if(!d||typeof d!=='object')return;var g=plainText(d.given);if(g)examSeen[d.id]=g;});});
   A.SECS.forEach(function(s){var st=A.secState(s,false);if(!st)return;
     /* 专项训练/微专题有明确交卷：整套没做完/没交卷之前不往错题回顾里塞。
        2026-12-27 Tim 反馈：还没做完错题回顾就出来了——半套题的临时错误不该
        提前算成最终错题。普通练习/历史档案没有交卷状态，保持原样。 */
     var timedSpecial=!!((A.isSpecialSection&&A.isSpecialSection(s))||(A.isTopicSection&&A.isTopicSection(s)));
     if(timedSpecial&&!isTrueFlag(st.submitted))return;
     A.CATALOG[s].forEach(function(q){var a=st.answers[q.id],wl=(st.wrongLog||{})[q.id];
       var src=a&&a.importSrc===IMPORT_MARK?'导入错题':'单元练习';
       if(a&&!ownMine(a)){others++;}
       else if(a&&a.importSrc==='exam'&&examSeen[q.id]!==undefined&&examSeen[q.id]===plainText(a.v)){/* 成绩仓库会记这一条，跳过副本 */ }
       else if(a&&isWrong(a.correct)&&stillWrong(q,a.v)) add(map,q,(wl&&typeof wl==='object'&&!Array.isArray(wl)&&String((wl||{}).v==null?'':wl.v).trim()&&stillWrong(q,wl.v))?wl.v:a.v,src,Math.max(Number(wl&&wl.ts)||0,Number(a.ts)||0),(wl&&typeof wl==='object')?wl.firstV:'');
       /* wrongLog 是「只增不删」的台账：最新作答是对的 → 记「已订正」；
          最新作答被清掉（再点一次已选项 = 清空作答）或这道题只有迁移来的过错题键
          → 也要凭台账记一笔「曾经错过」，不能因为 answers 里没记录就整条消失。 */
       /* wrongLog 条目本身也可能是对象（云端合并把 v 写成 {x:1}）：String()
          会得到 "[object Object]"，stillWrong 判错后 add 再降级成空值，凭空
          多一张「你的答案 未作答」的幽灵错题卡。只接收字符串/数字 v。 */
       else if(wl&&typeof wl==='object'&&!Array.isArray(wl)&&(ownMine(wl)||!ownOf(wl))&&
         (typeof wl.v==='string'||typeof wl.v==='number')&&String(wl.v).trim()&&stillWrong(q,wl.v))
         add(map,q,wl.v,src,wl.ts||0,wl.firstV);});});
   loadArr('tdsat_exam_suite_results_v1').forEach(function(r){if(!r||typeof r!=='object')return;
     if(!ownMine(r)){others++;return;}var md=String(r.mode==null?'':r.mode).trim().toLowerCase();var name=md==='quiz'?'单元抽查':md==='mock'?'模考':md==='jiangyi'?'讲义复习':'考试练习';
     /* void = 存档作废前留的「未交卷」档案：卷面/作答已保存，但从未判分，不能算错题 */if(isTrueFlag(r.void))return;
     if(md==='jiangyi'&&!window.TD_JY)return;
     asArr(r.detail).forEach(function(d){if(!d||typeof d!=='object'||Array.isArray(d))return;var q=questionById(d.id);
       var dGiven=plainText(d.given);
       /* 空作答不是错题；对象 given 会被 String() 变成 [object Object] 后再
          降级成空值，凭空多一张「你的答案 未作答」的幽灵卡。 */
       if(!dGiven)return;
       /* 讲义交卷是「把本节答案抄一份进成绩仓库」：同一道题会在下面的
          JY 状态分支再记一次，一张卡瞬间变成「2 次记录」，用户只交了一次。
          答案值相同就当成同一次作答，跳过成绩仓库这条；改过答案再交卷时
          值不同，仍按两次分别记账。 */
       if(md==='jiangyi'){var jyA=window.TD_JY&&window.TD_JY.state&&window.TD_JY.state.answers?window.TD_JY.state.answers[d.id]:null;
         if(jyA&&String(jyA.v==null?'':jyA.v).trim()===dGiven)return;}
       if(!isRight(d.correct)&&stillWrong(q,dGiven))add(map,q,dGiven,name,r.date||0);});});
   var legacy=load('tdsat_state_v1')||{},legacyWrong=legacy.wrong||{},legacySeen={};
   Object.keys(legacyWrong).forEach(function(id){
     var key=id+'|历史错题';
     if(Object.prototype.hasOwnProperty.call(legacyWrong,id)&&!legacySeen[key]&&ownMine(legacyWrong[id])){
       var old=legacyWrong[id]||{},q=questionById(id);
       legacySeen[key]=true;
       var lg=plainText(old.given)||plainText(old.v)||plainText(old.answer)||'';
       if(stillWrong(q,lg))add(map,q,lg,'历史错题',old.last||old.ts||old.date||0);
     }
   });
   /* 讲义复习的作答存在自己的 key：只补错题，不参与上面 20 个板块的订正判定。 */
   if(window.TD_JY&&window.TD_JY.state){
     var jy=window.TD_JY.state.answers||{};
     Object.keys(jy).forEach(function(id){var a=jy[id],q=questionById(id); if(a&&!ownMine(a)){others++;return;} /* 用 questionById 走别名归一，JY4-047 这类教材题会并到 TD-41-01，不重复记账 */
       if(q&&a&&isWrong(a.correct)&&stillWrong(q,a.v)&&String(a.v==null?'':a.v).trim())add(map,q,a.v,'讲义复习',a.ts||0);});
   }
   /* A later correct practice answer marks the historical mistake as corrected.
      只认「按今天的题库答案确实判对」的现答，不认存档里的 correct 标志：
      标志可能是旧题库判的，或被云端合并/导入写歪，会显示成
      「现在已改对：A」——而 A 本身是错的。
      还必须「答对的时间晚于最后一次答错」：订正过、后来又错，不能算已订正。
      旧数据没时间戳（lastWrong=0 或现答没 ts）时维持原判：有答对记录即已订正。 */
   Object.keys(map).forEach(function(id){var x=map[id],qq=x.q,lw=Number(x.lastWrong)||0,bestTs=-1,bestV=null;
     A.SECS.forEach(function(s){var st=A.secState(s,false),a=st&&st.answers[id];if(!a)return;
       if(!(String(a.v==null?'':a.v).trim())||stillWrong(qq,a.v))return;
       var ts=Number(a.ts)||0;if(lw&&ts&&ts<=lw)return;if(ts>bestTs){bestTs=ts;bestV=a.v;}});
     if(bestV!==null){x.corrected=true;x.current=bestV;}});
   /* 「不是我的错题」忽略名单：共享设备/换过账号时，本机台账里会躺着别人的作答，
     而错题本是按题 id 汇总的，用户没有别的办法把它剥掉。这里给一条不动成绩记录
     的出口：只把这一条从错题本里隐去（作答、成绩、模考存档一个字节都不改），
     随时可在页面顶部恢复。名单跟其它 tdsat_* 一样随云端档案走。 */
   var ign=readIgnore();
   var list=Object.keys(map).map(function(k){return map[k];}).sort(function(a,b){return a.q.unit-b.q.unit||b.date-a.date;});
   lastOthers=others;
   /* 错题回顾只留「现在仍然错」的题：先选错、回来改对的题已经掌握，
     不再算错题（2026-12-27 Tim 明确要求：我没错的不要进错题回顾）。
     答错时间/记录仍留在台账里，订正历史不丢。 */
   list=list.filter(function(x){return !x.corrected;});
   return Object.keys(ign).length?list.filter(function(x){return !ign[x.q.id];}):list;
 }
 function num(s){if(typeof s==='boolean')return null;s=String(s==null?'':s).trim().replace(/[−–]/g,'-').replace(/,/g,'');
   /* 这里必须是行尾锚点，不是字面量 \$；旧写法把 3/4 当格式错误。 */
   var m=/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/.exec(s);if(m&&+m[2])return +m[1]/+m[2];
   return /^-?\d+(?:\.\d+)?$/.test(s)?+s:null;}
 function choiceText(q,L){var e=T[q.id]||{},v=(e.choices&&e.choices[L])||(q.choices&&q.choices[L]);return v?String(v):'';}
 function analysis(x){
   /* 导入错题是历史 JSON / 云端合并来的：given 可能是对象/数字（旧导入器逐字
      存了原始字段），不能直接 .trim()，否则整页错题本在分析阶段就崩。 */
   var q=x.q,g=String(x.given==null?'':x.given).trim(),
       correct=String(q.answer!=null?q.answer:(q.value!=null?q.value:'')).trim(),tp=topic(q);
   if(window.TD_ANALYSIS){
     var a=window.TD_ANALYSIS.analyze(q,g,(window.TD_TEXT||{})[q.id]);
     /* 英文模式下 TD_ANALYSIS 已把 cause/fix 换成英文，只剩连接词要跟着换。 */
     return{title:a.title,detail:a.cause+' '+a.fix.replace(/^[\s:：]*/, '')};
   }
   if(!g)return{title:'未作答 / 时间分配',detail:'本次没有留下答案。先识别题型与已知条件，再检查是否因耗时过长而跳过。'};
   if(q.type==='grid'){
     var a=num(g),b=num(q.value);
     if(a===null||b===null)return{title:'作答格式或数值转换',detail:'你的填写是「'+g+'」。填空题应输入数值或分数，例如 12、3/4；检查是否混入文字或多余符号。'};
     if(Math.abs(a+b)<=Math.max(.0001,Math.abs(b)*.0001)&&Math.abs(a-b)>Math.max(.001,Math.abs(b)*.001))return{title:'符号判断错误',detail:'数值绝对值接近，但正负号相反。逐行检查移项、去括号和斜率方向。'};
     if(a&&b&&Math.abs(a-1/b)<=Math.max(.001,Math.abs(1/b)*.001))return{title:'倒数或比例关系混淆',detail:'你的数值接近正确答案的倒数。检查比例式交叉相乘、斜率公式或单位换算方向。'};
     if(b&&Math.abs(Math.abs(a/b)-2)<.02||a&&Math.abs(Math.abs(b/a)-2)<.02)return{title:'倍数关系错误',detail:'你的答案与正确答案约相差 2 倍。检查缩放、面积与边长、百分比或单位换算。'};
     if(b&&Math.abs(a-b)/Math.abs(b)<.08)return{title:'计算精度不足',detail:'数值接近但不满足判分精度。检查中间步骤舍入，最后一次再按题目要求处理小数。'};
     return{title:'计算或公式应用错误',detail:'你的数值与正确答案不一致。围绕「'+tp+'」重列公式，代入后逐步核算。'};
   }
   var gt=choiceText(q,g),ct=choiceText(q,correct),gn=num(gt),cn=num(ct);
   if(gn!==null&&cn!==null){
     if(Math.abs(gn+cn)<1e-8&&gn!==cn)return{title:'符号或方向判断错误',detail:'你选择的数值与正确选项符号相反。检查直线方向、移项和正负号。'};
     if(gn&&cn&&Math.abs(gn-1/cn)<1e-6)return{title:'倒数关系混淆',detail:'你选择的数值是正确选项的倒数。检查斜率、比率或单位换算的分子与分母。'};
   }
   return{title:'选项判断错误 · '+tp,detail:'你选择了 '+g+'，正确答案是 '+correct+'。错因集中在该知识点的条件转换或公式应用；重练时请写出每个条件对应的数学关系。'};
 }
 var REVIEW={1:'回顾等式变形、斜率截距与函数代入。',2:'回顾部分与总体、百分比、比例及单位。',3:'回顾函数结构、方程等价变形与图像关系。',4:'回顾几何公式、三角比、角度弧度和单位。'};
 var REVIEW_EN={1:'Review equation manipulation, slope/intercept, and substitution.',2:'Review part-to-whole, percentages, ratios, and units.',3:'Review function structure, equivalent equations, and graphs.',4:'Review geometry formulas, trig ratios, radians, and units.'};
 function reviewTip(u){return isEn()?(REVIEW_EN[u]||REVIEW_EN[1]):(REVIEW[u]||REVIEW[1]);}
 /* 错题发生日期：共享设备/换过账号时，用户就是靠这个时间判断「这条是不是我做的」。 */
 function fmtDate(ts){try{var d=new Date(Number(ts));if(!isFinite(d.getTime()))return'';function pd(n){return(n<10?'0':'')+n;}return d.getFullYear()+'-'+pd(d.getMonth()+1)+'-'+pd(d.getDate());}catch(e){return'';}}
 function answerLabel(x,right,first){var q=x.q,v;
   /* 0 是合法 grid 答案：q.answer||'' 会把数字 0 吞成空串，正确答案变成「未作答」。 */
   if(right){var raw=q.answer==null?q.value:q.answer;v=raw==null?'':String(raw);}else v=(first&&x.first)?x.first:x.given;
   if(!v)return TT('未作答','Unanswered');if(q.type==='mcq'){var t=choiceText(q,v);return v+(t?' · '+t:'');}
   /* 双空题答案是答案页原文（「第一空 250，第二空 123.5」），英文界面会露出中文，
      交给 i18n 的答案标签替换统一处理。 */
   if(right&&window.TDI18n&&window.TDI18n.ans)return window.TDI18n.ans(v);return v;}
 /* 「你的答案」只把错的那一段标红，不再整块染红：
    - 选择题：只红你选错的那个字母，选项原文保持正常色；
    - 填选题：跟正确答案做字符级对比，只把不一致的片段包进 <mark class="bad-frag">。 */
 function yourFragHtml(x,first){
   var q=x.q,v=plainText(first&&x.first?x.first:x.given),t;
   if(!v)return esc(TT('未作答','Unanswered'));
   if(q.type==='mcq'){t=choiceText(q,v);return '<mark class="bad-frag">'+mathfmt(v)+'</mark>'+(t?' · '+mathfmt(t):'');}
   var b=plainText(answerLabel(x,true));
   if(!b||v===b)return mathfmt(v);
   var p=0,sfx=0,n=v.length,m=b.length;
   while(p<n&&p<m&&v.charAt(p)===b.charAt(p))p++;
   while(sfx<n-p&&sfx<m-p&&v.charAt(n-1-sfx)===b.charAt(m-1-sfx))sfx++;
   var mid=v.slice(p,n-sfx);
   if(!mid)return '<mark class="bad-frag">'+mathfmt(v)+'</mark>';
   return mathfmt(v.slice(0,p))+'<mark class="bad-frag">'+mathfmt(mid)+'</mark>'+mathfmt(v.slice(n-sfx));
 }
  /* 只读查看（2026-12 恢复）：错题卡「查看本题」跳进本题的只读视图——
     能看题干、选项、自己的答案，作答区全部禁用，改不了任何东西。 */
  function drillLink(q) {
    /* 讲义题（JY1-001…）不在练习 CATALOG 里：以前落到最后一行按 q.section
       拼 drill.html，点「查看本题」打开的是同小节另一道练习题。讲义题一律
       回讲义页按 id 定位，交过卷就是只读回看。 */
    var jq = (window.TD_JY && window.TD_JY.BY_ID) ? window.TD_JY.BY_ID[q.id] : null;
    if (jq) {
      var jb = 'JY' + (jq.unit || q.unit || '');
      var jarr = window.TD_JY.questionsOf(jb, jq.section) || [];
      var ji = 0;
      for (var t = 0; t < jarr.length; t++) if (jarr[t].id === jq.id) { ji = t; break; }
      return 'jiangyi.html?b=' + encodeURIComponent(jb) + '&s=' + encodeURIComponent(jq.section) + '&i=' + (ji + 1);
    }
    /* 抽查题（U1-12）的 section 写的是母单元 1.5，照它拼会打开另一道题；
       先按 id 找真正所属板块，再退回 section。fix=1 只放开这一题。 */
    var secs = (A.SECS || []).concat(['L1']);
    for (var i = 0; i < secs.length; i++) {
      var arr = A.CATALOG[secs[i]] || [];
      for (var j = 0; j < arr.length; j++) if (arr[j].id === q.id) return A.secUrl(secs[i], j + 1) + '&fix=1';
    }
    var sec = q.section || ('L' + q.unit);
    return A.secUrl(sec, q.no || 1) + '&fix=1';
  }
 var all=collect();
 document.getElementById('backPractice').href='drill.html';
 /* Unmatched imported items have no bank identity, so they can only live here
    (they are deliberately excluded from the quiz drawing pool). */
function bankFor(id){
  if(!id)return null;
  for(var s=0;s<A.SECS.length;s++){
    var hit=(A.CATALOG[A.SECS[s]]||[]).find(function(x){return x.id===id;});
    if(hit)return hit;
  }
  return null;
}
function importedGroupHtml(){
  if(activeUnit)return '';
  /* 导入仓库也是云端合并/旧版 JSON 的产物：items 里混进数字/字符串/数组时，
     只判 `it &&` 会把它们画成一张「题干暂缺」的幽灵导入卡，标题数量也会虚高。
     只认普通对象。 */
  var list=asArr(readImport().items).filter(function(it){return it&&typeof it==='object'&&!Array.isArray(it)&&ownMine(it)&&(!it.matchId||isTrueFlag(it.readOnly));});
  if(!list.length)return '';
  var nRO=list.filter(function(it){return isTrueFlag(it.readOnly) && bankFor(plainText(it.matchId));}).length;
  return'<section class="wrong-unit" id="importedNewGroup"><h2>'+TT('导入错题 · 独立记录','Imported · kept separate')+'<span>'+TT(list.length+' 道 · 其中 '+nRO+' 道已匹配题库（只读）', list.length+' · '+nRO+' matched to the bank, read-only')+'</span></h2>'+list.map(function(it,i){
    var impMatch=plainText(it.matchId),itemKey=plainText(it.key),bankQ=bankFor(impMatch),ro=isTrueFlag(it.readOnly)&&!!bankQ;
    var impStem=plainText(it.stem),impTopic=plainText(it.topic),impAnswer=plainText(it.answer),
        impValue=plainText(it.value),impType=plainText(it.type),impSource=plainText(it.source);
    var q=bankQ
      ?{id:bankQ.id,stem:plainText((T[bankQ.id]||{}).stem||bankQ.stem||it.stem),choices:plainChoices((T[bankQ.id]||{}).choices||bankQ.choices),
        type:bankQ.type,answer:bankQ.answer,value:bankQ.value,topic:plainText(bankQ.topic||it.topic),section:bankQ.section,unit:bankQ.unit,no:bankQ.no}
      :{id:'IMP-'+(itemKey||i),stem:impStem||TT('题干文字暂缺。','Question text unavailable.'),choices:plainChoices(it.choices),type:impType,answer:impAnswer,
        value:impValue,topic:impTopic,section:'导入',unit:0,no:'—'};
    var x={q:q,given:plainText(it.given),attempts:1,sources:['导入错题'],date:it.importedAt||0,corrected:false},a=analysis(x);
    return'<article class="wrong-card"><div class="wrong-card-head"><b>'+TT('导入 · ','Imported · ')+(impSource?esc(impSource):TT('第 '+(i+1)+' 道','#'+(i+1)))+'</b><span>'+TT(ro?'已匹配题库 · 只读记录 · 未改动你的作答':'导入错题 · 仅错题本可见', ro?'Matched to the bank · read-only · answer untouched':'Imported · visible here only')+'</span></div>'+
      figHtml(q)+
      '<p class="wrong-stem"'+stemLangAttr(plainText(q.stem))+'>'+mathfmt(plainText(q.stem).trim()||TT('题干文字暂缺。','Question text unavailable.'))+'</p>'+
      '<div class="answer-compare"><div><span>'+TT('你的答案','Your answer')+'</span><b class="your-answer">'+yourFragHtml(x)+'</b></div><div><span>'+TT('正确答案','Correct answer')+'</span><b>'+mathfmt(answerLabel(x,true))+'</b></div></div>'+
      '<div class="cause-box"><b>'+esc(analysisTitle(a.title))+'</b><p>'+esc(a.detail)+'</p></div>'+
      '<div class="wrong-card-foot"><span>'+TT('薄弱点：','Weak spot: ')+esc(topicEn(q))+'</span><span class="small muted">'+TT(ro?('该题已有作答记录（'+esc(impMatch)+'），按只增不改原则未写入'):'未在题库中找到对应题目，无法进入抽查抽题', ro?('This question already has an attempt ('+esc(impMatch)+'); nothing was overwritten.'):'Not found in the bank, so it cannot be used in quizzes.')+'</span></div></article>';
  }).join('')+'</section>';
}
 /* 旧版草稿只存了笔迹坐标、没有快照。错题回顾不能只服务“更新之后”的题：
    按旧键 drill_<section>#<no> / exam_单元<unit>#<no> 找回笔迹，现画一张白底图。
    匹配不上就不画，宁可没有，也不把别的题的草稿挂到这道题上。 */
 function legacyDraft(q){
   if(!q||!q.no)return '';
   var keys=[],i,k;
   try{for(i=0;i<localStorage.length;i++){k=localStorage.key(i)||'';if(k.indexOf('tdsat_scratch_')!==0)continue;
     var num='#'+q.no;
     if(k.indexOf(num,k.length-num.length)<0)continue;
     var drill='tdsat_scratch_drill_',exam='tdsat_scratch_exam_',jy='tdsat_scratch_jiangyi_';
     if(k.indexOf(drill)===0&&((q.section&&k.indexOf(String(q.section))>=0)||(q.unit&&k.indexOf('L'+q.unit)>=0)))keys.push(k);
     else if(k.indexOf(exam)===0&&q.unit&&k.indexOf('单元 '+q.unit)>=0)keys.push(k);
     else if(q.origin==='jiangyi'&&k.indexOf(jy)===0&&((q.section&&k.indexOf(String(q.section))>=0)||(q.unit&&k.indexOf('L'+q.unit)>=0)))keys.push(k);
   }}catch(e){return '';}
   if(!keys.length)return '';
   var arr=[];try{arr=JSON.parse(localStorage.getItem(keys[0])||'[]');}catch(e){return '';}
   if(!Array.isArray(arr)||!arr.length)return '';
   try{
     var cv=document.createElement('canvas');cv.width=480;cv.height=760;var cx=cv.getContext('2d');
     cx.fillStyle='#fff';cx.fillRect(0,0,cv.width,cv.height);
     arr.forEach(function(st){
       if(!st||st.tool==='eraser'||!st.pts||!st.pts.length)return;
       var w=st.tool==='marker'?16:(st.sizeIdx===0?2:st.sizeIdx===2?6:4);
       cx.strokeStyle=st.color||'#1f2328';cx.globalAlpha=st.tool==='marker'?0.28:1;
       cx.lineWidth=w;cx.lineJoin='round';cx.lineCap='round';cx.beginPath();
       st.pts.forEach(function(pt,j){var x=pt[0]*cv.width,y=pt[1]*cv.height;j?cx.lineTo(x,y):cx.moveTo(x,y);});
       cx.stroke();cx.globalAlpha=1;
     });
     return cv.toDataURL('image/jpeg',0.72);
   }catch(e){return '';}
 }
 function draftAddRow(q,note){
   return '<div class="draft-add-row" data-qid="'+esc(q.id)+'"><span>'+esc(note||TT('这道题当时没存草稿','No saved scratch for this question'))+'</span>'+
     '<button type="button" class="link-btn" data-draft-add="1">'+TT('补传草稿照片','Add a photo of your work')+'</button></div>';
 }
 function localDraftIndex(){
   try{var a=JSON.parse(localStorage.getItem(dkey('tdsat_draft_index_v1'))||'[]');return Array.isArray(a)?a:[];}catch(e){return [];}
 }
 /* 错题页不加载草稿板，ScratchPad 可能不存在：本机草稿元数据直接从本机索引读。 */
 function localDraftMeta(qid){
   var a=localDraftIndex();
   for(var i=0;i<a.length;i++){if(a[i]&&a[i].id===qid)return a[i];}
   return null;
 }
 /* 草稿存进本机草稿库（BigStore 门面 → IndexedDB，配额按磁盘算），
    cloud-account.js 的云端草稿包会把它随「本站账号」进度自动同步到云端，
    不再要求登录 WorkBuddy。 */
 function draftCloudOn(){
   try{return !!(window.TD_ACCOUNT&&TD_ACCOUNT.signedIn&&TD_ACCOUNT.signedIn());}catch(e){return false;}
 }
 function saveLocalDraft(qid,data,meta){
   var idx=localDraftIndex().filter(function(x){return x&&x.id!==qid;});
   var m={id:qid,ts:(meta&&meta.ts)||Date.now(),n:(meta&&meta.n)||0,pts:(meta&&meta.pts)||0,bbox:(meta&&meta.bbox)||[0,0,100,100],source:(meta&&meta.source)||'snapshot'};
   idx.push(m);
   while(idx.length>40){var old=idx.shift();try{localStorage.removeItem(dkey('tdsat_draft_v1_'+(old&&old.id)));}catch(e){}}
   try{localStorage.setItem(dkey('tdsat_draft_v1_'+qid),data);localStorage.setItem(dkey('tdsat_draft_index_v1'),JSON.stringify(idx));}catch(e){return false;}
   try{if(window.TDDraftPack&&TDDraftPack.touch)TDDraftPack.touch();}catch(e2){}
   return true;
 }
 function removeLocalDraft(qid){
   try{localStorage.removeItem(dkey('tdsat_draft_v1_'+qid));}catch(e){}
   try{localStorage.removeItem(dkey('tdsat_draft_vec_v1_'+qid));}catch(e){}
   try{localStorage.setItem(dkey('tdsat_draft_index_v1'),JSON.stringify(localDraftIndex().filter(function(x){return !(x&&x.id===qid);})));}catch(e){}
   try{var vix=JSON.parse(localStorage.getItem(dkey('tdsat_draft_vec_index_v1'))||'[]');if(Array.isArray(vix))localStorage.setItem(dkey('tdsat_draft_vec_index_v1'),JSON.stringify(vix.filter(function(x){return !(x&&x.id===qid);})));}catch(e){}
   try{if(window.TDDraftPack&&TDDraftPack.touch)TDDraftPack.touch();}catch(e3){}
 }
 function draftCard(q,d,meta){
   var cloud=draftCloudOn();
   var label=(meta&&meta.source==='upload')?TT('你补传的照片','photo you added'):
     (meta?TT(meta.n+' 笔',meta.n+' strokes'):'');
   var stat=cloud?(TT('已同步云端','Synced to cloud')+(label?' · '+label:'')):
     (TT('已存本机','Saved on this device')+(label?' · '+label:'')); 
   var saveBtn=d?'<button type="button" class="link-btn" data-draft-save="1">'+TT('保存照片','Save photo')+'</button>':'';
   var photoTools=(meta&&meta.source==='upload')?'<button type="button" class="link-btn" data-draft-add="1">'+TT('换一张','Replace')+'</button>'+
     '<button type="button" class="link-btn" data-draft-del="1">'+TT('删除照片','Remove photo')+'</button>':'';
   var cloudBtn=cloud?'':'<button type="button" class="link-btn" data-draft-cloud-login="1">'+TT('登录本站账号同步到云端','Sign in to sync to the cloud')+'</button>';
   return '<div class="draft-review" data-qid="'+esc(q.id)+'" data-draft-ts="'+esc((meta&&meta.ts)||0)+'">'+
     '<div class="draft-review-head"><b>'+TT('你当时的草稿','Your scratch work at the time')+'</b><span>'+esc(stat)+'</span></div>'+
     '<button type="button" class="draft-shot" data-draft-open="1" aria-expanded="false" aria-label="'+TT('放大查看草稿','View scratch work larger')+'">'+draftShotInner(q,d)+'</button>'+
     '<div class="draft-tools"><button type="button" class="btn sm" data-draft-open="1" aria-expanded="false">'+TT('放大查看','View larger')+'</button>'+
     saveBtn+cloudBtn+photoTools+'</div></div>';
 }
 function draftShotInner(q,d){
   var vec=(window.ScratchPad&&ScratchPad.vectorFor)?ScratchPad.vectorFor(q.id):null;
   if(vec&&vec.strokes&&vec.strokes.length&&vec.strokes.reduce(function(n,x){return n+((x.p&&x.p.length)||0);},0)>1){
     return '<canvas class="draft-vec" data-draft-vec="'+esc(q.id)+'"></canvas>'+
       (d?'<img class="draft-vec-fallback" src="'+d+'" alt="'+TT('当时的草稿','Scratch work snapshot')+'" loading="lazy" decoding="async" hidden>':'');
   }
   return '<img src="'+d+'" alt="'+TT('当时的草稿','Scratch work snapshot')+'" loading="lazy" decoding="async">';
 }
 /* 矢量草稿按容器宽度重画；放大/缩小窗口后跟着重画，不会把一张小图硬拉大。
    稳定性：单个 canvas 画失败只把这一张退回 JPEG 兜底图，绝不连累整页渲染。 */
 function vecFallback(cv){
   var img=cv.parentNode&&cv.parentNode.querySelector('.draft-vec-fallback');
   if(!img){
     /* 矢量画不出来（数据坏了 / 浏览器不支持）时临时补一张本机 JPEG，别留白框 */
     try{
       var d=(window.ScratchPad&&ScratchPad.draftFor)?ScratchPad.draftFor(cv.dataset.draftVec):'';
       if(d){img=document.createElement('img');img.className='draft-vec-fallback';img.src=d;cv.parentNode.appendChild(img);}
     }catch(e){}
   }
   if(!img)return;
   try{cv.hidden=true;}catch(e){}
   try{img.hidden=false;}catch(e){}
 }
 function paintVecCards(root){
   var list=(root||document).querySelectorAll('canvas[data-draft-vec]');
   if(!list.length)return;
   Array.prototype.forEach.call(list,function(cv){
     if(cv.hidden)return;
     if(cv.parentNode&&cv.parentNode.clientWidth===0)return; /* 还没布局好，等下一轮 */
     try{
       var v=(window.ScratchPad&&ScratchPad.vectorFor)?ScratchPad.vectorFor(cv.dataset.draftVec):null;
       var ok=v&&window.ScratchPad&&ScratchPad.paintDraft?ScratchPad.paintDraft(cv,v):false;
       if(!ok)vecFallback(cv);
     }catch(e){vecFallback(cv);}
   });
 }
 var vecPaintTick=0;
 function schedulePaint(){
   if(vecPaintTick)return;
   vecPaintTick=(window.requestAnimationFrame||function(f){return setTimeout(f,16);})(function(){
     vecPaintTick=0;paintVecCards(document);
   });
 }
 window.addEventListener('resize',schedulePaint);
 if(window.ResizeObserver){
   try{
     var vecRO=new ResizeObserver(function(){schedulePaint();});
     vecRO.observe(document.body);
   }catch(e){}
 }
 var draftSlots=Object.create(null);
 function findDraftSlot(qid){
   var n=draftSlots[qid];
   return (n&&n.isConnected)?n:null;
 }
 var draftHydrateSeq={};
 function hydrateDraft(q,force,tries){
   if(!q||!q.id)return;
   /* 草稿图片/笔迹启动时不再驻留内存（big-store 2026-12-23），读错题本时按需回填一次。 */
   var hp=(window.TD_BIG&&typeof window.TD_BIG.hydrateRegen==='function')?window.TD_BIG.hydrateRegen():null;
   if(hp&&typeof hp.then==='function'){hp.then(function(){hydrateDraftGo(q,force,tries);},function(){hydrateDraftGo(q,force,tries);});return;}
   hydrateDraftGo(q,force,tries);
 }
 function hydrateDraftGo(q,force,tries){
   if(!q||!q.id)return;
   var slot=findDraftSlot(q.id);
   if(!slot){
     if((tries||0)<8)setTimeout(function(){hydrateDraft(q,force,(tries||0)+1);},150);
     return;
   }
   slot.dataset.draftCloud='1';
   var seq=draftHydrateSeq[q.id]=(draftHydrateSeq[q.id]||0)+1;
   var expanded=slot.classList&&slot.classList.contains('expanded');
   function show(html){
     if(seq!==draftHydrateSeq[q.id])return;
     var cur=findDraftSlot(q.id);
     if(!cur)return;
     var tmp=document.createElement('div');tmp.innerHTML=html;
     var card=tmp.firstElementChild;
     if(!card)return;
     if(cur.parentNode)cur.parentNode.replaceChild(card,cur);
     draftSlots[q.id]=card;
     if(expanded){
       card.classList.add('expanded');
       card.querySelectorAll('[data-draft-open]').forEach(function(b){b.setAttribute('aria-expanded','true');});
     }
     paintVecCards(card);
   }
   /* 1) 本机矢量笔迹（比 JPEG 清晰） */
   var vv=(window.ScratchPad&&ScratchPad.vectorFor)?ScratchPad.vectorFor(q.id):null;
   if(vv&&vv.strokes&&vv.strokes.length){
     var vm=localDraftMeta(q.id)||((window.ScratchPad&&ScratchPad.draftMeta)?ScratchPad.draftMeta(q.id):null);
     var d0=(window.ScratchPad&&ScratchPad.draftFor)?ScratchPad.draftFor(q.id):'';
     show(draftCard(q,d0||'',vm||{id:q.id,ts:vv.ts,n:vv.strokes.length,source:'vector'}));
     return;
   }
   /* 2) 本机草稿图（做题页快照 / 错题页补传的照片） */
   var local='';try{local=localStorage.getItem(dkey('tdsat_draft_v1_'+q.id))||'';}catch(e){}
   var lm=localDraftMeta(q.id)||((window.ScratchPad&&ScratchPad.draftMeta)?ScratchPad.draftMeta(q.id):null);
   if(local){show(draftCard(q,local,lm||{id:q.id,ts:Date.now(),n:0,source:'snapshot'}));return;}
   var old=legacyDraft(q);
   if(old){show(draftCard(q,old,lm||{id:q.id,ts:Date.now(),n:0,source:'snapshot'}));return;}
   /* 3) 本机没有：只有旧版 WorkBuddy 待传队列/云端还留着这道题时才静默取一次，
        取回后收编成本机草稿；没登录 WorkBuddy 就当没有，直接给「补传草稿照片」。 */
   var DC=window.TD_DRAFT_CLOUD;
   var legacyRemote=!!(DC&&DC.get&&((DC.pending&&DC.pending(q.id))||(DC.cloudCopy&&DC.cloudCopy(q.id))));
   if(legacyRemote){
     DC.get(q.id).then(function(r){
       if(seq!==draftHydrateSeq[q.id])return;
       if(r&&r.data){
         var m0=r.meta||lm||{id:q.id,ts:Date.now(),n:0,source:'snapshot'};
         if(DC.takeOutbox)DC.takeOutbox(q.id);
         saveLocalDraft(q.id,r.data,m0);
         show(draftCard(q,r.data,m0));
         return;
       }
       show(draftAddRow(q));
     },function(){if(seq===draftHydrateSeq[q.id])show(draftAddRow(q));});
     return;
   }
   show(draftAddRow(q));
 }
 function draftBlock(q,x){
   /* 草稿大键按需回填是异步的：先占位，读完本机草稿再替换成卡片；不再出现「从云端读取」。 */
   setTimeout(function(){hydrateDraft(q);},0);
   return '<div class="draft-slot draft-add-row is-loading" data-qid="'+esc(q.id)+'"><span>'+TT('正在读取草稿…','Loading scratch work…')+'</span></div>';
 }
 /* 手工记一道错题：不拍照、不上传、不调任何模型。
    纸上做的题也能补进错题本：选板块、选题号、选当时挑的答案；判分与错题账本
    都走做题页同一套写入路径（A.setAnswer），所以命中率、重练、云端同步完全一致。 */
 var manualBound=false,manualLastFocus=null;
 function closeManualPanel(){
   var m=document.getElementById('mwMask');
   if(m&&m.parentNode)m.parentNode.removeChild(m);
   if(manualLastFocus&&manualLastFocus.focus){try{manualLastFocus.focus();}catch(e){}}
   manualLastFocus=null;
 }
 function manualPanel(){
   if(document.getElementById('mwMask'))return;
   try{manualLastFocus=document.activeElement&&document.activeElement!==document.body?document.activeElement:document.querySelector('[data-manual-wrong]');}catch(e){manualLastFocus=null;}
   var mask=document.createElement('div');
   mask.id='mwMask';
   mask.style.cssText='position:fixed;inset:0;z-index:var(--z-modal,70);background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:14px';
   mask.innerHTML='<div role="dialog" aria-modal="true" aria-labelledby="mwTitle" aria-busy="true" tabindex="-1" style="background:var(--paper,#fff);color:var(--ink,#0f2744);border:1px solid var(--line,#dfe7f2);border-radius:14px;width:100%;max-width:460px;padding:16px 18px;box-shadow:0 18px 48px rgba(15,23,42,.28)">'
     +'<h2 id="mwTitle" style="margin:0 0 4px;font-size:16px">'+TT('手工记一道错题','Log a mistake by hand')+'</h2>'
     +'<p style="margin:0 0 12px;font-size:12px;color:var(--sub,#64748b)">'+TT('不用拍照、不用上传：告诉我是哪道题、你当时选了什么，就记进错题本。','No photo, no upload: just tell me which question and what you picked.')+'</p>'
     +'<label for="mwSec" style="display:block;font-size:12px;margin:0 0 3px">'+TT('板块','Section')+'</label>'
     +'<select id="mwSec" style="width:100%;padding:8px;border:1px solid var(--line,#dfe7f2);border-radius:9px;font-family:inherit;background:var(--paper,#fff);color:inherit"></select>'
     +'<label for="mwQ" style="display:block;font-size:12px;margin:10px 0 3px">'+TT('题号','Question')+'</label>'
     +'<select id="mwQ" style="width:100%;padding:8px;border:1px solid var(--line,#dfe7f2);border-radius:9px;font-family:inherit;background:var(--paper,#fff);color:inherit"></select>'
     +'<div id="mwAns" style="margin-top:10px;font-size:12px"></div>'
     +'<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">'
     +'<button type="button" class="link-btn" data-mw-close="1">'+TT('取消','Cancel')+'</button>'
     +'<button type="button" class="btn primary" data-mw-save="1">'+TT('记进错题本','Log it')+'</button>'
     +'</div></div>';
   document.body.appendChild(mask);
   /* 手工错题也是浮层：接进单层总线，打开时关掉设置/意见箱/图片导入，
      别的浮层打开时它自己退出，不能两张遮罩叠在一起。
      错题页不加载 app-ui，TD_UI 不存在时退回 td:one-layer 事件。 */
   if(window.TD_UI){
     if(!manualBound){TD_UI.onOther('manual', closeManualPanel);manualBound=true;}
     TD_UI.announce('manual');
   }else{
     if(!manualBound){
       window.addEventListener('td:one-layer',function(e){if(e.detail!=='manual')closeManualPanel();});
       manualBound=true;
     }
     window.dispatchEvent(new CustomEvent('td:one-layer',{detail:'manual'}));
   }
   var secSel=mask.querySelector('#mwSec'),qSel=mask.querySelector('#mwQ'),ansBox=mask.querySelector('#mwAns');
  var dialog=mask.querySelector('[role="dialog"]'),cancelBtn=mask.querySelector('[data-mw-close]');
  var saveBtn=mask.querySelector('[data-mw-save]');
  function secsNow(){return (A.SECS||[]).filter(function(s0){return A.CATALOG[s0]&&A.CATALOG[s0].length;});}
  function fillQ(){
    var list=A.CATALOG[secSel.value]||[];
    qSel.innerHTML=list.map(function(q){return '<option value="'+esc(q.id)+'">'+esc(TT('第 '+(q.no||'—')+' 题','Q'+(q.no||'—')))+'</option>';}).join('');
    fillAns();
  }
  function fillAns(){
    var q=(A.CATALOG[secSel.value]||[]).filter(function(x){return x.id===qSel.value;})[0];
    if(!q){ansBox.innerHTML='';return;}
    var t=T[q.id]||{},ch=t.choices||{},keys=Object.keys(ch).sort();
    if(keys.length){
      ansBox.setAttribute('role','group');ansBox.setAttribute('aria-label',TT('你当时选的是','You picked'));
      ansBox.innerHTML='<div style="margin-bottom:4px">'+TT('你当时选的是','You picked')+'</div>'
        +keys.map(function(k){var cv=plainText(ch[k]);return '<label style="display:inline-flex;align-items:center;gap:5px;margin:0 14px 7px 0;font-size:13px;max-width:100%"><input type="radio" name="mwChoice" value="'+esc(k)+'"><b style="font-weight:600">'+esc(k)+'</b>'+(cv?'<span style="color:var(--sub,#64748b)">'+mathfmt(cv)+'</span>':'')+'</label>';}).join('');
    }else{
      ansBox.removeAttribute('role');ansBox.removeAttribute('aria-label');
      ansBox.innerHTML='<div style="margin-bottom:4px">'+TT('你的答案','Your answer')+'（'+esc(TT('填当初写错的那个值','the wrong value you wrote'))+'）</div>'
        +'<input id="mwVal" type="text" inputmode="text" autocomplete="off" aria-label="'+esc(TT('当初写错的答案','The answer you wrote'))+'" style="width:150px;padding:7px 9px;border:1px solid var(--line,#dfe7f2);border-radius:8px;font-family:inherit;background:var(--paper,#fff);color:inherit">';
    }
  }
  /* 本来没有错题时，错题页连目录壳都不下（省 72KB），这里 A.SECS 是空的。
     用户真去点「手工记一道错题」时才按需拉全册，拉完原地重建目录再填选项。 */
  function paint(){
    var secs=secsNow();
    if(!secs.length)return false;
    secSel.innerHTML=secs.map(function(s0){return '<option value="'+esc(s0)+'">'+esc(A.sectionLabel(s0))+'</option>';}).join('');
    fillQ();
    return true;
  }
  function mwBusy(busy){
    secSel.disabled=!!busy;qSel.disabled=!!busy;if(saveBtn)saveBtn.disabled=!!busy;
    if(dialog)dialog.setAttribute('aria-busy',busy?'true':'false');
  }
  function mwFail(){
    mwBusy(false);if(saveBtn)saveBtn.disabled=true;
    ansBox.innerHTML='<p style="margin:0;color:var(--bad,#c0392b)">'+TT('题库没下载下来（可能断网）。','The bank did not download (maybe offline).')
      +' <button type="button" class="link-btn" data-mw-retry="1">'+TT('重试','Retry')+'</button></p>';
    var retry=ansBox.querySelector('[data-mw-retry]');
    var a=document.activeElement;
    if(retry&&(!mask.contains(a)||a===dialog||a===cancelBtn)){try{retry.focus();}catch(e){}}
  }
  /* 错题页按 hint 只拉「错题所在单元」，其余单元只有 c 分片的目录壳：
     A.SECS 照样列得出 2.1、3.1，但 A.CATALOG 里没有完整题干/选项。
     这里按「有没有 answer/type」判断是不是题目目，不能只看 SECS 非空。 */
  function catalogHasRealQuestions(){
    var secs=A.SECS||[],i,j,list,q;
    if(!secs.length)return false;
    for(i=0;i<secs.length;i++){
      list=A.CATALOG[secs[i]]||[];
      for(j=0;j<list.length;j++){
        q=list[j];
        if(!q||(q.answer==null&&!q.type))return false;
      }
    }
    return true;
  }
  /* 12 秒无进展就明确说没拉下来，别让两个下拉框一直显示「正在载入」。 */
  function mwBoot(){
    /* 旧逻辑只要 paint() 成功就不再拉全册，手工补录会让人选到空壳题；
       全册已经在手（或四个单元都有完整题目）时才允许直接画目录。 */
    var hasFull = window.__TD_CATALOG_FULL === true || catalogHasRealQuestions();
    if(hasFull && paint())return;
    mwBusy(true);
    secSel.innerHTML='<option value="">'+TT('正在载入题库…','Loading the question bank…')+'</option>';
    qSel.innerHTML='<option value="">—</option>';
    ansBox.innerHTML='';
    var p=window.TD_LOAD_FULL_BANK?window.TD_LOAD_FULL_BANK():Promise.reject(new Error('no bank loader'));
    var done=false;
    var timer=setTimeout(function(){if(done)return;done=true;if(document.getElementById('mwMask'))mwFail();},12000);
    Promise.resolve(p).then(function(){
      if(done)return;done=true;clearTimeout(timer);
      if(!document.getElementById('mwMask'))return;
      if(A.refreshCatalog)A.refreshCatalog();
      try{window.__TD_CATALOG_FULL=true;}catch(eFull){}
      /* 全册已在手：告诉 app-core 四个单元都齐了，别因为「错题单元不在已载列表」
         再 reload 一次——那一下会把刚填的面板连同这一笔记录一起打断。 */
      try{
        var need=window.__TD_BANK_NEED||(window.__TD_BANK_NEED=[]);
        for(var n=1;n<=4;n++)if(need.indexOf(n)<0)need.push(n);
        /* 启动时「没 hint」留下的重载标记也一并清掉：全册已拉齐，再 reload 只会
           把这一笔刚记的错题丢掉。 */
        window.__TD_BANK_HINT_RELOAD=false;
      }catch(eNeed){}
      mwBusy(false);
      if(!paint()){mwFail();return;}
      var a=document.activeElement;
      if(!mask.contains(a)||a===dialog||a===cancelBtn){try{secSel.focus();}catch(e){}}
    },function(){
      if(done)return;done=true;clearTimeout(timer);
      if(document.getElementById('mwMask'))mwFail();
    });
  }
  secSel.addEventListener('change',fillQ);
  qSel.addEventListener('change',fillAns);
  mwBoot();
  /* 键盘用户：Esc 关闭，Tab 在弹层内闭环；打开后焦点落在第一个选择框，别留在背后的页面。 */
   mask.addEventListener('keydown',function(e){
     if(e.key==='Escape'){e.preventDefault();closeManualPanel();return;}
     if(e.key!=='Tab')return;
     var f=Array.prototype.filter.call(mask.querySelectorAll('button,select,input,textarea,a[href],[tabindex]:not([tabindex="-1"])'),function(n){return !n.disabled&&n.getClientRects().length>0;});
     if(!f.length)return;
     var first=f[0],last=f[f.length-1],a=document.activeElement,inside=!!(a&&mask.contains(a));
     if(e.shiftKey&&(!inside||a===first)){e.preventDefault();last.focus();}
     else if(!e.shiftKey&&(!inside||a===last)){e.preventDefault();first.focus();}
   });
   /* 打开后先把焦点送进弹层：题库还在下载时先落在「取消」，加载完再落到板块选择。
      原来直接 focus 一个 disabled select 会静默失败，焦点留在背后的触发按钮上。 */
   var retry0=ansBox.querySelector('[data-mw-retry]');
   try{
     if(retry0)retry0.focus();
     else if(secSel.disabled)(cancelBtn||dialog).focus();
     else secSel.focus();
   }catch(e){}
   mask.addEventListener('click',function(e){
     if(e.target===mask||e.target.closest('[data-mw-close]')){closeManualPanel();return;}
     if(e.target.closest('[data-mw-retry]')){e.preventDefault();mwBoot();return;}
     if(!e.target.closest('[data-mw-save]'))return;
     if(!secSel.value||!qSel.value){notice(TT('题库还没就绪，请稍等。','The question bank is still loading.'));return;}
     var v='';
     var r=mask.querySelector('input[name="mwChoice"]:checked');
     if(r)v=r.value;
     if(!v){var vi=mask.querySelector('#mwVal');if(vi)v=String(vi.value||'').trim();}
     if(!v){notice(TT('先选一个你当时的答案。','Pick the answer you chose first.'));return;}
     var res=A.setAnswer(secSel.value,qSel.value,v);
     closeManualPanel();
     var y=window.scrollY;all=collect();render();try{window.scrollTo(0,y);}catch(e){}
     if(res&&res.correct)notice(TT('这题你选对了，不会记成错题（作答已保存）。','That one is correct, so it is not logged as a mistake (the answer is still saved).'));
   });
 }
 function render(){
   document.body.classList.add('wrong-ready');
   /* 页头副标题：共几道错题、几道还待订正，蓝底标题下先给个总览。 */
   var heroSub=document.getElementById('wrongHeroSub');
   if(heroSub){
     var pendingN=all.filter(function(x){return !x.corrected;}).length;
     heroSub.textContent=all.length?TT('共 '+all.length+' 道错题 · '+pendingN+' 道待订正',''+all.length+' mistakes · '+pendingN+' to fix'):'';
   }
   /* 全库 0 条错题：整页只留一句空状态，别拿四张 0 卡 + 筛选条 + 薄弱点凑版面 */
   var totallyEmpty=!all.length;
   ['overview','unitFilter','weakPanel','resultCount'].forEach(function(id){var e=document.getElementById(id);if(!e)return;
     /* hidden 属性会被 .wrong-overview{display:grid} 这类类规则压回可见，这里直接改 display */
     if(id==='unitFilter'){if(e.parentElement)e.parentElement.style.display=totallyEmpty?'none':'';}
     else if(e.style)e.style.display=totallyEmpty?'none':'';
   });
   /* 全库 0 条错题时，主 CTA 是空态卡里的「开始题目练习」；
     「图片识别导入」这时只是备选，降成线框按钮，工具栏也放平，同屏别两颗实心蓝抢注意力。 */
   var impBar=document.getElementById('importBar');
   if(impBar&&impBar.classList){impBar.classList[totallyEmpty?'add':'remove']('is-quiet');impBar.classList[totallyEmpty?'add':'remove']('is-hidden-empty');}
   var impBtn=document.getElementById('btnImgImport');
   if(impBtn&&impBtn.classList){if(totallyEmpty)impBtn.classList.remove('primary');else impBtn.classList.add('primary');}
   var rows=activeUnit?all.filter(function(x){return x.q.unit===activeUnit;}):all;
   var byTopic={};rows.forEach(function(x){if(x.corrected)return;var k=topic(x.q);byTopic[k]=(byTopic[k]||0)+1;});
   var weak=Object.keys(byTopic).map(function(k){return{k:k,n:byTopic[k]};}).sort(function(a,b){return b.n-a.n;});
   document.getElementById('overview').innerHTML=A.UNITS.map(function(u){
     /* 待订正和已订正是两个数：只报「0」而下面还列着一张卡，用户会以为数据打架。 */
     var mineU=all.filter(function(x){return x.q.unit===u.id;});
     var n=mineU.filter(function(x){return !x.corrected;}).length;
     var c=mineU.filter(function(x){return x.corrected;}).length;
     var on=activeUnit===u.id;
     return'<button class="unit-stat'+(on?' on':'')+'" data-unit="'+u.id+'" aria-pressed="'+(on?'true':'false')+'"><span>'+TT('单元 ','Unit ')+u.id+'</span><b>'+n+'</b>'+(c?'<em>+'+c+TT(' 已订正',' fixed')+'</em>':'')+'<small>'+unitName(u)+'</small></button>';}).join('');
   document.getElementById('unitFilter').innerHTML='<button class="filter-btn'+(!activeUnit?' on':'')+'" data-unit="0" aria-pressed="'+(!activeUnit?'true':'false')+'">'+TT('全部错题','All mistakes')+'</button>'+A.UNITS.map(function(u){var on=activeUnit===u.id;return'<button class="filter-btn'+(on?' on':'')+'" data-unit="'+u.id+'" aria-pressed="'+(on?'true':'false')+'">'+TT('单元 ','Unit ')+u.id+'</button>';}).join('');
   document.getElementById('resultCount').textContent=TT('显示 '+rows.length+' 道 · 含历史错题与已订正记录','Showing '+rows.length+' · past and corrected records included');
   /* 隐去提示：悄悄藏数据比不藏更糟，随时给回退入口。 */
   (function(){
     var noteEl=document.getElementById('ignoredNote');if(!noteEl)return;
     var n=Object.keys(readIgnore()).length;
     var parts=[];
     if(lastOthers)parts.push('<span class="wrong-ignore-others">'+TT('另有 '+lastOthers+' 条来自其他登录账号 · 不显示',''+lastOthers+' from another account · hidden')+'</span>');
     if(n)parts.push('<button type="button" class="wrong-ignore-restore" data-ignore-restore="1">'+TT('已隐去 '+n+' 条 · 全部恢复', n+' hidden · restore all')+'</button>');
     /* 恢复入口必须挂在工具栏外：全部隐去时工具栏和空状态会隐藏，
        挂在 resultCount 里会让用户再也点不到「全部恢复」。 */
     if(parts.length){noteEl.innerHTML=parts.join('<span class="wrong-ignore-sep" aria-hidden="true">·</span>');noteEl.hidden=false;}else{noteEl.hidden=true;noteEl.innerHTML='';}
   })();
   document.getElementById('weakPanel').innerHTML=weak.length?'<div><h2>'+TT('优先补强','Focus here')+'</h2><p>'+weak.slice(0,3).map(function(w){return'<span class="weak-topic">'+esc(topicEn({topic:w.k}))+' · <em>'+w.n+TT(' 道错题',' missed')+'</em></span>';}).join('')+'</p><small>'+esc(reviewTip(activeUnit||weak.length&&rows.find(function(x){return topic(x.q)===weak[0].k;}).q.unit))+'</small></div>':'<div><h2>'+TT('薄弱点','Weak spots')+'</h2><p class="muted">'+TT('当前范围没有待订正错题。','Nothing to fix in this range.')+'</p></div>';
   var importedHtml=importedGroupHtml();
   if(!rows.length){
     /* 按单元筛选后 0 条时，原文案说「完成练习/抽查/模考后会自动汇总到这里」，
        但用户可能只是这个单元没错题、别的单元有一堆；给一条回全量的出口，
        别让人以为数据丢了。按钮走文档级 [data-unit] 委托，和筛选条同一套逻辑。 */
     var allBtn=activeUnit&&all.length?'<button type="button" class="btn" data-unit="0">'+TT('查看全部错题','Show all mistakes')+'</button>':'';
     document.getElementById('wrongList').innerHTML='<div class="empty-panel wrong-empty"><svg class="empty-art" width="112" height="96" viewBox="0 0 112 96" fill="none" aria-hidden="true"><rect x="30" y="10" width="52" height="66" rx="11" fill="#f4f9ff" stroke="#cfe0f8" stroke-width="1.5"/><path d="M42 30h28M42 41h28M42 52h17" stroke="#dde9f9" stroke-width="1.6"/></svg><div class="empty-copy"><h2>'+(all.length?TT('该单元暂无错题记录','No mistakes in this unit yet'):(importedHtml?TT('还没有练习题错题','No practice mistakes yet'):TT('还没有错题记录','No mistakes logged yet')))+'</h2><p>'+TT(activeUnit?'这个单元还没有错题；其他单元的错题仍在。':(importedHtml?'下面是你导入的错题；做练习题或抽查答错的题也会记到这里。':'完成题目练习、单元抽查或模考后，错题会自动汇总到这里。'), activeUnit?'No mistakes in this unit yet; mistakes in other units are still here.':(importedHtml?'Your imported mistakes appear below; practice or quiz mistakes will also land here.':'Finish a practice set, a quiz, or a mock exam and mistakes will collect here automatically.'))+'</p>'+allBtn+'</div>'+'<div class="empty-actions"><a class="btn primary" href="drill.html">'+TT('开始题目练习','Start practice')+'</a><button type="button" class="btn wrong-import-link" data-open-import="1" aria-expanded="false" aria-controls="imgImportPanel">'+TT('图片识别导入','Import a screenshot')+'</button><button type="button" class="btn" data-manual-wrong="1">'+TT('手工记一道错题','Log a mistake by hand')+'</button></div></div>'+importedHtml;return;}
   var html='';A.UNITS.forEach(function(u){var list=rows.filter(function(x){return x.q.unit===u.id;});if(!list.length)return;
     html+='<section class="wrong-unit"><h2>'+TT('单元 ','Unit ')+u.id+' · '+unitName(u)+'<span>'+list.length+TT(' 道',' missed')+'</span></h2>'+list.map(function(x){var q=x.q,a=analysis(x),sec=q.section||'L'+q.unit;
       /* 同一页会渲染几十张错题卡，链接文字全是「查看本题」；读屏按链接列表
          逐条听时完全分不清题号。aria-label 补上题号，可见文案保持不变。 */
       var qNo=q.no==null?'':String(q.no);
       var viewAria=TT(qNo?'第 '+qNo+' 题 · 查看本题':'查看本题', qNo?'Question '+qNo+' · View question':'View question');
       return'<article class="wrong-card'+(x.corrected?' corrected':'')+'"><div class="wrong-card-head"><div class="wrong-card-tags"><b>'+esc((q.origin==='jiangyi'&&window.TD_JY)?window.TD_JY.sourceLabel(q):TT(sec+' · 第 '+(q.no||'—')+' 题', sec+' · Q'+(q.no||'—')))+'</b>'+(x.corrected?'<span class="wb-flag">'+TT('首答错 · 已订正','Missed first · fixed')+'</span>':'')+'<span class="wrong-tag">'+esc(analysisTitle(a.title).split(' · ')[0])+'</span></div><span class="wrong-card-meta">'+esc(x.sources.map(sourceEn).join(' / '))+(x.date?' · '+esc(fmtDate(x.date)):'')+((x.attempts>1)?TT(' · '+x.attempts+' 次记录',' · '+x.attempts+' attempts'):'')+'</span></div>'+
       figHtml(q)+
       '<p class="wrong-stem"'+stemLangAttr(plainText((T[q.id]||{}).stem||q.stem))+'>'+mathfmt(plainText((T[q.id]||{}).stem||q.stem||TT('题干文字暂缺。','Question text unavailable.')).trim())+'</p>'+
       '<div class="answer-compare"><div><span>'+TT(x.corrected?'首答':'你的答案',x.corrected?'First try':'Your answer')+'</span><b class="your-answer">'+yourFragHtml(x,x.corrected)+'</b>'+
         (x.corrected&&x.given&&x.first&&x.given!==x.first?'<em class="your-last">'+TT('后来还错过：','Also missed with ')+'<b>'+yourFragHtml(x)+'</b></em>':'')+
         (x.corrected?'<em class="your-now">'+TT('现在已改对：','Now correct: ')+'<b>'+mathfmt(answerLabel(x,true))+'</b></em>':'')+'</div>'+
         '<div><span>'+TT('正确答案','Correct answer')+'</span><b>'+mathfmt(answerLabel(x,true))+'</b></div></div>'+
         (x.corrected?'<p class="wb-note">'+TT('这题错过、后来改对了：成绩按最后一次作答算，所以统计里不算错；错题本留着这次的错，方便回看。','You missed this and got it right later: the score uses your latest attempt, so it does not count against you; the list keeps the earlier miss for review.')+'</p>':'')+
       '<div class="cause-box"><b>'+esc(analysisTitle(a.title))+'</b><p>'+esc(a.detail)+'</p></div>'+
       draftBlock(q,x)+
       '<div class="wrong-card-foot"><span>'+TT('薄弱点：','Weak spot: ')+esc(topicEn(q))+'</span>'+
       '<button type="button" class="link-btn" data-ignore="'+esc(q.id)+'" title="'+TT('这条不是我做的，从错题本里隐去（不改成绩）','Hide this record — it is not mine (grades untouched)')+'">'+TT('不是我的错题','Not mine')+'</button>'+
       '<div class="wrong-card-actions"><a class="drill-result-jump wrong-view-link" href="'+esc(drillLink(q))+'" aria-label="'+esc(viewAria)+'">'+TT('查看本题','View question')+'</a></div></article>';}).join('')+'</section>';});
   var wl=document.getElementById('wrongList');
   wl.innerHTML=html+importedHtml;
   /* 建一次 qid → 草稿槽位 的索引：原来每张卡每次 hydrate/show 都用
      document.querySelectorAll('.draft-review[data-qid],...') 扫全页，143 张错题
      就是 2 万多次节点匹配，错题页打开要白卡半秒多。 */
   draftSlots=Object.create(null);
   var dnodes=wl.querySelectorAll('.draft-review[data-qid],.draft-slot[data-qid],.draft-add-row[data-qid]');
   for(var dni=0;dni<dnodes.length;dni++){var dn=dnodes[dni];if(dn&&dn.dataset&&dn.dataset.qid)draftSlots[dn.dataset.qid]=dn;}
   paintVecCards(wl);
   /* 分式/根号/上划线升级成 MathML（LaTeX 式数学排版）；老浏览器里原样跳过 */
   if(window.TD_FIG&&window.TD_FIG.upgradeMath){try{window.TD_FIG.upgradeMath(wl);}catch(eMML){}}
 }
 window.TD_IMPORT_WRONG={importData:importData,importText:function(t){return importData(JSON.parse(t));},
  read:readImport,feedback:feedback,
  refresh:function(){all=collect();render();}};
 /* 补传纸稿：没赶上草稿板的旧错题，拍/传一张当时的草稿照片也能分析。
     文件只在本机压成 JPEG，不上传相册原图。 */
 var draftPhotoInput=null,draftPhotoQid='';
 function ensurePhotoInput(){
   if(draftPhotoInput)return draftPhotoInput;
   draftPhotoInput=document.createElement('input');
   draftPhotoInput.type='file';draftPhotoInput.accept='image/*';draftPhotoInput.id='draftPhotoFile';draftPhotoInput.setAttribute('aria-label',TT('选择草稿照片','Choose a photo of your work'));
   draftPhotoInput.hidden=true;
   document.body.appendChild(draftPhotoInput);
   draftPhotoInput.addEventListener('change',function(){
     var f=draftPhotoInput.files&&draftPhotoInput.files[0];draftPhotoInput.value='';
     if(!f||!draftPhotoQid)return;
     var qid=draftPhotoQid,fr=new FileReader();
     fr.onload=function(){
       var im=new Image();
       im.onload=function(){
         try{
           var sc=Math.min(1,1000/im.width,1400/im.height),w=Math.max(1,Math.round(im.width*sc)),h=Math.max(1,Math.round(im.height*sc));
           var cv=document.createElement('canvas');cv.width=w;cv.height=h;var cx=cv.getContext('2d');
           cx.fillStyle='#fff';cx.fillRect(0,0,w,h);cx.drawImage(im,0,0,w,h);
           var data=cv.toDataURL('image/jpeg',0.72),ts=Date.now();
           var meta={id:qid,ts:ts,n:0,pts:0,bbox:[0,0,100,100],source:'upload'};
           /* 只存本机草稿库，不需要登录 WorkBuddy；旧的待传副本顺手清掉。 */
           try{if(window.TD_DRAFT_CLOUD&&TD_DRAFT_CLOUD.dropOutbox)TD_DRAFT_CLOUD.dropOutbox(qid);}catch(e0){}
           if(saveLocalDraft(qid,data,meta)){
             var y=window.scrollY;all=collect();render();window.scrollTo(0,y);
           }else notice(TT('照片保存失败：本机存储空间可能不足','Could not save the photo: local storage may be full'));
         }catch(e){notice(TT('照片保存失败：本机存储空间可能不足','Could not save the photo: local storage may be full'));}
       };
       im.onerror=function(){notice(TT('照片读取失败，换一张试试','Could not read the photo — try another'));};
       im.src=String(fr.result||'');
     };
     fr.readAsDataURL(f);
   });
   return draftPhotoInput;
 }
 document.addEventListener('click',function(e){
   /* 「不是我的错题」：只写忽略名单，不动作答/成绩/模考存档，随时可恢复。 */
   var ig=e.target.closest('[data-ignore]');
   if(ig){
     var iq=ig.getAttribute('data-ignore')||'';
     if(iq){
       var igStore=readIgnore();
       var igRec=all.filter(function(it){return it.q.id===iq;})[0]||null;
       igStore[iq]={ts:Date.now(),src:igRec?String(igRec.sources.join('/')):'',given:igRec?igRec.given:''};
       if(writeIgnore(igStore)){var igY=window.scrollY;all=collect();render();window.scrollTo(0,igY);}
     }
     e.preventDefault();return;
   }
   var igRestore=e.target.closest('[data-ignore-restore]');
   if(igRestore){writeIgnore({});all=collect();render();e.preventDefault();return;}
   var cl=e.target.closest('[data-draft-cloud-login]');
   if(cl){if(window.TD_ACCOUNT&&TD_ACCOUNT.open)TD_ACCOUNT.open('account');else notice(TT('登录入口还在加载，请稍后再点','Sign-in is still loading — try again in a moment'));return;}
   var sv=e.target.closest('[data-draft-save]');
   if(sv){var sbox=sv.closest('.draft-review');var sq=sbox&&sbox.dataset.qid||'';
     var sdata='';try{sdata=localStorage.getItem(dkey('tdsat_draft_v1_'+sq))||'';}catch(e){}
     if(!sdata){var srec=all.filter(function(it){return it.q.id===sq;})[0]||null;if(srec)sdata=legacyDraft(srec.q)||'';}
     if(!sdata){notice(TT('这张草稿没有可保存的图片','No image to save for this draft'));return;}
     try{
       var sm=/^data:image\/(png|webp|jpeg|jpg)/i.exec(sdata);var sext=sm?(sm[1].toLowerCase()==='jpeg'?'jpg':sm[1].toLowerCase()):'jpg';
       var sa=document.createElement('a');sa.href=sdata;sa.download='satmath-draft-'+String(sq).replace(/[^\w.-]+/g,'_')+'.'+sext;
       document.body.appendChild(sa);sa.click();setTimeout(function(){if(sa.parentNode)sa.parentNode.removeChild(sa);},800);
       notice(TT('已保存照片到这台设备','Photo saved to this device'));
     }catch(e){notice(TT('保存失败：浏览器不允许下载','Could not save: download blocked'));}
     return;}
   var add=e.target.closest('[data-draft-add]');
   if(add){draftPhotoQid=add.closest('[data-qid]')&&add.closest('[data-qid]').dataset.qid||'';var inp=ensurePhotoInput();inp.value='';inp.click();return;}
   var del=e.target.closest('[data-draft-del]');
   if(del){var dbox=del.closest('.draft-review');if(!dbox)return;
     if(!confirm(TT('删除这张草稿照片？云端和本机的这张都会删掉。','Remove this draft photo? It will be deleted from the cloud and this device.')))return;
     var dq=dbox.dataset.qid;
     removeLocalDraft(dq);
     /* 旧版在 WorkBuddy 云端留过副本的，后台顺手标记删除；不加载登录、不拦界面。 */
     try{if(window.TD_DRAFT_CLOUD&&TD_DRAFT_CLOUD.remove&&((TD_DRAFT_CLOUD.cloudCopy&&TD_DRAFT_CLOUD.cloudCopy(dq))||(TD_DRAFT_CLOUD.pending&&TD_DRAFT_CLOUD.pending(dq))))TD_DRAFT_CLOUD.remove(dq);}catch(e1){}
     var dy=window.scrollY;all=collect();render();window.scrollTo(0,dy);
     return;}
   var man=e.target.closest('[data-manual-wrong]');
   if(man){manualPanel();e.preventDefault();return;}
   var imp=e.target.closest('[data-open-import]');
   if(imp){e.preventDefault();var ib=document.getElementById('btnImgImport');if(ib)ib.click();return;}
   var open=e.target.closest('[data-draft-open]');
   if(open){var ob=open.closest('.draft-review'),on=false;
     if(ob){
       /* 草稿放大也是叠层：同一时间只允许一张卡展开。
          之前每张卡各自 toggle，先点第一张再点第二张，两张巨图会一起撑开页面。 */
       on=!ob.classList.contains('expanded');
       var opened=document.querySelectorAll('.draft-review.expanded');
       for(var oi=0;oi<opened.length;oi++){
         if(opened[oi]===ob)continue;
         opened[oi].classList.remove('expanded');
         opened[oi].querySelectorAll('[data-draft-open]').forEach(function(b){b.setAttribute('aria-expanded','false');});
       }
       ob.classList.toggle('expanded',on);
       ob.querySelectorAll('[data-draft-open]').forEach(function(b){b.setAttribute('aria-expanded',on?'true':'false');});
       /* 已登录且还没诊断过：展开即自动跑一次，不用再点按钮才动 */
       setTimeout(function(){paintVecCards(document);},0);
     }
     return;}
 });
 document.addEventListener('click',function(e){var b=e.target.closest('[data-unit]');if(!b)return;
   activeUnit=+b.dataset.unit;var p=activeUnit?'?unit='+activeUnit:'';history.replaceState(null,'','wrong.html'+p);render();});
 ensureJyFig();
 /* 导出错题：当前筛选下的全部错题 → 一个自包含的可打印网页（带 JSON 数据块）。
    纯本机生成，不走网络；打印/另存为 PDF 都能直接用，JSON 块方便换设备或脚本处理。 */
 function exportWrong(){
   var rows=(activeUnit?all.filter(function(x){return x.q.unit===activeUnit;}):all).slice();
   if(!rows.length){return;}
   var data=rows.map(function(x){var q=x.q,a=analysis(x);
     return {id:q.id,unit:q.unit,no:q.no==null?null:q.no,section:q.section||'',topic:topicEn(q),
       type:q.type||'',stem:plainText((T[q.id]||{}).stem||q.stem),choices:plainChoices((T[q.id]||{}).choices||q.choices),
       yourAnswer:plainText(answerLabel(x,false)),firstAnswer:x.first||'',
       correctAnswer:plainText(answerLabel(x,true)),attempts:x.attempts,sources:x.sources.slice(),
       lastWrongAt:x.date||0,corrected:!!x.corrected,causeTitle:analysisTitle(a.title),causeDetail:a.detail};});
   var now=new Date(),pad=function(n){return(n<10?'0':'')+n;};
   var stamp=now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
   var H=function(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');};
   var body=data.map(function(d,i){
     var ch=d.choices&&typeof d.choices==='object'?Object.keys(d.choices):[];
     return '<article><h2>'+(i+1)+'. '+H(d.id)+' · 单元 '+H(d.unit)+(d.no!=null?' · 第 '+H(d.no)+' 题':'')+'</h2>'+
       '<p class="stem">'+H(d.stem)+'</p>'+
       (ch.length?'<ul>'+ch.map(function(k){return '<li>'+H(k)+'. '+H(d.choices[k])+'</li>';}).join('')+'</ul>':'')+
       '<p><b>你的答案：</b><span class="bad">'+H(d.yourAnswer)+'</span>　<b>正确答案：</b><span class="ok">'+H(d.correctAnswer)+'</span></p>'+
       '<p class="muted">来源：'+H(d.sources.join(' / '))+' · 错 '+d.attempts+' 次'+(d.lastWrongAt?' · 最近 '+H(fmtDate(d.lastWrongAt)):'')+(d.corrected?' · 已订正':'')+'</p>'+
       (d.causeDetail?'<p class="muted">'+H(d.causeTitle)+'：'+H(d.causeDetail)+'</p>':'')+'</article>';}).join('\n');
   var html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
     '<title>SAT Math 错题导出 '+stamp+'</title><style>body{font:15px/1.7 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#111827}h1{font-size:22px}h2{font-size:16px;margin:22px 0 6px}article{border-top:1px solid #e5e7eb;padding-top:6px;break-inside:avoid}.bad{color:#b42318;font-weight:700}.ok{color:#0b7a49;font-weight:700}.muted{color:#6b7280;font-size:13px}.stem{white-space:pre-wrap}ul{margin:4px 0 6px;padding-left:22px}@media print{body{margin:0}}</style></head><body>'+
     '<h1>SAT Math 错题导出 · '+stamp+' · 共 '+data.length+' 道</h1>'+body+
     '<script type="application/json" id="wrong-export-json">'+JSON.stringify(data,null,1).replace(/<\//g,'<\\/')+'<\/script></body></html>';
   try{
     var blob=new Blob([html],{type:'text/html;charset=utf-8'});
     var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='sat-math-wrong-'+stamp+'.html';
     document.body.appendChild(a);a.click();
     setTimeout(function(){try{URL.revokeObjectURL(a.href);}catch(e){}if(a.parentNode)a.parentNode.removeChild(a);},800);
     var btn=document.getElementById('btnExportWrong');
     if(btn){btn.textContent=TT('已导出 '+data.length+' 道 ✓','Exported '+data.length+' ✓');setTimeout(function(){btn.textContent=TT('导出错题','Export');},2400);}
   }catch(e){console.warn('导出失败',e);var b2=document.getElementById('btnExportWrong');if(b2){b2.textContent=TT('导出失败：浏览器不允许下载','Export blocked');setTimeout(function(){b2.textContent=TT('导出错题','Export');},2400);}}
 }
 var expBtn=document.getElementById('btnExportWrong');
 if(expBtn){expBtn.textContent=TT('导出错题','Export');expBtn.addEventListener('click',exportWrong);}
 render();
/* 后台上传完成：把这道题从「待上传」换成「云端已保存」，用户不用刷新 */
try{window.addEventListener('td:auth-changed',function(){try{var ay=window.scrollY;all=collect();render();window.scrollTo(0,ay);}catch(eR){}});}catch(eL){}
window.addEventListener('td-draft-cloud',function(e){
  var qid=e&&e.detail&&e.detail.qid;
  if(!qid)return;
  var q=null;try{q=all.filter(function(it){return it.q.id===qid;})[0]||null;}catch(err){}
  if(q)hydrateDraft(q.q,true);
});
 /* 慢网兜底：defer 链很长，首屏可能读完题库前就渲染，错题本会先呈现空白。
    只在「确实该有错题、却一张卡都没有」时重算，最多 8 次，别无限空转。 */
 function retryRender(n){
   try{
     if(!all.length){
       var fresh=collect();
       if(fresh.length){ all=fresh; render(); return; }
     }
   }catch(e){ }
   if(n<8) setTimeout(function(){ retryRender(n+1); },400);
 }
 /* 数据真正到位的那一刻再自检一次：作答在 IndexedDB 里，big-store 是异步读盘，
    load 之后 600ms 也可能还没到位——只靠定时器会永远停在空态。 */
 try{
   if(window.TD_BIG&&TD_BIG.ready&&typeof TD_BIG.ready.then==='function'){
     TD_BIG.ready.then(function(){ setTimeout(function(){ retryRender(0); },0); },function(){});
   }
 }catch(eReady){ }
 window.addEventListener('load',function(){ setTimeout(function(){ retryRender(0); },600); });
 window.addEventListener('pageshow',function(){ setTimeout(function(){ retryRender(0); },120); });
 /* 切语言重画一次：错因说明是渲染时按当时的语言拼好的字符串，
   不重画的话切到英文仍留着上一轮的中文诊断。 */
 window.addEventListener('td-lang-change',function(){ try{ all=collect(); render(); }catch(e){} });
})();
