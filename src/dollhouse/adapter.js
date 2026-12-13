/* src/dollhouse/adapter.js — 整合層：真引擎 <-> 娃娃屋 UI 形狀對接。
 * 引擎權威：agents/layout/occupancy/relationships/memory（grid 11x8）。
 * UI 形狀：cats[]/humans[]/objects[]/events[]/tickCount（pos 0-100）。
 * adapter 每 tick 同步 view，不複製模擬邏輯；社交意圖（蹭/翻肚）引擎無
 * 物件意圖可對應，由 adapter 寫入關係+記憶+事件（仍進同一張關係圖）。
 * classic script 全域 + Node 可測（module.exports guard）。
 */
(function () {
  'use strict';
  var DEF_BY_ID = {};
  var PALETTE_DEF = { '紙箱': 'cardboard-throne', '貓跳台': 'high-cabinet',
    '食碗': 'fish-bowl', '罐頭': 'fish-bowl', '墊子': 'sofa', '抓板': 'scratcher',
    '玩具球': 'toy-mouse', '水碗': 'fish-bowl', '吸塵器': 'vacuum' };
  var GIVES = { 'cardboard-throne': 'energy', 'fish-bowl': 'belly',
    'sun-window': 'energy', 'scratcher': 'fun', 'sofa': 'energy',
    'litter': 'clean', 'toy-mouse': 'fun', 'high-cabinet': 'fun',
    'vacuum': null, 'grandma-feeding': 'belly', 'fish-stall': 'belly',
    'door': 'fun' };
  var HUMAN_ICON = { grandma: '👵', grumpy: '😤', fishmonger: '🎣', guard: '👮' };

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function wrap(engine) {
    (engine.SMART_OBJECTS || []).forEach(function (d) { DEF_BY_ID[d.id] = d; });

    function normalizeFamily(family) {
      return (Array.isArray(family) && family.length ? family : [{}]).slice(0, 3)
        .map(function (f) {
          f = f || {}; var idn = f.identity || {};
          var quirk = f.quirk || idn.quirk || '';
          var personality = f.personality || {};
          if (quirk === 'rub') personality.social = 0.95;
          if (quirk === 'zoom') personality.curious = 0.95;
          if (quirk === 'box') personality.territorial = 0.9;
          if (quirk === 'loud') personality.noisy = 0.95;
          if (quirk === 'shy') personality.bold = 0.15;
          if (quirk === 'window') personality.curious = 0.85;
          return { name: f.name, patch: idn.patch || idn.color || f.patch,
            socks: idn.socks, earNotch: idn.earNotch,
            foggy: idn.foggy, voice: idn.voice, quirk: quirk,
            personality: personality, _identity: idn };
        });
    }

    function gridToUi(state, p) {
      return { x: clamp(6 + p.x / state.layout.width * 88, 4, 96),
               y: clamp(4 + p.y / state.layout.height * 40, 2, 48) };
    }
    function uiToGrid(state, p) {
      return { x: clamp((p.x - 6) / 88 * state.layout.width, 0, state.layout.width),
               y: clamp((p.y - 4) / 40 * state.layout.height, 0, state.layout.height) };
    }

    function syncView(state) {
      var cats = [], humans = [];
      state.agentOrder.forEach(function (id) {
        var a = state.agents[id];
        var v = a._view || (a._view = { id: a.id });
        v.name = a.name; v.isPlayer = !!a.isPlayerCat;
        v.isJumi = a.role === 'jumi'; v.quirk = a.identity && a.identity.quirk;
        v.identity = Object.assign({}, a.identity,
          a._uiIdentity || {});
        if (v.isJumi) { v.identity.foggy = 0.85; v.identity.foggyOther = 0.45; }
        v.needs = a.needs; v.personality = a.personality;
        v.pos = gridToUi(state, a.pos);
        v.queue = a.queue; v._queue = a.queue;
        v.currentAction = a.current ? a.current.defId : 'idle';
        var worst = Object.keys(a.needs).sort(function (x, y) {
          return a.needs[x] - a.needs[y]; })[0];
        v.mood = a.needs[worst] < 25 ? '😾' : a.needs[worst] < 45 ? '😐' : '😺';
        v.relations = {};
        Object.keys(a.relationships || {}).forEach(function (oid) {
          var r = a.relationships[oid];
          v.relations[oid] = Math.round(r.love + r.trust * 0.5 - r.rivalry);
        });
        v.memories = (a.memory || []).slice(-3).map(function (m) {
          var ev = null;
          for (var i = state.events.length - 1; i >= 0; i--) {
            if (state.events[i].tick === m.tick &&
                state.events[i].actor === m.actor) { ev = state.events[i]; break; }
          }
          return { icon: ev ? ev.icon : '🧠',
                   text: ev ? ev.text : m.type };
        }).filter(function (m) { return m.text; });
        v.icon = HUMAN_ICON[a.id] || (a.species === 'human' ? '🧑' : undefined);
        (a.species === 'human' ? humans : cats).push(v);
      });
      state.cats = cats; state.humans = humans;
      /* 物件 view：保留 UI 已 push 的新物件（建造），其餘由 layout 生成 */
      var known = {};
      state.layout.objects.forEach(function (inst) { known[inst.instanceId] = inst; });
      var prev = state.objects || [];
      prev.forEach(function (o) {
        if (o && o.id && !known[o.id] && !o._adopted) {
          var defId = PALETTE_DEF[o.name] || 'cardboard-throne';
          var g = uiToGrid(state, o.pos || { x: 50, y: 50 });
          var inst = { instanceId: o.id, defId: defId, x: g.x, y: g.y,
            height: defId === 'high-cabinet' ? 3 : 0,
            nearWindow: !!(o.pos && o.pos.x < 25) };
          state.layout.objects.push(inst);
          state.occupancy[o.id] = state.occupancy[o.id] || [];
          known[o.id] = inst; o._adopted = true;
        }
      });
      state.objects = state.layout.objects.map(function (inst) {
        var def = DEF_BY_ID[inst.defId] || {};
        var old = prev.filter(function (o) { return o.id === inst.instanceId; })[0];
        var v = old || { id: inst.instanceId };
        v.name = def.name || inst.defId; v.icon = def.icon || '📦';
        v.capacity = def.capacity || 0;
        v.occupants = (state.occupancy[inst.instanceId] || []).slice();
        v.gives = GIVES[inst.defId];
        v.defId = inst.defId;
        if (!v._dragging) v.pos = gridToUi(state, inst);
        return v;
      });
      state.tickCount = Math.round(state.tick * 10);
      /* 事件補 catId 供 UI pollEvents */
      state.events.forEach(function (e) { if (!e.catId) e.catId = e.actor; });
      return state;
    }

    function socialIntent(state, catId, action) {
      var a = state.agents[catId], t = state.agents[action.targetId];
      if (!a || !t) return { ok: false, reason: 'shy' };
      var rel = (a.relationships[action.targetId] =
        a.relationships[action.targetId] || { trust: 0, love: 0, rivalry: 0 });
      var refuseP = 0.05 + a.personality.stubborn * 0.2 +
        Math.max(0, -rel.trust) * 0.004;
      /* 決定性：用 state.tick+eventSeq 當偽隨機，不污染引擎 rng 順序太多 */
      var roll = ((Math.sin(state.tick * 127.1 + state.eventSeq * 311.7) * 43758.5453) % 1 + 1) % 1;
      if (roll < refuseP) {
        pushEvent(state, 'refuse', catId, action.targetId, '🙀', 3,
          a.name + '扭頭走開');
        return { ok: false, reason: 'shy' };
      }
      var verb = action.verb || 'rub';
      var icon = verb === 'belly' ? '🙃' : verb === 'play' ? '🎾' : '💛';
      var text = verb === 'belly' ? a.name + '對' + t.name + '翻肚子'
        : verb === 'play' ? a.name + '找' + t.name + '玩'
        : a.name + '蹭' + t.name;
      rel.love = clamp(rel.love + 4, -100, 100);
      rel.trust = clamp(rel.trust + 3, -100, 100);
      var back = (t.relationships[catId] =
        t.relationships[catId] || { trust: 0, love: 0, rivalry: 0 });
      back.love = clamp(back.love + 3, -100, 100);
      a.needs.social = clamp(a.needs.social + 14, 0, 100);
      a.pos = { x: clamp(t.pos.x + 0.6, 0, state.layout.width), y: t.pos.y };
      pushEvent(state, verb === 'belly' ? 'belly' : 'rub', catId,
        action.targetId, icon, 4, text);
      syncView(state);
      return { ok: true, social: true };
    }
    function pushEvent(state, type, actor, target, icon, drama, text) {
      var witnesses = state.agentOrder.filter(function (id) {
        return id !== actor && id !== target; }).slice(0, 4);
      var ev = { seq: ++state.eventSeq, tick: state.tick, type: type,
        actor: actor, target: target, witnesses: witnesses, icon: icon,
        drama: drama, objectId: null, text: text, catId: actor };
      state.events.push(ev);
      [actor, target].concat(witnesses).forEach(function (id) {
        var ag = state.agents[id];
        if (ag) ag.memory.push({ tick: state.tick, type: type, actor: actor,
          target: target, objectId: null, witnesses: witnesses,
          valence: type === 'refuse' ? -0.4 : 0.6,
          role: id === actor ? 'actor' : id === target ? 'target' : 'witness' });
      });
      return ev;
    }

    return {
      _isAdapter: true,
      createWorld: function (seed, opts) {
        opts = opts || {};
        var fam = normalizeFamily(opts.family);
        var state = engine.createWorld(seed, { family: fam });
        fam.forEach(function (f, i) {
          var a = state.agents['player-' + (i + 1)];
          if (a) a._uiIdentity = f._identity || {};
        });
        return syncView(state);
      },
      tick: function (state, dt) {
        /* UI 10Hz dt=0.1；引擎時間單位 tick，放大 2x 讓日常節奏看得見
         * （餵食儀式 tick120 約 60 秒真實時間觸發） */
        engine.tick(state, (dt == null ? 0.1 : dt) * 2);
        return syncView(state);
      },
      queueIntent: function (state, catId, action) {
        action = action || {};
        if (action.type === 'social') return socialIntent(state, catId, action);
        if (action.type === 'build') {
          var obj = (state.objects || []).filter(function (o) {
            return o.id === action.objectId; })[0];
          syncView(state); /* 先收編新物件 */
          if (obj && action.verb === 'move') {
            var g = uiToGrid(state, obj.pos);
            engine.moveObject(state, action.objectId, g.x, g.y,
              { nearWindow: obj.pos.x < 25 });
            syncView(state);
          }
          return { ok: true, build: true };
        }
        if (action.type === 'call') {
          var defId = action.verb === 'nap' ? 'sofa' : 'grandma-feeding';
          var res = engine.queueIntent(state, catId, { defId: defId });
          syncView(state);
          return res.ok ? res : { ok: false, reason: res.refused ? 'shy' : 'full' };
        }
        /* use：objectId 是 instanceId */
        var inst = state.layout.objects.filter(function (o) {
          return o.instanceId === action.objectId; })[0];
        var r = inst
          ? engine.queueIntent(state, catId,
              { instanceId: inst.instanceId, defId: inst.defId })
          : engine.queueIntent(state, catId, action);
        syncView(state);
        if (!r.ok) return { ok: false,
          reason: r.error === 'queue-full' ? 'full' : 'shy' };
        return r;
      },
      cancelIntent: function (state, catId, idx) {
        var r = engine.cancelIntent(state, catId, idx);
        syncView(state); return r;
      },
      makeDiary: function (state) { return engine.makeDiary(state); },
      evaluateHome: function (state) {
        var raw = engine.evaluateHome(state);
        var cats = raw.cats || {};
        var scores = Object.keys(cats).map(function (id) {
          return cats[id].favorite ? cats[id].favorite.score : 0; });
        var avg = scores.length
          ? scores.reduce(function (a, b) { return a + b; }, 0) / scores.length : 0;
        var score = clamp(Math.round(45 + avg * 1.6), 5, 98);
        if (raw.warnings && raw.warnings.length) score = clamp(score - raw.warnings.length * 6, 5, 98);
        return { score: score,
          verdict: score > 75 ? '貓說：這我家！' : score > 50 ? '還不錯'
            : score > 30 ? '勉勉強強…' : '貓想搬家了',
          reactions: Object.keys(cats).map(function (id) {
            return { catId: id,
              icon: cats[id].favorite && cats[id].favorite.score > 8 ? '😻' : '😾' };
          }),
          raw: raw };
      },
      serialize: engine.serialize, deserialize: engine.deserialize,
      _engine: engine, _syncView: syncView,
    };
  }

  var api = { wrap: wrap };
  if (typeof globalThis !== 'undefined') globalThis.DollhouseAdapter = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
