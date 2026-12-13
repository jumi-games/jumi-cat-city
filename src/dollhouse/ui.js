/* src/dollhouse/ui.js — 娃娃屋前景 UI：捏貓 → 房間剖面生活 → 意圖佇列 → 建造 → 貓日記。
 * 職責：只做前景娃娃屋的呈現與互動；模擬全在 DollhouseEngine（另一路平行開發）。
 * 依賴：同目錄 ui.css（整合者 <link> 引入）。classic script，掛 globalThis.DollhouseUI。
 * 約定 API（只依賴這些，其餘全防禦性 fallback）：
 *   engine.createWorld(seed,{family}) / engine.tick(state,dt) / engine.queueIntent(state,catId,action)
 *   engine.makeDiary(state) / engine.evaluateHome(state)
 *   state.cats[]/humans[]/objects[]/events[]/tickCount
 *   貓：id,name,isPlayer,isJumi,needs,personality,quirk,identity{color,patch,socks,earNotch,foggy},
 *       pos{x,y}(0-100),mood,currentAction,bubble(icon 字串)
 *   物件：id,name,icon,pos{x,y},capacity,occupants[]
 * engine 缺席/不完整時內建 fallback mini-engine，UI 仍可完整跑（整合後自動改用真 engine）。
 * 紅線：貓不講人話（焗米只喊「飯呢？/罐頭呢？」）、不用任何他牌商標元素、聲光少字。
 */
'use strict';
(function () {
  /* ================= 小工具 ================= */
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[<>&"']/g, function (c) {
    return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls;
    if (html != null) n.innerHTML = html; return n; }
  function hashStr(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); }
  function mulberry(seed) { var a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  var REDUCED = false;
  try { REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  function colorCss(c, fallback) {
    if (typeof c === 'string' && c) return c;
    if (typeof c === 'number' && isFinite(c)) return '#' + ('000000' + (c & 0xffffff).toString(16)).slice(-6);
    return fallback || '#f08a3c';
  }
  function shade(hex, f) { /* hex css → 明暗調整，給肚子/條紋用 */
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex)); if (!m) return hex;
    var n = parseInt(m[1], 16), r = clamp(Math.round((n >> 16) * f), 0, 255),
        g = clamp(Math.round((n >> 8 & 255) * f), 0, 255), b = clamp(Math.round((n & 255) * f), 0, 255);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  /* ================= 音效：WebAudio 合成（喵/哈氣/啵/叮） ================= */
  var AudioKit = (function () {
    var ctx = null, muted = false;
    try { muted = localStorage.getItem('dh-muted') === '1'; } catch (e) {}
    function ac() { if (!ctx) { var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null; ctx = new AC(); } if (ctx.state === 'suspended') ctx.resume(); return ctx; }
    function tone(type, f0, f1, dur, vol, filterFreq) {
      if (muted) return; var c = ac(); if (!c) return;
      try { var t = c.currentTime, o = c.createOscillator(), g = c.createGain();
        o.type = type; o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur * 0.55);
        o.frequency.exponentialRampToValueAtTime(Math.max(30, f1 * 0.6), t + dur);
        var node = o;
        if (filterFreq) { var fl = c.createBiquadFilter(); fl.type = 'bandpass';
          fl.frequency.value = filterFreq; fl.Q.value = 2.2; o.connect(fl); node = fl; }
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        node.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
      } catch (e) {}
    }
    return {
      isMuted: function () { return muted; },
      toggleMute: function () { muted = !muted;
        try { localStorage.setItem('dh-muted', muted ? '1' : '0'); } catch (e) {} return muted; },
      meow: function (pitch, loud) { var p = pitch || 1;
        tone('sawtooth', 380 * p, 760 * p, 0.34, loud ? 0.22 : 0.13, 1150 * p); },
      hiss: function () { if (muted) return; var c = ac(); if (!c) return;
        try { var len = c.sampleRate * 0.28, buf = c.createBuffer(1, len, c.sampleRate),
          d = buf.getChannelData(0);
          for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
          var src = c.createBufferSource(); src.buffer = buf;
          var fl = c.createBiquadFilter(); fl.type = 'highpass'; fl.frequency.value = 3200;
          var g = c.createGain(); g.gain.value = 0.16;
          src.connect(fl); fl.connect(g); g.connect(c.destination); src.start();
        } catch (e) {} },
      pop: function () { tone('sine', 620, 980, 0.09, 0.10); },
      chime: function () { tone('sine', 880, 1320, 0.22, 0.10); setTimeout(function () {
        tone('sine', 1174, 1568, 0.26, 0.09); }, 110); },
      thud: function () { tone('sine', 150, 70, 0.16, 0.16); }
    };
  })();

  /* ================= SVG 貓：身份辨識優先（不對稱花紋/白襪/耳缺口/霧眼） =================
   * identity: {color, patch(無|'left'|'right'|true|色), socks(bool), earNotch(bool|'left'|'right'),
   *            foggy(0-1，左眼全霧、右眼約四成——兩眼都霧、程度不同)}
   * 尾巴/耳朵/頭/腿掛 class，姿勢動畫在 ui.css。 */
  function catSVG(identity, name) {
    var idn = identity || {};
    var fur = colorCss(idn.color, '#f08a3c');
    var dark = shade(fur, 0.72), belly = shade(fur, 1.28);
    var patchSide = idn.patch === 'right' ? 'right' : (idn.patch ? 'left' : null);
    var patchColor = (typeof idn.patch === 'string' && idn.patch[0] === '#') ? idn.patch : dark;
    var notch = idn.earNotch === 'right' ? 'right' : (idn.earNotch ? 'left' : null);
    var fog = clamp(Number(idn.foggy) || 0, 0, 1);
    var sock = idn.socks ? '#ffffff' : dark;
    function eye(cx, fogAmt) {
      /* 霧眼：瞳孔被乳白霧蓋住，霧越重瞳孔越淡、眼色越灰藍；不修好、不對稱 */
      var iris = fogAmt > 0.55 ? '#a8c4d4' : (fogAmt > 0.2 ? '#7fa8a0' : '#3f7d4d');
      var pupilOp = clamp(1 - fogAmt * 0.85, 0.12, 1);
      return '<ellipse cx="' + cx + '" cy="34" rx="5.2" ry="6" fill="' + iris + '"/>' +
        '<ellipse cx="' + cx + '" cy="34" rx="2" ry="4.6" fill="#20242a" opacity="' + pupilOp.toFixed(2) + '"/>' +
        '<ellipse cx="' + cx + '" cy="33" rx="5.6" ry="6.4" fill="#eaf4fa" opacity="' + (fogAmt * 0.62).toFixed(2) + '"/>' +
        '<circle cx="' + (cx - 1.6) + '" cy="31.4" r="1.3" fill="#fff" opacity="' + (0.9 - fogAmt * 0.5).toFixed(2) + '"/>';
    }
    var earL = notch === 'left'
      ? 'M18 22 L22 4 L30 16 L26 18 L31 24 Z' : 'M17 24 L21 3 L34 17 Z';
    var earR = notch === 'right'
      ? 'M82 22 L78 4 L70 16 L74 18 L69 24 Z' : 'M83 24 L79 3 L66 17 Z';
    var patchBlob = patchSide === 'left'
      ? '<path d="M14 30 Q10 52 26 58 Q38 50 34 34 Q26 22 14 30Z" fill="' + patchColor + '" opacity=".9"/>'
      : patchSide === 'right'
      ? '<path d="M86 30 Q90 52 74 58 Q62 50 66 34 Q74 22 86 30Z" fill="' + patchColor + '" opacity=".9"/>' : '';
    return '<svg class="dh-cat-svg" viewBox="0 0 100 88" role="img" aria-label="' + esc(name || '貓') + '">' +
      '<path class="dh-tail" d="M84 74 Q104 66 100 40 Q98 28 90 30 Q96 52 78 64Z" fill="' + dark + '"/>' +
      '<ellipse cx="50" cy="68" rx="30" ry="17" fill="' + fur + '"/>' +
      '<ellipse cx="50" cy="73" rx="19" ry="11" fill="' + belly + '"/>' +
      '<g class="dh-leg dh-leg-a"><rect x="30" y="76" width="9" height="11" rx="4.5" fill="' + fur + '"/>' +
      '<rect x="30" y="82" width="9" height="5" rx="2.5" fill="' + sock + '"/></g>' +
      '<g class="dh-leg dh-leg-b"><rect x="61" y="76" width="9" height="11" rx="4.5" fill="' + fur + '"/>' +
      '<rect x="61" y="82" width="9" height="5" rx="2.5" fill="' + sock + '"/></g>' +
      '<g class="dh-head">' +
        '<path class="dh-ear-l" d="' + earL + '" fill="' + fur + '"/>' +
        '<path class="dh-ear-r" d="' + earR + '" fill="' + fur + '"/>' +
        '<path d="M22 20 L24 9 L31 17Z" fill="#f6b8c4" opacity=".85"/>' +
        '<path d="M78 20 L76 9 L69 17Z" fill="#f6b8c4" opacity=".85"/>' +
        '<ellipse cx="50" cy="38" rx="27" ry="23" fill="' + fur + '"/>' +
        patchBlob +
        '<path d="M40 17 q2 5 0 9 M50 15 q2 5 0 9 M60 17 q2 5 0 9" stroke="' + dark +
          '" stroke-width="3" fill="none" stroke-linecap="round" opacity=".55"/>' +
        eye(39, fog) + eye(61, fog * 0.45) +
        '<path d="M47 45 h6 l-3 3.6Z" fill="#e56b8c"/>' +
        '<path d="M50 49 q0 4 -5 4 M50 49 q0 4 5 4" stroke="#7a4a3a" stroke-width="2" fill="none" stroke-linecap="round"/>' +
        '<path d="M14 44 L30 46 M15 52 L30 50 M86 44 L70 46 M85 52 L70 50" stroke="#ffffffcc" stroke-width="1.8" stroke-linecap="round"/>' +
      '</g></svg>';
  }
  function voicePitch(cat) {
    var v = cat && cat.identity && Number(cat.identity.voice);
    if (isFinite(v) && v > 0) return clamp(v, 0.5, 2.2);
    if (cat && cat.isJumi) return 1.45; /* 焗米：吵 */
    return 0.85 + (hashStr(cat ? cat.id : 'cat') % 50) / 100;
  }

  /* ================= Fallback mini-engine =================
   * 真 DollhouseEngine 未到/不完整時啟用，保證 UI 循環完整可玩；整合後不走這條。
   * 只做娃娃屋尺度：需求衰減、物件競標（簡化）、佇列執行、拒絕、關係記憶、事件。 */
  var FallbackEngine = (function () {
    var NEEDS = ['belly', 'energy', 'fun', 'clean', 'love'];
    function mkCat(id, name, x, y, identity, quirk, extra) {
      var c = { id: id, name: name, isPlayer: false, isJumi: false, pos: { x: x, y: y },
        identity: identity, quirk: quirk, personality: {}, mood: '😐', bubble: '', currentAction: 'idle',
        needs: { belly: 72, energy: 80, fun: 60, clean: 75, love: 55 },
        relations: {}, memories: [], _tx: x, _ty: y, _wait: 0, _queue: [], _busy: 0 };
      if (extra) for (var k in extra) c[k] = extra[k];
      return c;
    }
    function createWorld(seed, opts) {
      var rnd = mulberry(hashStr(String(seed || 'jumi')));
      var fam = (opts && opts.family && opts.family[0]) || {};
      var player = mkCat('player', fam.name || '小橘', 38, 62,
        fam.identity || { color: '#f08a3c', patch: 'left', socks: true, earNotch: false, foggy: 0.25 },
        fam.quirk || 'rub', { isPlayer: true });
      if (fam.identity && fam.identity.voice) player.identity.voice = fam.identity.voice;
      var jumi = mkCat('jumi', '焗米', 66, 55,
        { color: '#f08a3c', patch: 'right', socks: true, earNotch: false, foggy: 0.9, voice: 1.45 },
        'loud', { isJumi: true });
      jumi.needs.belly = 34;
      var cats = [player, jumi,
        mkCat('mimi', '咪咪', 18, 40, { color: '#f7f3ea', patch: 'left', socks: false, earNotch: true, foggy: 0 }, 'box'),
        mkCat('ahei', '阿黑', 84, 70, { color: '#35302e', patch: null, socks: true, earNotch: false, foggy: 0.1 }, 'zoom')];
      var humans = [
        { id: 'ama', name: '阿嬤', icon: '👵', pos: { x: 26, y: 30 }, bubble: '', mood: '💛', currentAction: 'idle', _tx: 26, _wait: 2 },
        { id: 'neighbor', name: '嫌吵鄰居', icon: '🧑', pos: { x: 88, y: 26 }, bubble: '', mood: '😐', currentAction: 'idle', _tx: 88, _wait: 5 }];
      var objects = [
        { id: 'bowl', name: '食碗', icon: '🍚', pos: { x: 30, y: 74 }, capacity: 1, occupants: [], gives: 'belly' },
        { id: 'can', name: '罐頭山', icon: '🥫', pos: { x: 58, y: 80 }, capacity: 2, occupants: [], gives: 'belly' },
        { id: 'box', name: '紙箱', icon: '📦', pos: { x: 14, y: 66 }, capacity: 1, occupants: [], gives: 'energy' },
        { id: 'tower', name: '貓跳台', icon: '🪜', pos: { x: 78, y: 48 }, capacity: 2, occupants: [], gives: 'fun' },
        { id: 'bed', name: '墊子', icon: '🛏️', pos: { x: 46, y: 44 }, capacity: 1, occupants: [], gives: 'energy' },
        { id: 'scratch', name: '抓板', icon: '🪵', pos: { x: 64, y: 66 }, capacity: 1, occupants: [], gives: 'fun' },
        { id: 'ball', name: '玩具球', icon: '🧶', pos: { x: 50, y: 86 }, capacity: 3, occupants: [], gives: 'fun' },
        { id: 'vacuum', name: '吸塵器', icon: '🧹', pos: { x: 92, y: 84 }, capacity: 0, occupants: [], gives: null }];
      var st = { cats: cats, humans: humans, objects: objects, events: [], tickCount: 0, seed: seed, _rnd: rnd };
      pushEvent(st, '🏠', player.name + ' 住進來了！', player.id);
      pushEvent(st, '🥫', '焗米盯著罐頭山', 'jumi');
      return st;
    }
    function pushEvent(st, icon, text, catId) {
      st.events.push({ icon: icon, text: text, catId: catId || null, tick: st.tickCount });
      if (st.events.length > 80) st.events.splice(0, st.events.length - 80);
    }
    function relate(st, a, b, delta, memory) {
      a.relations[b.id] = clamp((a.relations[b.id] || 0) + delta, -100, 100);
      if (memory) { a.memories.unshift({ icon: memory[0], text: memory[1] });
        a.memories = a.memories.slice(0, 6); }
    }
    function queueIntent(st, catId, action) {
      var cat = st.cats.filter(function (c) { return c.id === catId; })[0];
      if (!cat || !action) return { ok: false, reason: 'no-cat' };
      if (cat._queue.length >= 4) return { ok: false, reason: 'full' };
      /* 拒絕是設計：太睏不玩、怕吸塵器、心情差不理人 */
      if (action.type === 'use' && action.objectId === 'vacuum') return refuse(st, cat, 'vacuum');
      if (cat.needs.energy < 18 && action.verb !== 'nap') return refuse(st, cat, 'sleepy');
      if (cat.quirk === 'vacuum' && action.type === 'social' && st._rnd() < 0.3) return refuse(st, cat, 'shy');
      if (!cat.isPlayer && st._rnd() < 0.14) return refuse(st, cat, 'nope');
      cat._queue.push(action);
      return { ok: true };
    }
    function refuse(st, cat, why) {
      cat.bubble = why === 'sleepy' ? '💤' : '💢';
      cat.currentAction = 'hiss'; cat._busy = Math.max(cat._busy, 0.8);
      pushEvent(st, '🙀', cat.name + ' 拒絕了！', cat.id);
      return { ok: false, reason: why };
    }
    function doAction(st, cat, action, dt) {
      var target = null, verb = action.verb || '';
      if (action.type === 'use') target = st.objects.filter(function (o) { return o.id === action.objectId; })[0];
      if (action.type === 'social') target = st.cats.concat(st.humans)
        .filter(function (c) { return c.id === action.targetId; })[0];
      if (action.type === 'call') { cat.bubble = cat.isJumi ? '🥫' : '📣'; cat.currentAction = 'call';
        cat._busy = 1.2; var ama = st.humans[0];
        if (ama && st._rnd() < 0.75) { ama.bubble = '🥫'; ama._tx = clamp(cat.pos.x + 8, 6, 94);
          cat.needs.belly = clamp(cat.needs.belly + 26, 0, 100);
          relate(st, cat, ama, 8, ['🥫', '阿嬤給過飯']);
          pushEvent(st, '🥫', cat.name + ' 喊到飯了！', cat.id); }
        else pushEvent(st, '📣', cat.name + ' 喊了，沒人理', cat.id);
        return true; }
      if (!target) return true;
      var dx = target.pos.x - cat.pos.x, dy = target.pos.y - cat.pos.y;
      if (Math.hypot(dx, dy) > 7) { cat._tx = target.pos.x; cat._ty = target.pos.y;
        cat.currentAction = 'walk'; return false; }
      cat._busy = 2.2;
      if (action.type === 'use') {
        var occ = target.occupants || (target.occupants = []);
        if (target.capacity && occ.length >= target.capacity && occ.indexOf(cat.id) < 0) {
          cat.bubble = '💢'; cat.currentAction = 'hiss';
          pushEvent(st, '⚔️', cat.name + ' 搶不到' + target.name, cat.id); return true; }
        if (occ.indexOf(cat.id) < 0) occ.push(cat.id);
        cat.bubble = target.icon;
        cat.currentAction = target.gives === 'energy' ? 'sleep' : target.gives === 'belly' ? 'eat' : 'play';
        if (target.gives) cat.needs[target.gives] = clamp(cat.needs[target.gives] + 34, 0, 100);
        if (target.gives === 'belly') cat.needs.clean = clamp(cat.needs.clean - 8, 0, 100);
        pushEvent(st, target.icon, cat.name + ' 用了' + target.name, cat.id);
      } else { /* social */
        cat.bubble = verb === 'belly' ? '🙃' : verb === 'play' ? '🎾' : '💛';
        cat.currentAction = verb === 'belly' ? 'belly' : 'rub';
        cat.needs.love = clamp(cat.needs.love + 22, 0, 100);
        cat.needs.fun = clamp(cat.needs.fun + 10, 0, 100);
        if (target.relations) relate(st, target, cat, 6, ['💛', cat.name + ' 蹭過我']);
        relate(st, cat, target, 6, null);
        if (target.bubble !== undefined) target.bubble = '💛';
        pushEvent(st, '💛', cat.name + ' 蹭了' + target.name, cat.id);
      }
      return true;
    }
    function tick(st, dt) {
      st.tickCount++;
      var rnd = st._rnd;
      st.objects.forEach(function (o) { o.occupants = (o.occupants || []).filter(function (id) {
        var c = st.cats.filter(function (x) { return x.id === id; })[0];
        return c && c._busy > 0 && Math.hypot(c.pos.x - o.pos.x, c.pos.y - o.pos.y) < 9; }); });
      st.cats.forEach(function (cat) {
        NEEDS.forEach(function (k) { cat.needs[k] = clamp(cat.needs[k] - dt * (k === 'belly' ? 0.55 : 0.32), 0, 100); });
        cat.mood = cat.needs.belly < 25 ? '😾' : cat.needs.energy < 25 ? '🥱' :
          cat.needs.love > 70 ? '😻' : cat.needs.fun < 25 ? '🥺' : '😺';
        if (cat._busy > 0) { cat._busy -= dt; if (cat._busy <= 0) { cat.bubble = ''; cat.currentAction = 'idle'; } return; }
        if (cat._queue.length) { if (doAction(st, cat, cat._queue[0], dt)) cat._queue.shift(); }
        else if (cat._wait > 0) { cat._wait -= dt; cat.currentAction = cat.needs.energy < 30 ? 'sleep' : 'idle';
          if (cat.isJumi && cat.needs.belly < 40 && rnd() < dt * 0.25) { cat.bubble = '🥫'; cat._busy = 1; } }
        else { /* 自主：需求競標物件（簡化版 smart objects），刻意不選最佳解 */
          var worst = NEEDS.slice().sort(function (a, b) { return cat.needs[a] - cat.needs[b]; })[0];
          var cands = st.objects.filter(function (o) { return o.gives === worst; });
          if (worst === 'love' || !cands.length || rnd() < 0.3) {
            var others = st.cats.concat(st.humans).filter(function (c) { return c.id !== cat.id; });
            var t = others[Math.floor(rnd() * others.length)];
            if (t && rnd() < 0.6) cat._queue.push({ type: 'social', targetId: t.id, verb: 'rub' });
            else { cat._tx = 8 + rnd() * 84; cat._ty = 34 + rnd() * 56; cat.currentAction = 'walk'; }
          } else { var o = cands[Math.floor(rnd() * cands.length)];
            cat._queue.push({ type: 'use', objectId: o.id }); }
          cat._wait = 1 + rnd() * 3;
        }
        var dx = cat._tx - cat.pos.x, dy = cat._ty - cat.pos.y, d = Math.hypot(dx, dy);
        if (d > 1.2) { var sp = (cat.quirk === 'zoom' ? 26 : 15) * dt;
          cat.pos.x += dx / d * Math.min(sp, d); cat.pos.y += dy / d * Math.min(sp, d);
          if (cat.currentAction === 'idle') cat.currentAction = 'walk';
        } else if (cat.currentAction === 'walk') cat.currentAction = 'idle';
        if (cat.quirk === 'zoom' && rnd() < dt * 0.05) { cat._tx = 6 + rnd() * 88; cat._ty = 40 + rnd() * 50;
          cat.bubble = '💨'; pushEvent(st, '💨', cat.name + ' 半夜暴衝！', cat.id); }
      });
      st.humans.forEach(function (h) {
        var dx = h._tx - h.pos.x;
        if (Math.abs(dx) > 1.5) { h.pos.x += Math.sign(dx) * 7 * dt; h.currentAction = 'walk'; }
        else { h.currentAction = 'idle'; h._wait -= dt;
          if (h._wait <= 0) { h._tx = 10 + rnd() * 80; h._wait = 3 + rnd() * 6; h.bubble = ''; } }
      });
    }
    function makeDiary(st) {
      var ev = st.events.slice(-14).filter(function (e) { return e.text; });
      var picks = [], usedText = {};
      for (var i = ev.length - 1; i >= 0 && picks.length < 4; i--) {
        if (usedText[ev[i].text]) continue;
        usedText[ev[i].text] = true; picks.unshift(ev[i]);
      }
      while (picks.length < 4) picks.push({ icon: '😺', text: '今天也吵吵鬧鬧' });
      return picks.slice(0, 4).map(function (e) { return { icon: e.icon || '🐾', text: e.text }; });
    }
    function evaluateHome(st) {
      var kinds = {}, score = 0, reactions = [];
      st.objects.forEach(function (o) { if (o.gives) kinds[o.gives] = true; });
      score = Object.keys(kinds).length * 18;
      var hasBox = st.objects.some(function (o) { return o.id === 'box' || o.icon === '📦'; });
      var hasVac = st.objects.some(function (o) { return o.icon === '🧹'; });
      if (hasBox) score += 14; if (hasVac) score -= 22;
      score = clamp(score, 5, 100);
      st.cats.forEach(function (c) {
        reactions.push({ catId: c.id, icon: hasVac && c.quirk === 'vacuum' ? '🙀' :
          score > 65 ? '😻' : score > 40 ? '😺' : '😾',
          text: c.isJumi ? (score > 40 ? '罐頭呢？' : '飯呢？！') : '' });
        c.bubble = reactions[reactions.length - 1].icon; c._busy = 1.6;
        c.currentAction = score > 65 ? 'belly' : 'idle';
      });
      return { score: score, verdict: score > 80 ? '貓說：這我家！' : score > 55 ? '還不錯，缺紙箱' :
        score > 32 ? '勉勉強強…' : '貓想搬家了', reactions: reactions };
    }
    return { createWorld: createWorld, tick: tick, queueIntent: queueIntent,
      makeDiary: makeDiary, evaluateHome: evaluateHome, _isFallback: true };
  })();

  /* ================= 捏貓選項（辨識特徵，不是參數海） ================= */
  var FURS = [['橘', '#f08a3c'], ['奶油', '#f2d8a8'], ['黑', '#35302e'], ['白', '#f7f3ea'],
              ['灰', '#9aa3ab'], ['棕', '#8a5a3a'], ['三花底', '#e8c39a'], ['藍灰', '#7e97ad']];
  var PATCHES = [['無花紋', null], ['左臉花', 'left'], ['右臉花', 'right']];
  var VOICES = [['📣 超吵', 1.5], ['🎀 奶音', 1.9], ['🐻 低沉', 0.72], ['😴 啞啞的', 1.05]];
  var QUIRKS = [['💛 愛蹭人', 'rub'], ['💨 半夜暴衝', 'zoom'], ['📦 紙箱控', 'box'],
                ['🧹 怕吸塵器', 'vacuum'], ['🙃 愛翻肚', 'belly'], ['🪟 守窗邊', 'window'],
                ['📣 討飯王', 'loud'], ['🫣 膽小鬼', 'shy']];
  var CAT_NAMES = ['小橘', '阿福', '奶茶', '布丁', '麻糬', '豆花', '黑糖', '雪球', '阿虎', '咪咪', '柚子', '芝麻'];
  var PALETTE = [['📦', '紙箱', 'energy'], ['🪜', '貓跳台', 'fun'], ['🍚', '食碗', 'belly'],
                 ['🥫', '罐頭', 'belly'], ['🛏️', '墊子', 'energy'], ['🪵', '抓板', 'fun'],
                 ['🧶', '玩具球', 'fun'], ['💧', '水碗', 'clean'], ['🧹', '吸塵器', null]];
  var NEED_META = { belly: ['🍗', '肚子'], hunger: ['🍗', '肚子'], food: ['🍗', '肚子'],
    energy: ['😴', '精神'], sleep: ['😴', '精神'], fun: ['🎾', '好玩'], play: ['🎾', '好玩'],
    clean: ['🫧', '乾淨'], hygiene: ['🫧', '乾淨'], love: ['💛', '被愛'], social: ['💛', '被愛'],
    comfort: ['🛋️', '舒服'], bladder: ['🚽', '廁所'] };

  function pickEngine(engine) {
    var ok = engine && ['createWorld', 'tick', 'queueIntent'].every(function (k) {
      return typeof engine[k] === 'function'; });
    return ok ? engine : FallbackEngine;
  }

  /* ================= mount ================= */
  function mount(rootEl, engine, opts) {
    opts = opts || {};
    var eng = pickEngine(engine);
    var seed = opts.seed != null ? String(opts.seed)
      : Math.random().toString(36).slice(2, 8).toUpperCase();
    var S = { root: rootEl, eng: eng, opts: opts, seed: seed, state: null,
      selectedCatId: null, actorId: null, building: false, palettePick: null,
      queues: {}, /* catId -> [{icon,label,action}] 本地鏡像（取消/顯示用） */
      seenEvents: 0, raf: 0, lastT: 0, tickAcc: 0, paused: false, destroyed: false,
      actors: {}, /* id -> {node,body,bubble,rp:{x,y},face} */
      objNodes: {}, diaryPanels: null };
    rootEl.innerHTML = '';
    rootEl.classList.add('dh-root');
    buildStage(S);
    if (opts.family || opts.skipCreator) startWorld(S, opts.family || null);
    else buildCreator(S);
    return { destroy: function () { S.destroyed = true; cancelAnimationFrame(S.raf);
               rootEl.innerHTML = ''; rootEl.classList.remove('dh-root'); },
      pause: function () { S.paused = true; },
      resume: function () { S.paused = false; S.lastT = 0; },
      getState: function () { return S.state; }, seed: seed,
      usingFallbackEngine: eng === FallbackEngine };
  }

  /* ---------- 舞台骨架（房間剖面 + 遠景城市 + 天氣） ---------- */
  function buildStage(S) {
    var skyline = '';
    var rnd = mulberry(hashStr(S.seed));
    for (var i = 0; i < 16; i++) skyline += '<i style="height:' + (34 + rnd() * 62).toFixed(0) + '%"></i>';
    var stage = el('div', 'dh-stage');
    stage.innerHTML =
      '<div class="dh-sky"><div class="dh-sun" aria-hidden="true">☀️</div>' +
      '<div class="dh-cloud" style="top:8%;animation-duration:46s" aria-hidden="true">☁️</div>' +
      '<div class="dh-cloud" style="top:22%;animation-duration:70s;animation-delay:-30s;font-size:30px" aria-hidden="true">☁️</div>' +
      '<div class="dh-skyline" aria-hidden="true">' + skyline + '</div>' +
      '<div class="dh-rain" aria-hidden="true"></div></div>' +
      '<div class="dh-room" role="application" aria-label="貓窩娃娃屋，點貓、點人、點物件下指令">' +
      '<div class="dh-window" style="left:5%" aria-hidden="true"></div>' +
      '<div class="dh-beam" style="left:6%" aria-hidden="true"></div>' +
      '<div class="dh-window" style="right:5%;width:20%" aria-hidden="true"></div>' +
      '<div class="dh-poster" style="left:40%" aria-hidden="true">🐟</div>' +
      '<div class="dh-poster" style="left:56%;top:16%;font-size:26px" aria-hidden="true">🧶</div>' +
      '<div class="dh-lamp" style="left:47%" aria-hidden="true">💡</div>' +
      '<div class="dh-alley" aria-hidden="true"></div>' +
      '<div class="dh-actors"></div></div>';
    S.root.appendChild(stage);
    S.stage = stage; S.room = stage.querySelector('.dh-room');
    S.actorsLayer = stage.querySelector('.dh-actors');
    S.sun = stage.querySelector('.dh-sun'); S.rain = stage.querySelector('.dh-rain');

    S.topbar = el('div', 'dh-topbar',
      '<span class="dh-clock" aria-label="時間">☀️ Day1 09:00</span>' +
      '<button class="dh-iconbtn dh-mute" aria-label="靜音開關">' +
        (AudioKit.isMuted() ? '🔇' : '🔊') + '</button>' +
      '<button class="dh-exit" aria-label="出門逛全城">🏙️ 出門逛全城</button>');
    S.root.appendChild(S.topbar);
    S.clock = S.topbar.querySelector('.dh-clock');
    S.topbar.querySelector('.dh-mute').addEventListener('click', function () {
      this.textContent = AudioKit.toggleMute() ? '🔇' : '🔊'; AudioKit.pop(); });
    S.topbar.querySelector('.dh-exit').addEventListener('click', function () {
      AudioKit.pop(); S.paused = true; /* 回來狀態保留：只暫停，不銷毀 */
      if (typeof S.opts.onExitCity === 'function') S.opts.onExitCity();
      else toast(S, '🏙️ 全城還在蓋，先在家吵'); S.paused = false;
    });

    S.queueBar = el('div', 'dh-queue'); S.queueBar.setAttribute('aria-label', '指令佇列，點一下取消');
    S.root.appendChild(S.queueBar);
    S.toast = el('div', 'dh-toast'); S.toast.setAttribute('role', 'status');
    S.root.appendChild(S.toast);
    S.verdict = el('div', 'dh-verdict'); S.root.appendChild(S.verdict);
    S.sheet = el('section', 'dh-sheet'); S.sheet.setAttribute('aria-label', '貓咪選單');
    S.root.appendChild(S.sheet);
    buildPalette(S);
    S.bottombar = el('div', 'dh-bottombar',
      '<div class="dh-faces" role="tablist" aria-label="選一隻貓"></div>' +
      '<div class="dh-tools">' +
      '<button class="dh-tool" data-tool="call" aria-label="叫飯"><span>📣</span>叫飯</button>' +
      '<button class="dh-tool" data-tool="build" aria-label="建造模式"><span>🔨</span>蓋窩</button>' +
      '<button class="dh-tool" data-tool="diary" aria-label="今日貓日記"><span>📔</span>日記</button>' +
      '<button class="dh-tool" data-tool="share" aria-label="分享這窩"><span>↗️</span>分享</button></div>');
    S.root.appendChild(S.bottombar);
    S.faces = S.bottombar.querySelector('.dh-faces');
    S.bottombar.querySelectorAll('.dh-tool').forEach(function (b) {
      b.addEventListener('click', function () { onTool(S, b.getAttribute('data-tool'), b); });
    });
    buildDiaryModal(S);
    /* 房間空白處點擊：建造放物件 / 關選單；聲光回饋 100ms 內 */
    S.room.addEventListener('pointerdown', function (ev) {
      ripple(S, ev.clientX, ev.clientY);
      if (ev.target.closest && ev.target.closest('.dh-actor,.dh-obj')) return;
      if (S.building && S.palettePick) placeObject(S, ev);
      else closeSheet(S);
    });
  }

  function toast(S, msg) { S.toast.textContent = msg; S.toast.classList.add('on');
    clearTimeout(S._toastT); S._toastT = setTimeout(function () {
      S.toast.classList.remove('on'); }, 2200); }
  function ripple(S, x, y) {
    var r = S.root.getBoundingClientRect(), n = el('div', 'dh-ripple');
    n.style.left = (x - r.left) + 'px'; n.style.top = (y - r.top) + 'px';
    S.root.appendChild(n); setTimeout(function () { n.remove(); }, 500);
  }

  /* ---------- 捏貓開場：15 秒入住，預設值已填好，一指可進 ---------- */
  function buildCreator(S) {
    var cfg = { name: CAT_NAMES[Math.floor(Math.random() * CAT_NAMES.length)],
      identity: { color: '#f08a3c', patch: 'left', socks: true, earNotch: false, foggy: 0.3, voice: 1.5 },
      quirk: 'rub' };
    var box = el('section', 'dh-creator');
    box.setAttribute('aria-label', '捏你的貓');
    box.innerHTML = '<h1>🐾 捏你的貓</h1><p class="dh-tag">牠會記得你。</p>' +
      '<div class="dh-preview"><div class="dh-rug"></div>' +
      '<div class="dh-bigcat" role="button" tabindex="0" aria-label="點貓，牠會叫"></div></div>' +
      '<div class="dh-name-row"><input maxlength="6" aria-label="貓的名字" value="' + esc(cfg.name) + '">' +
      '<button class="dh-dice" aria-label="隨機捏一隻">🎲</button></div>' +
      '<div class="dh-opt" data-opt="fur"><h2>🎨 花色</h2><div class="dh-row"></div></div>' +
      '<div class="dh-opt" data-opt="patch"><h2>🐾 不對稱花紋</h2><div class="dh-row"></div></div>' +
      '<div class="dh-opt" data-opt="marks"><h2>✨ 記號</h2><div class="dh-row"></div></div>' +
      '<div class="dh-opt" data-opt="foggy"><h2>👀 霧眼程度（兩眼都霧、不一樣霧）</h2><div class="dh-row">' +
      '<span aria-hidden="true">清</span><input class="dh-foggy-range" type="range" min="0" max="100" value="30" aria-label="霧眼程度">' +
      '<span aria-hidden="true">霧</span></div></div>' +
      '<div class="dh-opt" data-opt="voice"><h2>📣 叫聲</h2><div class="dh-row"></div></div>' +
      '<div class="dh-opt" data-opt="quirk"><h2>🌀 怪癖</h2><div class="dh-row"></div></div>' +
      '<button class="dh-cta">🏠 住進我家！</button>';
    S.root.appendChild(box);
    var preview = box.querySelector('.dh-bigcat');
    var nameIn = box.querySelector('input[maxlength]');
    function render() { preview.innerHTML = catSVG(cfg.identity, cfg.name); markOn(); }
    function chipRow(key, items, get, set) {
      var row = box.querySelector('[data-opt="' + key + '"] .dh-row');
      items.forEach(function (it) {
        var b = el('button', 'dh-chip', esc(it[0])); b.dataset.v = String(it[1]);
        b.setAttribute('aria-label', it[0]);
        b.addEventListener('click', function () { set(it[1]); AudioKit.pop(); render(); });
        row.appendChild(b);
      });
      row._get = get;
    }
    var furRow = box.querySelector('[data-opt="fur"] .dh-row');
    FURS.forEach(function (f) {
      var b = el('button', 'dh-swatch'); b.style.background = f[1];
      b.setAttribute('aria-label', '花色 ' + f[0]); b.dataset.v = f[1];
      b.addEventListener('click', function () { cfg.identity.color = f[1]; AudioKit.pop(); render(); });
      furRow.appendChild(b);
    });
    furRow._get = function () { return cfg.identity.color; };
    chipRow('patch', PATCHES, function () { return cfg.identity.patch; },
      function (v) { cfg.identity.patch = v === 'null' ? null : v; });
    var marks = box.querySelector('[data-opt="marks"] .dh-row');
    [['🧦 白襪', 'socks'], ['👂 耳朵缺口', 'earNotch']].forEach(function (m) {
      var b = el('button', 'dh-chip', m[0]); b.dataset.v = m[1];
      b.setAttribute('aria-label', m[0]);
      b.addEventListener('click', function () { cfg.identity[m[1]] = !cfg.identity[m[1]];
        AudioKit.pop(); render(); });
      marks.appendChild(b);
    });
    marks._get = function (v) { return cfg.identity[v] ? v : '__off'; };
    chipRow('voice', VOICES, function () { return cfg.identity.voice; },
      function (v) { cfg.identity.voice = Number(v); AudioKit.meow(cfg.identity.voice, true); });
    chipRow('quirk', QUIRKS, function () { return cfg.quirk; },
      function (v) { cfg.quirk = v; });
    function markOn() {
      box.querySelectorAll('.dh-row').forEach(function (row) {
        if (!row._get) return;
        row.querySelectorAll('button').forEach(function (b) {
          b.classList.toggle('on', String(row._get(b.dataset.v)) === b.dataset.v);
        });
      });
    }
    var foggy = box.querySelector('.dh-foggy-range');
    foggy.addEventListener('input', function () {
      cfg.identity.foggy = Number(foggy.value) / 100; render(); });
    nameIn.addEventListener('input', function () { cfg.name = nameIn.value.trim() || '貓'; });
    function pokeCat() { preview.classList.remove('jump'); void preview.offsetWidth;
      preview.classList.add('jump'); AudioKit.meow(cfg.identity.voice, true); }
    preview.addEventListener('click', pokeCat);
    preview.addEventListener('keydown', function (e) { if (e.key === 'Enter') pokeCat(); });
    box.querySelector('.dh-dice').addEventListener('click', function () {
      var r = Math.random;
      cfg.name = CAT_NAMES[Math.floor(r() * CAT_NAMES.length)]; nameIn.value = cfg.name;
      cfg.identity.color = FURS[Math.floor(r() * FURS.length)][1];
      cfg.identity.patch = PATCHES[Math.floor(r() * PATCHES.length)][1];
      cfg.identity.socks = r() < 0.55; cfg.identity.earNotch = r() < 0.3;
      cfg.identity.foggy = Math.round(r() * 10) / 10; foggy.value = cfg.identity.foggy * 100;
      cfg.identity.voice = VOICES[Math.floor(r() * VOICES.length)][1];
      cfg.quirk = QUIRKS[Math.floor(r() * QUIRKS.length)][1];
      render(); pokeCat();
    });
    box.querySelector('.dh-cta').addEventListener('click', function () {
      cfg.name = nameIn.value.trim() || '貓';
      AudioKit.meow(cfg.identity.voice, true); AudioKit.chime();
      box.remove();
      startWorld(S, [{ name: cfg.name, identity: cfg.identity, quirk: cfg.quirk, isPlayer: true }]);
    });
    render();
    setTimeout(function () { AudioKit.meow(cfg.identity.voice, false); }, 350);
  }

  /* ---------- 開世界（防禦：createWorld 簽名/回傳形狀都可能不同） ---------- */
  function startWorld(S, family) {
    var st = null;
    try { st = S.eng.createWorld(S.seed, { family: family || [] }); } catch (e) {}
    if (!st || !Array.isArray(st.cats)) {
      try { st = S.eng.createWorld(S.seed); } catch (e) {}
    }
    if (!st || !Array.isArray(st.cats)) { /* 真 engine 形狀不符 → fallback 保底可玩 */
      S.eng = FallbackEngine;
      st = S.eng.createWorld(S.seed, { family: family || [] });
      S.fellBack = true;
    }
    st.cats = st.cats || []; st.humans = st.humans || [];
    st.objects = st.objects || []; st.events = st.events || [];
    st.tickCount = st.tickCount || 0;
    S.state = st; S.seenEvents = st.events.length;
    var player = st.cats.filter(function (c) { return c.isPlayer; })[0] || st.cats[0];
    S.actorId = player && player.id; S.selectedCatId = S.actorId;
    buildFaces(S); syncActors(S, true); syncObjects(S); renderQueue(S);
    var jumi = st.cats.filter(function (c) { return c.isJumi; })[0];
    toast(S, jumi ? '焗米：飯呢？' : '🏠 住進來了！');
    if (jumi) setTimeout(function () { AudioKit.meow(1.45, true); }, 500);
    S.lastT = 0; cancelAnimationFrame(S.raf);
    S.raf = requestAnimationFrame(function (t) { loop(S, t); });
  }

  /* ---------- 主迴圈：engine 10Hz tick + rAF 內插 pos ---------- */
  function loop(S, t) {
    if (S.destroyed) return;
    S.raf = requestAnimationFrame(function (tt) { loop(S, tt); });
    if (S.paused || !S.state) { S.lastT = t; return; }
    var dt = S.lastT ? clamp((t - S.lastT) / 1000, 0, 0.1) : 0.016;
    S.lastT = t; S.tickAcc += dt;
    var steps = 0;
    while (S.tickAcc >= 0.1 && steps < 4) {
      try { S.eng.tick(S.state, 0.1); } catch (e) { S.eng = FallbackEngine; }
      S.tickAcc -= 0.1; steps++;
    }
    if (steps) { pollEvents(S); pruneQueues(S); updateClock(S); }
    syncActors(S, false); syncObjects(S);
  }
  function updateClock(S) {
    var tc = S.state.tickCount || 0;
    var mins = 9 * 60 + Math.floor(tc / 10) * 6; /* 1 秒遊戲 = 6 分鐘 */
    var day = 1 + Math.floor(mins / 1440), hh = Math.floor(mins / 60) % 24, mm = mins % 60;
    var icon = hh >= 6 && hh < 17 ? '☀️' : hh >= 17 && hh < 19 ? '🌇' : '🌙';
    S.clock.textContent = icon + ' Day' + day + ' ' +
      ('0' + hh).slice(-2) + ':' + ('0' + mm).slice(-2);
    S.root.classList.toggle('dh-night', hh >= 19 || hh < 6);
    S.root.classList.toggle('dh-dusk', hh >= 17 && hh < 19);
    var frac = clamp((hh + mm / 60 - 6) / 13, 0, 1);
    S.sun.textContent = hh >= 19 || hh < 6 ? '🌙' : '☀️';
    S.sun.style.left = (8 + frac * 84) + '%';
    S.sun.style.top = (62 - Math.sin(frac * Math.PI) * 46) + '%';
    S.rain.classList.toggle('on', (hashStr(S.seed + day) % 4) === 0 && hh >= 10 && hh < 16);
  }
  function pollEvents(S) {
    var evs = S.state.events || [];
    if (evs.length < S.seenEvents) S.seenEvents = 0;
    for (var i = S.seenEvents; i < evs.length; i++) {
      var e = evs[i] || {};
      var cat = S.state.cats.filter(function (c) { return c.id === e.catId; })[0];
      if (cat && e.icon) floatIcon(S, cat.id, e.icon);
      if (e.text && /拒絕|搶不到|暴衝|喊到飯/.test(e.text)) toast(S, (e.icon || '') + ' ' + e.text);
      if (cat && /💛|😻|❤️/.test(e.icon || '')) AudioKit.meow(voicePitch(cat), false);
    }
    S.seenEvents = evs.length;
    refreshFaces(S);
  }
  function floatIcon(S, actorId, icon) {
    var a = S.actors[actorId]; if (!a) return;
    var n = el('div', 'dh-hearts', esc(icon)); a.node.appendChild(n);
    setTimeout(function () { n.remove(); }, 1150);
  }

  /* ---------- 座標：pos 0-100 → 房間剖面（y=0 靠牆遠、y=100 靠巷子近） ---------- */
  function placeNode(node, rp) {
    var depth = clamp(rp.y, 0, 100) / 100;
    var scale = 0.7 + depth * 0.52;
    node.style.left = clamp(rp.x, 2, 98) + '%';
    node.style.bottom = (26 + (1 - depth) * 40) + '%'; /* 整合修：場景上移避臉列 */
    node.style.zIndex = String(10 + Math.round(rp.y));
    return scale;
  }
  function poseOf(cat) {
    var a = String(cat.currentAction || 'idle').toLowerCase();
    if (/sleep|nap|zzz/.test(a)) return 'sleep';
    if (/eat|food|drink/.test(a)) return 'eat';
    if (/hiss|refuse|angry|fight/.test(a)) return 'hiss';
    if (/belly|roll/.test(a)) return 'belly';
    if (/tilt|look|watch|call|shout/.test(a)) return 'tilt';
    if (/walk|move|zoom|run|chase/.test(a)) return 'walk';
    if (cat.bubble === '💢') return 'hiss';
    if (cat.bubble === '💤') return 'sleep';
    return 'idle';
  }
  function needIcon(cat) { /* 需求不做管理牆：只在快爆時冒小圖示 */
    if (!cat.needs || typeof cat.needs !== 'object') return '';
    var worst = null, wv = 101;
    for (var k in cat.needs) { var v = Number(cat.needs[k]);
      if (!isFinite(v)) continue; if (v <= 1) v *= 100;
      if (v < wv) { wv = v; worst = k; } }
    if (worst && wv < 22 && NEED_META[worst]) return NEED_META[worst][0];
    return '';
  }
  function bubbleContent(cat) {
    var b = cat.bubble || needIcon(cat);
    if (!b) return null;
    if (cat.isJumi && /🥫|🍚|🍗|📣/.test(b)) /* 焗米只喊這兩句 */
      return { text: b.indexOf('🥫') >= 0 ? '罐頭呢？' : '飯呢？', shout: true };
    return { text: b, shout: false };
  }

  function syncActors(S, snap) {
    var seen = {};
    var all = S.state.cats.map(function (c) { return { e: c, human: false }; })
      .concat(S.state.humans.map(function (h) { return { e: h, human: true }; }));
    all.forEach(function (item) {
      var e = item.e; if (!e || e.id == null) return;
      seen[e.id] = true;
      var a = S.actors[e.id];
      if (!a) {
        var node = el('button', 'dh-actor' + (item.human ? ' dh-human' : ''));
        node.setAttribute('aria-label', (item.human ? '人類 ' : '貓 ') + (e.name || ''));
        node.innerHTML = '<span class="dh-shadow"></span><span class="dh-body"></span>' +
          '<span class="dh-bubble"></span><span class="dh-nametag">' + esc(e.name || '') + '</span>';
        (function (ent, isHuman) { node.addEventListener('click', function (ev) {
          ev.stopPropagation(); ripple(S, ev.clientX, ev.clientY); onActorTap(S, ent, isHuman);
        }); })(e, item.human);
        S.actorsLayer.appendChild(node);
        a = S.actors[e.id] = { node: node, body: node.querySelector('.dh-body'),
          bubble: node.querySelector('.dh-bubble'), rp: { x: e.pos ? e.pos.x : 50, y: e.pos ? e.pos.y : 50 },
          face: 1, sig: '', bubbleText: undefined };
      }
      var sig = item.human ? 'h' + (e.icon || '🧑')
        : JSON.stringify(e.identity || {}) + '|' + (e.name || '');
      if (sig !== a.sig) { a.sig = sig;
        a.body.innerHTML = item.human
          ? '<span class="dh-human-fig">' + esc(e.icon || '🧑') + '</span>'
          : catSVG(e.identity, e.name);
      }
      var tx = e.pos ? clamp(Number(e.pos.x) || 50, 0, 100) : 50;
      var ty = e.pos ? clamp(Number(e.pos.y) || 50, 0, 100) : 50;
      if (snap || REDUCED) { a.rp.x = tx; a.rp.y = ty; }
      else { var dx = tx - a.rp.x;
        a.rp.x += dx * 0.16; a.rp.y += (ty - a.rp.y) * 0.16;
        if (Math.abs(dx) > 0.12) a.face = dx > 0 ? 1 : -1; }
      var scale = placeNode(a.node, a.rp);
      a.node.style.transform = 'translate(-50%,-100%) scale(' + scale.toFixed(3) + ')';
      a.body.style.transform = 'scaleX(' + a.face + ')';
      var pose = item.human ? (String(e.currentAction || '') === 'walk' ? 'walk' : 'idle') : poseOf(e);
      var cls = 'dh-actor' + (item.human ? ' dh-human' : '') + ' dh-pose-' + pose +
        (!item.human && e.id === S.selectedCatId ? ' dh-selected' : '') +
        (a.extraCls ? ' ' + a.extraCls : '');
      if (a.node.className !== cls) a.node.className = cls;
      var bc = bubbleContent(e);
      var bt = bc ? bc.text : '';
      if (bt !== a.bubbleText) { a.bubbleText = bt;
        a.bubble.textContent = bt;
        a.bubble.className = 'dh-bubble' + (bc && bc.shout ? ' dh-shout' : '') + (bt ? ' on' : '');
        if (bt && !item.human && /📣|🥫/.test(e.bubble || '')) AudioKit.meow(voicePitch(e), !!e.isJumi);
      }
    });
    for (var id in S.actors) if (!seen[id]) { S.actors[id].node.remove(); delete S.actors[id]; }
  }

  function syncObjects(S) {
    var seen = {};
    S.state.objects.forEach(function (o) {
      if (!o || o.id == null) return;
      seen[o.id] = true;
      var n = S.objNodes[o.id];
      if (!n) {
        n = el('button', 'dh-obj');
        n.setAttribute('aria-label', '物件 ' + (o.name || o.icon || ''));
        n.innerHTML = '<span class="dh-obj-icon"></span><span class="dh-obj-name"></span>' +
          '<span class="dh-occ" style="display:none"></span>';
        (function (obj, node) {
          node.addEventListener('click', function (ev) {
            ev.stopPropagation(); ripple(S, ev.clientX, ev.clientY);
            if (!S.building) onObjectTap(S, obj);
          });
          node.addEventListener('pointerdown', function (ev) {
            if (S.building) startDrag(S, obj, node, ev);
          });
        })(o, n);
        S.actorsLayer.appendChild(n);
        S.objNodes[o.id] = n;
      }
      var icon = n.querySelector('.dh-obj-icon'), nm = n.querySelector('.dh-obj-name'),
          occ = n.querySelector('.dh-occ');
      if (icon.textContent !== (o.icon || '📦')) icon.textContent = o.icon || '📦';
      if (nm.textContent !== (o.name || '')) nm.textContent = o.name || '';
      var cnt = Array.isArray(o.occupants) ? o.occupants.length : 0;
      occ.style.display = cnt ? 'grid' : 'none';
      if (cnt) occ.textContent = cnt;
      if (!n.classList.contains('dh-dragging')) {
        var scale = placeNode(n, { x: o.pos ? o.pos.x : 50, y: o.pos ? o.pos.y : 50 });
        n.style.transform = 'translate(-50%,-100%) scale(' + scale.toFixed(3) + ')';
      }
    });
    for (var id in S.objNodes) if (!seen[id]) { S.objNodes[id].remove(); delete S.objNodes[id]; }
  }

  /* ---------- 底欄貓臉 ---------- */
  function buildFaces(S) {
    S.faces.innerHTML = ''; S.faceBtns = {};
    S.state.cats.forEach(function (c) {
      var b = el('button', 'dh-face', '<span>' + (c.isJumi ? '🙀' : '🐱') + '</span>' +
        esc(c.name || '貓') + ' <span class="dh-face-mood"></span>');
      b.setAttribute('aria-label', '選 ' + (c.name || '貓'));
      b.addEventListener('click', function () { selectCat(S, c.id, true); });
      S.faces.appendChild(b); S.faceBtns[c.id] = b;
    });
    refreshFaces(S);
  }
  function refreshFaces(S) {
    if (!S.faceBtns || !S.state) return;
    if (Object.keys(S.faceBtns).length !== S.state.cats.length) { buildFaces(S); return; }
    S.state.cats.forEach(function (c) {
      var b = S.faceBtns[c.id]; if (!b) return;
      b.classList.toggle('on', c.id === S.selectedCatId);
      var m = b.querySelector('.dh-face-mood');
      var mood = c.mood || '';
      if (m.textContent !== mood) m.textContent = mood;
    });
  }
  function selectCat(S, id, openSheet) {
    S.selectedCatId = id; S.actorId = id; AudioKit.pop();
    var cat = S.state.cats.filter(function (c) { return c.id === id; })[0];
    if (cat) AudioKit.meow(voicePitch(cat), false);
    refreshFaces(S); renderQueue(S);
    if (openSheet && cat) openCatSheet(S, cat);
  }
  function actorCat(S) {
    return S.state.cats.filter(function (c) { return c.id === S.actorId; })[0] ||
      S.state.cats.filter(function (c) { return c.isPlayer; })[0] || S.state.cats[0];
  }

  /* ---------- 意圖佇列：最多 4、可見、可取消、拒絕有聲光 ---------- */
  function enqueue(S, action, icon, label) {
    var cat = actorCat(S); if (!cat) return;
    var q = S.queues[cat.id] || (S.queues[cat.id] = []);
    if (q.length >= 4) { toast(S, '🐾 佇列滿了（4）');
      S.queueBar.classList.remove('dh-q-full'); void S.queueBar.offsetWidth;
      S.queueBar.classList.add('dh-q-full'); AudioKit.hiss(); return; }
    var res = null, threw = false;
    try { res = S.eng.queueIntent(S.state, cat.id, action); } catch (e) { threw = true; }
    if (threw || (res && res.ok === false)) {
      refuseFx(S, cat, res && res.reason);
      return;
    }
    q.push({ icon: icon, label: label, action: action, at: Date.now() });
    renderQueue(S); AudioKit.pop();
    var a = S.actors[cat.id];
    if (a) { a.extraCls = 'dh-hop'; setTimeout(function () { a.extraCls = ''; }, 480); }
  }
  function refuseFx(S, cat, reason) {
    var a = S.actors[cat.id];
    if (a) { a.extraCls = 'dh-refuse dh-pose-hiss';
      setTimeout(function () { a.extraCls = ''; }, 650); }
    floatIcon(S, cat.id, '💢');
    AudioKit.hiss();
    setTimeout(function () { AudioKit.meow(voicePitch(cat), false); }, 160);
    var msg = { full: '佇列滿了', sleepy: cat.name + ' 睏了，不理你',
      vacuum: '🙀 吸塵器！跑！', shy: cat.name + ' 躲起來了' }[reason] ||
      (cat.name + ' 拒絕了！');
    toast(S, '🙀 ' + msg);
  }
  function renderQueue(S) {
    S.queueBar.innerHTML = '';
    var q = S.queues[S.actorId] || [];
    q.forEach(function (item, idx) {
      var b = el('button', 'dh-q', esc(item.icon));
      b.setAttribute('aria-label', '取消指令 ' + item.label);
      b.title = item.label;
      b.addEventListener('click', function () {
        q.splice(idx, 1);
        /* engine 無約定取消 API：有就用，沒有就同步常見佇列欄位 */
        try { if (typeof S.eng.cancelIntent === 'function')
          S.eng.cancelIntent(S.state, S.actorId, idx); } catch (e) {}
        var cat = actorCat(S);
        [cat && cat._queue, cat && cat.queue].forEach(function (arr) {
          if (Array.isArray(arr) && arr.length > idx) arr.splice(idx, 1); });
        AudioKit.pop(); renderQueue(S);
      });
      S.queueBar.appendChild(b);
    });
  }
  function pruneQueues(S) {
    var changed = false, now = Date.now();
    for (var id in S.queues) {
      var q = S.queues[id]; if (!q.length) continue;
      var cat = S.state.cats.filter(function (c) { return c.id === id; })[0];
      var engLen = cat && Array.isArray(cat._queue) ? cat._queue.length
        : cat && Array.isArray(cat.queue) ? cat.queue.length : null;
      if (engLen != null && q.length > engLen) { q.splice(0, q.length - engLen); changed = true; }
      else if (engLen == null && now - q[0].at > 9000) { q.shift(); changed = true; }
    }
    if (changed) renderQueue(S);
  }

  /* ---------- 選單 sheet：點貓 / 點人 / 點物件 ---------- */
  function closeSheet(S) { S.sheet.classList.remove('on'); }
  function intentBtn(icon, label, fn) {
    var b = el('button', 'dh-intent', '<span>' + icon + '</span>' + esc(label));
    b.setAttribute('aria-label', label);
    b.addEventListener('click', fn);
    return b;
  }
  function nearestObj(S, gives) {
    var cat = actorCat(S); if (!cat) return null;
    var cands = S.state.objects.filter(function (o) { return !gives || o.gives === gives; });
    cands.sort(function (a, b) {
      var da = Math.hypot(a.pos.x - cat.pos.x, a.pos.y - cat.pos.y);
      var db = Math.hypot(b.pos.x - cat.pos.x, b.pos.y - cat.pos.y);
      return da - db; });
    return cands[0] || null;
  }
  function onActorTap(S, ent, isHuman) {
    if (S.building) return;
    AudioKit.pop();
    if (isHuman) openHumanSheet(S, ent);
    else selectCat(S, ent.id, true);
  }
  function openCatSheet(S, cat) {
    var others = S.state.cats.filter(function (c) { return c.id !== cat.id; })
      .concat(S.state.humans);
    S.sheet.innerHTML = '<h3>' + (cat.isJumi ? '🙀' : '🐱') + ' ' + esc(cat.name || '貓') +
      ' <span>' + esc(cat.mood || '') + '</span>' +
      (cat.quirk ? '<small>' + esc(quirkLabel(cat.quirk)) + '</small>' : '') +
      '<button class="dh-close" aria-label="關閉">✕</button></h3>' +
      '<div class="dh-intents"></div><div class="dh-rel"></div><div class="dh-needs"></div>';
    var box = S.sheet.querySelector('.dh-intents');
    box.appendChild(intentBtn('📣', cat.isJumi ? '喊飯' : '叫飯', function () {
      enqueue(S, { type: 'call', verb: 'food' }, '📣', '叫飯'); }));
    box.appendChild(intentBtn('💛', '蹭蹭', function () { showTargets(S, cat, 'rub', '💛'); }));
    box.appendChild(intentBtn('🎾', '玩', function () {
      var o = nearestObj(S, 'fun');
      if (o) enqueue(S, { type: 'use', objectId: o.id, verb: 'play' }, '🎾', '玩' + (o.name || ''));
      else if (others[0]) enqueue(S, { type: 'social', targetId: others[0].id, verb: 'play' }, '🎾', '玩');
    }));
    box.appendChild(intentBtn('😴', '睡覺', function () {
      var o = nearestObj(S, 'energy');
      if (o) enqueue(S, { type: 'use', objectId: o.id, verb: 'nap' }, '😴', '睡覺');
      else enqueue(S, { type: 'call', verb: 'nap' }, '😴', '睡覺');
    }));
    box.appendChild(intentBtn('🙃', '翻肚', function () { showTargets(S, cat, 'belly', '🙃'); }));
    S.sheet.querySelector('.dh-close').addEventListener('click', function () { closeSheet(S); });
    renderRelations(S, cat);
    renderNeeds(S, cat);
    S.sheet.classList.add('on');
  }
  function showTargets(S, cat, verb, icon) {
    var box = S.sheet.querySelector('.dh-intents');
    box.innerHTML = '';
    var targets = S.state.cats.filter(function (c) { return c.id !== cat.id; })
      .concat(S.state.humans);
    if (!targets.length) { toast(S, '沒人可蹭…'); return; }
    targets.slice(0, 6).forEach(function (t) {
      box.appendChild(intentBtn(t.icon || (t.isJumi ? '🙀' : '🐱'), t.name || '?', function () {
        enqueue(S, { type: 'social', targetId: t.id, verb: verb }, icon,
          (verb === 'belly' ? '翻肚給' : '蹭') + (t.name || ''));
        closeSheet(S);
      }));
    });
  }
  function openHumanSheet(S, human) {
    var cat = actorCat(S);
    S.sheet.innerHTML = '<h3>' + esc(human.icon || '🧑') + ' ' + esc(human.name || '人類') +
      ' <span>' + esc(human.mood || '') + '</span>' +
      '<button class="dh-close" aria-label="關閉">✕</button></h3><div class="dh-intents"></div>';
    var box = S.sheet.querySelector('.dh-intents');
    box.appendChild(intentBtn('💛', '蹭腿', function () {
      enqueue(S, { type: 'social', targetId: human.id, verb: 'rub' }, '💛', '蹭' + human.name);
      closeSheet(S); }));
    box.appendChild(intentBtn('📣', '討飯', function () {
      enqueue(S, { type: 'call', verb: 'food', targetId: human.id }, '📣', '向' + human.name + '討飯');
      closeSheet(S); }));
    box.appendChild(intentBtn('🙃', '翻肚', function () {
      enqueue(S, { type: 'social', targetId: human.id, verb: 'belly' }, '🙃', '翻肚給' + human.name);
      closeSheet(S); }));
    if (cat) toast(S, '🐾 ' + cat.name + ' → ' + (human.name || '人類'));
    S.sheet.querySelector('.dh-close').addEventListener('click', function () { closeSheet(S); });
    S.sheet.classList.add('on');
  }
  function onObjectTap(S, obj) {
    var cat = actorCat(S);
    var occ = Array.isArray(obj.occupants) ? obj.occupants : [];
    var full = obj.capacity && occ.length >= obj.capacity;
    S.sheet.innerHTML = '<h3>' + esc(obj.icon || '📦') + ' ' + esc(obj.name || '物件') +
      (obj.capacity ? '<small>' + occ.length + '/' + obj.capacity + (full ? ' 滿了！' : '') + '</small>' : '') +
      '<button class="dh-close" aria-label="關閉">✕</button></h3><div class="dh-intents"></div>';
    var box = S.sheet.querySelector('.dh-intents');
    box.appendChild(intentBtn(obj.icon || '🐾', (cat ? cat.name : '貓') + ' 用', function () {
      enqueue(S, { type: 'use', objectId: obj.id }, obj.icon || '🐾', '用' + (obj.name || '物件'));
      closeSheet(S); }));
    box.appendChild(intentBtn('🔨', '搬家', function () { setBuilding(S, true); closeSheet(S);
      toast(S, '🔨 拖物件換位置'); }));
    S.sheet.querySelector('.dh-close').addEventListener('click', function () { closeSheet(S); });
    S.sheet.classList.add('on');
  }
  function quirkLabel(q) {
    var hit = QUIRKS.filter(function (x) { return x[1] === q; })[0];
    return hit ? hit[0] : String(q);
  }

  /* ---------- 關係一眼懂 + 需求小條（選中才看） ---------- */
  function nameOf(S, id) {
    var e = S.state.cats.concat(S.state.humans).filter(function (c) { return c.id === id; })[0];
    return e ? (e.name || '?') : '?';
  }
  function relationsOf(S, cat) {
    var out = [];
    var rel = cat.relations || cat.relation || null;
    if (rel && !Array.isArray(rel)) for (var k in rel)
      out.push({ id: k, score: Number(rel[k]) || 0 });
    else if (Array.isArray(rel)) rel.forEach(function (r) {
      if (r) out.push({ id: r.id || r.to || r.targetId, score: Number(r.score != null ? r.score : r.value) || 0 }); });
    if (!out.length && Array.isArray(S.state.relations)) S.state.relations.forEach(function (r) {
      if (!r) return;
      if (r.a === cat.id) out.push({ id: r.b, score: Number(r.score) || 0 });
      if (r.b === cat.id) out.push({ id: r.a, score: Number(r.score) || 0 });
    });
    return out.filter(function (r) { return r.id && r.id !== cat.id; })
      .sort(function (a, b) { return b.score - a.score; });
  }
  function memoriesOf(S, cat) {
    var mem = cat.memories || cat.memory || [];
    var out = (Array.isArray(mem) ? mem : []).map(function (m) {
      return typeof m === 'string' ? { icon: '🧠', text: m }
        : { icon: m.icon || '🧠', text: m.text || '' }; }).filter(function (m) { return m.text; });
    if (!out.length) out = (S.state.events || []).filter(function (e) {
      return e.catId === cat.id && e.text; }).slice(-3)
      .map(function (e) { return { icon: e.icon || '🐾', text: e.text }; });
    return out.slice(0, 3);
  }
  function renderRelations(S, cat) {
    var box = S.sheet.querySelector('.dh-rel'); if (!box) return;
    var rels = relationsOf(S, cat);
    var loves = rels.filter(function (r) { return r.score > 8; }).slice(0, 3);
    var hates = rels.filter(function (r) { return r.score < -8; }).slice(-2);
    var mems = memoriesOf(S, cat);
    var html = '';
    if (loves.length) html += '<div class="dh-rel-row">❤️ 愛' + loves.map(function (r) {
      return '<span class="dh-rel-who">' + esc(nameOf(S, r.id)) + '</span>'; }).join('') + '</div>';
    if (hates.length) html += '<div class="dh-rel-row">💔 討厭' + hates.map(function (r) {
      return '<span class="dh-rel-who">' + esc(nameOf(S, r.id)) + '</span>'; }).join('') + '</div>';
    if (mems.length) html += '<div class="dh-rel-row">🧠 記得' + mems.map(function (m) {
      return '<span class="dh-rel-who">' + esc(m.icon) + ' ' + esc(m.text) + '</span>'; }).join('') + '</div>';
    if (!html) html = '<div class="dh-rel-row">🧠 還在認識大家…</div>';
    box.innerHTML = html;
  }
  function renderNeeds(S, cat) {
    var box = S.sheet.querySelector('.dh-needs'); if (!box) return;
    if (!cat.needs || typeof cat.needs !== 'object') { box.innerHTML = ''; return; }
    var rows = Object.keys(cat.needs).map(function (k) {
      var v = Number(cat.needs[k]); if (!isFinite(v)) return null;
      if (v <= 1) v *= 100;
      return { k: k, v: clamp(v, 0, 100) };
    }).filter(Boolean).sort(function (a, b) { return a.v - b.v; }).slice(0, 6);
    box.innerHTML = rows.map(function (r) {
      var meta = NEED_META[r.k] || ['🐾', r.k];
      return '<div class="dh-need' + (r.v < 25 ? ' low' : '') + '">' + meta[0] + ' ' + esc(meta[1]) +
        '<div class="dh-bar"><i style="width:' + r.v.toFixed(0) + '%"></i></div></div>';
    }).join('');
  }

  /* ---------- 建造模式 ---------- */
  function buildPalette(S) {
    S.palette = el('section', 'dh-palette');
    S.palette.setAttribute('aria-label', '建造模式');
    S.palette.innerHTML = '<h3>🔨 蓋窩：點一個，再點房間放下；拖舊物件換位</h3>' +
      '<div class="dh-pal-row"></div>' +
      '<button class="dh-testbtn">🐱 入住測試！</button>';
    var row = S.palette.querySelector('.dh-pal-row');
    PALETTE.forEach(function (p) {
      var b = el('button', 'dh-pal', '<span>' + p[0] + '</span>' + esc(p[1]));
      b.setAttribute('aria-label', '放' + p[1]);
      b.addEventListener('click', function () {
        S.palettePick = S.palettePick && S.palettePick[1] === p[1] ? null : p;
        row.querySelectorAll('.dh-pal').forEach(function (x) { x.classList.remove('on'); });
        if (S.palettePick) b.classList.add('on');
        AudioKit.pop();
        if (S.palettePick) toast(S, p[0] + ' 點房間放下');
      });
      row.appendChild(b);
    });
    S.palette.querySelector('.dh-testbtn').addEventListener('click', function () { homeTest(S); });
    S.root.appendChild(S.palette);
  }
  function setBuilding(S, on) {
    S.building = on; S.palettePick = null;
    S.root.classList.toggle('dh-building', on);
    S.palette.classList.toggle('on', on);
    var btn = S.bottombar.querySelector('[data-tool="build"]');
    if (btn) btn.classList.toggle('on', on);
    if (on) closeSheet(S);
  }
  function roomPos(S, clientX, clientY) {
    var r = S.room.getBoundingClientRect();
    var x = clamp((clientX - r.left) / r.width * 100, 4, 96);
    var bottomPct = clamp((r.bottom - clientY) / r.height * 100, 26, 66);
    var y = clamp(100 - (bottomPct - 26) / 40 * 100, 4, 98);
    return { x: Math.round(x), y: Math.round(y) };
  }
  function placeObject(S, ev) {
    if (S.state.objects.length >= 26) { toast(S, '🏠 太擠了，貓沒路走'); return; }
    var p = S.palettePick, pos = roomPos(S, ev.clientX, ev.clientY);
    var obj = { id: 'obj' + Date.now().toString(36), name: p[1], icon: p[0],
      pos: pos, capacity: p[2] ? 1 : 0, occupants: [], gives: p[2] };
    S.state.objects.push(obj);
    try { S.eng.queueIntent(S.state, S.actorId,
      { type: 'build', objectId: obj.id, verb: 'place' }); } catch (e) {}
    AudioKit.thud(); syncObjects(S);
    var n = S.objNodes[obj.id];
    if (n) { n.classList.add('dh-pop'); setTimeout(function () { n.classList.remove('dh-pop'); }, 450); }
    toast(S, p[0] + ' ' + p[1] + ' 放好了');
    if (p[0] === '🧹') S.state.cats.forEach(function (c) { floatIcon(S, c.id, '🙀'); });
  }
  function startDrag(S, obj, node, ev) {
    ev.preventDefault(); node.classList.add('dh-dragging'); AudioKit.pop();
    function move(e) {
      var pos = roomPos(S, e.clientX, e.clientY);
      obj.pos.x = pos.x; obj.pos.y = pos.y;
      var scale = placeNode(node, pos);
      node.style.transform = 'translate(-50%,-100%) scale(' + (scale * 1.12).toFixed(3) + ')';
    }
    function up() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      node.classList.remove('dh-dragging'); AudioKit.thud();
      try { S.eng.queueIntent(S.state, S.actorId,
        { type: 'build', objectId: obj.id, verb: 'move' }); } catch (e) {}
      syncObjects(S);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  function homeTest(S) {
    var res = null;
    try { res = typeof S.eng.evaluateHome === 'function' ? S.eng.evaluateHome(S.state) : null; }
    catch (e) {}
    if (res == null) res = FallbackEngine.evaluateHome(S.state);
    var score = typeof res === 'number' ? res : Number(res.score);
    if (!isFinite(score)) score = 60;
    if (score <= 1) score *= 100;
    score = clamp(score, 0, 100);
    var verdict = (res && res.verdict) || (score > 75 ? '貓說：這我家！' :
      score > 50 ? '還不錯' : score > 30 ? '勉勉強強…' : '貓想搬家了');
    var stars = '⭐'.repeat(clamp(Math.round(score / 20), 1, 5));
    S.verdict.innerHTML = '<span class="dh-stars">' + stars + '</span>' + esc(verdict);
    S.verdict.classList.add('on');
    AudioKit.chime();
    var reactions = (res && Array.isArray(res.reactions)) ? res.reactions : [];
    S.state.cats.forEach(function (c, i) {
      setTimeout(function () {
        var r = reactions.filter(function (x) { return x.catId === c.id; })[0];
        floatIcon(S, c.id, (r && r.icon) || (score > 50 ? '😻' : '😾'));
        var a = S.actors[c.id];
        if (a) { a.extraCls = score > 50 ? 'dh-hop' : 'dh-refuse';
          setTimeout(function () { a.extraCls = ''; }, 600); }
        AudioKit.meow(voicePitch(c), !!c.isJumi);
      }, i * 260);
    });
    clearTimeout(S._verdictT);
    S._verdictT = setTimeout(function () { S.verdict.classList.remove('on'); }, 3600);
  }

  /* ---------- 今日貓日記：四格漫畫 ---------- */
  function buildDiaryModal(S) {
    S.modal = el('div', 'dh-modal');
    S.modal.innerHTML = '<div class="dh-diary" role="dialog" aria-label="今日貓日記">' +
      '<h2>📔 今日貓日記</h2><p class="dh-diary-sub"></p>' +
      '<div class="dh-panels"></div>' +
      '<button class="dh-cta dh-diary-share">↗️ 分享這窩</button>' +
      '<button class="dh-ghost dh-diary-close">繼續吵</button></div>';
    S.root.appendChild(S.modal);
    S.modal.querySelector('.dh-diary-close').addEventListener('click', function () {
      S.modal.classList.remove('on'); AudioKit.pop(); });
    S.modal.querySelector('.dh-diary-share').addEventListener('click', function () { shareHome(S); });
    S.modal.addEventListener('click', function (e) {
      if (e.target === S.modal) S.modal.classList.remove('on'); });
  }
  function diaryPanels(S) {
    var raw = null;
    try { raw = typeof S.eng.makeDiary === 'function' ? S.eng.makeDiary(S.state) : null; }
    catch (e) {}
    var arr = Array.isArray(raw) ? raw
      : raw && Array.isArray(raw.panels) ? raw.panels
      : raw && Array.isArray(raw.entries) ? raw.entries : null;
    if (!arr || !arr.length) arr = FallbackEngine.makeDiary(S.state);
    var panels = arr.map(function (p) {
      if (typeof p === 'string') return { icon: '🐾', text: p };
      return { icon: (p && p.icon) || '🐾', text: (p && (p.text || p.caption)) || '…' };
    }).slice(0, 4);
    while (panels.length < 4) panels.push({ icon: '😺', text: '今天也吵吵鬧鬧' });
    return panels;
  }
  function openDiary(S) {
    S.diaryPanels = diaryPanels(S);
    var player = S.state.cats.filter(function (c) { return c.isPlayer; })[0];
    S.modal.querySelector('.dh-diary-sub').textContent =
      (player ? player.name + ' 的家' : '貓窩') + '・種子 ' + S.seed;
    S.modal.querySelector('.dh-panels').innerHTML = S.diaryPanels.map(function (p, i) {
      return '<div class="dh-panel"><span class="dh-panel-no">' + (i + 1) + '</span>' +
        '<span class="dh-panel-icon">' + esc(p.icon) + '</span><p>' + esc(p.text) + '</p></div>';
    }).join('');
    S.modal.classList.add('on');
    AudioKit.chime();
  }
  function shareHome(S) {
    var panels = S.diaryPanels || diaryPanels(S);
    var player = S.state.cats.filter(function (c) { return c.isPlayer; })[0];
    var text = '🐾 ' + (player ? player.name : '我家貓') + ' 的今日貓日記（種子 ' + S.seed + '）\n' +
      panels.map(function (p, i) { return (i + 1) + '. ' + p.icon + ' ' + p.text; }).join('\n') +
      '\n焗米：飯呢？';
    var url = '';
    try { url = location.href.split('#')[0] + '#seed=' + S.seed; } catch (e) {}
    if (navigator.share) {
      navigator.share({ title: '今日貓日記', text: text, url: url })
        .then(function () { toast(S, '↗️ 分享出去了'); })
        .catch(function () {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text + '\n' + url)
        .then(function () { toast(S, '📋 複製好了，貼給朋友'); AudioKit.chime(); })
        .catch(function () { toast(S, '種子：' + S.seed); });
    } else toast(S, '種子：' + S.seed);
  }

  /* ---------- 底欄工具 ---------- */
  function onTool(S, tool, btn) {
    if (!S.state) return;
    if (tool === 'call') enqueue(S, { type: 'call', verb: 'food' }, '📣', '叫飯');
    else if (tool === 'build') { setBuilding(S, !S.building); AudioKit.pop();
      if (S.building) toast(S, '🔨 點物件拖、點調色盤放新的'); }
    else if (tool === 'diary') openDiary(S);
    else if (tool === 'share') shareHome(S);
  }

  globalThis.DollhouseUI = { mount: mount, catSVG: catSVG, _fallbackEngine: FallbackEngine };
})();
