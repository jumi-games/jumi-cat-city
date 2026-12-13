/* src/dollhouse/boot.js — 整合：娃娃屋當首屏，3D 城市退為背景舞台。
 * 「出門逛全城」→ 暫停娃娃屋、顯示既有城市捏貓/遊玩；「回貓窩」→ 回來狀態保留。
 */
'use strict';
(function () {
  var root = document.getElementById('dollhouse');
  if (!root || !window.DollhouseUI || !window.DollhouseEngine ||
      !window.DollhouseAdapter) return;
  var seed = null;
  try {
    var m = location.hash.match(/seed=([A-Za-z0-9_-]+)/) ||
      location.search.match(/seed=([A-Za-z0-9_-]+)/);
    if (m) seed = m[1];
  } catch (e) {}
  window.__dollhouseActive = true;
  var handle = window.DollhouseUI.mount(root,
    window.DollhouseAdapter.wrap(window.DollhouseEngine), {
      seed: seed || undefined,
      onExitCity: function () {
        handle.pause();
        window.__dollhouseActive = false;
        root.style.display = 'none';
        var back = document.getElementById('backHomeBtn');
        if (back) back.style.display = '';
      },
    });
  var backBtn = document.getElementById('backHomeBtn');
  if (backBtn) backBtn.addEventListener('click', function () {
    root.style.display = '';
    window.__dollhouseActive = true;
    handle.resume();
    backBtn.style.display = 'none';
  });
  window.__dollhouse = { handle: handle,
    state: function () { return handle.getState(); },
    usingFallback: handle.usingFallbackEngine };
})();
