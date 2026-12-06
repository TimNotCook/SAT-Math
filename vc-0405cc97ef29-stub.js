/* 临时替身后端：verify_cloud_branches 生成，跑完即删，不进仓库 */
(function () {
  var q = new URLSearchParams(location.search), MODE = q.get('vc') || 'ok';
  var UID = MODE === 'switch' ? 'uid-B' : 'e2e-uid';
  function rec(score, correct) {
    return { date: 1750000000000, mode: 'mock', finished: true, correct: correct, total: 44, elapsed: 5400,
      estimate: { scaled: score, raw: correct, rawMax: 44, path: 'harder' },
      detail: [{ id: 'TD-11-17', given: 'B', answer: 'B', correct: true }],
      report: { priority: [{ name: '线性方程', reason: '错 1 题', action: '重做 1.1', wrongIds: ['TD-14-13'] }] } };
  }
  var ARCH = { 'tdsat_exam_suite_results_v1': JSON.stringify([rec(680, 30)]) };
  window.TDSUPA = {
    available: function () { return true; }, backend: 'stub',
    onState: function (cb) { setTimeout(function () { cb({ uid: UID, email: 'e2e@local', displayName: '' }); }, 0); },
    user: function () { return { uid: UID, email: 'e2e@local', displayName: '' }; },
    getArchive: function () {
      if (MODE === 'reject') return Promise.reject(new Error('network down'));
      return Promise.resolve({ payload: ARCH, nickname: '', updated_at: '2026-11-26T00:00:00Z' });
    },
    pushProgress: function () { return Promise.resolve(true); },
    updateNickname: function () { return Promise.resolve(true); },
    signOut: function () { return Promise.resolve(true); },
    sendOtp: function () { return Promise.resolve(true); },
    verifyOtp: function () { return Promise.resolve(true); }
  };
})();