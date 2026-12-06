/* i18n.js — 全站中英切换
   设计原则：
   1) 中文是默认语言，页面代码里写的都是中文原文；
   2) 英文模式下不重写页面，而是在 DOM 层把「中文文本节点 / placeholder / title / aria-label」
      换成英文，动态渲染出来的新节点由 MutationObserver 补翻，避免逐个改 400 多处调用点；
   3) 认不出来的中文原样保留（宁可不翻，也不乱翻），未覆盖的条目靠后续补字典。
   设置入口在「设置 → 语言」，偏好存 tdsat_lang，只留在这台设备。 */
(function (global) {
  var KEY = 'tdsat_lang';
  var EN = {
    /* 2026-12-02：英文界面巡检发现这些整句没进字典，直接露中文（或被词块替换弄成中英混排）。
       整句映射优先于词块替换，必须进 EN 表而不是 PARTS。 */
    '离线可用': 'Offline',
    '离线缓存保存在这台设备': 'Offline cache stays on this device',
    '计时结构 · 自适应': 'Timed · adaptive',
    '自动保存': 'Saved automatically',
    '从截图补一道错题': 'Add a missed question from a screenshot',
    '上传题目照片，自动认出题干、选项和答案，直接进错题本。': 'Upload a photo — the stem, choices and answer are read automatically and saved to your mistake book.',
    '按单元过一遍核心概念，再做对应小节。卡上的「0/6 节」是已做进度，点进去会按小节顺序排好。': 'Review the core concepts unit by unit, then work through the matching sections. The “0/6 sections” on each card is your progress; tap in and the sections open in order.',
    '线性方程、函数图像、不等式与绝对值': 'Linear equations, graphs of functions, inequalities and absolute value',
    '比例、百分比、单位换算与统计图表': 'Ratios, percentages, unit conversions and statistical charts',
    '二次方程、指数函数、根式与多项式': 'Quadratics, exponential functions, radicals and polynomials',
    '直线、圆、三角形与三角函数': 'Lines, circles, triangles and trigonometry',
    /* 顶部导航 / 模块 */
    'SAT Math · 真题练习': 'SAT Math · Practice',
    'SAT Math · 模考记录': 'SAT Math · Test History',
    'SAT Math · 讲义复习': 'SAT Math · Lecture Review',
    'SAT Math · 错题回顾': 'SAT Math · Wrong Answers',
    '关于本站 · About · SAT Math': 'About · SAT Math',
    '开源许可 · Licenses · SAT Math': 'Licenses · SAT Math',
    '隐私说明 · Privacy Notice · SAT Math': 'Privacy Notice · SAT Math',
    '使用条款 · Terms of Use · SAT Math': 'Terms of Use · SAT Math',
    '离线可用性 · SAT Math': 'Offline availability · SAT Math',
    '找回作答 · SAT Math': 'Recover answers · SAT Math',
    '重置本机 · SAT Math': 'Reset this device · SAT Math',
    '真题练习': 'Practice',
    '单元练习': 'Unit Practice',
    '专项训练': 'Targeted Practice',
    '单元': 'Unit',
    '板块': 'Sections',
    '专项板块': 'Targeted sections',
    '选择板块': 'Choose a section',
    '专项练习': 'Targeted Practice',
    '专项复习': 'Targeted Review',
    '单元抽查': 'Unit Quiz',
    '错题回顾': 'Wrong Answers',
    '错题记录只增不改：导入仅追加记录，不修改、不删除任何已有错题与作答。': 'Wrong answers only grow: imports only append records; nothing you already answered is modified or deleted.',
    '模考': 'Mock Test',
    /* 模考/抽查首屏（2026-12-05：英文模式下这页曾整段留中文，中英混排最难读） */
    '数学': 'Mathematics',
    '两个模块，每模块 22 题；模块 2 会根据模块 1 的表现自适应。全程可用计算器与参考表，模块 2 结束后锁定答案。':
      'Two modules, 22 questions each. Module 2 adapts to how you did in Module 1. A calculator and the reference sheet stay available throughout; answers lock after Module 2.',
    '两个模块，每模块 22 题：模块 2 会根据模块 1 的表现自适应。全程可用计算器与参考表，模块 2 结束后锁定答案。':
      'Two modules, 22 questions each: Module 2 adapts to your Module 1 performance. Calculator and reference sheet are available throughout; answers lock when Module 2 ends.',
    '题 / 模块': 'questions',
    '分钟 / 模块': 'minutes',
    '开始模考': 'Start Mock Test',
    '开始答题': 'Start the test',
    '计时尚未开始': 'Clock not started',
    '本节的题目覆盖多项重要数学能力。': 'The questions in this section cover a range of important math skills.',
    '所有题目都可以使用计算器；考试全程可查看参考表、计算器和本说明。':
      'A calculator is available for every question, and the reference sheet, calculator and these directions stay open all the way through.',
    '打开完整说明': 'Open full directions',
    '开始前 30 秒': '30 seconds before you start',
    '检查完这三件事，再点开始。': 'Three quick checks, then start.',
    '草稿纸和笔': 'Scratch paper and pencil',
    '两模块都能用计算器，草稿纸放在手边，别中途起身找。':
      'The calculator works in both modules; keep scratch paper within reach so you never have to get up mid-test.',
    '电量与网络': 'Power and network',
    '计时开始后按真实时间走，先确认设备不会自动锁屏或断网。':
      'The clock runs in real time once you start — make sure the device will not sleep or drop its connection.',
    '进度会自动保存': 'Progress saves automatically',
    '刷新或短暂退出不会丢答案；回来点「继续这卷」接着做。':
      'Refreshing or stepping away will not lose your answers; choose “Resume” when you come back.',
    '模考记录': 'Test History',
    '讲义复习': 'Lecture Review',
    '教材板块': 'Textbook',
    '精编原题组': 'Curated Set',
    '3.6 专项复习': '3.6 Targeted Review',
    '单元精编原题组 · 讲义 / 自测卷': 'Unit problem set · lecture / self-test',
    '退出本模块，返回上一个页面': 'Leave this module and go back',
    '退出': 'Exit',
    '← 退出': '← Exit',
    '设置': 'Settings',
    '设置分类': 'Settings sections',
    '关闭': 'Close',
    '返回': 'Back',
    '返回继续答题': 'Back to test',
    '返回答题': 'Back to test',

    /* 通用按钮 / 状态 */
    '关闭提示': 'Dismiss',
    '已保存在本机，联网后同步云端。': 'Saved on this device; it will sync when online.',
    '正在同步云端。': 'Syncing to the cloud.',
    '草稿、笔迹和离线缓存共用本机空间，满了会自动清理旧草稿。清理前先把草稿备份到云端；答题记录不会动。': 'Scratch work, handwriting and offline cache share this device’s storage. When it fills, old scratch work is cleaned up automatically. Back it up to the cloud first; your answers are not touched.',
    '单元练习默认关闭计算器；去设置 → 练习，打开「单元练习计算器」。': 'The calculator is off for Unit Practice by default. Open Settings → Practice to turn on “Calculator in Unit Practice”.',
    '打开计算器': 'Open calculator',
    '答题工具栏': 'Question toolbar',
    '考试工具栏': 'Test toolbar',
    '保存状态': 'Save status',
    '草稿板：用电子笔书写；手指和鼠标只用来点按钮': 'Scratch pad: write with the pen; use touch or mouse only to tap buttons',
    '不再显示划掉说明': 'Hide this cross-out hint',
    '选择题目的截图': 'Choose a screenshot of the question',
    '关键词，如 4x 或 slope': 'Keywords, e.g. 4x or slope',
    '上一题': 'Previous',
    '下一题': 'Next',
    '标记': 'Mark',
    '草稿板': 'Scratch pad',
    '已标记': 'Marked',
    '标记本题': 'Mark this question',
    '取消标记': 'Unmark',
    '完成本板块': 'Finish section',
    '返回板块列表': 'Back to sections',
    '继续练习本板块': 'Continue this section',
    '答错': 'Incorrect',
    '总题数': 'Total',
    '查看错题回顾': 'View Wrong Answers',
    '板块结果': 'Section result',
    '查看本题': 'View question',
    '前往': 'Go',
    '敲几个词或数字，比如 4x 或 slope': 'Search keywords, e.g. 4x',
    '两种用法：': 'Two ways: ',
    '贴图': 'paste an image',
    '让引擎自动认字配题；': ' to let the engine read it and match a question; ',
    '懒等': 'in a hurry? ',
    '就在下面搜框里敲题干里的几个词或数字，直接点题导入。导入只增不改，不会动你已有的作答记录。': ' type a few words or numbers from the question into the search box below and pick one to import. Import only adds records; your existing answers stay untouched.',
    'WorkBuddy Cloud：检测中…': 'WorkBuddy Cloud: checking…',
    'WorkBuddy Cloud：未登录（图片识别需登录）': 'WorkBuddy Cloud: signed out (image import needs sign-in)',
    '图片识别需要联网并登录 WorkBuddy Cloud；可以先用「用文字导入」。': 'Image recognition needs a connection and a WorkBuddy Cloud sign-in; use text import instead.',
    '云服务暂不可用；可以先用「用文字导入」': 'Cloud service is unavailable; use text import instead.',
    '所有视觉模型均不可用，请稍后重试或先用「用文字导入」': 'No vision model is available right now; retry later or use text import.',
    '离线模式，先联网再识别图片；也可以直接用「用文字导入」。': 'Offline — go online to read an image, or use text import directly.',
    '云端未登录，跳过精确匹配；不会自动导入，请先登录或用文字导入。': 'Cloud signed out — exact matching skipped; nothing is auto-imported. Sign in or use text import.',
    '正在通过云端识别测试图…': 'Reading the test image through the cloud…',
    '当前离线，图片识别需要联网并登录 WorkBuddy Cloud；可以先用「用文字导入」。': 'You are offline — image recognition needs a connection and a WorkBuddy Cloud sign-in; use text import instead.',
    '当前离线，登录需要联网；可以先用「用文字导入」。': 'You are offline — sign-in needs a connection; use text import instead.',
    'WorkBuddy Cloud 登录未完成，点击「登录 WorkBuddy」重试。': 'WorkBuddy Cloud sign-in did not finish. Tap “Sign in” and try again.',
    'WorkBuddy Cloud 已登录，图片识别已就绪。': 'WorkBuddy Cloud connected — image import is ready.',
    '粘贴或拖入题目截图后，系统会自动识别文字与公式、自动匹配题库并写入错题回顾，无需任何额外操作。': 'Paste or drop a screenshot; the system reads the text, matches a question, and adds it to Wrong Answers automatically.',
    '点题号可直接跳回修改；也可以在下表里直接改答案。交卷后答案锁定。': 'Select a question number to jump back to it, or edit answers directly in the table below. Answers are locked after you submit.',
    '检查你的作答': 'Check your work',
    '提交本板块': 'Submit section',
    '返回题目': 'Go back',
    '交卷': 'Submit',
    '检查': 'Check',
    '已锁定': 'Locked',
    '未作答': 'Unanswered',
    '已作答': 'Answered',
    '未答': 'Unanswered',
    '正确': 'Correct',
    '· 正确': '· Correct',
    '原始分': 'Raw score',
    '自适应路径': 'Adaptive path',
    '暂无补强建议。': 'No focused review suggestions yet.',
    '错误': 'Incorrect',
    '第一空': 'Blank 1',
    '第二空': 'Blank 2',
    '答案选项': 'Answer choices',
    '输入答案': 'Enter answer',
    '填写答案': 'Enter answer',
    '可输入整数、小数或分数，例如 12、4.5 或 3/4。': 'Enter an integer, decimal, or fraction — e.g. 12, 4.5, or 3/4.',
    '每空可输入整数、小数或分数，例如 12、4.5 或 3/4。': 'Each box accepts an integer, decimal, or fraction — e.g. 12, 4.5, or 3/4.',
    '只能输入数字、小数点、斜杠和负号，不要带 %、$、逗号、字母或单位': 'Use digits, a decimal point, a slash, or a minus sign only. No %, $, commas, letters, or units.',
    '每一空只能写数字、小数点、斜杠和负号，不要带 %、$、逗号、字母或单位': 'Each box accepts digits, a decimal point, a slash, or a minus sign only. No %, $, commas, letters, or units.',
    '格式无效：可写小数（如 0.75）或分数（如 3/4）': 'Invalid format. Enter a decimal (e.g., 0.75) or a fraction (e.g., 3/4).',
    '题干文字暂缺。': 'Question text is missing.',
    '查看图形答案 · Show graph answer': 'Show graph answer',
    '已保存到此设备': 'Saved on this device',
    '保存失败：本地存储不可写': 'Save failed — local storage is not writable',
    '昵称未能保存：': 'Couldn’t save nickname',
    '旧卷留档写入失败：本地存储不可写，原会话已保留；清出空间后刷新可重试': 'Couldn’t archive the old paper — local storage is full. The session is kept; free up space and refresh to retry.',
    '答题进度保存失败：本地存储不可写，刷新后可能丢失': 'Couldn’t save progress — local storage is not writable. Refreshing may lose it.',
    '成绩保存失败：本地存储不可写，刷新后这次成绩可能丢失': 'Couldn’t save the score — local storage is not writable. Refreshing may lose this result.',
    '作答自动保存': 'Answers save automatically',
    '存档异常 · 自动备份已接管': 'Save error · backup took over',
    '刷新重试': 'Refresh and retry',
    '确定': 'Submit',
    '拖入截图，或粘贴图片': 'Drop a screenshot, or paste an image',
    '粘贴题干文字': 'Paste the question text',
    /* 图片识别导入的运行态文案（错题页 status 行，运行时拼接） */
    '云服务暂不可用，请稍后重试': 'Cloud service is unavailable. Try again shortly.',
    '当前 SDK 不支持云端登录，请更新后重试': 'This build can’t sign in to the cloud. Update and try again.',
    '没有可撤销的导入': 'Nothing to undo.',
    '文字太短，至少贴半句题干（8 个字符以上）。': 'Text is too short — paste at least half a stem (8+ characters).',
    '题库里没找到像这道题的，换个说法或只贴题干里的关键词。': 'No close match in the bank — rephrase it or paste just a keyword from the stem.',
    '敲两个字符以上再找，比如 24 或 slope。': 'Type at least two characters, e.g. 24 or slope.',
    '没找到，换个关键词试试（数字或题干短语更准）。': 'Nothing found — try another keyword (numbers or stem phrases work best).',
    '请选择图片文件（PNG / JPG / WebP 等）': 'Choose an image file (PNG, JPG, WebP…).',
    '正在识别上一批图片，请稍候…': 'Still reading the last batch — one moment…',
    '没有需要重试的图片': 'No images to retry.',
    '云端比对不可用，文本匹配也不够稳（可从下面的题目里点一个）': 'Cloud matching is unavailable and text matching is shaky — pick one from the list below.',
    '需到 WorkBuddy 后台把本站点域名重新加入允许列表': 'Re-add this site’s domain to the allow-list in the WorkBuddy console.',
    '从粘贴的文字里找这道题…': 'Looking for this question in the pasted text…',
    '选项缺失：这道题的选项在原书里无法识别，本题暂不可作答。': 'Choices missing — the options couldn’t be read from the book, so this question can’t be answered yet.',
    '电子笔直接写；圆点调粗细；手型图标让开画布，可点选项和翻页': 'Write with the pen; the dot sets thickness; the hand icon moves the canvas aside so you can tap choices and page.',
    '移动模式：画布已让开，可直接点选项、翻页、开题号导航；点手型图标回到书写': 'Move mode: the canvas is out of the way — tap choices, page, or open the question list. Tap the hand icon to write again.',
    '无法连接云端模型服务：请先确认当前网络正常；若网络正常仍失败，通常是云端应用的站点域名授权被重置，需到 WorkBuddy 后台把本站点域名重新加入允许列表': 'Can’t reach the cloud model: check your network first. If it still fails, the app’s site-domain grant was usually reset — re-add this domain in the WorkBuddy console.',
    '正在识别文字…': 'Reading the image…',
    '正在跳转 WorkBuddy Cloud 授权…': 'Opening WorkBuddy Cloud sign-in…',
    '字有点小，放大后再认一次…': 'Small text — trying again zoomed in…',
    '计算器': 'Calculator',
    '隐藏': 'Hide',
    '公式参考': 'Reference',
    '更多': 'More',
    '题目菜单': 'Question Menu',
    '检查答案': 'Check Answers',
    '草稿': 'Scratch',
    '退出本次模考，返回真题练习': 'Exit this mock test and return to Practice',
    '考试概览': 'Test overview',
    '开始前检查': 'Quick checks before you start',
    '点题号跳回该题修改；交卷后答案锁定。': 'Tap a question number to jump back and edit it. Answers lock after submission.',
    '继续检查': 'Keep reviewing',
    '再模考一次': 'Take another mock test',
    'SAT 数学预估分 · 200–800': 'Estimated SAT Math Score · 200–800',
    '优先补的单元': 'Units to prioritize',
    '关闭题目菜单': 'Close question menu',
    '复查与交卷': 'Review & Submit',
    '临时': 'Temp',

    /* 字号 / 主题 / 设置 */
    '账户': 'Account',
    '外观': 'Appearance',
    '练习': 'Practice',
    '关于': 'About',
    '语言': 'Language',
    '中文': 'Chinese',
    'English': 'English',
    '离线': 'Offline',
    '账号进度暂未同步；答案已在本机保存，备份到网盘后不受影响。': 'Account progress isn’t synced yet; your answers are saved on this device and stay safe after backing up to the cloud.',
    '更新到最新版': 'Update to the latest version',
    '主题': 'Theme',
    '浅色': 'Light',
    '暗黑': 'Dark',
    '淡奶白或暗黑，立即生效并保存。': 'Light or dark. Applies instantly and is saved.',
    '侧栏颜色': 'Sidebar color',
    '侧栏颜色：': 'Sidebar color: ',
    '自定义侧栏颜色': 'Custom sidebar color',
    '默认白底；换色只影响左侧导航，文字和选中态会自动配深浅。只保存在这台设备。': 'White by default. A custom color affects only the side navigation; text and selection contrast adapt automatically. Saved on this device only.',
    '白（默认）': 'White (default)',
    '浅灰': 'Light gray',
    '米白': 'Cream',
    '雾蓝': 'Mist blue',
    '藏青': 'Navy',
    '墨黑': 'Black',
    '自定义': 'Custom',
    '字号': 'Text size',
    '小': 'Small',
    '标准': 'Standard',
    '大': 'Large',
    '调整全站文字大小，立即生效并保存。': 'Adjust text size across the site. Applies instantly and is saved.',
    '紧凑模式': 'Compact mode',
    '收紧页面留白，一屏显示更多题目。': 'Tighten spacing to fit more questions on screen.',
    '外观偏好保存在这台设备，刷新后依然有效。': 'Display preferences are saved on this device and survive a refresh.',
    '单元练习计算器': 'Calculator in Unit Practice',
    '只有单元练习受这个开关控制：专项训练、单元抽查与模考始终显示计算器。设置保存在这台设备。': 'Only Unit Practice follows this switch: Targeted Practice, Unit Quiz and Mock Test always show the calculator. Saved on this device.',
    '找回我的答案': 'Restore my answers',
    '进度被旧档案覆盖或浏览器清理时，从本机备份把缺的作答补回来；只补空缺，不改动已有的答案。': 'If an older archive or browser cleanup wiped progress, pull missing answers back from backups on this device — gaps are filled, existing answers are never changed.',
    '开始找回': 'Restore now',
    '已从本机备份找回作答，刷新页面即可看到': 'Answers restored from this device — reload the page to see them.',
    '没有可找回的作答，这台设备上的进度已经是最全的一份': 'Nothing to restore — this device already holds the fullest progress.',
    '找回模块未加载，刷新页面后再试': 'The restore module did not load — refresh the page and try again.',
    '练习偏好自动保存在这台设备': 'Practice preferences are saved on this device',
    '外观偏好自动保存在这台设备': 'Display preferences are saved on this device',
    '语言偏好自动保存在这台设备': 'Language is saved on this device',
    '关于本站、账号与联系方式': 'About this site, accounts and contact',
    '切换后立即生效，做题内容本身不受影响。': 'Applies immediately; your questions and progress are unaffected.',

    /* 账户 */
    '昵称': 'Nickname',
    '给自己起个名字': 'Pick a name',
    '保存': 'Save',
    '昵称只用于显示，不参与登录。': 'The nickname is only for display and is not used to sign in.',
    '退出登录': 'Sign out',
    '你的专属学习档案': 'Your study profile',
    '邮箱': 'Email',
    '邮箱链接登录': 'Sign in with email link',
    '发送登录邮件': 'Send sign-in link',
    '重新发送': 'Resend',
    '昵称已保存': 'Nickname saved',
    '已退出登录 · 进度仍保留在这台设备': 'Signed out · progress stays on this device',
    '登录状态已失效（过期或已在别处退出）· 进度仍保留在这台设备': 'Session expired or signed out elsewhere · progress stays on this device',
    '未登录 · 进度保存在这台设备': 'Not signed in · progress saved on this device',
    '未登录 · 作答自动备份到云端设备档案': 'Not signed in · answers are backed up to your cloud profile',
    '登录暂时不可用': 'Sign-in is temporarily unavailable',
    '离线模式 · 登录需联网': 'Offline · sign-in needs internet',
    '账号模块还在加载…': 'Account module is still loading…',
    '账号脚本还在下载，稍等几秒；做题与进度照常保存，不受影响。':
      'The account script is still downloading. Give it a few seconds; practice and progress still save as usual.',
    '当前没有网络。登录和云端同步需要联网；断网时做题与进度照常保存在本机。':
      'You are offline. Sign-in and cloud sync need internet; practice and progress still save on this device.',
    '正在打开你的学习档案…': 'Opening your study profile…',
    '进度已自动保存': 'Progress saved automatically',
    '暂时无法保存进度，联网后会自动重试': 'Cannot save right now; will retry when online',
    '暂时无法保存进度，正在自动重试': 'Cannot save right now; retrying automatically',
    '云端已恢复同步': 'Cloud sync restored',
    '进度自动保存，换设备登录后接着练。': 'Progress saves automatically — pick it up on another device.',

    /* 模考 */
    'SAT Math 模考': 'SAT Math Mock Test',
    '成绩报告': 'Score report',
    '查看成绩报告': 'View score report',
    '查看错题': 'View wrong answers',
    '再测一次': 'Retake',
    '薄弱点报告': 'Weak-spot report',
    '逐题结果': 'Per-question results',
    'SAT Math · 抽查与模考': 'SAT Math · Quizzes and mock tests',
    '本次错题类型分布（按你的作答自动归因）': 'Mistake types from your answers',
    '薄弱点': 'Weak spots',
    '当前范围没有待订正错题。': 'No wrong answers to fix in this range.',
    '优先补强': 'Focus areas',
    '全部题目': 'All questions',
    '只看错题': 'Wrong only',
    '考试说明': 'Instructions',
    '检查答题': 'Review answers',
    '题目导航': 'Question navigator',
    '题号': 'No.',
    '题目 / 出处': 'Question / Source',
    '状态': 'Status',
    '你的答案': 'Your answer',
    '跳转': 'Go',
    '剩余时间': 'Time left',
    '交卷并锁定答案': 'Submit and lock answers',
    '确认交卷？': 'Submit the test?',
    '确认交卷并锁定答案': 'Submit and lock answers',
    '第 1 模块已完成？': 'Finish Module 1?',
    '进入第 2 模块': 'Proceed to Module 2',
    '数学 · 第 1 模块 / 共 2 模块': 'Math · Module 1 of 2',
    '数学 · 第 2 模块 / 共 2 模块': 'Math · Module 2 of 2',
    '进入第 2 模块后将不能返回第 1 模块，也不能修改第 1 模块的答案。':
      'You will not be able to return to Module 1 or change its answers.',
    '进入 Module 2': 'Go to Module 2',
    '当前范围': 'Current range',
    '知识点': 'Skill',
    '填空': 'Grid-in',
    '选择': 'Multiple choice',
    '正确答案': 'Correct answer',
    '总用时': 'Total time',
    '平均每题': 'Average per question',
    '最长单题': 'Longest question',
    '错题数': 'Wrong answers',
    '正确率': 'Accuracy',
    '限时 / 实耗': 'Limit / actual',
    '本次练习正确率': 'Overall accuracy',
    '原始分（每题 1 分）': 'Raw score (1 point each)',
    '预估 SAT 数学分数 · 200–800': 'Estimated SAT Math score · 200–800',
    '答对 / 总题': 'Correct / total',
    '无错题': 'No wrong answers',

    /* 错题页 */
    '真实题干': 'Original question',
    '导入错题': 'Import wrong answers',
    '导入': 'Import',
    '综合': 'Mixed',
    '历史错题': 'Past wrong answers',
    '复习': 'Review',
    '作答格式或数值转换': 'Answer format or conversion',
    '倒数或比例关系混淆': 'Reciprocal or ratio mix-up',
    '倍数关系错误': 'Factor error',
    '计算精度不足': 'Rounding too early',
    '符号或方向判断错误': 'Sign or direction error',
    '倒数关系混淆': 'Reciprocal mix-up',
    '选项判断错误 · ': 'Choice error · ',
    '还没有错题记录': 'No wrong answers yet',
    '题库暂无错题，仅显示导入错题': 'No wrong answers in the bank — showing imported ones only',
    '题库里还没有错题': 'No wrong answers from the bank yet',
    '下面是你导入的错题；做真题或抽查答错的题也会记到这里。': 'Below are the questions you imported. Misses from practice or quizzes land here too.',
    '道题': 'questions',
    '完成真题练习、单元抽查或模考后，错题会自动汇总到这里。': 'Wrong answers from Practice, Unit Quiz, and Mock Test collect here automatically.',
    '开始真题练习': 'Start Practice',
    '还没有模考或抽查记录': 'No mock test or quiz records yet',
    '做完一次模考或抽查，交卷后成绩、错题和补强报告都会出现在这里。': 'Finish a mock test or unit quiz and your score, wrong answers, and review report show up here.',
    '去做一次模考': 'Take a mock test',

    /* 题库知识点名（单元抽查开始页、成绩页 Topics to Review 直接展示） */
    'x 截距': 'x-intercept',
    'x 截距（填空）': 'x-intercept (fill-in)',
    '「c>n 时无实解」求临界值': 'Critical value when there is no real solution for c > n',
    '三角形内角与图形求角（填空）': 'Triangle angles and angles from a figure (fill-in)',
    '三角形内角与图形求角': 'Triangle angles and angles from a figure',
    '二次函数建模求指定时刻高度': 'Model the height at a given time with a quadratic',
    '二次函数最小值对应的 x': 'x at the minimum of a quadratic',
    '二维表概率': 'Probability from a two-way table',
    '函数值 T(5)=21 的语义': 'Meaning of T(5) = 21',
    '分式方程中变量隔离': 'Isolate a variable in a rational equation',
    '分式方程化为一元二次': 'Reduce a rational equation to a quadratic',
    '分式方程的所有解（增根）': 'All solutions of a rational equation (extraneous roots)',
    '判别式恰有一个实根': 'Discriminant with exactly one real root',
    '含参二次函数过定点求参数': 'Parameter of a quadratic through a fixed point',
    '多项式乘积中一次项系数': 'Linear coefficient in a polynomial product',
    '实际值与预测值之差': 'Difference between actual and predicted values',
    '展开后与分数系数比较求 a+b+c': 'Expand and compare fractional coefficients to find a + b + c',
    '平行线与垂直：由图形求角': 'Parallel and perpendicular lines: angles from a figure',
    '平行线与垂直': 'Parallel and perpendicular lines',
    '平行线与截线：角度计算': 'Parallel lines and a transversal: angle calculation',
    '平行线被截线所截求角（填空）': 'Angles from parallel lines cut by a transversal (fill-in)',
    '平行线被截线所截求角': 'Angles from parallel lines cut by a transversal',
    '抛体运动顶点式建模': 'Vertex-form model for projectile motion',
    '抛物线与直线恰有一个交点': 'Parabola and line with exactly one intersection',
    '抽样偏差与结论范围': 'Sampling bias and scope of conclusions',
    '指数函数 x 截距与 y 截距定 b': 'Use x- and y-intercepts of an exponential to find b',
    '指数模型时间单位换算': 'Time-unit conversion in an exponential model',
    '散点图选拟合直线': 'Choose the line of best fit for a scatterplot',
    '数据表读取': 'Read data from a table',
    '整体代换解线性方程': 'Solve linear equations by group substitution',
    '方程组整体代换求值': 'Evaluate a system by group substitution',
    '方程组求 2x': 'Find 2x from a system',
    '无实解时参数的最大整数值': 'Largest integer parameter with no real solution',
    '无实解时参数的最小整数值': 'Smallest integer parameter with no real solution',
    '样本量与误差的关系': 'Sample size and margin of error',
    '根式方程与平方运算': 'Radical equations and squaring',
    '根式方程求解与验根': 'Solve a radical equation and check for extraneous roots',
    '求根公式与 m+q': 'Quadratic formula with m + q',
    '求根形式反推判别式 k': 'Work back from root form to discriminant k',
    '特殊直角三角形边长': 'Side lengths of special right triangles',
    '由参数判断直线图像': 'Identify a line graph from its parameters',
    '由图像反推不等式': 'Infer an inequality from its graph',
    '由增长规律写指数方程': 'Write an exponential equation from a growth pattern',
    '由文字条件列二次方程': 'Set up a quadratic from a word problem',
    '由文字题列方程组': 'Set up a system of equations from a word problem',
    '由斜率与点求解析式': 'Find the equation from slope and a point',
    '由表格识别指数函数': 'Recognize an exponential function from a table',
    '直线与抛物线有两个交点': 'Line and parabola with two intersections',
    '直线方程与夹角参数（填空）': 'Line equation and angle parameters (fill-in)',
    '直线方程与夹角参数': 'Line equation and angle parameters',
    '相交直线与对顶角求角': 'Angles of intersecting lines and vertical angles',
    '相似三角形对应角判断': 'Corresponding angles of similar triangles',
    '等腰三角形相似与角度': 'Isosceles triangles: similarity and angles',
    '简单概率': 'Simple probability',
    '线性 / 指数增长判别': 'Distinguish linear and exponential growth',
    '线性模型代值': 'Evaluate a linear model',
    '线性模型斜率的实际含义': 'Meaning of a linear model slope in context',
    '绝对值方程双解': 'Two solutions of an absolute-value equation',
    '绝对值方程可能值': 'Possible values in an absolute-value equation',
    '行程文字题建模': 'Model a distance word problem',
    '表格求百分比（填空）': 'Percent from a table (fill-in)',
    '表格求百分比': 'Percent from a table',
    '误差范围的结论表述': 'State a conclusion within a margin of error',
    '连续百分比增长': 'Repeated percent growth',
    '长宽比与比例': 'Aspect ratio and proportions',
    '阴影区域 ↔ 不等式': 'Shaded region and its inequality',
    '顶点坐标的实际意义辨析': 'Interpret the real-world meaning of the vertex',
    '顶点式 + 纵向伸缩后截距差': 'Vertex form with vertical scaling: intercept difference',
    '顶点式求系数再求 f(-2)-f(0)': 'Coefficients from vertex form, then f(-2) - f(0)',
    '频数表求中位数（填空）': 'Median from a frequency table (fill-in)',
    '频数表求中位数': 'Median from a frequency table',
    '该单元暂无错题记录': 'No wrong answers in this unit yet',

    /* 讲义 / 记录 */
    '教材原题': 'Textbook question',
    '讲义数据还在加载，稍等一下': 'Lecture data is still loading…',
    '未命名小节': 'Untitled section',
    '本节题目尚未录入，先在题库里补题': 'No questions in this section yet',
    '计时模考 · 未交卷': 'Timed practice test · not submitted',
    '未做完': 'Unfinished',
    '记录': 'History',

    /* 补：页面骨架里剩下的短标签 */
    '未作答 · 时间分配': 'Unanswered · time management',
    '交卷时间': 'Submitted',
    '答对': 'Correct',
    '用时': 'Time',
    '应该补哪块': 'What to work on',
    '全部错题': 'All wrong answers',
    '复盘': 'Review',
    '回到本题重练': 'Redo this question',
    '图片识别导入': 'Import from image',
    '登录 WorkBuddy': 'Sign in with WorkBuddy',
    '本单元': 'This unit',
    '开始单元抽查': 'Start unit quiz',
    '开始抽测': 'Start quiz',
    '限时': 'Time limit',
    '涵盖考点': 'Topics covered',
    '具体知识点': 'Skills',
    '组卷范围': 'Scope',
    '复习优先级排序': 'Review priority',
    '打开题目导航': 'Open question navigator',
    '选题小节': 'Choose a section',
    '选择小节': 'Choose a section',
    '交本节': 'Submit section',
    '本节结果': 'Section result',
    '回到小节列表': 'Back to sections',
    '四个子板块': 'Four areas',
    '返回四个子板块': 'Back to the four areas',
    '代数': 'Algebra',
    '几何': 'Geometry',
    '单元抽查 · U1': 'Unit Quiz · U1',
    '识别失败可重试：': 'Recognition failed, you can retry:',
    '拖入截图，或粘贴（Ctrl/Cmd+V）': 'Drop a screenshot, or paste (Ctrl/Cmd+V)',
    '图认不出？把题干文字贴进来。': 'Can\'t read it? Paste the question text.',
    '把截图拖进来，认得出就自动进错题本。': 'Drop a screenshot in — if it reads, it lands in your wrong answers.',
    '重试失败项': 'Retry failed items',
    '拖入 / 点击选择截图，或直接粘贴（Ctrl/Cmd+V），松开即自动识别导入': 'Drop or click a screenshot, or paste (Ctrl/Cmd+V) to import automatically',
    '只切换界面文字；题目、讲义原文与你的作答记录不变。': 'Only interface text changes; questions, lecture text and your answers stay as they are.',
    '已答': 'Answered',
    '当前': 'Current',
    '清空': 'Clear',
    '完成': 'Done',
    '粘贴或上传题目截图，AI 识别文字与公式后自动匹配题库后追加到错题回顾（只增不改）。':
      'Paste or upload a screenshot; AI reads the text and formulas, matches the bank, then appends to Wrong Answers (append-only).',
    '识别调用云端 AI，消耗应用积分；需从线上域名访问。':
      'Recognition uses cloud AI and costs credits; it requires the online domain.',
    '需要先登录 WorkBuddy Cloud 账号才能使用图片识别': 'Sign in to WorkBuddy Cloud to use image import',
    '回顾等式变形、斜率截距与函数代入。': 'Review equation manipulation, slope/intercept, and substitution.',
    '钢笔': 'Pen',
    '荧光笔': 'Highlighter',
    '橡皮（整笔擦除）': 'Eraser (whole stroke)',
    '橡皮（擦除笔迹）': 'Eraser',
    '请用电子笔写；手指和鼠标只用来点按钮、翻页': 'Use the stylus to write; finger and mouse only click buttons',
    '草稿未能保存：本地存储空间不足': 'Could not save scratch work: this device is out of storage',
    '草稿纸加载失败，检查网络后重试': 'Scratch pad could not load — check your connection and try again',
    '颜色 1': 'Color 1',
    '颜色 2': 'Color 2',
    '颜色 3': 'Color 3',
    '细': 'Thin',
    '中': 'Medium',
    '粗': 'Thick',
    '撤销': 'Undo',
    '重做': 'Redo',
    '清空本题': 'Clear this question',
    '移动：让开画布，可点选项与翻页': 'Move: pan the canvas aside to tap choices and turn pages',
    '草稿板：在题目上涂画标记、写草稿，答案可直接填写': 'Scratch pad: draw on the question and take notes; answers can be typed directly',
    '题目工具': 'Question tools',
    '全站导航': 'Site navigation',

    /* 设置面板 · 账户（登录 / 注册 / 重置 / 已登录） */
    '保存密码': 'Save password',
    '已经通过重置链接登录，在下面设一个新密码就完成重置。': 'You are signed in through the reset link. Set a new password below to finish resetting.',
    '登录密码': 'Password',
    '至少 8 位，设好后可换设备登录': 'At least 8 characters; lets you sign in on other devices',
    '设好密码后，换设备可以直接用邮箱或手机号 + 密码登录，不必等邮件。':
      'Once a password is set you can sign in on another device with email or phone + password, no email needed.',
    '账号模块未能加载，做题与进度照常保存，不受影响。':
      'The account module did not load. Practice and progress still save as usual.',
    '账号脚本没下载下来（离线缓存里可能缺这个文件）。点下面的按钮重新加载账号模块，做题照常可用。':
      'The account script never downloaded (the offline cache may be missing this file). Tap the button below to reload the account module; practice still works.',
    '账号模块已下载，但云端通道还没就绪。点下面的按钮重新加载；仍不行就刷新页面，做题照常可用。':
      'The account module downloaded, but the cloud channel is not ready. Tap the button below to reload; if it still fails, refresh the page. Practice still works.',
    '当前处于离线状态，账号功能需要联网；做题与进度照常保存，不受影响。':
      'You are offline, and the account feature needs a connection. Practice and progress still save as usual.',
    '重新加载账号模块': 'Reload the account module',
    '错误码：': 'Error code: ',
    '重置密码': 'Reset password',
    '注册时用的邮箱': 'The email you signed up with',
    '发送重置链接': 'Send reset link',
    '返回登录': 'Back to sign in',
    '重置链接只发到邮箱。': 'The reset link is sent by email only.',
    '改用邮箱 / 手机号 + 密码登录': 'Use email / phone + password',
    '邮件里的按钮只能用一次，几分钟内有效；收不到就去垃圾箱翻一下。':
      'The button in the email works once and expires in a few minutes; check spam if it does not arrive.',
    '邮件里的按钮只能用一次，几分钟内有效；':
      'The button in the email works once and expires in a few minutes;',
    '收不到就去垃圾箱翻一下。':
      'check spam if it does not arrive.',
    '邮箱验证码': 'Email code',
    '验证码': 'Code',
    '邮件里的 6 位数字': '6-digit code from the email',
    '验证码就在邮件正文里，有效期 1 小时；收不到先去垃圾箱翻一下。':
      'The code is in the email body and is valid for 1 hour; check spam first.',
    '验证码就在邮件正文里，有效期 1 小时；':
      'The code is in the email body and is valid for 1 hour;',
    '收不到先去垃圾箱翻一下。':
      'check spam if it does not arrive.',
    '邮箱或手机号': 'Email or phone',
    '邮箱 / 手机号 + 密码': 'Email / phone + password',
    '密码': 'Password',
    '至少 8 位': 'At least 8 characters',
    '忘记密码？': 'Forgot password?',
    '登录': 'Sign in',
    '注册新账号': 'Create an account',
    '设置密码': 'Choose a password',
    '确认密码': 'Confirm password',
    '再输一次': 'Type it again',
    '确认新密码': 'Confirm new password',
    '注册并登录': 'Create account and sign in',
    '人机验证': 'Human check',
    '用指纹 / 面容 / PIN 确认是本人': 'Confirm it is you with fingerprint / face / PIN',
    '这次点击不是真人操作，注册已拦截。': 'That click did not come from a person; sign-up blocked.',
    '验证码像是脚本填的，请自己看着图片敲一遍。': 'The code looks script-filled; please type it yourself.',
    '只在本机确认，指纹和面容不会上传，也不保存。':
      'Checked on this device only — fingerprint and face data are never uploaded or stored.',
    '已验证：这台设备已确认是本人': 'Verified: this device confirmed it is you',
    '10 分钟内有效，不用再按一次。': 'Valid for 10 minutes, no need to confirm again.',
    '这台设备没有指纹 / 面容验证，只能走图形码这一层；换成平板或手机更稳妥。':
      'This device has no fingerprint / face check, so only the image code applies; a tablet or phone is safer.',
    '等待系统确认…': 'Waiting for system confirmation…',
    '没有确认成功。点按钮后再按一次手指或输入设备密码。':
      'Not confirmed. Press the button again, then touch the sensor or enter your device passcode.',
    '这台设备没能完成指纹 / 面容确认，可以换一台设备，或稍后再试。':
      'This device could not finish the fingerprint / face check. Try another device, or try again later.',
    '检测到自动化脚本环境，注册已拦截。请用普通浏览器手动打开本站。':
      'Automated browser detected; sign-up blocked. Please open this site in a normal browser.',
    '还差一步：按下面的按钮，用本机指纹 / 面容 / 设备密码确认是本人。':
      'One more step: press the button below and confirm with your fingerprint / face / device passcode.',
    '填图片里的 4 位码': 'Type the 4 characters',
    '图片验证码，点一下换一张': 'Image code, click to get a new one',
    '看不清？点一下换一张': 'Hard to read? Click for a new one',
    '挡住批量注册用，填错会换一张': 'Keeps bulk sign-ups out; a wrong entry gets a new image',
    '换一张': 'New image',
    '请把图片里的 4 位验证码填进来。': 'Type the 4 characters from the image.',
    '慢一点，看清图片里的字符再填。': 'Easy does it — read the characters first.',
    '验证码不对，已经换了一张，再看一眼。': 'Wrong code. A new image is up, take another look.',
    '验证码没画出来，请关掉面板重开一次。': 'The code image failed to load. Close the panel and open it again.',
    '验证码错得太多，这台设备被锁 {n} 分钟；稍后再试，或换台设备。':
      'Too many wrong codes. This device is locked for {n} minutes; try later or use another device.',
    '刚提交过一次注册请求，请等 {n} 秒再试。':
      'A sign-up request just went out. Wait {n} seconds before trying again.',
    '临时邮箱（一次性地址）不能注册，请用常用邮箱。':
      'Disposable email addresses cannot sign up. Use a regular mailbox.',
    /* 注册后的邮箱确权 */
    '去邮箱点一下': 'Check your inbox',
    '验证邮件已发送。点开信里的按钮回到本站，就完成注册并自动登录。':
      'Verification email sent. Open it and tap the button to finish signing up and sign in automatically.',
    '打开邮箱，找主题是登录链接的信；没看到就翻一下垃圾箱':
      'Open your inbox for a message about a sign-in link; check spam if you do not see it',
    '点信里的按钮，浏览器会回到本站并自动登录':
      'Tap the button in the email — you will come back here already signed in',
    '没收到？等倒计时走完可以重发一封':
      'Nothing yet? You can resend once the countdown ends',
    '{n} 秒后可重发': 'Resend in {n}s',
    '重新发送验证邮件': 'Resend verification email',
    '换邮箱重注册：等一天后再注册会重复建号，请直接用原来的邮箱登录。':
      'Wrong address? Registering again later would create a duplicate account — just sign in with the original email.',
    '刚发过一封，请等 {n} 秒再重发。':
      'One email just went out. Wait {n} seconds before resending.',
    '验证邮件已重新发送。': 'Verification email sent again.',
    '验证邮件已发出，去邮箱点一下链接就完成注册。':
      'Verification email sent — tap the link in it to finish signing up.',
    '注册成功，但验证邮件没发出去。进了账号后可以在账号面板里重发。':
      'Signed up, but the verification email could not be sent. You can resend it from the account panel.',
    '注册成功。验证邮件这会儿没能发出去（本站发信额度用完了），不影响使用。':
      'Signed up. The verification email could not go out right now (the site’s email quota is used up); nothing is blocked.',
    '本站这一小时的验证邮件额度用完了，过一个小时再试；这段时间用邮箱 + 密码照样能登录。':
      'This site’s hourly email quota is used up. Try again in an hour; email + password sign-in still works.',
    '手机号收不到确认邮件，请用邮箱注册。':
      'Phone numbers cannot receive verification email; sign up with an email address.',
    '邮箱格式不正确，请检查后再发送确认邮件。':
      'That email looks wrong. Check it and try sending again.',
    '手机号账号没有短信验证，建议用邮箱注册。': 'Phone accounts have no SMS verification — email is recommended.',
    '注册完直接登录。': 'You are signed in right after signing up.',
    '注册后请去邮箱点验证链接；没收到就翻一下垃圾箱。': 'Open the verification link in your inbox; check spam if it does not arrive.',
    '注册即表示同意': 'By creating an account you agree to the',
    '使用条款': 'Terms of Use',
    '隐私说明': 'Privacy Notice',
    ' 和 ': ' and ',
    '。注册后会向该邮箱发送验证邮件；邮箱同时作为同步账号标识，请使用你能长期控制的邮箱。': '. A verification email will be sent to that address; it also identifies your sync account, so use an address you can control.',
    '邮箱只作为同步账号，当前不发送确认邮件。': 'Email is only a sync account label; no confirmation email is sent.',
    '重置链接只发到邮箱。手机号账号没有短信重置；如果还处于登录状态，请在设置里改密码。':
      'Reset links go to email only. Phone accounts can change the password after signing in.',
    '手机号账号没有短信重置；': 'Phone accounts cannot reset by SMS;',
    '如果还处于登录状态，请在设置里改密码。': 'If signed in, change it in Settings.',

    '改用邮箱链接登录': 'Use email link instead',
    '改用邮箱验证码登录': 'Use email code instead',
    '登录成功，正在读取你的学习档案…': 'Signed in, loading your profile…',
    '手机号或密码不对。': 'Wrong phone number or password.',
    '邮箱或密码不对。': 'Wrong email or password.',
    '这个账号是手机号，收不到重置邮件。': 'This account is a phone number, so it cannot receive reset email.',
    '手机号请用密码登录，登录邮件只发到邮箱。': 'Phone accounts sign in with a password; sign-in email only goes to email addresses.',
    '邮箱格式不正确，请检查后再试。': 'That email does not look right, please check it.',
    '这个邮箱已经注册过了。设过密码就直接登录；没设过密码，用下面的「改用邮箱链接登录」或「忘记密码」。': 'That email is already registered. If you set a password, sign in; if not, use “Email link sign-in” or “Forgot password” below.',
    '操作太频繁了，等一分钟再试。': 'Too many attempts. Wait a minute and try again.',
    '网络异常，请检查连接后重试。': 'Network problem. Check your connection and try again.',
    '登录服务返回异常，请刷新页面后重试。': 'The sign-in service returned an error. Refresh and try again.',
    '登录链接已失效或邮件有误，请重新发送登录邮件。': 'That sign-in link has expired or the email is wrong. Send a new one.',
    '密码至少 8 位。': 'A password needs at least 8 characters.',
    '没收到确认邮件？重新发送': 'Didn’t get the confirmation email? Resend it',
    '确认邮件已重新发送到 {email}；几分钟内没收到就翻一下垃圾箱。': 'Confirmation email resent to {email}. If it doesn’t arrive in a few minutes, check your spam folder.',
    '这个账号是手机号，收不到确认邮件。': 'This account is a phone number and can’t receive confirmation emails.',
    '邮箱格式不正确，请检查后再重发。': 'That email address is invalid. Check it and resend.',
    '密码太长了，请删短一点再试（中文和表情占的空间更多）。': 'That password is too long — please shorten it and try again (Chinese characters and emoji take more space).',
    '请先填写邮箱或手机号。': 'Enter your email or phone number first.',
    '请先填写邮箱。': 'Enter your email first.',
    '请输入密码。': 'Enter your password first.',
    '登录模块未加载，请刷新页面重试。': 'The sign-in module is not loaded. Refresh and try again.',
    '密码太短或强度不够，换一个更长一点的密码再试。':
      'That password is too short or too weak. Try a longer one.',
    '新密码不能和旧密码一样，换一个再保存。': 'The new password must be different from your current one.',
    '当前暂未开放新账号注册，请稍后再试。': 'New sign-ups are temporarily closed. Please try again later.',
    '手机号注册需要短信验证，当前暂未开通；请改用邮箱注册。已有手机号账号可以直接登录。':
      'Phone sign-up needs SMS verification, which is not available yet. Please use email instead. Existing phone accounts can still sign in.',
    '手机号注册没有直接登录成功；这个号码没有可收确认邮件的邮箱，请稍后重试，或改用邮箱注册。':
      'Phone sign-up did not finish. This number has no email inbox for a confirmation message; try again later or sign up with email.',
    '手机号注册需要短信验证，当前暂未开通；请用邮箱注册。已有手机号账号可以直接登录。':
      'Phone sign-up needs SMS verification, which is not available yet. Please use email instead. Existing phone accounts can still sign in.',
    '注册成功，但邮箱还没确认：先去邮件里点确认链接（垃圾箱也翻一下），再回来登录。':
      'Your account was created, but the email is not confirmed yet. Open the confirmation link in your inbox (check spam), then sign in.',
    '邮箱还没有验证：先去邮件里点确认链接（垃圾箱也翻一下），再回来登录。':
      'This email is not verified yet. Open the confirmation link in your inbox (check spam), then sign in.',
    '登录服务暂时连不上，请检查网络后重试。':
      'Cannot reach the sign-in service right now. Check your connection and try again.',
    '操作失败，请稍后重试。': 'That did not work. Please try again later.',
    '两次输入的密码不一致，请重新确认。': 'The two passwords do not match. Please confirm them again.',
    '两次输入的新密码不一致，请重新确认。': 'The two new passwords do not match. Please confirm them again.',
    '昵称不能为空。': 'Nickname cannot be empty.',
    '请先填写注册时用的邮箱。': 'Enter the email you signed up with first.',
    '请先登录。': 'Please sign in first.',
    '请先登录': 'Please sign in first.',
    '请输入邮件里的 6 位数字验证码。': 'Enter the 6-digit code from the email.',
    '正在退出登录…': 'Signing out…',
    '本机存储': 'On-device storage',
    '一键清理全部缓存': 'Clear all caches',
    '正在清理…': 'Clearing…',
    '清理模块未就绪，刷新页面后再试': 'Cleanup isn\'t ready — refresh the page and try again.',
    '清理失败，稍后再试': 'Clearing failed, try again later',
    '没有可清理的缓存': 'Nothing to clear right now',
    '答题记录与草稿共用这台设备的存储空间。写满时系统会自动清理最旧的草稿，也可以现在手动清一次；答题记录不会被清。': 'Answer records and scratch work share this device\'s storage. When it fills up the oldest scratch work is cleared automatically — or clear it now. Answer records are never cleared.',
    '清理本机空间': 'Free up space',
    '清理完成': 'Cleaned up',
    '草稿搬去云端': 'Move scratch work to cloud',
    '云端备份': 'Cloud backup', '云端钥匙': 'Cloud key', '复制': 'Copy', '已复制': 'Copied', '复制失败': 'Copy failed',
    '高级：本机存储、找回与云端钥匙': 'Advanced: local storage, recovery & cloud key',
    '重试': 'Retry', '正在重试…': 'Retrying…', '已开通': 'Done', '仍失败：': 'Still failing: ',
    '立即备份': 'Back up now',
    '从云端恢复': 'Restore from cloud',
    '正在搬…': 'Moving…',
    '请先登录再搬': 'Sign in to move',
    '已搬上云端': 'Saved to cloud',
    '本机已无副本': 'No local copies left',
    '搬家失败，稍后再试': 'Move failed, try again later',
    '云端搬家暂时不可用': 'Cloud move unavailable',
    '暂时没有可清理的草稿': 'Nothing to clear right now',
    '正在发送验证码…': 'Sending the code…',
    '验证码通道暂时不可用，请改用邮件登录链接。': 'Email codes are unavailable right now. Use the email sign-in link instead.',
    '验证码没发出去，请稍后重试。': 'The code did not go out. Try again in a moment.',
    '网络较慢：验证码没发出去，请重试。': 'The connection is slow, so the code did not go out. Try again.',
    '连不上发信通道，请检查网络后重试。': 'Cannot reach the mail service. Check your connection and try again.',
    '验证码通道尚未启用，请用密码或邮件链接登录。':
      'The email-code option is not enabled yet. Use password or email-link sign-in.',
    '手机号请用密码登录，验证码只发到邮箱。':
      'Phone accounts sign in with a password; codes are sent to email only.',
    '注册成功，但还需要去邮箱点确认链接；确认后再回来登录。':
      'Your account was created. Open the confirmation link in your inbox, then come back and sign in.',
    '注册没有返回登录态，请刷新页面后重试。': 'Sign-up did not return a session. Refresh the page and try again.',
    '登录失败，请重试。': 'Sign-in failed. Please try again.',
    '登录状态已失效，请重新登录。': 'Your session has expired. Please sign in again.',
    '续期没有拿到新会话': 'Could not refresh the session.',
    '请输入邮件里收到的 6 位数字验证码。': 'Enter the 6-digit code sent to your email.',
    '这个地址是系统内部账号，不能直接注册或登录；手机号请直接填号码，邮箱请用普通邮箱。':
      'This address is reserved for internal accounts and cannot be used to sign up or sign in. Enter your phone number directly, or use a normal email address.',
    '邮箱或手机号格式不正确，请检查后再试。': 'That email or phone number does not look right. Please check it.',
    '邮箱格式不正确，请检查后再发送登录邮件。': 'That email does not look right. Check it before sending the sign-in email.',
    '邮箱格式不正确，请检查后再发送重置链接。': 'That email does not look right. Check it before sending the reset link.',
    '邮箱格式不正确，请检查后再获取验证码。': 'That email does not look right. Check it before requesting a code.',
    '保存登录状态失败': 'Could not save the sign-in state.',
    '昵称不能为空': 'Nickname cannot be empty.',
    '登录已失效，需要重新登录': 'Your session has expired. Please sign in again.',
    '登录链接已失效或已被使用，请重新发送登录邮件。':
      'That sign-in link has expired or was already used. Send a new one.',
    '邮箱确认链接已失效或已被使用。回登录页输入这个邮箱并登录，提示未确认时点「没收到确认邮件？」重发。':
      'This email confirmation link has expired or was already used. Go back to sign in with this email; if it says unconfirmed, tap “Resend confirmation email”.',
    '重置密码链接已失效或已被使用，请回登录页点「忘记密码？」重新发送。':
      'This password reset link has expired or was already used. Go back to sign in and choose “Forgot password?” to send a new one.',
    '登录链接已被取消，请重新发送登录邮件。': 'The sign-in link was cancelled. Send a new one.',
    '登录链接没有完成，请重新发送登录邮件。': 'The sign-in link did not complete. Send a new one.',
    '续期暂时失败，保留登录状态稍后重试':
      'Could not refresh the session; you are still signed in. Try again later.',
    '网络较慢：连不上登录服务，请检查网络后重试。':
      'The connection is slow and the sign-in service cannot be reached. Check your network and try again.',
    '云端档案内容异常，已保留本机进度，未覆盖':
      'The cloud profile is malformed. Your local progress was kept and not overwritten.',
    '云端档案内容异常，已退出该账号；本机进度未受影响':
      'The cloud profile is malformed, so this account was signed out. Your local progress is unaffected.',
    '云端档案已合并到本机，但暂时无法写回云端，联网后会自动重试':
      'The cloud profile was merged into this device but could not be written back yet; it will retry when online.',
    '密码已保存，下次可以用这个账号登录。': 'Password saved. You can sign in with this account next time.',
    '密码已保存，但其他设备上的旧登录没能全部失效；请在那几台设备上退出后重新登录。': 'Password saved, but other devices could not be signed out. Please sign out on those devices and sign in again.',
    '当前页面已退出，但浏览器拒绝清除登录缓存；刷新后可能仍处于登录状态，请先清出空间再退出':
      'You are signed out on this page, but the browser refused to clear the sign-in cache. A refresh may sign you back in; free some storage and sign out again.',
    '暂时无法读取你的学习档案，这台设备上的进度不受影响':
      'Cannot read your study profile right now. Progress on this device is unaffected.',
    '本地暂存已合并到本机，但暂时无法写回云端，联网后会自动重试':
      'The local draft was merged into this device but could not be written back yet; it will retry when online.',
    '本地暂存档案形状异常，已保留未合并，本机进度不受影响':
      'The local draft has an unexpected shape and was kept unmerged. Local progress is unaffected.',
    '本机存储不可写，已退出该账号；本机进度未受影响':
      'This browser storage is read-only, so the account was signed out. Local progress is unaffected.',
    '本机存储不可写，无法暂存当前账号进度，已取消切换；本机进度未受影响':
      'This browser storage is read-only, so the account switch was cancelled and current progress was not saved. Local progress is unaffected.',
    '登录成功，但浏览器存储不可写；刷新后需要重新登录。':
      'Signed in, but browser storage is read-only. You will need to sign in again after a refresh.',
    '已发送到 {email}，点邮件里的登录按钮即可完成登录。链接只能用一次，请尽快点击（也可以在垃圾箱里找一下）。':
      'Sent to {email}. Open the sign-in button in the email to finish. The link works once, so use it soon (check spam too).',
    '重置链接已发到 {email}，点邮件里的按钮就回到这里设新密码（垃圾箱也翻一下）。':
      'Reset link sent to {email}. Open the button in the email to come back and set a new password (check spam too).',
    '验证码已发到 {email}，收 6 位数字填到下面；没收到先翻垃圾箱。':
      'Code sent to {email}. Enter the 6-digit code below; check spam if it does not arrive.',
    '验证码已发到 {email}；要换邮箱请重新获取。':
      'Code sent to {email}. To use another email, request a new code.',
    '重新发送 ({seconds}s)': 'Resend in {seconds}s',
    '获取验证码': 'Get code',
    '重新获取': 'Resend code',
    '重新获取 ({seconds}s)': 'Resend code in {seconds}s',
    '已为你建立专属学习档案': 'Your study profile is ready.',
    '已打开你在其他设备上的进度': 'Opened the progress from your other device.',
    '这个手机号已经注册过了，直接点「登录」。': 'This phone number is already registered — tap “Sign in”.',
    '账号已建立，正在读取你的学习档案…': 'Account created. Loading your study profile…',
    '选择备份文件': 'Choose backup file',
    '云端进度已被另一台设备更新': 'Cloud progress was updated by another device',
    '已导入 {n} 个键（跳过 {skipped} 个凭据/损坏项），正在刷新…':
      'Imported {n} keys (skipped {skipped} credential/corrupt items). Refreshing…',
    '读取备份文件失败': 'Couldn’t read the backup file',
    '导入本机备份': 'Import local backup',
    '选择之前导出的 SAT-Math JSON；会跳过登录会话与匿名凭据，导入后刷新页面生效。':
      'Choose a previously exported SAT-Math JSON. Sign-in sessions and anonymous credentials are skipped; refresh after import.',
    '登录链接已接收，但浏览器存储不可写；刷新后需要重新登录，请换用普通登录。':
      'The sign-in link was received, but browser storage is not writable. You will need to sign in again after refresh; use normal sign-in instead.',
    '账号可能已经建立，但还需要邮箱确认。请查收确认邮件，点完链接再回来登录；不要重复注册。':
      'Your account may already exist, but the email is not confirmed. Open the confirmation email, then come back and sign in — don’t sign up again.',
    '{msg} 如果稍后能用同一组邮箱密码登录，说明账号已经建立，不要重复注册。':
      '{msg} If the same email and password work later, the account already exists — don’t sign up again.',
    '验证码不对或已过期，请重新获取。': 'The code is wrong or has expired. Request a new one.',

    /* 设置面板 · 练习 / 关于 */
    '打开后，单元练习答题页也会显示计算器按钮；关闭则只有专项训练、单元抽查与模考可用。':
      'When on, the calculator also appears in Unit Practice; when off it is available only in Targeted Practice, Unit Quiz and Mock Test.',
    '登录后每位用户都有独立的学习档案，进度自动保存、自动跟随。':
      'Each signed-in user gets a separate study profile; progress saves and follows automatically.',
    '登录完全自愿，不登录也能做题、模考和保存本机进度；图片识别需单独登录 WorkBuddy Cloud。':
      'Signing in here is optional — practice, mock tests and on-device progress work without an account; image recognition needs a separate WorkBuddy Cloud sign-in.',

    /* 无障碍 / 悬停提示（英文页面上读屏也不该念中文） */
    '主要功能': 'Main navigation',
    '本板块成绩': 'Section score',
    '关闭题号弹层': 'Close the question map',
    '题号状态说明': 'Question status legend',
    '选择单元': 'Choose a unit',
    '错题学习总览': 'Wrong-answer overview',
    '关闭图片识别面板': 'Close image import',
    '拖入图片或点击选择，也可直接粘贴': 'Drop or click to pick a screenshot, or paste it here',
    '粘贴题干文字导入': 'Paste the question text to import',
    '按题干关键词查题': 'Find a question by keyword',
    '图认不出？把题干文字复制/打进来（英文原文最准），点右边按钮同样能配题导入。':
      'Image not readable? Paste the question text here.',
    '等不及？敲题干里的几个词或数字，比如 4x 24x 36 或 slope':
      'Search keywords, e.g. 4x',
    '不用贴图，自己造一张测试图跑一遍，确认这台机器能不能识别':
      'No screenshot needed: build a test image and check whether this device can read it',
    '只删掉本次导入写进去的记录，不动你原来的作答':
      'Removes only what this import wrote; your existing answers stay',
    '用文字导入': 'Import from text',
    '在题库里找': 'Find in the bank',
    '自检': 'Self-test',
    '撤销本次导入': 'Undo this import',
    '上传题目截图，AI 识别文字与公式并自动匹配题库':
      'Upload a question screenshot; AI reads the text and formulas and matches the bank',
    '登录 WorkBuddy Cloud 后才能使用云端 AI 图片识别':
      'Sign in to WorkBuddy Cloud to use cloud AI image reading',
    '错题统计': 'Wrong-answer stats',
    '按单元筛选': 'Filter by unit',
    '题目信息': 'Question info',
    '本节成绩': 'Section score',
    /* 记录页「未做完档案」的继续入口：此前只有 exam.js 的官方卷态走
       'Continue test'，history 页这颗按钮是硬编码中文，英文模式下裸露。 */
    '继续这卷': 'Continue this test',
    /* 错因标题：错题页 .cause-box 首行是「错因 · topic」拼装串，
       t() 按 ' · ' 切开逐段查本表，所以这里只放不带 topic 的那半句。 */
    '未作答 / 时间分配': 'Unanswered / time management',
    '作答格式': 'Answer format',
    '符号判断错误': 'Sign error',
    '整体符号 / 移项错误': 'Overall sign / transposition error',
    '斜率符号错误': 'Slope sign error',
    '截距符号错误': 'Intercept sign error',
    '截距计算错误': 'Intercept calculation error',
    '斜率计算错误': 'Slope calculation error',
    '倒数 / 比例混淆': 'Reciprocal / ratio confusion',
    '倍数 / 单位换算错误': 'Multiple / unit conversion error',
    '倍数与单位换算': 'Multiple and unit conversion',
    '计算精度 / 算术失误': 'Precision / arithmetic error',
    '图像对应关系判断错误': 'Graph matching error',
    '图像对应关系': 'Graph matching',
    '指数 / 变量位置混淆': 'Exponent / variable position confusion',
    '增长率底数 / 周期换算错误': 'Growth base / period conversion error',
    '方程形式判断错误': 'Equation form error',
    '方程形式判断': 'Equation form',
    '计算或公式应用错误': 'Calculation or formula error',
    '数值判断错误': 'Value error',
    '概念判断错误': 'Concept error',
    '知识点概念未掌握': 'Concept not mastered',
    '条件转化失误': 'Condition handling error',
    '时间分配': 'time management',
    '图形暂缺': 'Figure unavailable',
    '圆': 'Circles',
    '图形或公式选项': 'Figure or formula choice',
    /* 练习页工具栏是静态 HTML，文本节点只有「意见」；aria-label/title 是「意见箱」。
       词条缺失时英文界面会露中文，读屏也读中文。 */
    '意见': 'Feedback',
    '意见箱': 'Feedback',
  };

  /* 带数字的句子：模板字符串拼出来的是一个整体文本节点，靠模式匹配 */
  var PATS = [
    [/^划掉选项 ([A-E])$/, 'Cross out choice $1'],
    [/^取消划掉选项 ([A-E])$/, 'Restore choice $1'],
    /* 选项图的 alt/title（choice-figures.js）与划掉按钮的 aria-label（crossout.js）
       是「选项 A」「选项 A（只读）」这种半句中文，整串字典匹配不到，只能走模式。 */
    [/^选项 ([A-E]) 已划掉（只读）$/, 'Choice $1 crossed out (read only)'],
    [/^选项 ([A-E])（只读）$/, 'Choice $1 (read only)'],
    [/^选项 ([A-E])$/, 'Choice $1'],
    [/^← 返回(.+)$/, '← Back to $1'],
    [/^返回(.+)$/, 'Back to $1'],
    [/(.+) · 第 (\d+) 题$/, '$1 · Question $2'],
    [/^Resume · (.+) 第 (\d+) 题$/, 'Resume · $1 Question $2'],
    [/^已找回 (\d+) 条作答，正在同步云端。$/, 'Recovered $1 answers; syncing to the cloud.'],
    [/^已找回 (\d+) 条作答，已保存在本机，联网后同步云端。$/, 'Recovered $1 answers; saved on this device and will sync when online.'],
    [/^错题（(\d+)）$/, 'Wrong answers ($1)'],
    [/^第 (\d+) 单元$/, 'Unit $1'],
    /* 练习页分组标题是「单元 N · 单元名」前缀式，原来的模式只认后缀式，
       英文界面实测停在「单元 1 · Heart of Algebra」半中半英。 */
    [/^单元 (\d+) · (.+)$/, 'Unit $1 · $2'],
    [/^单元 (\d+)$/, 'Unit $1'],
    [/^([^·]+) · 单元 (\d+)$/, '$1 · Unit $2'],
    [/^题目导航：第 (\d+) \/ (\d+) 题$/, 'Question navigator: $1 of $2'],
    [/^第 (\d+) 题$/, 'Question $1'],
    [/^第 (\d+) 题，/, 'Question $1, '],
    [/^ · 第 (\d+) 题$/, ' · Question $1'],
    [/^第 (\d+) 空$/, 'Blank $1'],
    /* 题号计数是「第 N / M 题」这种拼接串，字典按整串匹配永远命中不了，
       英文模式下讲义题号、练习页脚、结果分数都留在中文（实测 "第 1 / 9 题"）。
       这里按模式翻，和 exam.js 里 OFFICIAL 分支的 "Question N of M" 保持同一口径。 */
    [/^第 (\d+) \/ (\d+) 题$/, 'Question $1 of $2'],
    [/^第 (\d+) \/ (\d+) 空$/, 'Blank $1 of $2'],
    [/^([1-4]\.\d+) 圆(?= |·|$)/, '$1 Circles'],
    [/^Weak spot: 综合$/, 'Weak spot: Mixed'],
    [/^答对 (\d+) \/ (\d+) 题$/, '$1 of $2 correct'],
    [/^(\d+) \/ (\d+) 题答对$/, '$1 of $2 correct'],
    [/^答对 (\d+) \/ (\d+) 题 · 正确率 (\d+)%$/, '$1 of $2 correct · $3% accuracy'],
    /* 讲义面包屑是 "讲义复习 › U1" 一整串，' › ' 不参与 ' · ' 拆分，同上。 */
    [/^讲义复习 › (?:U|单元 )(\d+)$/, 'Lecture Review › Unit $1'],
    [/^显示 (\d+) 道 · 含历史错题与已订正记录$/, 'Showing $1 · includes past and corrected items'],
    /* 题库来源字段是「练习册 P54」这种拼装串，英文模式下只换前缀 */
    [/^练习册 (.+)$/, 'Workbook $1'],
    [/^讲义 (.+)$/, 'Lecture $1'],
    [/^教材原题（练习册 (.+)）$/, 'Textbook ($1)'],
    [/^(\d+) 道错题$/, '$1 wrong answers'],
    [/^(\d+) 道错题已加入错题回顾。$/, '$1 wrong answers added to Wrong Answers.'],
    [/^答对 (\d+) 题$/, '$1 correct'],
    [/^还有 (\d+) 题未作答，交卷后按错误计入成绩。$/, '$1 unanswered; they count as wrong after you submit.'],
    [/^剩余 (\d+) 分钟。$/, '$1 minutes left.'],
    [/^(\d+) 题$/, '$1 questions'],
    [/^(\d+) 道$/, '$1 questions'],
    [/^(\d+) 次记录$/, '$1 attempt'],
    [/^(\d+) 分$/, '$1 min'],
    [/^(\d+) 秒$/, '$1 s'],
    [/^(\d+) 题答对$/, '$1 correct'],
    [/^(\d+) 题，$/, '$1 questions, '],
    [/^已导入 (\d+) 道：新增错题 (\d+) 道 · 已有作答仅只读展示 (\d+) 道（未改动）· 未匹配 (\d+) 道$/,
      'Imported $1: $2 new, $3 read-only (existing answers), $4 unmatched'],
    /* 记录页成绩卡：标题/原始分/自适应路径/正确答案都是脚本拼出来的整串，
       字典按整串永远命中不了，按模式翻。 */
    [/^计时模考 · 全卷 (\d+) 题$/, 'Timed practice test · Full test, $1 questions'],
    [/^计时模考 · 未交卷$/, 'Timed practice test · Not submitted'],
    [/^原始分 (.+) \/ (\d+)$/, 'Raw score $1 / $2'],
    [/^自适应路径 (.+)$/, 'Adaptive path $1'],
    [/ · 正确 (.+)$/, ' · Correct $1'],
    /* 图片识别进度：数字是运行时拼进去的，整串永远命中不了字典 */
    [/^正在下载识别语言包 (\d+)%$/, 'Downloading the reader language pack $1%'],
    [/^自检通过：(\d+(?:\.\d+)?) 秒，认到「(.+)」（这一条只是演示图，不会写进错题本）$/, 'Self-test passed: $1 s, read “$2” (demo only — not written to the mistake book).'],
    [/^正在准备第 (\d+) \/ (\d+) 张…$/, 'Preparing image $1 of $2…'],
    [/^正在识别第 (\d+) \/ (\d+) 块…$/, 'Reading part $1 of $2…'],
    [/^正在比对 (\d+) 道候选题…$/, 'Checking $1 candidates…'],
    [/^正在比对候选题（模型 (\d+)\/?(\d+)?）…$/, 'Checking candidates…'],
    [/^正在识别（视觉模型 (\d+) \/ (\d+)）…$/, 'Reading the image…'],
    [/^正在交叉核对（第二模型）…$/, 'Double-checking…'],
    [/^正在交叉核对（第二模型）：(.+)$/, 'Double-checking: $1'],
    /* 图片识别：数字/标题是运行时拼进去的整句 */
    [/^登录发起失败：(.+)$/, 'Sign-in failed: $1'],
    [/^昵称未能保存：(.+)$/, 'Couldn’t save nickname: $1'],
    [/^文字最像的是 (.+) · #(\d+)（(\d+)%），但没到自动写入的把握，下面点一下即导入。$/, 'Closest text match: $1 · #$2 ($3%) — not confident enough to auto-import; tap it below to import.'],
    [/^没找到匹配「(.+)」的题。试试只敲数字（如 24 36）或题干里的英文短语。$/, 'No question matched “$1”. Try just the numbers (e.g. 24 36) or an English phrase from the stem.'],
    [/^题库里找到 (\d+) 道，点一道即导入。$/, 'Found $1 in the bank — tap one to import.'],
    [/^这道题已有作答记录，按「只增不改」原则没有改动（(.+)）。$/, 'This question already has an answer record; nothing was changed (append-only).'],
    /* 存储面板：清理按钮的结果与水位是数字运行时拼进去的，整串命中不了字典 */
    [/^已清理约 (.+) 缓存$/, 'Cleared about $1 of caches'],
    [/^含离线缓存 (\d+) 项$/, 'includes $1 offline entries'],
    [/^草稿已先备份到云端$/, 'Drafts backed up to the cloud first'],
    [/^应用数据约 (.+)$/, 'App data about $1'],
    [/^浏览器站点占用 (.+) \/ 配额 (.+)$/, 'Browser using $1 of $2 for this site'],
  ];

  var FORCED_LANG = null;
  function getLang() {
    if (FORCED_LANG) return FORCED_LANG;
    /* 模考从第一帧就是英文：骨架、skip link、导航都要在 exam.js 之前说英文。 */
    try {
      if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('mode') === 'mock') return 'en';
    } catch (e) {}
    try {
      var v = localStorage.getItem(KEY);
      if (v === 'en' || v === 'zh') return v;
    } catch (e) {}
    return 'zh';
  }

  function t(s) {
    if (s == null) return s;
    if (Object.prototype.hasOwnProperty.call(EN, s)) return EN[s];
    /* 含中文才做词块替换，纯英文/数字串原样返回，避免误伤题干 */
    if (/[\u4e00-\u9fff]/.test(s)) {
      s = phraseReplace(s);
      /* 「A · B · C」整串：按分隔符切开逐段查字典，标题/面包屑靠这个拼出来 */
      if (/[\u4e00-\u9fff]/.test(s)) s = splitTranslate(s);
    }
    if (!/[\u4e00-\u9fff]/.test(s)) return s;
    for (var i = 0; i < PATS.length; i++) {
      if (PATS[i][0].test(s)) {
        /* 模式里常带着中文数据（小节名、单元名），翻完再按「 · 」补一遍，
           否则整句英文里会夹着一截中文，比不翻更难看 */
        var pat = s.replace(PATS[i][0], PATS[i][1]);
        if (/[\u4e00-\u9fff]/.test(pat)) pat = splitTranslate(pat);
        return pat;
      }
    }
    return s;
  }

  /* 「A · B · C」按分隔符切开逐段查字典，标题/面包屑/整句里的数据名都靠这个拼出来 */
  function splitTranslate(s) {
    return s.split(' · ').map(function (part) {
      var k = part.trim();
      if (Object.prototype.hasOwnProperty.call(EN, k)) return EN[k].trim();
      var pk = phraseReplace(k);
      return /[\u4e00-\u9fff]/.test(pk) ? part : pk;
    }).join(' · ');
  }

  /* 暴露给同页脚本与测试用：脚本里拼出来的整句（带小节名等数据）需要同一套翻法 */
  try { window.__i18nT = t; } catch (e) {}

  var SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|CODE|PRE)$/;

  /* 发布版把整本英文词典拆到 i18n-en.js；词典没到之前绝不能开工。
     只剩词块表时翻出来就是「计时尚Not started」这种半截中英混排，
     比整页中文更难看——宁可先留中文，等词典到了再一次性全译。 */
  function dictReady() {
    return !!(EN && Object.keys(EN).length);
  }

  function translateTextNode(node) {
    if (!dictReady()) return;
    var raw = node.nodeValue;
    if (!raw || raw.indexOf('\u0000') >= 0) return;
    // 只处理含中文的节点
    if (!/[\u4e00-\u9fff]/.test(raw)) return;
    var trimmed = raw.trim();
    if (!trimmed) return;
    var out = t(trimmed);
    if (out === trimmed) return;
    node.nodeValue = raw.replace(trimmed, out);
  }

  function translateAttrs(elm) {
    ['placeholder', 'title', 'aria-label', 'alt'].forEach(function (name) {
      var v = elm.getAttribute && elm.getAttribute(name);
      if (!v || !/[\u4e00-\u9fff]/.test(v)) return;
      var out = t(v.trim());
      if (out !== v.trim()) elm.setAttribute(name, out);
    });
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { translateTextNode(root); return; }
    if (root.nodeType !== 1) return;
    if (SKIP.test(root.tagName)) return;
    if (root.hasAttribute && root.hasAttribute('data-i18n-skip')) return;
    translateAttrs(root);
    var stack = [root];
    while (stack.length) {
      var el = stack.pop();
      if (el.nodeType === 3) { translateTextNode(el); continue; }
      if (el.nodeType !== 1 || SKIP.test(el.tagName)) continue;
      if (el !== root && el.hasAttribute && el.hasAttribute('data-i18n-skip')) continue;
      var kids = el.childNodes;
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k.nodeType === 3) translateTextNode(k);
        else if (k.nodeType === 1) { translateAttrs(k); stack.push(k); }
      }
    }
  }

  /* 页面元数据（浏览器「页面信息」与分享预览）不在 body 里，walk() 翻不到。
     英文模式如果只翻标题，description / og:* 仍是中文，分享出去的卡片和
     书签详情就是一句中文；这里把站内这几个固定描述按原文映射成英文。 */
  var META_EN = {
    'SAT Math：SAT 数学练习（单元练习 / 专项训练）、讲义复习、单元抽查、计时模考与错题回顾。':
      'SAT Math: digital SAT math practice (unit drills and targeted sets), notes review, unit quizzes, timed mock tests, and mistake review.',
    'SAT Math 真题练习：单元练习与专项训练，按单元与板块刷题，内置参考公式表、题目导航，做题进度保存在本机。':
      'SAT Math practice: unit drills and targeted practice by unit and section, with a built-in reference sheet, question navigator and progress saved on this device.',
    'SAT Math 模考记录：历次模考与抽查成绩、未做完存档、错题与补强报告。':
      'SAT Math records: scores from past mock tests and unit quizzes, unfinished sessions, mistakes and focus reports.',
    'SAT Math 错题回顾：集中查看、重做与导入错题，做题进度保存在本机。':
      'SAT Math mistakes: review, redo and import missed questions; progress stays on this device.',
    'SAT Math 单元抽查与计时模考：按单元抽测、计时模拟，含参考公式表、答题导航与成绩报告。':
      'SAT Math unit quizzes and timed mock tests: per-unit quizzes, timed simulation, reference sheet, question navigator and score reports.',
    '讲义复习：按原书小节顺序练习讲义题目，题卡标注 讲义 p{页} #{页内题号}，与真题板块完全分开。':
      'Notes review: work through the lecture questions in book order; cards show the lecture page and question number and stay separate from practice sections.',
    'Digital SAT 数学练习、计时模考、错题追踪与讲义复习。':
      'Digital SAT math practice, timed mock tests, mistake tracking and notes review.',
    'SAT Math 是什么、由谁维护、数据放在哪里、如何联系我们。':
      'What SAT Math is, who maintains it, where data is stored, and how to contact us.',
    'SAT Math 收集哪些数据、为什么收集、存在哪里、保留多久、怎么删除。':
      'What SAT Math collects, why, where it is stored, how long it is kept, and how to delete it.',
    'SAT Math 的使用范围、内容版权、免责与账号规则。':
      'SAT Math scope of use, content rights, disclaimers and account rules.',
    'SAT Math 使用的第三方字体、图标与开源组件许可。':
      'Licenses for the third-party fonts, icons and open-source components used by SAT Math.',
    'SAT Math 离线可用性：检查缓存、补齐离线资源，断网也能继续练。':
      'SAT Math offline availability: check the cache and fill in offline resources so practice continues without a network.',
    'SAT Math 找回作答：用邮箱链接或设备档案恢复本机进度。':
      'SAT Math recover answers: restore this device’s progress with an email link or device profile.'
  };
  var META_SELECTOR = 'meta[name="description"],meta[property="og:description"],meta[name="twitter:description"]';
  function applyMeta() {
    if (typeof document === 'undefined') return;
    var en = getLang() === 'en';
    var nodes = document.querySelectorAll(META_SELECTOR);
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!el.hasAttribute('data-zh-content')) el.setAttribute('data-zh-content', el.getAttribute('content') || '');
      var zh = el.getAttribute('data-zh-content') || '';
      el.setAttribute('content', en ? (META_EN[zh] || zh) : zh);
    }
    /* og:title / twitter:title 跟标签页标题走，避免同一个页面两个名字 */
    var title = document.title;
    var titles = document.querySelectorAll('meta[property="og:title"],meta[name="twitter:title"]');
    for (var j = 0; j < titles.length; j++) {
      if (!titles[j].hasAttribute('data-zh-title')) titles[j].setAttribute('data-zh-title', titles[j].getAttribute('content') || '');
      titles[j].setAttribute('content', en ? title : (titles[j].getAttribute('data-zh-title') || title));
    }
  }
  var ORIG_TITLE = null;
  function applyAll() {
    if (typeof document === 'undefined') return;
    if (getLang() === 'en' && !dictReady()) return;
    walk(document.body);
    document.body.setAttribute('data-i18n-en', '1');
    /* 页面级遮罩只认这个：词典到了、DOM 真翻完，才允许揭幕。 */
    document.documentElement.setAttribute('data-i18n-ready', '1');
    /* 浏览器标签标题也一起翻（首屏只翻一次，切回中文用原文还原） */
    if (ORIG_TITLE == null) ORIG_TITLE = document.title;
    document.title = getLang() === 'en' ? t(ORIG_TITLE) : ORIG_TITLE;
    applyMeta();
  }

  /* 发布版把英文词典拆到 i18n-en.js，中文模式完全不下载它（省 26KB gzip）。
     中文用户点「语言 → English」时按需补一次，装好后把排队的回调跑掉；
     源仓库/测试里 EN 已是全量，这里直接走同步分支。 */
  var DICT_PENDING = false, DICT_WAIT = [];
  function ensureDict(cb) {
    if (global.__TD_I18N_EN || (EN && Object.keys(EN).length)) {
      if (global.__TD_I18N_EN) { EN = global.__TD_I18N_EN; PATS = global.__TD_I18N_PATS || PATS; }
      if (cb) cb();
      return;
    }
    if (typeof document === 'undefined') { if (cb) cb(); return; }
    if (cb) DICT_WAIT.push(cb);
    if (DICT_PENDING) return;
    DICT_PENDING = true;
    var v = '', sc = document.querySelector('script[src*="i18n.js"]');
    if (sc) { var m = /[?&]v=([^&]+)/.exec(sc.getAttribute('src') || ''); if (m) v = '?v=' + m[1]; }
    var el = document.createElement('script');
    el.src = 'i18n-en.js' + v;
    function done(failed) {
      if (!failed) {
        EN = global.__TD_I18N_EN || EN;
        PATS = global.__TD_I18N_PATS || PATS;
      } else {
        /* 词典 404/断网：宁可露出中文，也不能把模考首屏永远锁在「Preparing」。 */
        try { document.documentElement.setAttribute('data-i18n-ready', '1'); } catch (e) {}
      }
      DICT_PENDING = false;
      var q = DICT_WAIT; DICT_WAIT = [];
      for (var i = 0; i < q.length; i++) { try { q[i](); } catch (e) {} }
    }
    el.onload = function () { done(false); };
    el.onerror = function () { done(true); };
    (document.head || document.documentElement).appendChild(el);
  }

  function setLang(lang) {
    lang = (lang === 'en') ? 'en' : 'zh';
    try { localStorage.setItem(KEY, lang); } catch (e) { console.warn('保存语言失败', e); }
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('lang', lang === 'en' ? 'en' : 'zh-CN');
      document.documentElement.setAttribute('data-lang', lang);
      if (lang === 'en') { ensureDict(function () { applyAll(); watch(); }); }
      else {
        /* 英文模式是就地替换 DOM 文本，切回中文没法逐处还原：直接重载一次，
           页面回到代码里写的中文原文。作答都自动保存，重载不丢数据。 */
        if (document.body && document.body.getAttribute('data-i18n-en') === '1') {
          try { document.location.reload(); } catch (e) {}
        } else if (ORIG_TITLE != null) document.title = ORIG_TITLE;
      }
    }
    if (global.TDSync) { try { global.TDSync.notify(KEY); } catch (e) {} }
    try { global.dispatchEvent(new CustomEvent('td-lang-change', { detail: { lang: lang } })); } catch (e) {}
    return lang;
  }


  /* 词块表：小节名 / 单元名 / 状态词出现在整句里时也能翻（长词优先替换，
     这样「Topic 20 · 模型与散点图」和「继续上次练习 · … 第 3 题」都能整体变英文）。 */
  var PHRASES = {
    /* 单元名 */
    '代数核心': 'Heart of Algebra',
    '问题解决与数据分析': 'Problem Solving & Data Analysis',
    '高等数学': 'Advanced Math',
    '几何与三角': 'Geometry & Trigonometry',
    /* 教材小节 */
    '线性方程与函数图像': 'Linear Equations and Graphs',
    '一元线性方程求解': 'Solving Linear Equations',
    '线性函数与方程解读': 'Interpreting Linear Functions and Equations',
    '线性方程与不等式应用题': 'Linear Equations and Inequalities Word Problems',
    '线性不等式与图像': 'Linear Inequalities and Graphs',
    '绝对值与方程': 'Absolute Value and Equations',
    '比率、百分比与单位换算': 'Ratios, Percentages, and Unit Conversion',
    '比率、比例与单位换算': 'Ratios, Proportions, and Unit Conversion',
    '散点图与统计图表': 'Scatterplots and Statistical Graphs',
    '线性与指数关系': 'Linear and Exponential Relationships',
    '概率与条件概率': 'Probability and Conditional Probability',
    '数据分析：集中与离散': 'Data Analysis: Center and Spread',
    '分布与集中、离散度量': 'Distributions and Measures of Center and Spread',
    '样本推断与误差范围': 'Inference from Sample Statistics and Margin of Error',
    '统计论断评估': 'Evaluating Statistical Claims',
    '模型与散点图': 'Models and Scatterplots',
    '百分数': 'Percentages',
    '指数、根式与多项式运算': 'Exponents, Radicals, and Polynomials',
    '二次、根式与分式方程': 'Quadratic, Radical, and Rational Equations',
    '二次与多项式函数图像': 'Graphs of Quadratic and Polynomial Functions',
    '函数记号与变换': 'Function Notation and Transformations',
    '非线性函数建模与解读': 'Modeling and Interpreting Nonlinear Functions',
    '非线性建模与解读': 'Modeling and Interpreting Nonlinear Relationships',
    '二次函数与建模': 'Quadratic Functions and Modeling',
    '多项式与因式': 'Polynomials and Factors',
    '有理式与根式': 'Rational and Radical Expressions',
    '指数与根式运算': 'Exponents and Radicals',
    '方程与不等式应用': 'Applications of Equations and Inequalities',
    '函数记号与图像': 'Function Notation and Graphs',
    '二次方程与判别式': 'Quadratic Equations and the Discriminant',
    '线性方程组解的个数': 'Number of Solutions of Linear Systems',
    '两点坐标与直线（Desmos）': 'Points, Lines, and Desmos',
    '线性关系典型题': 'Typical Linear Relationship Problems',
    '线性不等式': 'Linear Inequalities',
    '直线与角': 'Lines and Angles',
    '三角形全等与相似': 'Triangle Congruence and Similarity',
    '面积与体积': 'Area and Volume',
    '三角函数与单位圆': 'Trigonometry and the Unit Circle',
    '圆（练习册）': 'Circles (Workbook)',
    '几何综合': 'Geometry Review',
    '直角三角形与三角函数': 'Right Triangles and Trigonometry',
    '函数图像': 'Graphs of Functions',
    '绝对值方程双解': 'Two solutions of an absolute-value equation',
    '绝对值方程可能值': 'Possible values in an absolute-value equation',
    '绝对值': 'Absolute Value',
    '函数表达式变换': 'Transforming Function Expressions',
    /* 状态与常用短语 */
    '单元练习': 'Unit Practice',
    '模考记录': 'Test History',
    '模考': 'Mock Test',
    '未开始': 'Not started',
    '进行中': 'In progress',
    '已完成': 'Completed',
    '继续上次练习 · ': 'Resume · ',
    /* 练习页横幅把 kicker 与分隔符拆成两个节点，单看 kicker 只有这五个字。 */
    '继续上次练习': 'Resume',
    '教材原题（练习册 P200–207）': 'Textbook questions (Workbook P200–207)',
    '讲义（TESTDAILY）': 'Lecture (TESTDAILY)',
    '专项训练': 'Targeted Practice',
    '专项练习': 'Targeted Practice',
    '薄弱点：': 'Weak spot: ',
    '讲义题目正在补充，稍后再来。': 'Lecture questions are still being added, check back later.',
    /* 讲义页（jiangyi.html）用的是教材目录里的小节名，跟练习页的 20 个板块名
       不完全同形（「散点图与表格图像」vs「散点图与统计图表」），页脚
       「2.2 散点图与表格图像 · p45 #1」整串靠词块表翻，缺一条就整行留中文。 */
    '比率、比例、百分比与单位换算': 'Ratios, Proportions, Percentages, and Unit Conversion',
    '散点图与表格图像': 'Scatterplots and Table Graphs',
    '数据分析：集中趋势与离散程度': 'Data Analysis: Center and Spread',
    '调查、观察性研究与实验': 'Surveys, Observational Studies, and Experiments',
    '样本统计推断与误差范围': 'Sample Inference and Margin of Error',
    '等价表达式：因式分解与分离': 'Equivalent Expressions: Factoring and Isolating',
    '运算：指数与根式、有理式、多项式': 'Operations: Exponents, Radicals, Rationals, and Polynomials',
    '求解：二次、根式、分式方程与非线性方程组': 'Solving: Quadratic, Radical, and Rational Equations and Nonlinear Systems',
    '图像：二次、指数与多项式函数': 'Graphs: Quadratic, Exponential, and Polynomial Functions',
    '非线性函数的建立与解读': 'Modeling and Interpreting Nonlinear Functions',
    '三角形、全等与相似': 'Triangles, Congruence, and Similarity',
    /* 词块表是无边界替换，单字「圆」绝不能进表：会把「单位圆」拆成「单位Circles」。
       只补它出现过的完整说法，4.5 那一行的小节名另用 PATS 收（见 PATS 末尾）。 */
    '与单位圆': 'and the Unit Circle',
    '单位圆': 'Unit Circle',
    '圆的方程': 'Equation of a Circle',
    /* 错题页标题与统计行是「Weak spot: 1.1 由参数判断直线图像」这种拼串，
       这两条只在 EN 精确表里，整句命中不了 → 补进词块表。 */
    '由参数判断直线图像': 'Identify a line graph from its parameters',
    'x 截距（填空）': 'x-intercept (fill-in)',
    'x 截距': 'x-intercept',
    '概念判断错误': 'Concept error',
    '真题练习': 'Practice',
  };
  var PKEYS = Object.keys(PHRASES).map(function (k) { return [k, PHRASES[k]]; })
    .sort(function (a, b) { return b[0].length - a[0].length; });

  function phraseReplace(s) {
    for (var i = 0; i < PKEYS.length; i++) {
      if (s.indexOf(PKEYS[i][0]) >= 0) s = s.split(PKEYS[i][0]).join(PKEYS[i][1]);
    }
    return s;
  }

  /* 单页强制语言：模考页是英文 Bluebook 界面，设置面板也要跟着英文，
     但用户全站的偏好不能被这一次改动。 */
  function force(lang) {
    var next = (lang === 'en') ? 'en' : 'zh';
    var changed = FORCED_LANG !== next;
    FORCED_LANG = next;
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('lang', FORCED_LANG === 'en' ? 'en' : 'zh-CN');
      document.documentElement.setAttribute('data-lang', FORCED_LANG);
      /* 模考页会在用户语言仍是中文时强制英文；此时发布版 i18n-en.js 还没加载，
         直接 applyAll 只能靠 PHRASES 做无边界替换，会把「计时尚未开始」
         拆成「计时尚 Not started」。等整本词典到位再翻。 */
      if (FORCED_LANG === 'en') { ensureDict(function () { applyAll(); watch(); }); }
      /* force() 原来只改根节点属性、不发事件；模考页强制英文后，
         依赖 td-lang-change 的动态文案（如开场页法律入口）会停在旧语言。 */
      if (changed) {
        try {
          global.dispatchEvent(new CustomEvent('td-lang-change', { detail: { lang: FORCED_LANG } }));
        } catch (e) { }
      }
    }
    return FORCED_LANG;
  }

  var api = { t: t, get: getLang, set: setLang, apply: applyAll, order: EN, force: force };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TDI18n = api;

  if (typeof document !== 'undefined') {
    var lang0 = getLang();
    document.documentElement.setAttribute('lang', lang0 === 'en' ? 'en' : 'zh-CN');
    document.documentElement.setAttribute('data-lang', lang0);
    if (lang0 === 'en') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { ensureDict(function () { applyAll(); watch(); }); });
      } else { ensureDict(function () { applyAll(); watch(); }); }
    }
    var WATCHING = false;
    function watch() {
      if (WATCHING) return;
      if (!global.MutationObserver || !document.body) return;
      WATCHING = true;
      var obs = new global.MutationObserver(function (muts) {
        if (getLang() !== 'en') return;
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === 'characterData') translateTextNode(m.target);
          else if (m.type === 'attributes') translateAttrs(m.target);
          else for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
        }
      });
      obs.observe(document.body, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label', 'alt']
      });
      /* <title> 由各页脚本随时改写（每换一节就换标题），单独盯 head：
         英文模式下标题一出现中文就翻，切回中文后由页面自己写回原文。 */
      try {
        var headObs = new global.MutationObserver(function () {
          if (getLang() !== 'en') return;
          var ti = document.title;
          if (!ti || !/[\u4e00-\u9fff]/.test(ti)) return;
          var out = t(ti);
          if (out === ti) return;   /* 翻不动就别写，写同值会再触发观察者 → 死循环 */
          ORIG_TITLE = ti;
          document.title = out;
        });
        headObs.observe(document.head || document.documentElement, { childList: true, subtree: true, characterData: true });
      } catch (e) {}
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
