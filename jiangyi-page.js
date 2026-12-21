/* 讲义复习 · 页面控制器（只读 window.TD_JY，数据/状态全在 jiangyi-core.js） */
(function () {
  'use strict';
  var J = window.TD_JY, A = window.TD_APP;
  var els = {};
  ['jyBoards', 'jyBoardCards', 'jyDataNotice', 'jySections', 'jyCrumb', 'jyBoardTitle', 'jyBoardLead',
    'jySectionList', 'jyGroupList', 'jyQuiz', 'jyCurrent', 'jyBackList', 'jyNumber', 'jyPosition', 'jySaveStatus',
    'jyStem', 'jyFigure', 'jyAnswerArea', 'jyFooterSection', 'jyPrev', 'jyNext', 'jySubmit',
    'jyResult', 'jyResultTitle', 'jyResultAccuracy', 'jyResultFraction', 'jyResultWrong', 'jyResultBack']
    .forEach(function (id) { els[id] = document.getElementById(id); });

  var boardId = null, section = null, index = 0;
  /* 选项表格：data/jiangyi.js 里的 choiceTables（每题最多四张）目前 core 归一化时会丢掉，
     这里直接按 id 去读原始 JY_BANK 拿回来。等编程者把这一行挪进 core 的 normalize，
     块可直接删掉，不影响渲染。（「表是选项」的题：JY1-042 p32 #3） */
  var RAW = {};
  (window.JY_BANK || []).forEach(function (r) { if (r && r.id) RAW[r.id] = r; });
  function choiceTablesOf(q) {
    var raw = q && RAW[q.id];
    return raw && Array.isArray(raw.choiceTables) ? raw.choiceTables : null;
  }
  var VIEWS = ['jyBoards', 'jySections', 'jyQuiz', 'jyResult'];
  function esc(s) { return A && A.esc ? A.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  }); }
  function show(id) {
    VIEWS.forEach(function (v) { els[v].hidden = v !== id; });
    if (id !== 'jyQuiz') window.scrollTo(0, 0);
  }
  function title(t) { document.title = 'SAT Math · ' + t; }

  /* P1-A：轻提示（复用 bluebook.css 的 #toast 样式，2.6s 自动消失，不挡列表） */
  function jyToast(msg) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(jyToast._t);
    jyToast._t = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  /* 答题写盘失败不能在界面上假装已保存：答案还在内存里，刷新就丢。 */
  function commitAnswer(q, v) {
    /* 这里原来直接再调一次自己（无限递归 → 点选项只换来一个栈溢出），
       讲义做题等于点不动。真正的落盘交给 TD_JY.answerQ，返回值是判对错结果。 */
    var correct = J.answerQ(q, v);
    if (J.saveFailed && J.saveFailed()) jyToast('答案保存失败：本地存储不可写，刷新后本题会丢失');
    return correct;
  }

  /* 输入框里的字只有点「确定」/回车才落盘，但状态条写的是「作答自动保存」：
     点「下一题」直接重渲染，屏幕上的答案无声消失，交卷时还被算成未作答。
     切题、交卷、失焦、页面隐藏时都先把当前可见输入值写回存储。 */
  /* 存档里的值算不算「真的答了」：选项是字母、填空是数字，只有逗号/负号/
     斜杠的串是 UI 点确定留下的空壳，按空白处理。 */
  function hasAnswerChars(v) {
    return /[A-Za-z0-9]/.test(String(v == null ? '' : v));
  }
  function usableAnswer(v) {
    /* 只打了负号/小数点/斜杠就切题的人不该被记成答错：这些不是答案，是打到一半。 */
    return /[0-9]/.test(String(v == null ? '' : v));
  }
  /* 双空题：一空有数字、另一空是空的，不算作答（和模考页的「两空都填完才算作答」同一句口径）。
     半截答案既不该被记成答错，也不该把之前填好的完整答案覆盖掉。 */
  function multiMissing(vals) {
    if (!vals || vals.length < 2) return false;
    var any = false, empty = false;
    vals.forEach(function (x) { if (usableAnswer(x)) any = true; else empty = true; });
    return any && empty;
  }
  function syncVisibleAnswer() {
    if (!J || reviewRec) return;
    var cur = qs[index]; if (!cur || cur.type !== 'grid') return;
    var boxes = els.jyAnswerArea.querySelectorAll('.jyGridInput');
    var old = J.answerOf(cur.id);
    var oldV = old && old.v != null ? String(old.v) : '';
    if (boxes.length) {
      var vals = [].slice.call(boxes).map(function (n) { return n.value.trim(); });
      if (multiMissing(vals)) { jyToast(TT('还有一空没填；两空都填完才算作答', 'One box is still empty; both boxes are required.')); return; }
      if (!usableAnswer(vals.join(''))) return;
      var joined = vals.join(', ');
      if (joined !== oldV) commitAnswer(cur, joined);
      return;
    }
    var one = document.getElementById('jyGridInput');
    if (!one) return;
    var v = one.value.trim();
    if (usableAnswer(v) && v !== oldV) commitAnswer(cur, v);
  }

  /* ---------- 四个子板块 ---------- */
  var JY_ARROW = '<svg class="entry-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  /* 界面当前语言：英文模式下卡片别拼出「0/6 节」这种中英混排。 */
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
  /* 讲义结果页一直是中文硬编码：英文界面答完一节，结果页会突然整页中文
     （结果/题答对/错题/你的答案）。这里统一按界面语言出。 */
  function TT(zh, en) { return isEn() ? en : zh; }
  /* 双空填空题的正确答案是照抄答案页原文（「第一空 250，第二空 123.5」），
     英文界面直接印出来就是一行中文。词典里只有「第一空/第二空」两个词条，
     整串查不到，所以这里按词替换一次，并把全角逗号收成英文逗号。 */
  function ansTxt(s) {
    var I = window.TDI18n;
    return (I && I.ans) ? I.ans(s) : String(s == null ? '' : s);
  }
  /* 四个板块的一句话范围：首屏只有四个名字时，用户不知道「高等数学」里有什么。 */
  var JY_BLURB = {
    JY1: '线性方程、函数图像、不等式与绝对值',
    JY2: '比例、百分比、单位换算与统计图表',
    JY3: '二次方程、指数函数、根式与多项式',
    JY4: '直线、圆、三角形与三角函数'
  };
  function renderBoards() {
    var list = J.allStats();
    els.jyBoardCards.innerHTML = list.map(function (st) {
      /* 磁贴只留中文标题 + 细箭头；未录入板块挂灰胶囊，不显示进度条/题量口径 */
      if (!st.dataReady) {
        return '<button type="button" class="entry-tile jy-board-card is-empty" data-board="' + st.board + '">' +
          '<b>' + esc(st.cn) + '</b><span class="tile-empty-badge">待录入</span></button>';
      }
      /* 卡上带「已交几节 / 共几节」：首屏只有四个板块名，看不出进度；
         单位按当前界面语言给，英文模式下不能留个中文「节」。
         进度用一条细进度条表达（已完成占比），不再排一竖列小方块。 */
      var pct = st.sections ? Math.round((st.completeSections / st.sections) * 100) : 0;
      return '<button type="button" class="entry-tile jy-board-card" data-board="' + st.board + '">' +
        '<b>' + esc(st.cn) + '</b>' +
        '<span class="jy-board-desc">' + esc(JY_BLURB[st.board] || '') + '</span>' +
        '<span class="jy-card-meta">' + st.completeSections + '/' + st.sections +
        (isEn() ? ' sections' : ' 节') + '</span>' +
        '<span class="jy-card-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' + JY_ARROW + '</button>';
    }).join('');
    els.jyBoardCards.querySelectorAll('[data-board]').forEach(function (b) {
      b.addEventListener('click', function () { openBoard(b.dataset.board); });
    });
    els.jyDataNotice.hidden = list.some(function (s) { return s.dataReady; }) || false;
    title('讲义复习');
    show('jyBoards');
  }

  function openBoard(id) {
    boardId = id; section = null;
    var b = J.board(id);
    els.jyCrumb.textContent = '讲义复习 › 单元 ' + b.unit;
    els.jyBoardTitle.textContent = b.cn + ' · 单元 ' + b.unit;
    els.jyBoardLead.textContent = '';
    els.jyBoardLead.hidden = true;
    var secs = J.sectionsOf(id);
    var g = J.groupStats(id);
    if (g && g.total) {
      els.jyGroupList.hidden = false;
      els.jyGroupList.innerHTML = '<div class="entry-tile-grid jy-group-grid">' +
        '<button type="button" class="entry-tile" data-group="' + g.key + '">' +
        '<b>' + esc(g.label) + '</b>' + JY_ARROW + '</button></div>';
      els.jyGroupList.querySelector('[data-group]').addEventListener('click', function () {
        openSection(id, this.dataset.group);
      });
    } else { els.jyGroupList.hidden = true; els.jyGroupList.innerHTML = ''; }
    els.jySectionList.innerHTML = secs.length ? secs.map(function (s) {
      var x = J.stats(id, s);
      if (!x.total) {
        /* 0 题小节是禁用态、不是链接。悬停无高亮/无浮起、无手型光标；右侧「待录入」徽标。
           误点只弹轻提示，绝不进做题页。 */
        return '<div class="tile-section drill-section-row tile-sm is-empty" data-empty="1" aria-disabled="true">' +
          '<span class="tile-code">' + esc(s) + '</span>' +
          '<span class="tile-name">' + esc(x.cn || '未命名小节') + '</span>' +
          '<span class="tile-empty-badge">待录入</span></div>';
      }
      var sub = J.submittedOf(s);
      var state = sub ? 'is-done' : (x.answered ? 'is-active' : 'is-new');
      var tier = x.total >= 20 ? 'tile-lg' : x.total >= 10 ? 'tile-md' : 'tile-sm';
      var deep = 'jiangyi.html?b=' + encodeURIComponent(id) + '&s=' + encodeURIComponent(s);
      return '<a class="tile-section drill-section-row ' + tier + ' ' + state + '" href="' + esc(deep) + '" data-sec="' + esc(s) + '"' + (sub ? ' data-result="1"' : '') + '>' +
        '<span class="tile-code">' + esc(s) + '</span>' +
        '<span class="tile-name">' + esc(x.cn || '未命名小节') + '</span>' +
        '<span class="tile-state ' + state + '">' + (state === 'is-done' ? '已完成' : state === 'is-active' ? '进行中' : '未开始') + '</span></a>';
    }).join('') : '<p class="jy-empty">该板块暂无小节数据。</p>';
    els.jySectionList.querySelectorAll('[data-sec]').forEach(function (a) {
      a.addEventListener('click', function (e) { e.preventDefault(); openSection(id, a.dataset.sec); });
    });
    /* 禁用行单独绑：只弹轻提示，不进 openSection */
    els.jySectionList.querySelectorAll('[data-empty="1"]').forEach(function (row) {
      row.addEventListener('click', function () { jyToast('本节题目尚未录入，先在题库里补题'); });
    });
    title('讲义复习 · ' + b.cn);
    show('jySections');
  }

  /* ---------- 做题 ---------- */
  var qs = [];
  /* 只读回看：已交卷小节不再一律挡在门外，而是带着上次的成绩 detail 进来，
     题目照常翻，你的答案高亮、正确答案与对错写在题下，选项点了不写库。 */
  var reviewRec = null, reviewBy = {};
  function openSection(id, sec, at) {
    if (!J) { J = window.TD_JY; if (!J) { jyToast('讲义数据还在加载，稍等一下'); return; } }
    /* 交卷锁定（2026-12 需求）：已交卷的小节不许再改答案，但允许只读回看——
       以前这里直接 return，结果页之外的深链 / 刷新全都停在提示上，整节题目
       再也打不开。 */
    var sub = J.submittedOf ? J.submittedOf(sec) : null;
    if (sub) {
      reviewRec = (J.resultOf && J.resultOf(id, sec)) || null;
      /* 老记录没有 detail：没有原答案就没有回看的意义，一律退回小节列表并说明，
         绝不进去显示一张空白且点不动的卷子。 */
      if (!reviewRec || !reviewRec.detail || !reviewRec.detail.length) {
        jyToast(TT('本节已交卷，答案已锁定；这一节的逐题记录没有找到，暂时无法回看', 'This section was submitted and locked; its per-question record was not found, so it cannot be reviewed.'));
        openBoard(id);
        return;
      }
    } else reviewRec = null;
    reviewBy = {};
    if (reviewRec) (reviewRec.detail || []).forEach(function (d) { reviewBy[d.uid || d.id] = d; });
    boardId = id; section = sec; qs = J.questionsOf(id, sec);
    var i = Math.min(Math.max(0, at || 0), Math.max(0, qs.length - 1));
    index = i;
    title('讲义复习 · ' + sec + ' ' + ((J.declared(J.board(id).unit, sec) || {}).cn || ''));
    show('jyQuiz');
    renderQ();
  }

  function renderQ() {
    var q = qs[index]; if (!q) return;
    var b = J.board(boardId);
    var secLabel = section === J.TB_GROUP.key ? J.TB_GROUP.label : section + ' ' + ((J.declared(b.unit, section) || {}).cn || '');
    /* 只读回看时后端仍在「作答自动保存」是假的承诺：这一页任何改动都不落盘。 */
    if (els.jySaveStatus) els.jySaveStatus.textContent = reviewRec ? TT('只读回看 · 答案已锁定', 'Read-only · answers locked') : TT('作答自动保存', 'Answers save automatically');
    els.jyCurrent.textContent = 'U' + b.unit + ' ' + b.en + ' · ' + (section === J.TB_GROUP.key ? '教材原题' : section) + (reviewRec ? TT(' · 已交卷回看', ' · submitted (read-only)') : '');
    /* 来源只留页脚这一条：官方讲义写「1.1 · p7 #1」，教材原题写「练习册 P200 #2」 */
    els.jyFooterSection.textContent = q.group === 'textbook' ? J.sourceLabel(q) : secLabel + ' · p' + q.page + ' #' + q.no;
    els.jyBackList.href = '#';
    els.jyNumber.textContent = String(index + 1);
    els.jyPosition.textContent = '第 ' + (index + 1) + ' / ' + qs.length + ' 题';
    /* 教材原题在题卡上保留一枚来源胶囊（练习册原页），窄屏页脚会隐藏来源，靠它兜住 */
    var bookChip = q.group === 'textbook' ? '<span class="jy-book-chip">' + esc(J.sourceLabel(q)) + '</span>' : '';
    els.jyStem.innerHTML = bookChip + fmt(q.stem) + (q.table ? tableHtml(q.table) : '');
    /* 中文页里的英文题干：整页 lang=zh-CN，读屏会按中文声调念数学题。
       和错题页同一个口径：有英文字母且没有汉字才标 en，中文题干不动。 */
    var stemText = String(q.stem == null ? '' : q.stem);
    if (/[A-Za-z]/.test(stemText) && !/[\u3400-\u9fff]/.test(stemText)) els.jyStem.setAttribute('lang', 'en');
    else els.jyStem.removeAttribute('lang');
    /* 单一字段名 figure：值是 JY_FIG 的 spec 键就走矢量重画，是图片路径才当 <img> */
    var fk = q.figure || null;
    if (fk && window.JY_FIG && window.JY_FIG.specs && window.JY_FIG.specs[fk]) {
      els.jyFigure.hidden = false;
      try { els.jyFigure.innerHTML = window.JY_FIG.render(fk); }
      catch (e) { els.jyFigure.innerHTML = '<span class="drill-choice-placeholder">图形暂缺</span>'; }
    } else if (fk) {
      els.jyFigure.hidden = false;
      els.jyFigure.innerHTML = '<img src="' + esc(fk) + '" alt="题目配图" loading="lazy" ' +
        'decoding="async" data-fig-fallback="figure">';
    } else { els.jyFigure.hidden = true; els.jyFigure.innerHTML = ''; }
    var rv = reviewRec ? (reviewBy[q.id] || null) : null;
    var saved = rv ? { v: rv.given } : J.answerOf(q.id), val = saved && (typeof saved.v === 'string' || typeof saved.v === 'number') ? String(saved.v) : '';
    if (q.type === 'mcq') {
      var cts = choiceTablesOf(q);
      els.jyAnswerArea.innerHTML = '<div class="drill-choices" role="group" aria-label="答案选项">' +
        q.choices.map(function (text, i) {
          var L = String.fromCharCode(65 + i);
          var fig = window.TD_CHOICE_FIGURES ? window.TD_CHOICE_FIGURES.resolve(q, L) : null;
          var extra = '', body;
          if (fig && (fig.kind === 'image' || fig.kind === 'vector')) {
            body = fig.html; extra = fig.cls;
          } else if (fig && fig.kind === 'missing') {
            body = fig.html; extra = fig.cls;
          } else {
            /* 选项本身是一张表（原书四张两列表）：渲染真表格，不用扫描裁图；出错退回文字，绝不空屏 */
            body = '<span class="drill-choice-text" lang="en">' + fmt(text) + '</span>';
            if (cts && cts[i]) {
              try { body = '<span class="drill-choice-text drill-choice-table" lang="en">' + choiceTableHtml(cts[i]) + '</span>'; }
              catch (e) { body = '<span class="drill-choice-text" lang="en">' + fmt(text) + '</span>'; }
            }
          }
          return '<button type="button" class="drill-choice' + extra + (val.toUpperCase() === L ? ' on' : '') +
            '" data-choice="' + L + '" aria-pressed="' + (val.toUpperCase() === L) + '">' +
            '<span class="drill-choice-letter">' + L + '</span>' +
            body + '</button>';
        }).join('') + '</div>';
      els.jyAnswerArea.querySelectorAll('[data-choice]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (reviewRec) { jyToast(TT('本节已交卷，答案已锁定，不能再改', 'This section was submitted — answers are locked.')); return; }
          commitAnswer(q, btn.dataset.choice);
          renderQ();
        });
      });
    } else if (q.values && q.values.length > 1) {
      /* 官方两空 grid-in：原页就是两处下划线，必须两个框，答案串存成“第一空, 第二空” */
      var parts = String(val).split(/[,;]/).map(function (p) { return p.trim(); });
      els.jyAnswerArea.innerHTML = '<div class="jy-grid jy-grid-multi">' +
        q.values.map(function (_, i) {
          var lbl = isEn() ? ('Blank ' + (i + 1)) : (i === 0 ? '第一空' : (i === 1 ? '第二空' : '第' + (i + 1) + '空'));
          return '<span class="jy-grid-label">' + lbl + '</span>' +
            '<input class="jyGridInput" data-box="' + i + '" type="text" inputmode="decimal" ' +
            'aria-label="' + lbl + '" placeholder="' + TT('填写答案', 'Enter answer') + '" value="' + esc(parts[i] || '') + '">';
        }).join('') + '<button class="btn primary" type="button" id="jyGridSet">' + TT('确定', 'Submit') + '</button></div>';
      var boxes = els.jyAnswerArea.querySelectorAll('.jyGridInput');
      boxes.forEach(function (n) { if (window.TDGridKeys) window.TDGridKeys.attach(n, { stack: true }); });
      function commitMulti() {
        var vals = [].slice.call(boxes).map(function (n) { return n.value.trim(); });
        /* 只填了一空：不算作答。旧行为把 "12.5, " 写进存档，交卷时按非空值判错，
           用户只得到「答错了」，看不出是漏填。模考页早就提示，这里补齐同一句。 */
        if (multiMissing(vals)) { jyToast(TT('还有一空没填；两空都填完才算作答', 'One box is still empty; both boxes are required.')); return false; }
        var v = vals.join(', ');
        /* 只点了「确定」什么都没填：不算作答。以前这里把 ", " 写进存档，
           交卷时被当成答错，直接违背「空白题不计入错题」的承诺。 */
        if (!usableAnswer(v)) {
          var had = J.answerOf(q.id);
          if (!had || !String(had.v == null ? '' : had.v).trim()) {
            jyToast(TT('先填答案，再点确定', 'Enter an answer first'));
            return false;
          }
        }
        commitAnswer(q, v);
        return true;
      }
      /* 没通过校验就不重渲染：重渲染会把用户刚打的半截数字一起清掉，
         人会以为「我输入的数字被吃了」。留在框里，改完再点一次即可。 */
      document.getElementById('jyGridSet').addEventListener('click', function () { if (commitMulti()) renderQ(); });
      boxes.forEach(function (n) {
        n.addEventListener('keydown', function (e) { if (e.key === 'Enter') { if (commitMulti()) renderQ(); } });
        n.addEventListener('blur', syncVisibleAnswer);
      });
    } else {
      els.jyAnswerArea.innerHTML = '<div class="jy-grid"><input id="jyGridInput" type="text" inputmode="decimal" ' +
        'aria-label="填写答案" placeholder="填写答案" value="' + esc(val) + '">' +
        '<button class="btn primary" type="button" id="jyGridSet">确定</button></div>';
      var input = document.getElementById('jyGridInput');
      if (input && window.TDGridKeys) window.TDGridKeys.attach(input, { stack: true });
      function commit() {
        if (!usableAnswer(input.value)) {
          var had = J.answerOf(q.id);
          if (!had || !String(had.v == null ? '' : had.v).trim()) {
            jyToast(TT('先填答案，再点确定', 'Enter an answer first'));
            return false;
          }
        }
        commitAnswer(q, input.value);
        return true;
      }
      document.getElementById('jyGridSet').addEventListener('click', function () { if (commit()) renderQ(); });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { if (commit()) renderQ(); } });
      input.addEventListener('blur', syncVisibleAnswer);
    }
    /* 只读回看：输入框锁死、确定按钮拿掉，题下补一行「你的答案 / 正确答案 / 对错」。 */
    if (reviewRec) {
      els.jyAnswerArea.querySelectorAll('input').forEach(function (n) { n.readOnly = true; });
      var setBtn = document.getElementById('jyGridSet'); if (setBtn) setBtn.remove();
      /* 选项在只读页仍要能被看见（用户要对照自己的答案），但不该被读屏器当成
         可再选的单选：标 aria-disabled，点它只给一句锁定提示。 */
      els.jyAnswerArea.querySelectorAll('[data-choice]').forEach(function (n) { n.setAttribute('aria-disabled', 'true'); });
      var g = String((rv && rv.given) || '').trim();
      /* 老记录 detail 没有 answer（submitSection 补 answer 之前存的）：以前这里
         只印「正确答案 —」，明明题库里有答案。按 rv.answer → 题库 answer/values 兜底。 */
      var corr = String((rv && rv.answer) || '').trim();
      if (!corr) corr = String(q.answer != null && String(q.answer).trim() ? q.answer : '').trim();
      if (!corr && q.type === 'grid') corr = String(q.value != null ? q.value : (Array.isArray(q.values) ? q.values.join(', ') : '')).trim();
      var note = document.createElement('p');
      note.className = 'jy-empty';
      corr = ansTxt(corr);
      var gShow = hasAnswerChars(g) ? g : TT('未填', 'blank');
      var gEmpty = !hasAnswerChars(g);
      note.textContent = TT('已交卷 · 只读回看：你的答案 ' + gShow + ' · 正确答案 ' + (corr || '—') + ' · ' + (rv && rv.correct ? '正确' : (gEmpty ? '未作答，不计错' : '答错')),
        'Submitted · read-only: your answer ' + gShow + ' · correct answer ' + (corr || '—') + ' · ' + (rv && rv.correct ? 'correct' : (gEmpty ? 'blank, not counted' : 'wrong')));
      els.jyAnswerArea.appendChild(note);
    }
    els.jySubmit.hidden = !!reviewRec;
    els.jyPrev.disabled = index <= 0;
    els.jyNext.disabled = index >= qs.length - 1;
    J.setCursor(boardId, section, index);
  }
  /* 讲义里的表格题用真表格，不裁扫描页；两种写法都吃：
     [['x','y'],['3','13']…]（题干表 table）与 {head:[…],rows:[…]}（选项表 choiceTables） */
  function tableHtml(t) {
    var rows = Array.isArray(t) ? t : [t.head || []].concat(t.rows || []);
    return '<table class="jy-table">' + rows.map(function (row, i) {
      return '<tr>' + row.map(function (cell) {
        return '<' + (i ? 'td' : 'th') + '>' + esc(cell) + '</' + (i ? 'td' : 'th') + '>';
      }).join('') + '</tr>';
    }).join('') + '</table>';
  }
  /* 选项本身是表时不能把 <table> 塞进 <button>（HTML 内容模型不允许，
     Safari/读屏对按钮里的表结构处理不一致）。用 display:table 的 span 复刻
     x/y 两列表，既保持视觉和读屏行列语义，又是合法的 phrasing content。 */
  function choiceTableHtml(t) {
    var rows = Array.isArray(t) ? t : [t.head || []].concat(t.rows || []);
    return '<span class="td-choice-table" role="table">' + rows.map(function (row, i) {
      return '<span class="td-choice-tr" role="row">' + row.map(function (cell) {
        return '<span class="' + (i ? 'td-choice-td' : 'td-choice-th') + '" role="' +
          (i ? 'cell' : 'columnheader') + '">' + esc(cell) + '</span>';
      }).join('') + '</span>';
    }).join('') + '</span>';
  }
  function fmt(t) {
    return esc(t).replace(/\n/g, '<br>');
  }

  els.jyPrev.addEventListener('click', function () { if (index > 0) { syncVisibleAnswer(); index--; renderQ(); } });
  els.jyNext.addEventListener('click', function () { if (index < qs.length - 1) { syncVisibleAnswer(); index++; renderQ(); } });
  els.jyBackList.addEventListener('click', function (e) { e.preventDefault(); openBoard(boardId); });
  els.jySubmit.addEventListener('click', function () {
    if (!J) { J = window.TD_JY; if (!J) { jyToast('讲义数据还在加载，稍等一下'); return; } }
    /* 交本节会把没答的题按错计入成绩、并锁死本节答案（和交卷一个道理）。
       一题没答时尤其要拦一下：点了「交本节」就直接拿到 0 分 + 满屏错题，
       人以为系统坏了。 */
    /* 没进到某个小节就点交卷（板块页/URL 恢复失败时按钮仍可能被触发）：
       以前会把整板块 49 题当成“本节”交掉，写一条 0/49 的垃圾记录，
       错题页立刻多出几十条「未答」错题。先退回板块页，别写。 */
    if (!boardId || !section) {
      jyToast(TT('先选一个小节再交', 'Pick a section before submitting')); if (boardId) openBoard(boardId); return;
    }
    /* 已交过的小节再点直接退回；没有这道闸，多点一下就是一条重复成绩。 */
    if (J.submittedOf && J.submittedOf(section)) {
      jyToast(TT('本节已交卷，答案只读回看', 'This section is submitted — review is read-only.'));
      return;
    }
    syncVisibleAnswer();
    var qs = J.questionsOf(boardId, section);
    var total = qs.length, unanswered = 0;
    qs.forEach(function (q) {
      var a = J.answerOf(q.id);
      var v = a && (typeof a.v === 'string' || typeof a.v === 'number') ? String(a.v).trim() : '';
      if (!v) unanswered++;
    });
    if (unanswered && !window.confirm(TT('还有 ' + unanswered + ' 题没答（共 ' + total + ' 题）。空白题不得分、不计入错题，本节答案交了就锁定。确定交？',
      unanswered + ' of ' + total + ' questions are blank. Blank answers score 0 and are not counted as mistakes; this section locks after you submit. Submit anyway?'))) return;
    var rec = J.submitSection(boardId, section);
    if (rec) renderResult(rec);
    else jyToast(TT('成绩保存失败：本地存储不可写，请清理空间后重试', 'Could not save: local storage is full or blocked. Clear some space and try again.'));
  });

  /* ---------- 结果 ---------- */
  function renderResult(rec) {
    var b = J.board(rec.board);
    els.jyResultTitle.textContent = (section === J.TB_GROUP.key
      ? J.TB_GROUP.label
      : section + ' ' + ((J.declared(b.unit, section) || {}).cn || '')) + TT(' · 结果', ' · Results');
    els.jyResultAccuracy.textContent = (rec.total ? Math.round(rec.correct / rec.total * 100) : 0) + '%';
    els.jyResultFraction.textContent = rec.correct + ' / ' + rec.total + TT(' 题答对', ' correct');
    /* 未作答不计入错题：和成绩页 / 记录页 / 错题本同一口径。
       空白题 correct=false 但 given 为空，混进「错题」会印成「你的答案 未答」，
       一节全空交上来就成了「错题（9）」——记录页那边却是「错题（0）」。
       老记录没有 given 字段时退回旧口径（全部按错），至少不比原来更差。 */
    var hasGiven = rec.detail.some(function (d) { return Object.prototype.hasOwnProperty.call(d, 'given'); });
    /* 「, 」这种只有分隔符的值是 UI 曾经点确定留下的空值，不是答案：
       按「没有任何数字」判空白，才不会把它算进错题。 */
    var isBlank = function (d) { return hasGiven && !hasAnswerChars(d.given); };
    var wrong = rec.detail.filter(function (d) { return !d.correct && !isBlank(d); });
    var blankN = rec.detail.filter(function (d) { return !d.correct && isBlank(d); }).length;
    els.jyResultWrong.innerHTML = (wrong.length
      ? '<h2 class="drill-group-h">' + TT('错题（' + wrong.length + '）', 'Missed (' + wrong.length + ')') + '</h2>' + wrong.map(function (d) {
          var q = J.BY_ID[d.id];
          return '<div class="jy-result-row"><span class="s">' + esc(J.sourceLabel(q)) + '</span>' +
            '<span>' + TT('你的答案 ', 'Your answer ') + '<b>' + esc(hasAnswerChars(d.given) ? d.given : TT('未答', 'blank')) + '</b>' + TT(' · 正确答案 ', ' · Correct answer ') + '<b>' + esc(ansTxt(q.answer)) + '</b></span></div>';
        }).join('')
      : '<p class="jy-empty">' + (blankN ? TT('本节没有答错的题。', 'No wrong answers in this section.') : TT('本节全对。', 'All correct in this section.')) + '</p>')
      + (blankN ? '<p class="jy-empty">' + TT('另有 ' + blankN + ' 题未作答，不计入错题。', blankN + ' left blank — not counted as mistakes.') + '</p>' : '');
    els.jyResultBack.href = '#';
    els.jyResultBack.onclick = function (e) { e.preventDefault(); openBoard(boardId); };
    title(TT('讲义复习 · ' + section + ' 结果', 'Practice · Section ' + section + ' results'));
    show('jyResult');
  }

  /* ---------- 启动：URL 恢复 ---------- */
  function boot() {
    /* 冷启动兜底：数据/核心脚本偶发晚到（首屏见过 TD_JY 尚未挂载就执行本脚本），
       这时早期 return 会让整页停在“正在载入…”。轮询等它上线再渲染，最多约 10 秒。 */
    if (!window.TD_JY) {
      boot._wait = (boot._wait || 0) + 1;
      if (boot._wait <= 40) { setTimeout(boot, 250); return; }
      els.jyBoardCards.innerHTML = '<p class="jy-empty">讲义题目没有加载成功，刷新页面再试。</p>';
      return;
    }
    J = window.TD_JY; A = A || window.TD_APP;
    var p = new URLSearchParams(location.search);
    var wantBoard = p.get('b'), wantSec = p.get('s'), wantI = parseInt(p.get('i'), 10);
    if (wantBoard && J.board(wantBoard)) {
      var secs = J.sectionsOf(wantBoard);
      /* 裸 ?b=JY4 要给板块总览，否则 JY4 的「教材原题 9 题」组卡永远不出现。 */
      var lastSec = J.state.last && J.state.last.board === wantBoard ? J.state.last.section : null;
      var sec = wantSec && secs.indexOf(wantSec) >= 0 ? wantSec
        : (!isNaN(wantI) && lastSec ? lastSec : null);
      if (sec) return openSection(wantBoard, sec, isNaN(wantI) ? (J.state.last && J.state.last.i) || 0 : wantI - 1);
      return openBoard(wantBoard);
    }
    /* 裸打开（无 ?b=）不再送回练习页：那条路要先下 700KB 题库，
       线上冷启动 3–6 秒；直接进 JY1 只读 180KB 讲义数据。
       深链（?b=JY1&s=..&i=..）照旧直达题目，不跳。 */
    if (!wantBoard) { location.replace('jiangyi.html?b=JY1'); return; }
    renderBoards();
  }
  /* 切语言时重绘当前视图：板块卡的「0/6 节 / 0/6 sections」是 JS 拼出来的，
     i18n 只翻 DOM 现成文本，认不出这串要连单位一起换，切到英文会留下「节」。 */
  window.addEventListener('td-lang-change', function () {
    if (!window.TD_JY) return;
    try {
      if (els.jyBoards && !els.jyBoards.hidden) { renderBoards(); return; }
      if (els.jySections && !els.jySections.hidden) { openBoard(boardId); return; }
      if (els.jyQuiz && !els.jyQuiz.hidden) { renderQ(); }
    } catch (e) {}
  });
  boot();
  window.addEventListener('pagehide', syncVisibleAnswer);
  window.addEventListener('beforeunload', syncVisibleAnswer);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') syncVisibleAnswer(); });
})();
