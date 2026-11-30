(function(){
 'use strict';
 var A=window.TD_APP;
 /* 题库/核心脚本没出来（弱网、缓存旧资源）时别让整页崩成一张白纸：
    给一句能照做的提示，口径与 index/drill 的降级文案一致。 */
 if(!A){
   var emptyHost=document.getElementById('wrongList');
   if(emptyHost){emptyHost.innerHTML='<div class="empty-panel"><h2>题目数据没有加载成功</h2><p>通常是网络中断或浏览器缓存了旧资源导致的。请先刷新页面重试；若仍失败，请强制刷新（Mac：Cmd+Shift+R）清掉旧缓存后再试。</p></div>';}
   return;
 }
 var esc=A.esc,T=window.TD_TEXT||{};
 /* 错题页过去只做中文：英文界面一旦有错题，就会露出「显示 12 道 · 含历史错题与已订正记录」
    「第 5 题」「你的答案」这些中文。这里统一按界面语言出文案。 */
 function isEn(){try{return !!(window.TDI18n&&window.TDI18n.get&&window.TDI18n.get()==='en');}catch(e){return false;}}
 function TT(zh,en){return isEn()?en:zh;}
 function unitName(u){return esc(isEn()?(u.en||u.cn):u.cn);}
 /* Render ^{...} superscripts as real <sup> (same typography as the exam pages). */
 function mathfmt(s){var e=String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
   return e.replace(/\^\{([^{}]*)\}/g,'<sup>$1</sup>');}
 /* 导入错题来自历史 JSON / 云端合并：stem 可能是对象、数组或数字，不能直接
    .trim()。只把字符串/数字当正文，数组拼成一行，其余当缺省。 */
 function plainText(v){
   if(v==null)return'';
   if(Array.isArray(v))return v.filter(function(x){return typeof x==='string'||typeof x==='number';}).join(' ');
   if(typeof v==='object'||typeof v==='boolean')return'';
   return String(v);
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
   if(!q||!window.TD_FIG)return '';
   try{var f=window.TD_FIG.showFigure(q);return f||'';}catch(e){return '';}
 }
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
  var pending=[],retried=0,localPendingCleared=0;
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
      else if(x.localPending){x.localPending=false;localPendingCleared++;}
    }});
  items.forEach(function(raw){
    var it=normalizeItem(raw),m=matchItem(it,idx);
    var key=m?'i:'+m.q.id:(normStem(it.stem)?'s:'+normStem(it.stem):(it.id?'i:'+it.id.toLowerCase():''));
    if(!key||seen[key])return;
    seen[key]=true;
    var rec={key:key,id:it.id,stem:it.stem,choices:it.choices,type:it.type,answer:it.answer,
      value:it.value,source:it.source,topic:it.topic,given:it.given,
      matchId:m?m.q.id:null,matchSec:m?m.sec:null,importedAt:now};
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
 function add(map,q,given,source,date){
   /* dup = 与教材板块同题干的精编重题（如 U4-02 ↔ TD-41-02），只留在板块里练习，
      不重复进错题本。 */
   if(q&&q.dup)return;
   if(!q||map[q.id]&&map[q.id].corrected&&source!=='单元练习')return;
   /* 存档里的作答/来源可能是对象：直接 String() 会把 [object Object] 印到
      「你的答案」和来源行，统一先过 plainText 降级。 */
   var gv=plainText(given),sv=plainText(source);
   var x=map[q.id]||{q:q,attempts:0,sources:[],date:0,given:'',corrected:false};
   x.attempts++; if(x.sources.indexOf(sv)<0)x.sources.push(sv);
   if((date||0)>=x.date){x.date=date||0;x.given=(x.given||gv);x.source=sv;}
   if(sv==='单元练习'){x.corrected=false;x.practiceWrong=true;}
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
 function ownOf(a){return (window.TD_OWNER&&TD_OWNER.of)?TD_OWNER.of(a):'';}
 function ownMine(a){return (window.TD_OWNER&&TD_OWNER.mine)?TD_OWNER.mine(a):true;}
 function collect(){
   var map={},others=0;
   A.SECS.forEach(function(s){var st=A.secState(s,false);if(!st)return;
     A.CATALOG[s].forEach(function(q){var a=st.answers[q.id],wl=(st.wrongLog||{})[q.id];
       var src=a&&a.importSrc===IMPORT_MARK?'导入错题':'单元练习';
       if(a&&!ownMine(a)){others++;}
       else if(a&&isWrong(a.correct)&&stillWrong(q,a.v)) add(map,q,(wl&&typeof wl==='object'&&!Array.isArray(wl)&&String((wl||{}).v==null?'':wl.v).trim()&&stillWrong(q,wl.v))?wl.v:a.v,src,(wl&&wl.ts)||a.ts||0);
       /* wrongLog 是「只增不删」的台账：最新作答是对的 → 记「已订正」；
          最新作答被清掉（再点一次已选项 = 清空作答）或这道题只有迁移来的过错题键
          → 也要凭台账记一笔「曾经错过」，不能因为 answers 里没记录就整条消失。 */
       /* wrongLog 条目本身也可能是对象（云端合并把 v 写成 {x:1}）：String()
          会得到 "[object Object]"，stillWrong 判错后 add 再降级成空值，凭空
          多一张「你的答案 未作答」的幽灵错题卡。只接收字符串/数字 v。 */
       else if(wl&&typeof wl==='object'&&!Array.isArray(wl)&&(ownMine(wl)||!ownOf(wl))&&
         (typeof wl.v==='string'||typeof wl.v==='number')&&String(wl.v).trim()&&stillWrong(q,wl.v))
         add(map,q,wl.v,src,wl.ts||0);});});
   loadArr('tdsat_exam_suite_results_v1').forEach(function(r){if(!r||typeof r!=='object')return;
     if(!ownMine(r)){others++;return;}var md=String(r.mode==null?'':r.mode).trim().toLowerCase();var name=md==='quiz'?'单元抽查':md==='mock'?'模考':md==='jiangyi'?'讲义复习':'考试练习';
     /* void = 存档作废前留的「未交卷」档案：卷面/作答已保存，但从未判分，不能算错题 */if(isTrueFlag(r.void))return;
     if(md==='jiangyi'&&!window.TD_JY)return;
     asArr(r.detail).forEach(function(d){if(!d||typeof d!=='object'||Array.isArray(d))return;var q=questionById(d.id);
       var dGiven=plainText(d.given);
       /* 空作答不是错题；对象 given 会被 String() 变成 [object Object] 后再
          降级成空值，凭空多一张「你的答案 未作答」的幽灵卡。 */
       if(!dGiven)return;
       if(!isRight(d.correct)&&stillWrong(q,dGiven))add(map,q,dGiven,name,r.date||0);});});
   var legacy=load('tdsat_state_v1')||{},legacyWrong=legacy.wrong||{},legacySeen={};
   Object.keys(legacyWrong).forEach(function(id){
     var key=id+'|历史错题';
     if(Object.prototype.hasOwnProperty.call(legacyWrong,id)&&!legacySeen[key]){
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
       if(q&&a&&isWrong(a.correct)&&String(a.v==null?'':a.v).trim())add(map,q,a.v,'讲义复习',a.ts||0);});
   }
   /* A later correct practice answer marks the historical mistake as corrected. */
   Object.keys(map).forEach(function(id){var x=map[id];A.SECS.some(function(s){var st=A.secState(s,false),a=st&&st.answers[id];
     if(a&&isRight(a.correct)){x.corrected=true;x.current=a.v;return true;}return false;});});
   /* 「不是我的错题」忽略名单：共享设备/换过账号时，本机台账里会躺着别人的作答，
     而错题本是按题 id 汇总的，用户没有别的办法把它剥掉。这里给一条不动成绩记录
     的出口：只把这一条从错题本里隐去（作答、成绩、模考存档一个字节都不改），
     随时可在页面顶部恢复。名单跟其它 tdsat_* 一样随云端档案走。 */
   var ign=readIgnore();
   var list=Object.keys(map).map(function(k){return map[k];}).sort(function(a,b){return a.q.unit-b.q.unit||b.date-a.date;});
   lastOthers=others;
   return Object.keys(ign).length?list.filter(function(x){return !ign[x.q.id];}):list;
 }
 function num(s){if(typeof s==='boolean')return null;s=String(s==null?'':s).trim().replace(/[−–]/g,'-').replace(/,/g,'');
   /* 这里必须是行尾锚点，不是字面量 \$；旧写法把 3/4 当格式错误。 */
   var m=/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/.exec(s);if(m&&+m[2])return +m[1]/+m[2];
   return /^-?\d+(?:\.\d+)?$/.test(s)?+s:null;}
 function choiceText(q,L){var e=T[q.id]||{},v=(e.choices&&e.choices[L])||(q.choices&&q.choices[L]);return v?String(v):'';}
/* 题目选项一起喂给诊断模型：只看题干不看选项，模型容易自己发明一种解法，
   再拿它去判学生“错”。选项是这道题真实存在的约束。 */
function choiceLines(q){
  if(!q||q.type!=='mcq'||!q.choices)return '';
  return ['A','B','C','D'].map(function(L){var t=choiceText(q,L);return t?L+') '+t:'';}).filter(Boolean).join(' | ');
}
/* 题库自带的 hint 是这道题真正的解法线索；把它一起给模型，比让模型只看题干
   自己重新发明一种解法可靠得多。只取短文本，不把整份解析塞进上下文。 */
function bankHint(q){
  var e=q?T[q.id]||{}:{},v=e.hint||(q&&q.hint)||e.solution||(q&&q.solution)||'';
  if(Array.isArray(v))v=v.join('；');
  return typeof v==='string'?v.slice(0,600):'';
}
 function analysis(x){
   /* 导入错题是历史 JSON / 云端合并来的：given 可能是对象/数字（旧导入器逐字
      存了原始字段），不能直接 .trim()，否则整页错题本在分析阶段就崩。 */
   var q=x.q,g=String(x.given==null?'':x.given).trim(),
       correct=String(q.answer!=null?q.answer:(q.value!=null?q.value:'')).trim(),tp=topic(q);
   if(window.TD_ANALYSIS){
     var a=window.TD_ANALYSIS.analyze(q,g,(window.TD_TEXT||{})[q.id]);
     /* 英文模式下 TD_ANALYSIS 已把 cause/fix 换成英文，只剩连接词要跟着换。 */
     var en=false;try{en=localStorage.getItem('tdsat_lang')==='en'}catch(e){}
     return{title:a.title,detail:a.cause+' '+a.fix.replace(/^[\s:：]*/, '')};
   }
   if(!g)return{title:'未作答 / 时间分配',detail:'本次没有留下答案。先识别题型与已知条件，再检查是否因耗时过长而跳过。'};
   if(q.type==='grid'){
     var a=num(g),b=num(q.value),c=correct;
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
 /* 错题发生日期：共享设备/换过账号时，用户就是靠这个时间判断「这条是不是我做的」。 */
 function fmtDate(ts){try{var d=new Date(Number(ts));if(!isFinite(d.getTime()))return'';function pd(n){return(n<10?'0':'')+n;}return d.getFullYear()+'-'+pd(d.getMonth()+1)+'-'+pd(d.getDate());}catch(e){return'';}}
 function answerLabel(x,right){var q=x.q,v;
   /* 0 是合法 grid 答案：q.answer||'' 会把数字 0 吞成空串，正确答案变成「未作答」。 */
   if(right){var raw=q.answer==null?q.value:q.answer;v=raw==null?'':String(raw);}else v=x.given;
   if(!v)return'未作答';if(q.type==='mcq'){var t=choiceText(q,v);return v+(t?' · '+t:'');}return v;}
 function drillLink(q){
   if(window.TD_JY&&q&&q.origin==='jiangyi'){
     var i=window.TD_JY.questionsOf(q.board,q.section).findIndex(function(x){return x.id===q.id;});
     return 'jiangyi.html?b='+q.board+'&s='+encodeURIComponent(q.section)+'&i='+(i>=0?i+1:1);
   }
   for(var i=0;i<A.SECS.length;i++){var s=A.SECS[i],k=A.CATALOG[s].findIndex(function(x){return x.id===q.id;});
   if(k>=0)return A.secUrl(s,k+1);}return'drill.html';}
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
  var list=asArr(readImport().items).filter(function(it){return it&&typeof it==='object'&&!Array.isArray(it)&&(!it.matchId||isTrueFlag(it.readOnly));});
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
      '<p class="wrong-stem">'+mathfmt(plainText(q.stem).trim()||TT('题干文字暂缺。','Question text unavailable.'))+'</p>'+
      '<div class="answer-compare"><div><span>'+TT('你的答案','Your answer')+'</span><b class="your-answer">'+mathfmt(answerLabel(x,false))+'</b></div><div><span>'+TT('正确答案','Correct answer')+'</span><b>'+mathfmt(answerLabel(x,true))+'</b></div></div>'+
      '<div class="cause-box"><b>'+esc(a.title)+'</b><p>'+esc(a.detail)+'</p></div>'+
      '<div class="wrong-card-foot"><span>薄弱点：'+esc(topic(q))+'</span><span class="small muted">'+TT(ro?('该题已有作答记录（'+esc(impMatch)+'），按只增不改原则未写入'):'未在题库中找到对应题目，无法进入抽查抽题', ro?('This question already has an attempt ('+esc(impMatch)+'); nothing was overwritten.'):'Not found in the bank, so it cannot be used in quizzes.')+'</span></div></article>';
  }).join('')+'</section>';
}
 /* 统计卡（待订正 / 已订正 / 涉及单元 / 今日新增）按 Tim 的要求整块下线：
   错题本只保留清单本身，不要用四张数字卡凑版面。 */
 function renderHero(){
   /* 统计卡（待订正 / 已订正 / 涉及单元 / 今日新增）按 Tim 的要求整块下线：
      错题本只保留清单本身，不要用四张数字卡凑版面。 */
   var el=document.getElementById('wrongHero');
   if(el){ if(el.style) el.style.display='none'; el.innerHTML=''; }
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
 function draftCloudNotice(q,login){
   return '<div class="draft-add-row draft-cloud-notice" data-qid="'+esc(q.id)+'"><span>'+
     (login?TT('登录云端账号后查看这道题的草稿','Sign in to see this draft'):TT('云端草稿暂时没取下来','Could not fetch the cloud draft'))+
     '</span><button type="button" class="link-btn" data-draft-'+(login?'signin':'retry')+'="1">'+
     (login?TT('登录云端账号','Sign in'):TT('重试','Retry'))+'</button></div>';
 }
 function draftCard(q,d,meta,pending){
   var stat=pending?TT('待上传云端 · '+(meta&&meta.n||0)+' 笔','Waiting to upload · '+(meta&&meta.n||0)+' strokes'):
     (meta&&meta.source==='upload'?TT('云端 · 你补传的照片','Cloud · photo you added'):
     (meta?TT('云端已保存 · '+meta.n+' 笔','Saved in the cloud · '+meta.n+' strokes'):TT('旧版草稿 · 待转云端','Earlier draft · moving to cloud')));
   var cache=readAiCache(q.id,meta&&meta.ts);
   var aiHtml=cache?draftAiHtml(cache.data,cache.model):'';
   var photoTools=meta&&meta.source==='upload'?'<button type="button" class="link-btn" data-draft-add="1">'+TT('换一张','Replace')+'</button>'+
     '<button type="button" class="link-btn" data-draft-del="1">'+TT('删除照片','Remove photo')+'</button>':'';
   var signin=pending?'<button type="button" class="link-btn" data-draft-signin="1">'+TT('登录后自动上云','Sign in to sync')+'</button>':'';
   return '<div class="draft-review'+(pending?' is-pending':'')+'" data-qid="'+esc(q.id)+'" data-draft-ts="'+esc((meta&&meta.ts)||0)+'">'+
     '<div class="draft-review-head"><b>'+TT('你当时的草稿','Your scratch work at the time')+'</b><span>'+esc(stat)+'</span></div>'+
     '<button type="button" class="draft-shot" data-draft-open="1" aria-label="'+TT('放大查看草稿','View scratch work larger')+'">'+draftShotInner(q,d)+'</button>'+
     '<div class="draft-tools"><button type="button" class="btn sm" data-draft-open="1">'+TT('放大查看','View larger')+'</button>'+
     '<button type="button" class="btn sm primary" data-draft-ai="1">'+TT(cache?'重新分析':'AI 分析这份草稿',cache?'Analyze again':'Analyze this work with AI')+'</button>'+
     '<span class="draft-status" role="status" aria-live="polite"></span>'+photoTools+signin+'</div>'+
     '<div class="draft-ai"'+(aiHtml?'':' hidden')+'>'+aiHtml+'</div></div>';
 }
 function draftShotInner(q,d){
   var vec=(window.ScratchPad&&ScratchPad.vectorFor)?ScratchPad.vectorFor(q.id):null;
   if(vec&&vec.strokes&&vec.strokes.length&&vec.strokes.reduce(function(n,x){return n+((x.p&&x.p.length)||0);},0)>1){
     return '<canvas class="draft-vec" data-draft-vec="'+esc(q.id)+'"></canvas>'+
       (d?'<img class="draft-vec-fallback" src="'+d+'" alt="'+TT('当时的草稿','Scratch work snapshot')+'" hidden>':'');
   }
   return '<img src="'+d+'" alt="'+TT('当时的草稿','Scratch work snapshot')+'">';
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
 function findDraftSlot(qid){
   var nodes=document.querySelectorAll('.draft-review[data-qid],.draft-slot[data-qid],.draft-add-row[data-qid]');
   for(var i=0;i<nodes.length;i++)if(nodes[i].dataset.qid===qid)return nodes[i];
   return null;
 }
 var draftHydrateSeq={};
 function hydrateDraft(q,force,tries){
   if(!q||!q.id)return;
   var slot=findDraftSlot(q.id);
   if(!slot){
     if((tries||0)<8)setTimeout(function(){hydrateDraft(q,force,(tries||0)+1);},150);
     return;
   }
   if(!force&&slot.dataset.draftCloud!=='1'){/* 正在下载，别重复发请求 */}
   slot.dataset.draftCloud='1';
   var seq=draftHydrateSeq[q.id]=(draftHydrateSeq[q.id]||0)+1;
   var expanded=slot.classList&&slot.classList.contains('expanded');
   /* 本机有矢量笔迹就先用它渲染（比 JPEG 清晰），云端图只作跨设备兜底 */
   var vv=(window.ScratchPad&&ScratchPad.vectorFor)?ScratchPad.vectorFor(q.id):null;
   if(vv&&vv.strokes&&vv.strokes.length){
     var vm=(window.ScratchPad.draftMeta&&ScratchPad.draftMeta(q.id))||null;
     var d0=(window.ScratchPad&&ScratchPad.draftFor)?ScratchPad.draftFor(q.id):'';
     var cur0=findDraftSlot(q.id);
     if(cur0){
       cur0.outerHTML=draftCard(q,d0||'',vm||{id:q.id,ts:vv.ts,n:vv.strokes.length,source:'vector'},false)+'';
       var card0=findDraftSlot(q.id);
       if(card0&&expanded){card0.classList.add('expanded');}
       paintVecCards(document);
     }
     return;
   }
   function paint(data,meta,pending,legacy){
     if(seq!==draftHydrateSeq[q.id])return;
     var cur=findDraftSlot(q.id);
     if(!cur)return;
     if(!data){cur.outerHTML=draftAddRow(q,legacy?TT('旧版草稿读不出笔迹，补一张当时的草稿照片','The earlier draft has no readable strokes — add a photo'):null);return;}
     cur.outerHTML=draftCard(q,data,meta,pending)+'';
     var card=findDraftSlot(q.id);
     if(card&&expanded){card.classList.add('expanded');
       card.querySelectorAll('[data-draft-open]').forEach(function(b){b.setAttribute('aria-expanded','true');});}
     paintVecCards(document);
   }
   if(!window.TD_DRAFT_CLOUD||!TD_DRAFT_CLOUD.get){
     /* 没加载云模块时保留原来的本机读取，至少功能不消失 */
     var snap=(window.ScratchPad&&window.ScratchPad.draftFor)?window.ScratchPad.draftFor(q.id):'';
     var d=snap||legacyDraft(q);
     var meta=(window.ScratchPad&&window.ScratchPad.draftMeta)?window.ScratchPad.draftMeta(q.id):null;
     if(!d){paint('',null,false,false);return;}
     paint(d,meta,false,!snap);
     return;
   }
   TD_DRAFT_CLOUD.get(q.id).then(function(r){
     if(r&&r.data){paint(r.data,r.meta,!!r.pending,false);return;}
     if(r&&(r.login||r.error)){
       if(seq!==draftHydrateSeq[q.id])return;
       var cur=findDraftSlot(q.id);
       if(cur)cur.outerHTML=draftCloudNotice(q,!!r.login);
       return;
     }
     /* 上一版把快照存在本机：第一次打开错题页时顺手传上云，传完删本地图 */
     var oldLocal='';
     try{oldLocal=localStorage.getItem('tdsat_draft_v1_'+q.id)||'';}catch(e){}
     if(oldLocal){
       var lm=(window.ScratchPad&&window.ScratchPad.draftMeta)?window.ScratchPad.draftMeta(q.id):null;
       var lm2={id:q.id,ts:(lm&&lm.ts)||Date.now(),n:(lm&&lm.n)||0,pts:(lm&&lm.pts)||0,bbox:(lm&&lm.bbox)||[0,0,100,100],source:(lm&&lm.source)||'snapshot'};
       TD_DRAFT_CLOUD.put(q.id,oldLocal,lm2,{force:true});
       paint(oldLocal,lm2,true,false);
       return;
     }
     var old=legacyDraft(q);
     if(old){
       var meta={id:q.id,ts:Date.now(),n:0,pts:0,bbox:[0,0,100,100],source:'snapshot'};
       TD_DRAFT_CLOUD.put(q.id,old,meta,{force:true});
       paint(old,meta,true,true);
       return;
     }
     paint('',null,false,false);
   }).catch(function(){paint('',null,false,false);});
 }
 function draftBlock(q,x){
   if(window.TD_DRAFT_CLOUD&&TD_DRAFT_CLOUD.get){
     /* 云端读取是异步的：先占位，下载完替换成卡片；绝不在渲染线程里等网络 */
     setTimeout(function(){hydrateDraft(q);},0);
     return '<div class="draft-slot draft-add-row is-loading" data-qid="'+esc(q.id)+'"><span>'+TT('正在从云端读取草稿…','Reading your cloud draft…')+'</span></div>';
   }
   var snap=(window.ScratchPad&&window.ScratchPad.draftFor)?window.ScratchPad.draftFor(q.id):'';
   var d=snap||legacyDraft(q);
   var meta=(window.ScratchPad&&window.ScratchPad.draftMeta)?window.ScratchPad.draftMeta(q.id):null;
   if(!d){
     /* 没草稿不等于这条功能不存在：旧错题/没用草稿板的题，允许补一张当时的纸稿照片。
        只放一条窄行（draft-add-row），不让 20 张错题卡每张都顶一块大空盒子。 */
     return draftAddRow(q);
   }
   return draftCard(q,d,meta,false);
 }
 /* AI 结果留一份在本机：下次翻错题不必重新等模型，也不用重复上传草稿。
   草稿换新（快照 ts 变了）就自动作废，避免拿旧诊断解释新笔迹。 */
 function readAiCache(id,ts){
   try{var c=JSON.parse(localStorage.getItem('tdsat_draft_ai_v1_'+id)||'null');
     /* v2 之前是单遍浅分析，没有正确解法和逐行验算证据；旧缓存直接作废，别拿旧结论糊弄 */
     if(!c||!c.data||!c.model||c.v!==2)return null;
     if(ts&&Number(c.ts||0)<Number(ts))return null;
     return c;
   }catch(e){return null;}
 }
 function clearAiCache(id){try{localStorage.removeItem('tdsat_draft_ai_v1_'+id);}catch(e){}}
 function draftAiHtml(d,model){
   var rec=d.recognized?plainText(d.recognized):'',steps=Array.isArray(d.steps)?d.steps:[],fixes=Array.isArray(d.fixes)?d.fixes:[];
   var lines=Array.isArray(d.lines)?d.lines:[],canon=Array.isArray(d.canonical)?d.canonical:[];
   var ETT={setup:TT('建模/列式错','setup'),algebra:TT('代数变形错','algebra'),arithmetic:TT('算术计算错','arithmetic'),concept:TT('概念理解错','concept'),reading:TT('看错题/抄错数','reading'),units:TT('单位错','units'),none:TT('没有可见错误','no visible error')};
   var h='<div class="draft-ai-head"><b>'+TT('AI 草稿诊断','AI scratch-work review')+'</b><span>'+(d.confidence!=null?TT('置信度 ','Confidence ')+Math.round(Number(d.confidence)*100)+'%':'')+(d.verified?TT(' · 两轮复核',' · cross-checked'):TT(' · 单遍',' · single pass'))+'</span></div>';
   if(canon.length){
     h+='<div class="dai-sec dai-canon"><span>'+TT('正确解法（模型先独立做一遍）','Correct solution (solved independently first)')+'</span><ol class="dai-steps">'+canon.map(function(c){return '<li class="ok"><i>✓</i><span>'+esc(plainText(c))+'</span></li>';}).join('')+'</ol>'+(d.canonical_answer?'<p class="dai-answer">'+TT('答案：','Answer: ')+esc(plainText(d.canonical_answer))+'</p>':'')+'</div>';
   }
   if(rec)h+='<div class="dai-sec"><span>'+TT('识别出的笔迹','What the AI read')+'</span><p>'+esc(rec)+'</p></div>';
   if(lines.length){
     h+='<div class="dai-sec"><span>'+TT('逐行验算（不是看像不像，是每行重算）','Line-by-line audit (each line recomputed)')+'</span><ol class="dai-steps">'+lines.map(function(st,i){var v=String(st.verdict||'');var mark=v==='first_error'?'✗':(v==='ok'?'✓':'?');
       return '<li class="'+esc(v)+'"><i>'+mark+'</i><span><b>'+(st.n||i+1)+'.</b> '+esc(plainText(st.written||st.read||''))+(st.check?'<em class="dai-check">'+esc(plainText(st.check))+'</em>':'')+'</span></li>';}).join('')+'</ol></div>';
   }else if(steps.length){
     h+='<div class="dai-sec"><span>'+TT('步骤拆解','Step-by-step')+'</span><ol class="dai-steps">'+steps.map(function(st){var v=String(st.verdict||'');var mark=v==='first_error'?'✗':(v==='ok'?'✓':'?');return '<li class="'+esc(v)+'"><i>'+mark+'</i><span>'+esc(plainText(st.step))+'</span></li>';}).join('')+'</ol></div>';
   }
   if(d.first_error)h+='<div class="dai-error"><span>'+TT('第一处做错的地方','First wrong step')+(d.error_type?' · '+esc(ETT[d.error_type]||d.error_type):'')+'</span><p>'+esc(plainText(d.first_error))+'</p></div>';
   else if(d.error_type==='none'||d.verified)h+='<div class="dai-sec dai-ok"><span>'+TT('结论','Verdict')+'</span><p>'+TT('可见步骤没有算错；如果最终答案不对，问题多半在没写出来的步骤或抄题。','No visible step is invalid; if the final answer is wrong, the issue is likely a missing step or a misread.')+'</p></div>';
   if(d.why)h+='<div class="dai-sec"><span>'+TT('为什么会错（具体到这一步）','Why it went wrong (at this exact step)')+'</span><p>'+esc(plainText(d.why))+'</p></div>';
   if(fixes.length)h+='<div class="dai-sec dai-fix"><span>'+TT('改进方向（能立刻执行）','What to change (executable now)')+'</span><ul>'+fixes.map(function(f){return '<li>'+esc(plainText(f))+'</li>';}).join('')+'</ul></div>';
   if(d.next_check)h+='<div class="dai-next"><span>'+TT('下次做题前默念一句','Say this before the next question')+'</span><p>'+esc(plainText(d.next_check))+'</p></div>';
   if(d.limits)h+='<div class="dai-sec dai-limits"><span>'+TT('这次判断的边界','What this diagnosis could not verify')+'</span><p>'+esc(plainText(d.limits))+'</p></div>';
   h+='<small class="dai-model">'+TT('视觉模型：','Vision model: ')+esc(model||'')+TT(' · 草稿图从云端读取，只用于本次分析，题目原图不会上传。',' · the scratch image is read from the cloud only for this review; the question image is never uploaded.')+'</small>';
   return h;
 }

 function render(){
   renderHero();
   /* 全库 0 条错题：整页只留一句空状态，别拿四张 0 卡 + 筛选条 + 薄弱点凑版面 */
   var totallyEmpty=!all.length;
   ['overview','unitFilter','weakPanel','resultCount'].forEach(function(id){var e=document.getElementById(id);if(!e)return;
     /* hidden 属性会被 .wrong-overview{display:grid} 这类类规则压回可见，这里直接改 display */
     if(id==='unitFilter'){if(e.parentElement)e.parentElement.style.display=totallyEmpty?'none':'';}
     else if(e.style)e.style.display=totallyEmpty?'none':'';
   });
   var heroGrid=document.getElementById('wrongHero'); if(heroGrid&&heroGrid.style&&totallyEmpty)heroGrid.style.display='none';
   /* 全库 0 条错题时，主 CTA 是空态卡里的「开始真题练习」；
     「图片识别导入」这时只是备选，降成线框按钮，工具栏也放平，同屏别两颗实心蓝抢注意力。 */
   var impBar=document.getElementById('importBar');
   if(impBar&&impBar.classList)impBar.classList[totallyEmpty?'add':'remove']('is-quiet');
   var impBtn=document.getElementById('btnImgImport');
   if(impBtn&&impBtn.classList){if(totallyEmpty)impBtn.classList.remove('primary');else impBtn.classList.add('primary');}
   var rows=activeUnit?all.filter(function(x){return x.q.unit===activeUnit;}):all;
   var byTopic={};rows.forEach(function(x){if(x.corrected)return;var k=topic(x.q);byTopic[k]=(byTopic[k]||0)+1;});
   var weak=Object.keys(byTopic).map(function(k){return{k:k,n:byTopic[k]};}).sort(function(a,b){return b.n-a.n;});
   document.getElementById('overview').innerHTML=A.UNITS.map(function(u){var n=all.filter(function(x){return x.q.unit===u.id&&!x.corrected;}).length;
     return'<button class="unit-stat'+(activeUnit===u.id?' on':'')+'" data-unit="'+u.id+'"><span>'+TT('单元 ','Unit ')+u.id+'</span><b>'+n+'</b><small>'+unitName(u)+'</small></button>';}).join('');
   document.getElementById('unitFilter').innerHTML='<button class="filter-btn'+(!activeUnit?' on':'')+'" data-unit="0">'+TT('全部错题','All mistakes')+'</button>'+A.UNITS.map(function(u){return'<button class="filter-btn'+(activeUnit===u.id?' on':'')+'" data-unit="'+u.id+'">'+TT('单元 ','Unit ')+u.id+'</button>';}).join('');
   document.getElementById('resultCount').textContent=TT('显示 '+rows.length+' 道 · 含历史错题与已订正记录','Showing '+rows.length+' · past and corrected records included');
   /* 隐去提示：悄悄藏数据比不藏更糟，随时给回退入口。 */
   (function(){
     var cntEl=document.getElementById('resultCount');if(!cntEl||!cntEl.parentNode)return;
     var noteEl=document.getElementById('ignoredNote');
     if(!noteEl){noteEl=document.createElement('span');noteEl.id='ignoredNote';noteEl.style.cssText='margin-left:10px;font-size:12px;color:#6b7280';cntEl.parentNode.appendChild(noteEl);}
     var n=Object.keys(readIgnore()).length;
     var parts=[];
     if(lastOthers)parts.push('<span style="color:#b45309">'+TT('另有 '+lastOthers+' 条来自其他登录账号 · 不显示',''+lastOthers+' from another account · hidden')+'</span>');
     if(n)parts.push('<a href="#" data-ignore-restore="1" style="color:#2563eb">'+TT('已隐去 '+n+' 条 · 全部恢复', n+' hidden · restore all')+'</a>');
     noteEl.innerHTML=parts.join('<span style="margin:0 6px">·</span>');
   })();
   document.getElementById('weakPanel').innerHTML=weak.length?'<div><h2>'+TT('优先补强','Focus here')+'</h2><p>'+weak.slice(0,3).map(function(w){return'<span class="weak-topic">'+esc(w.k)+' · <em>'+w.n+TT(' 道错题',' missed')+'</em></span>';}).join('')+'</p><small>'+esc(REVIEW[activeUnit||weak.length&&rows.find(function(x){return topic(x.q)===weak[0].k;}).q.unit]||REVIEW[1])+'</small></div>':'<div><h2>'+TT('薄弱点','Weak spots')+'</h2><p class="muted">'+TT('当前范围没有待订正错题。','Nothing to fix in this range.')+'</p></div>';
   var importedHtml=importedGroupHtml();
   if(!rows.length){document.getElementById('wrongList').innerHTML='<div class="empty-panel"><svg class="empty-art" width="112" height="96" viewBox="0 0 112 96" fill="none" aria-hidden="true"><rect x="30" y="10" width="52" height="66" rx="11" fill="#f4f9ff" stroke="#cfe0f8" stroke-width="1.5"/><path d="M42 30h28M42 41h28M42 52h17" stroke="#dde9f9" stroke-width="1.6"/><circle cx="78" cy="68" r="17" fill="#eaf2ff" stroke="#cfe0f8" stroke-width="1.5"/><path d="m71 68 4.6 4.6L85 63" stroke="#4d84ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><h2>'+(all.length?TT('该单元暂无错题记录','No mistakes in this unit yet'):(importedHtml?'题库里还没有错题':'还没有错题记录'))+'</h2><p>'+(importedHtml?'下面是你导入的错题；做真题或抽查答错的题也会记到这里。':'完成真题练习、单元抽查或模考后，错题会自动汇总到这里。')+'</p><a class="btn primary" href="drill.html">开始真题练习</a></div>'+importedHtml;return;}
   var html='';A.UNITS.forEach(function(u){var list=rows.filter(function(x){return x.q.unit===u.id;});if(!list.length)return;
     html+='<section class="wrong-unit"><h2>'+TT('单元 ','Unit ')+u.id+' · '+esc(u.cn)+'<span>'+list.length+TT(' 道',' missed')+'</span></h2>'+list.map(function(x){var q=x.q,a=analysis(x),sec=q.section||'L'+q.unit;
       return'<article class="wrong-card'+(x.corrected?' corrected':'')+'"><div class="wrong-card-head"><b>'+esc((q.origin==='jiangyi'&&window.TD_JY)?window.TD_JY.sourceLabel(q):TT(sec+' · 第 '+(q.no||'—')+' 题', sec+' · Q'+(q.no||'—')))+'</b><span>'+esc(x.sources.join(' / '))+(x.date?' · '+esc(fmtDate(x.date)):'')+((x.attempts>1)?TT(' · '+x.attempts+' 次记录',' · '+x.attempts+' attempts'):'')+(x.corrected?TT(' · 已在练习中订正',' · corrected in practice'):'')+'</span></div>'+
       figHtml(q)+
       '<p class="wrong-stem">'+mathfmt(plainText((T[q.id]||{}).stem||q.stem||TT('题干文字暂缺。','Question text unavailable.')).trim())+'</p>'+
       '<div class="answer-compare"><div><span>'+TT('你的答案','Your answer')+'</span><b class="your-answer">'+mathfmt(answerLabel(x,false))+'</b></div><div><span>'+TT('正确答案','Correct answer')+'</span><b>'+mathfmt(answerLabel(x,true))+'</b></div></div>'+
       '<div class="cause-box"><b>'+esc(a.title)+'</b><p>'+esc(a.detail)+'</p></div>'+
       draftBlock(q,x)+
       '<div class="wrong-card-foot"><span>'+TT('薄弱点：','Weak spot: ')+esc(topic(q))+'</span>'+
       '<button type="button" class="link-btn" data-ignore="'+esc(q.id)+'" title="'+TT('这条不是我做的，从错题本里隐去（不改成绩）','Hide this record — it is not mine (grades untouched)')+'">'+TT('不是我的错题','Not mine')+'</button>'+
       '<a class="btn sm" href="'+drillLink(q)+'">'+TT('回到本题重练','Redo this question')+'</a></div></article>';}).join('')+'</section>';});
   document.getElementById('wrongList').innerHTML=html+importedHtml;
   paintVecCards(document);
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
   draftPhotoInput.type='file';draftPhotoInput.accept='image/*';draftPhotoInput.id='draftPhotoFile';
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
           var sc=Math.min(1,1200/im.width,1600/im.height),w=Math.max(1,Math.round(im.width*sc)),h=Math.max(1,Math.round(im.height*sc));
           var cv=document.createElement('canvas');cv.width=w;cv.height=h;var cx=cv.getContext('2d');
           cx.fillStyle='#fff';cx.fillRect(0,0,w,h);cx.drawImage(im,0,0,w,h);
           var data=cv.toDataURL('image/jpeg',0.78),ts=Date.now();
           var meta={id:qid,ts:ts,n:0,pts:0,bbox:[0,0,100,100],source:'upload'};
           clearAiCache(qid);
           if(window.TD_DRAFT_CLOUD&&TD_DRAFT_CLOUD.put){
             TD_DRAFT_CLOUD.put(qid,data,meta,{force:true}).then(function(){
               var q=all.filter(function(it){return it.q.id===qid;})[0]||null;
               if(q)hydrateDraft(q.q,true);
             });
           }else{
             localStorage.setItem('tdsat_draft_v1_'+qid,data);
             var idx=[];try{idx=JSON.parse(localStorage.getItem('tdsat_draft_index_v1')||'[]');}catch(e){}
             if(!Array.isArray(idx))idx=[];
             idx=idx.filter(function(x){return x&&x.id!==qid;});idx.push(meta);
             while(idx.length>40){try{localStorage.removeItem('tdsat_draft_v1_'+idx[0].id);localStorage.removeItem('tdsat_draft_ai_v1_'+idx[0].id);}catch(e){}idx.shift();}
             localStorage.setItem('tdsat_draft_index_v1',JSON.stringify(idx));
             var y=window.scrollY;all=collect();render();window.scrollTo(0,y);
           }
         }catch(e){alert(TT('照片保存失败：本机存储空间可能不足','Could not save the photo: local storage may be full'));}
       };
       im.onerror=function(){alert(TT('照片读取失败，换一张试试','Could not read the photo — try another'));};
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
   var si=e.target.closest('[data-draft-signin]');
   if(si){var sb=si.closest('[data-qid]');
     /* 登录会整页跳走，先把「回来要分析哪道题」记下来；回来自动展开并跑完，不用再点一遍 */
     try{if(sb&&sb.dataset.qid)localStorage.setItem('tdsat_draft_pending_ai',sb.dataset.qid);}catch(err){}
     if(window.TD_IMG_IMPORT&&TD_IMG_IMPORT.cloudSignIn)TD_IMG_IMPORT.cloudSignIn();
     else if(window.TD_DRAFT_CLOUD&&TD_DRAFT_CLOUD.signIn)TD_DRAFT_CLOUD.signIn();
     else if(window.TD_IMG_IMPORT&&TD_IMG_IMPORT.open)TD_IMG_IMPORT.open();return;}
   var retry=e.target.closest('[data-draft-retry]');
   if(retry){var rq=retry.closest('[data-qid]')&&retry.closest('[data-qid]').dataset.qid||'';var rec=all.filter(function(it){return it.q.id===rq;})[0]||null;if(rec)hydrateDraft(rec.q,true);return;}
   var add=e.target.closest('[data-draft-add]');
   if(add){draftPhotoQid=add.closest('[data-qid]')&&add.closest('[data-qid]').dataset.qid||'';var inp=ensurePhotoInput();inp.value='';inp.click();return;}
   var del=e.target.closest('[data-draft-del]');
   if(del){var dbox=del.closest('.draft-review');if(!dbox)return;
     if(!confirm(TT('删除这张草稿照片？云端副本和本机缓存都会删，换设备也看不到了。','Remove this draft photo? The cloud copy and local cache will both be deleted.')))return;
     var dq=dbox.dataset.qid;
     clearAiCache(dq);
     if(window.TD_DRAFT_CLOUD&&TD_DRAFT_CLOUD.remove){
       TD_DRAFT_CLOUD.remove(dq).then(function(){
         var q=all.filter(function(it){return it.q.id===dq;})[0]||null;
         var slot=findDraftSlot(dq);
         if(slot&&q)slot.outerHTML=draftAddRow(q.q);else if(q)hydrateDraft(q.q,true);
       });
     }else{
       try{localStorage.removeItem('tdsat_draft_v1_'+dq);localStorage.removeItem('tdsat_draft_ai_v1_'+dq);var ix=JSON.parse(localStorage.getItem('tdsat_draft_index_v1')||'[]');if(Array.isArray(ix))localStorage.setItem('tdsat_draft_index_v1',JSON.stringify(ix.filter(function(x){return x&&x.id!==dq;})));}catch(e){}
       var dy=window.scrollY;all=collect();render();window.scrollTo(0,dy);
     }
     return;}
   var open=e.target.closest('[data-draft-open]');
   if(open){var ob=open.closest('.draft-review'),on=false;
     if(ob){on=ob.classList.toggle('expanded');ob.querySelectorAll('[data-draft-open]').forEach(function(b){b.setAttribute('aria-expanded',on?'true':'false');});
       /* 已登录且还没诊断过：展开即自动跑一次，不用再点按钮才动 */
       setTimeout(function(){paintVecCards(document);},0);
       var ab=ob.querySelector('[data-draft-ai]'),ao=ob.querySelector('.draft-ai');
       if(on&&ab&&!ab.disabled&&(!ao||ao.hidden)&&!readAiCache(ob.dataset.qid)&&window.TD_IMG_IMPORT&&TD_IMG_IMPORT.isSignedIn){
         TD_IMG_IMPORT.isSignedIn().then(function(yes){if(yes)ab.click();});
       }
     }
     return;}
   var ai=e.target.closest('[data-draft-ai]');
   if(!ai)return;
   var box=ai.closest('.draft-review'),status=box&&box.querySelector('.draft-status'),out=box&&box.querySelector('.draft-ai');
   if(!box||ai.disabled)return;
   var q=null;try{q=all.filter(function(it){return it.q.id===box.dataset.qid;})[0]||null;}catch(err){}
   var img=box.querySelector('.draft-shot img'),data=img?img.getAttribute('src'):'';
   if(!data){status.textContent=TT('草稿图片读取失败','Could not read the draft image');return;}
   if(!window.TD_DRAFT_AI){status.textContent=TT('分析模块还没加载好，请刷新后重试','The analysis module is still loading — refresh and try again');return;}
   ai.disabled=true;status.textContent=TT('正在读你的草稿……','Reading your scratch work…');out.hidden=true;
   var meta=(window.ScratchPad&&window.ScratchPad.draftMeta)?window.ScratchPad.draftMeta(box.dataset.qid):null;
   var metaText=meta?(meta.n+' strokes / '+meta.pts+' points / bbox '+meta.bbox.join(',')):'';
   var lang=(window.TDI18n&&TDI18n.get&&TDI18n.get()==='en')?'en':'zh';
   window.TD_DRAFT_AI.analyze({image:data,stem:(T[box.dataset.qid]||{}).stem||(q&&q.q.stem)||'',choices:q?choiceLines(q.q):'',hint:q?bankHint(q.q):'',correct:q?answerLabel(q,true):'',given:q?answerLabel(q,false):'',topic:q?topic(q.q):'',meta:metaText,lang:lang,onStage:function(msg){if(msg)status.textContent=msg;}}).then(function(r){
     status.textContent='';out.hidden=false;out.innerHTML=draftAiHtml(r.data,r.model);
     try{localStorage.setItem('tdsat_draft_ai_v1_'+box.dataset.qid,JSON.stringify({v:2,ts:(meta&&meta.ts)||Date.now(),model:r.model,data:r.data}));}catch(e){}
   }).catch(function(err){
     var msg=(window.TD_DRAFT_AI.describeError?window.TD_DRAFT_AI.describeError(err):'')||err.message||TT('分析失败，请稍后重试','Analysis failed — try again');
     var code=err&&err.error&&err.error.code;
     status.textContent=code==='cloud_login_required'?'':msg;out.hidden=false;
     out.innerHTML=code==='cloud_login_required'
       ? '<div class="dai-sec dai-offline"><span>'+TT('AI 诊断必须先登录云端','Sign in to run the cloud review')+'</span><p>'+TT('这份诊断不靠本地猜测：草稿在云端，登录后由线上视觉模型逐行读图、验算并复核。','This review is not guessed locally: the draft is in the cloud, and the online vision model reads, recomputes and cross-checks it after you sign in.')+'</p><button type="button" class="btn sm" data-draft-signin="1">'+TT('登录云端账号','Sign in to cloud account')+'</button></div>'
       : '<div class="dai-sec dai-offline"><span>'+TT('云端诊断没有跑起来','The cloud review did not start')+'</span><p>'+esc(msg)+'</p><p class="dai-note">'+TT('这里不会用本地假分析顶替；确认网络和云端额度后再点一次。','No local fake review will be substituted; check the network and cloud quota, then try again.')+'</p></div>';
   }).then(function(){ai.disabled=false;});
 });
 document.addEventListener('click',function(e){var b=e.target.closest('[data-unit]');if(!b)return;
   activeUnit=+b.dataset.unit;var p=activeUnit?'?unit='+activeUnit:'';history.replaceState(null,'','wrong.html'+p);render();});
 render();
 /* 登录回来：只恢复用户刚才点过的那道题，不把整页所有草稿都烧一遍模型 */
 function resumePendingAi(){ resumePendingAiTry(0); }
 function resumePendingAiTry(tries){
   tries=tries||0;
   var qid='';try{qid=localStorage.getItem('tdsat_draft_pending_ai')||'';}catch(e){}
   if(!qid||!window.TD_IMG_IMPORT||!TD_IMG_IMPORT.isSignedIn)return;
   TD_IMG_IMPORT.isSignedIn().then(function(yes){
     if(!yes){if(tries<2)setTimeout(function(){resumePendingAiTry(tries+1);},900);return;}
     var q=null;try{q=all.filter(function(it){return it.q.id===qid;})[0]||null;}catch(err){}
     var slot=findDraftSlot(qid);
     /* 登录回来时首屏按「未登录」画的是补传行：要重取一次云端，不能只找现成卡片 */
     if(q&&(!slot||slot.classList.contains('draft-add-row')||slot.classList.contains('is-loading'))){
       hydrateDraft(q.q,true);
       if(tries<4)setTimeout(function(){resumePendingAiTry(tries+1);},700);
       return;
     }
     var box=document.querySelector('.draft-review[data-qid="'+qid.replace(/"/g,'\\"')+'"]');
     if(!box){if(tries<4)setTimeout(function(){resumePendingAiTry(tries+1);},700);return;}
     try{localStorage.removeItem('tdsat_draft_pending_ai');}catch(e){}
     if(box.querySelector('.draft-ai')&&!box.querySelector('.draft-ai').hidden)return;
     if(!box.classList.contains('expanded'))box.querySelector('[data-draft-open]').click();
     box.scrollIntoView({block:'center',behavior:'smooth'});
   }).catch(function(){if(tries<2)setTimeout(function(){resumePendingAiTry(tries+1);},900);});
 }
 setTimeout(resumePendingAi,900);
/* 后台上传完成：把这道题从「待上传」换成「云端已保存」，用户不用刷新 */
window.addEventListener('td-draft-cloud',function(e){
  var qid=e&&e.detail&&e.detail.qid;
  if(!qid)return;
  var q=null;try{q=all.filter(function(it){return it.q.id===qid;})[0]||null;}catch(err){}
  if(q)hydrateDraft(q.q,true);
});
 /* 慢网兜底：defer 链很长，首屏可能读完题库前就渲染，错题本会先呈现空白。
    load 之后再自检一次，空了就重算一遍，避免学生以为错题被清空。 */
 window.addEventListener('load',function(){
   setTimeout(function(){
     if(!all.length){ all=collect(); if(all.length) render(); }
   },600);
 });
 /* 切语言重画一次：错因说明是渲染时按当时的语言拼好的字符串，
   不重画的话切到英文仍留着上一轮的中文诊断。 */
 window.addEventListener('td-lang-change',function(){ try{ all=collect(); render(); }catch(e){} });
})();
