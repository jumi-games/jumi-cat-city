// src/dollhouse/engine.js — 貓窩娃娃屋模擬引擎（純邏輯、零 DOM、決定性）
//
// 設計原則（見娃娃屋研究結論 2026-12-14）：
// - 智慧在物件：物件廣播 advertises，角色依需求曲線×個性－距離－衝突－風險競標。
// - 自主刻意不夠好：Top-K 隨機，不選最佳解；自主只做可逆小事。
// - 需求互相打架：吃→想睡+想上貓砂、玩→餓、曬太陽暴露、紙箱安全但孤單。
// - 肥皂劇：衝突欲望＋記憶＋目擊＋公共儀式（餵食時間）＋災難連鎖（吸塵器）。
// - 事件只給具體行為與圖示，不給內心獨白；意義由玩家補完。
// - 焗米是貓：吵、餓、蹭人、兩眼都霧程度不同、歪頭認錯人、不講人話。
// 商標紅線：本檔不用任何他牌模擬遊戲名稱/詞彙變體。
//
// 用法（瀏覽器 classic script）：<script src="src/dollhouse/engine.js"></script>
//   → globalThis.DollhouseEngine
// 用法（Node 測試）：const E = require(...) 或 createRequire 載入。
(function (global) {
  'use strict';

  var VERSION = 1;
  var NEEDS = ['hunger', 'energy', 'fun', 'clean', 'social', 'safe'];
  var QUEUE_MAX = 4;
  var DAY_LENGTH = 240;          // 1 天 = 240 tick
  var FEEDING_TICK = 120;        // 每日餵食儀式時刻（tick % DAY_LENGTH）
  var FEEDING_WINDOW = 18;       // 儀式持續 tick
  var MEMORY_MAX = 240;
  var EVENT_MAX = 4000;

  // ---------------------------------------------------------------- RNG
  // mulberry32，狀態存在 state.rngState（可序列化 → 存檔往返後續跑一致）。
  function hashSeed(seed) {
    var s = String(seed == null ? 0 : seed);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function nextRandom(state) {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function randRange(state, lo, hi) { return lo + nextRandom(state) * (hi - lo); }
  function pick(state, arr) { return arr[Math.floor(nextRandom(state) * arr.length) % arr.length]; }

  function clamp(v, lo, hi) { v = Number(v); if (!isFinite(v)) v = lo; return v < lo ? lo : (v > hi ? hi : v); }
  function clampNeed(v) { return clamp(v, 0, 100); }

  // ---------------------------------------------------------- Smart objects
  // advertises：完成一次行動預期回補（正）或傷害（負）的需求量，依物種不同。
  // roleMods：同一物件對特定角色的額外廣播（例：餵食點對嫌吵住戶是負的）。
  // coupling：行動進行中每 tick 的連帶需求變化（需求打架的來源）。
  var SMART_OBJECTS = [
    { id: 'cardboard-throne', name: '紙箱王座', icon: '📦', verb: '窩進紙箱', capacity: 1, risk: 0.02, duration: 10, reversible: true,
      tags: ['territory', 'hide'], advertises: { cat: { safe: 34, energy: 14 }, human: { fun: 4 } },
      coupling: { social: -0.55, hunger: -0.12 } },
    { id: 'fish-bowl', name: '魚碗', icon: '🐟', verb: '吃魚', capacity: 1, risk: 0.03, duration: 6, reversible: true,
      tags: ['food'], advertises: { cat: { hunger: 42 }, human: { clean: -4 } },
      coupling: { energy: -0.9, clean: -0.8 } },              // 吃→想睡+想上貓砂
    { id: 'sun-window', name: '窗邊陽光', icon: '☀️', verb: '曬太陽', capacity: 2, risk: 0.10, duration: 10, reversible: true,
      tags: ['window', 'exposed'], advertises: { cat: { energy: 26, safe: 8, fun: 8 }, human: { fun: 10, energy: 8 } },
      coupling: { hunger: -0.15 } },                          // 暖、但暴露（被 rival 看見，見 tick）
    { id: 'scratcher', name: '抓板', icon: '🪵', verb: '磨爪', capacity: 1, risk: 0.01, duration: 5, reversible: true,
      tags: ['territory'], advertises: { cat: { fun: 18, safe: 10 }, human: { clean: 2 } },
      coupling: { hunger: -0.25 } },
    { id: 'sofa', name: '沙發', icon: '🛋️', verb: '癱沙發', capacity: 2, risk: 0.02, duration: 10, reversible: true,
      tags: ['social', 'soft'], advertises: { cat: { energy: 24, social: 12 }, human: { energy: 22, fun: 10 } },
      coupling: { hunger: -0.12 } },
    { id: 'litter', name: '貓砂', icon: '🚽', verb: '上貓砂', capacity: 1, risk: 0.04, duration: 4, reversible: true,
      tags: ['private'], advertises: { cat: { clean: 46 }, human: { clean: -6 } },
      coupling: { safe: -0.4 } },
    { id: 'toy-mouse', name: '玩具老鼠', icon: '🐭', verb: '撲玩具鼠', capacity: 2, risk: 0.05, duration: 6, reversible: true,
      tags: ['play', 'social'], advertises: { cat: { fun: 34, social: 8 }, human: { fun: 12 } },
      coupling: { hunger: -1.1, energy: -0.7 } },             // 玩→餓+累
    { id: 'high-cabinet', name: '高櫃', icon: '🗄️', verb: '爬上高櫃', capacity: 1, risk: 0.16, duration: 9, reversible: true,
      tags: ['territory', 'high', 'hide'], advertises: { cat: { safe: 30, fun: 14, energy: 12 }, human: { safe: -8 } },
      coupling: { social: -0.35, energy: -0.2 } },
    { id: 'vacuum', name: '吸塵器', icon: '🌪️', verb: '開吸塵器', capacity: 1, risk: 0.55, duration: 8, reversible: false,
      tags: ['disaster', 'noise'], advertises: { cat: { safe: -55, fun: -20 }, human: { clean: 38, fun: 4 } },
      roleMods: { grumpy: { clean: 20, safe: 12 }, grandma: { clean: 6, social: -14 } },
      coupling: {} },
    { id: 'grandma-feeding', name: '阿嬤餵食點', icon: '🍚', verb: '等阿嬤餵', capacity: 2, risk: 0.08, duration: 7, reversible: true,
      tags: ['food', 'ritual', 'social'], advertises: { cat: { hunger: 48, social: 14 }, human: { social: 16, fun: 10 } },
      roleMods: { grumpy: { social: -26, safe: -16, fun: -12 }, grandma: { social: 26, fun: 18 } },
      coupling: { energy: -0.8, clean: -0.7 } },
    { id: 'fish-stall', name: '魚攤', icon: '🎣', verb: '蹲魚攤', capacity: 2, risk: 0.18, duration: 7, reversible: true,
      tags: ['food', 'public'], advertises: { cat: { hunger: 38, fun: 10 }, human: { hunger: 20, social: 10 } },
      roleMods: { grumpy: { social: -20, safe: -10 }, fishmonger: { social: 8, fun: -6 } },
      coupling: { energy: -0.6, clean: -0.5 } },
    { id: 'door', name: '門', icon: '🚪', verb: '守門口', capacity: 2, risk: 0.12, duration: 6, reversible: true,
      tags: ['curious', 'public'], advertises: { cat: { fun: 16, social: 14, safe: -4 }, human: { social: 10, fun: 6 } },
      coupling: { safe: -0.3 } },
  ];
  var OBJECT_BY_ID = {};
  SMART_OBJECTS.forEach(function (o) { OBJECT_BY_ID[o.id] = o; });

  // 預設佈局（10×8 格的家＋巷口）。位置真的影響距離/靠窗/高處分數。
  var DEFAULT_LAYOUT = [
    { instanceId: 'throne-1', defId: 'cardboard-throne', x: 2, y: 2, height: 0, nearWindow: false },
    { instanceId: 'bowl-1', defId: 'fish-bowl', x: 7, y: 6, height: 0, nearWindow: false },
    { instanceId: 'sun-1', defId: 'sun-window', x: 1, y: 6, height: 1, nearWindow: true },
    { instanceId: 'scratch-1', defId: 'scratcher', x: 4, y: 2, height: 0, nearWindow: false },
    { instanceId: 'sofa-1', defId: 'sofa', x: 5, y: 4, height: 0, nearWindow: false },
    { instanceId: 'litter-1', defId: 'litter', x: 9, y: 1, height: 0, nearWindow: false },
    { instanceId: 'toy-1', defId: 'toy-mouse', x: 5, y: 6, height: 0, nearWindow: false },
    { instanceId: 'cabinet-1', defId: 'high-cabinet', x: 2, y: 7, height: 3, nearWindow: false },
    { instanceId: 'vacuum-1', defId: 'vacuum', x: 8, y: 3, height: 0, nearWindow: false },
    { instanceId: 'feeding-1', defId: 'grandma-feeding', x: 8, y: 7, height: 0, nearWindow: false },
    { instanceId: 'stall-1', defId: 'fish-stall', x: 10, y: 7, height: 0, nearWindow: false },
    { instanceId: 'door-1', defId: 'door', x: 0, y: 4, height: 0, nearWindow: false },
  ];

  // ---------------------------------------------------------- Cast
  // personality 權重 0..1：greedy 貪吃 / lazy 懶 / bold 膽大 / social 黏人 /
  // territorial 地盤 / curious 好奇 / noisy 吵 / stubborn 倔（反抗玩家）。
  function basePersonality(p) {
    var d = { greedy: 0.5, lazy: 0.5, bold: 0.5, social: 0.5, territorial: 0.5, curious: 0.5, noisy: 0.3, stubborn: 0.4 };
    if (p && typeof p === 'object') for (var k in d) if (p[k] != null) d[k] = clamp(p[k], 0, 1);
    return d;
  }
  function makeAgent(state, spec) {
    var needs = {};
    NEEDS.forEach(function (n) { needs[n] = clampNeed(spec.needs && spec.needs[n] != null ? spec.needs[n] : randRange(state, 45, 80)); });
    return {
      id: spec.id, name: spec.name, species: spec.species, role: spec.role,
      editable: !!spec.editable, isPlayerCat: !!spec.isPlayerCat,
      identity: spec.identity || {},
      personality: basePersonality(spec.personality),
      needs: needs,
      desires: spec.desires || { wants: [], fears: [] },
      relationships: {}, memory: [],
      pos: spec.pos || { x: 5, y: 4 },
      queue: [], current: null, idleTicks: 0,
      repeat: {},            // defId -> {count, lastTick} 同行動遞減
      affinityCooldown: {},  // otherId -> tick 冷卻（防刷好感）
      shoutFatigue: 0, shoutCooldown: 0, rubCooldown: 0,
      lastActionTick: 0,
    };
  }
  function rel(agent, otherId) {
    if (!agent.relationships[otherId]) agent.relationships[otherId] = { trust: 0, love: 0, rivalry: 0 };
    return agent.relationships[otherId];
  }
  function seedRel(a, b, trust, love, rivalry) {
    var r = rel(a, b); r.trust = trust; r.love = love; r.rivalry = rivalry;
  }

  function createWorld(seed, opts) {
    opts = (opts && typeof opts === 'object') ? opts : {};
    var state = {
      version: VERSION, seed: seed == null ? 0 : seed,
      rngState: hashSeed(seed == null ? 0 : seed),
      tick: 0, dayLength: DAY_LENGTH,
      agents: {}, agentOrder: [], events: [], eventSeq: 0,
      layout: { width: 11, height: 8, objects: JSON.parse(JSON.stringify(opts.layout || DEFAULT_LAYOUT)) },
      occupancy: {}, ritual: { active: false, startedTick: -1 },
      vacuum: { active: false, untilTick: -1, operatorId: null },
      stats: { conflicts: 0, refusals: 0, shouts: 0, disasters: 0, rituals: 0, misidentify: 0, rubs: 0 },
    };
    state.layout.objects.forEach(function (o) { state.occupancy[o.instanceId] = []; });

    function add(spec) {
      var a = makeAgent(state, spec);
      state.agents[a.id] = a; state.agentOrder.push(a.id); return a;
    }

    // 玩家貓家族 1–3（identity 可注入：name/patch/socks/earNotch/foggy/voice/quirk/personality）
    var family = Array.isArray(opts.family) && opts.family.length ? opts.family.slice(0, 3) : [{}];
    var familyCats = family.map(function (f, i) {
      f = (f && typeof f === 'object') ? f : {};
      return add({
        id: 'player-' + (i + 1), name: String(f.name || ('我的貓' + (i + 1))).slice(0, 16),
        species: 'cat', role: 'player-cat', editable: true, isPlayerCat: true,
        identity: {
          patch: f.patch || 'tabby', socks: !!f.socks, earNotch: !!f.earNotch,
          foggy: clamp(f.foggy != null ? f.foggy : 0.15, 0, 1),
          voice: f.voice || 'normal', quirk: f.quirk || '',
        },
        personality: f.personality, pos: { x: 4 + i, y: 4 },
        desires: { wants: [{ kind: 'object', id: 'cardboard-throne', weight: 0.7 }, { kind: 'need', id: 'hunger', weight: 0.8 }],
                   fears: [{ kind: 'object', id: 'vacuum', weight: 0.9 }] },
      });
    });

    // 鄰貓：焗米固定不可編輯、室友貓、rival 貓、老貓
    var jumi = add({
      id: 'jumi', name: '焗米', species: 'cat', role: 'jumi', editable: false,
      identity: { patch: 'orange-white', socks: true, earNotch: false, foggy: 0.85, foggyOther: 0.45, voice: 'loud', quirk: '歪頭看人' },
      personality: { greedy: 0.95, lazy: 0.45, bold: 0.75, social: 0.9, territorial: 0.55, curious: 0.8, noisy: 1.0, stubborn: 0.65 },
      needs: { hunger: 38, energy: 62, fun: 55, clean: 70, social: 42, safe: 66 }, pos: { x: 6, y: 5 },
      desires: { wants: [{ kind: 'need', id: 'hunger', weight: 1 }, { kind: 'agent', id: 'grandma', weight: 0.8 }],
                 fears: [{ kind: 'object', id: 'vacuum', weight: 0.8 }] },
    });
    var roommate = add({
      id: 'roommate', name: '阿包', species: 'cat', role: 'roommate-cat', editable: false,
      identity: { patch: 'grey', socks: false, earNotch: true, foggy: 0.1, voice: 'soft', quirk: '只睡沙發左邊' },
      personality: { greedy: 0.4, lazy: 0.85, bold: 0.3, social: 0.65, territorial: 0.35, curious: 0.3, noisy: 0.15, stubborn: 0.3 },
      pos: { x: 5, y: 4 },
      desires: { wants: [{ kind: 'object', id: 'sofa', weight: 0.9 }], fears: [{ kind: 'agent', id: 'rival', weight: 0.6 }] },
    });
    var rival = add({
      id: 'rival', name: '黑哥', species: 'cat', role: 'rival-cat', editable: false,
      identity: { patch: 'black', socks: false, earNotch: true, foggy: 0.05, voice: 'low', quirk: '搶紙箱' },
      personality: { greedy: 0.7, lazy: 0.3, bold: 0.9, social: 0.25, territorial: 0.95, curious: 0.55, noisy: 0.4, stubborn: 0.8 },
      pos: { x: 2, y: 6 },
      desires: { wants: [{ kind: 'object', id: 'cardboard-throne', weight: 1 }, { kind: 'object', id: 'high-cabinet', weight: 0.8 }],
                 fears: [{ kind: 'object', id: 'vacuum', weight: 0.7 }] },
    });
    var elder = add({
      id: 'elder', name: '老咪', species: 'cat', role: 'elder-cat', editable: false,
      identity: { patch: 'calico', socks: true, earNotch: false, foggy: 0.5, voice: 'hoarse', quirk: '曬太陽睡整天' },
      personality: { greedy: 0.35, lazy: 0.95, bold: 0.4, social: 0.5, territorial: 0.6, curious: 0.2, noisy: 0.2, stubborn: 0.7 },
      pos: { x: 1, y: 6 },
      desires: { wants: [{ kind: 'object', id: 'sun-window', weight: 1 }], fears: [{ kind: 'object', id: 'vacuum', weight: 0.9 }] },
    });

    // 人類：愛貓阿嬤、嫌吵住戶、魚攤老闆、警衛
    var grandma = add({
      id: 'grandma', name: '阿嬤', species: 'human', role: 'grandma', editable: false,
      identity: { quirk: '口袋有魚乾' },
      personality: { greedy: 0.2, lazy: 0.5, bold: 0.6, social: 0.95, territorial: 0.2, curious: 0.5, noisy: 0.3, stubborn: 0.4 },
      pos: { x: 8, y: 7 },
      desires: { wants: [{ kind: 'agent', id: 'jumi', weight: 0.9 }], fears: [{ kind: 'agent', id: 'grumpy', weight: 0.5 }] },
    });
    var grumpy = add({
      id: 'grumpy', name: '嫌吵住戶', species: 'human', role: 'grumpy', editable: false,
      identity: { quirk: '半夜敲牆' },
      personality: { greedy: 0.3, lazy: 0.6, bold: 0.55, social: 0.15, territorial: 0.85, curious: 0.2, noisy: 0.5, stubborn: 0.9 },
      pos: { x: 9, y: 2 },
      desires: { wants: [{ kind: 'object', id: 'vacuum', weight: 0.6 }], fears: [{ kind: 'agent', id: 'jumi', weight: 0.8 }] },
    });
    var fishmonger = add({
      id: 'fishmonger', name: '魚攤老闆', species: 'human', role: 'fishmonger', editable: false,
      identity: { quirk: '嘴上趕貓手上掉魚' },
      personality: { greedy: 0.55, lazy: 0.35, bold: 0.7, social: 0.6, territorial: 0.65, curious: 0.4, noisy: 0.6, stubborn: 0.5 },
      pos: { x: 10, y: 7 },
      desires: { wants: [{ kind: 'object', id: 'fish-stall', weight: 0.9 }], fears: [] },
    });
    var guard = add({
      id: 'guard', name: '警衛', species: 'human', role: 'guard', editable: false,
      identity: { quirk: '巡邏兼餵貓' },
      personality: { greedy: 0.25, lazy: 0.45, bold: 0.65, social: 0.55, territorial: 0.7, curious: 0.6, noisy: 0.25, stubborn: 0.55 },
      pos: { x: 0, y: 4 },
      desires: { wants: [{ kind: 'object', id: 'door', weight: 0.8 }], fears: [] },
    });

    // 關係種子：肥皂劇的火藥（A 想要的正是 B 害怕的）
    familyCats.forEach(function (c) {
      seedRel(c, 'jumi', 25, 30, 15); seedRel(jumi, c.id, 30, 35, 10);
      seedRel(c, 'rival', -20, -10, 55); seedRel(rival, c.id, -25, -15, 65);
      seedRel(c, 'roommate', 40, 35, 5); seedRel(roommate, c.id, 45, 40, 0);
      seedRel(c, 'grandma', 45, 40, 0); seedRel(grandma, c.id, 50, 55, 0);
    });
    seedRel(jumi, 'grandma', 70, 75, 0); seedRel(grandma, 'jumi', 75, 85, 0);
    seedRel(jumi, 'grumpy', -30, -20, 45); seedRel(grumpy, 'jumi', -55, -50, 70);
    seedRel(jumi, 'rival', -15, -5, 60); seedRel(rival, 'jumi', -20, -10, 70);
    seedRel(jumi, 'fishmonger', 35, 25, 10); seedRel(fishmonger, 'jumi', 20, 15, 25);
    seedRel(elder, 'rival', -10, 0, 40); seedRel(rival, 'elder', -5, 0, 35);
    seedRel(grandma, 'grumpy', -35, -25, 55); seedRel(grumpy, 'grandma', -40, -30, 60);
    seedRel(roommate, 'jumi', 20, 25, 20); seedRel(elder, 'jumi', 15, 20, 10);
    seedRel(guard, 'jumi', 30, 30, 5); seedRel(jumi, 'guard', 25, 20, 0);

    emit(state, 'world-start', familyCats[0].id, 'jumi', '🏠', 2, { text: familyCats[0].name + '搬進貓窩，焗米在門口歪頭看' });
    return state;
  }

  // ---------------------------------------------------------- 事件/記憶/關係
  function agentOf(state, ref) {
    if (!ref) return null;
    if (typeof ref === 'string') return state.agents[ref] || null;
    return state.agents[ref.id] || ref;
  }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function witnessesNear(state, pos, exclude, radius) {
    var out = [];
    state.agentOrder.forEach(function (id) {
      if (exclude.indexOf(id) >= 0) return;
      var a = state.agents[id];
      if (dist(a.pos, pos) <= (radius || 4.5)) out.push(id);
    });
    return out;
  }
  // 事件只記錄具體行為；actor/target/witnesses 都寫進各自 memory（記仇的來源）。
  function emit(state, type, actorId, targetId, icon, drama, extra) {
    extra = extra || {};
    var actor = state.agents[actorId];
    var pos = extra.pos || (actor ? actor.pos : { x: 5, y: 4 });
    var witnesses = extra.witnesses || witnessesNear(state, pos, [actorId, targetId].filter(Boolean), extra.radius);
    var ev = {
      seq: ++state.eventSeq, tick: state.tick, type: type,
      actor: actorId || null, target: targetId || null,
      witnesses: witnesses, icon: icon || '🐾',
      drama: clamp(drama == null ? 1 : drama, 0, 10),
      objectId: extra.objectId || null, text: extra.text || '',
    };
    state.events.push(ev);
    if (state.events.length > EVENT_MAX) state.events.splice(0, state.events.length - EVENT_MAX);
    var involved = [actorId, targetId].concat(witnesses).filter(Boolean);
    var seen = {};
    involved.forEach(function (id) {
      if (seen[id] || !state.agents[id]) return; seen[id] = 1;
      var m = state.agents[id].memory;
      m.push({ tick: state.tick, type: type, actor: actorId || null, target: targetId || null,
               objectId: ev.objectId, witnesses: witnesses.slice(), valence: extra.valence || 0,
               role: id === actorId ? 'actor' : (id === targetId ? 'target' : 'witness') });
      if (m.length > MEMORY_MAX) m.splice(0, m.length - MEMORY_MAX);
    });
    return ev;
  }
  // 關係變化含冷卻：同一對短時間內正向刷好感遞減到 0（防 degenerate）。
  function changeRel(state, fromId, toId, dTrust, dLove, dRivalry) {
    var a = state.agents[fromId]; if (!a || !state.agents[toId] || fromId === toId) return;
    var r = rel(a, toId);
    if ((dTrust > 0 || dLove > 0) && state.tick < (a.affinityCooldown[toId] || 0)) {
      dTrust = Math.min(dTrust, 0); dLove = Math.min(dLove, 0);
    } else if (dTrust > 0 || dLove > 0) {
      a.affinityCooldown[toId] = state.tick + 30;
    }
    /* 下限 -60/上限 80：合成值 (trust+love)/2-rivalry/2 永遠落在 -100..100 */
    r.trust = clamp(r.trust + dTrust, -60, 100);
    r.love = clamp(r.love + dLove, -60, 100);
    r.rivalry = clamp(r.rivalry + dRivalry, 0, 80);
  }
  function grudgeAgainst(agent, otherId, nowTick) {
    var g = 0;
    for (var i = agent.memory.length - 1; i >= 0 && i >= agent.memory.length - 60; i--) {
      var m = agent.memory[i];
      if (m.valence < 0 && (m.actor === otherId) && (m.target === agent.id || m.role === 'witness')) {
        g += -m.valence * Math.max(0.2, 1 - (nowTick - m.tick) / 1200);
      }
    }
    return Math.min(g, 6);
  }

  // ---------------------------------------------------------- 打分競標
  function instanceOf(state, ref) {
    if (!ref) return null;
    if (typeof ref === 'object' && ref.defId) return ref;
    var id = typeof ref === 'string' ? ref : (ref.id || ref.instanceId);
    var objs = state.layout.objects;
    for (var i = 0; i < objs.length; i++) if (objs[i].instanceId === id) return objs[i];
    for (var j = 0; j < objs.length; j++) if (objs[j].defId === id) return objs[j];
    return null;
  }
  function advertisesFor(agent, def) {
    var base = (def.advertises && def.advertises[agent.species]) || {};
    var out = {}; for (var k in base) out[k] = base[k];
    var mod = def.roleMods && def.roleMods[agent.role];
    if (mod) for (var m in mod) out[m] = (out[m] || 0) + mod[m];
    return out;
  }
  // 急迫曲線：需求越低非線性放大（生理需求爆炸、高層需求有閒情才管）。
  function urgency(needValue) { var lack = (100 - clampNeed(needValue)) / 100; return lack * lack * 2.2 + lack * 0.35; }
  function personalityFactor(agent, def, need) {
    var p = agent.personality, f = 1;
    if (need === 'hunger') f *= 0.45 + p.greedy * 1.25;
    if (need === 'energy') f *= 0.55 + p.lazy * 1.0;
    if (need === 'fun') f *= 0.55 + p.curious * 0.9;
    if (need === 'social') f *= 0.4 + p.social * 1.3;
    if (need === 'safe') f *= 0.6 + (1 - p.bold) * 0.9 + p.territorial * 0.35;
    if (need === 'clean') f *= 0.8 + (1 - p.lazy) * 0.4;
    if (def.tags.indexOf('territory') >= 0) f *= 0.55 + p.territorial * 1.1;
    if (def.tags.indexOf('social') >= 0) f *= 0.7 + p.social * 0.6;
    if (def.tags.indexOf('curious') >= 0) f *= 0.6 + p.curious * 0.9;
    return f;
  }
  function repeatFactor(agent, defId, nowTick) {
    var r = agent.repeat[defId];
    if (!r) return 1;
    var age = nowTick - r.lastTick;
    var effective = Math.min(r.count, 6) * Math.max(0, 1 - age / 160);
    return Math.max(0.35, 1 / (1 + 0.45 * effective)); // 同行動遞減，但有下限不卡死
  }

  // scoreObject(cat, obj, state)：cat/obj 可傳物件或 id。回傳數字分數。
  function scoreObject(catRef, objRef, state) {
    var agent = agentOf(state, catRef); if (!agent) return -Infinity;
    var inst = instanceOf(state, objRef);
    var def = inst ? OBJECT_BY_ID[inst.defId] : (typeof objRef === 'object' ? objRef : OBJECT_BY_ID[objRef]);
    if (!def) return -Infinity;
    var p = agent.personality;
    var adv = advertisesFor(agent, def);
    var score = 0;
    for (var need in adv) {
      var gain = adv[need];
      if (gain >= 0) { score += gain * urgency(agent.needs[need]) * personalityFactor(agent, def, need); if (agent.needs[need] > 86) score -= gain * 0.10; }
      else score += gain * (0.55 + (1 - p.bold) * 0.9) * (need === 'safe' ? (0.5 + urgency(100 - agent.needs.safe) + agent.needs.safe / 90) : 1);
    }
    // 欲望/恐懼加權
    agent.desires.wants.forEach(function (w) { if (w.kind === 'object' && w.id === def.id) score += 14 * w.weight; });
    agent.desires.fears.forEach(function (w) { if (w.kind === 'object' && w.id === def.id) score -= 22 * w.weight; });
    // 儀式期間餵食點廣播暴增（公共儀式把所有貓吸到同一格）
    if (state.ritual.active && def.id === 'grandma-feeding' && agent.species === 'cat') score += 55 * (0.5 + p.greedy);
    if (state.ritual.active && def.id === 'grandma-feeding' && agent.role === 'grandma') score += 60;
    if (state.vacuum.active && agent.species === 'cat' && def.tags.indexOf('hide') >= 0) score += 45;
    // 餵食點沒阿嬤/非儀式時是空碗；魚攤沒老闆時沒魚掉——食物不是無限供應
    if (def.id === 'grandma-feeding' && agent.species === 'cat' && !state.ritual.active) {
      var g = state.agents.grandma;
      if (!g || dist(g.pos, inst || g.pos) > 2.5) score -= 30;
    }
    if (def.id === 'fish-stall' && agent.species === 'cat') {
      var fm = state.agents.fishmonger;
      if (!fm || dist(fm.pos, inst || fm.pos) > 2.5) score -= 18;
    }
    // 距離成本（懶貓更怕遠）＋佈局：靠窗/高處
    if (inst) {
      var d = dist(agent.pos, inst);
      score -= d * (1.1 + p.lazy * 2.4);
      if (inst.nearWindow && def.tags.indexOf('window') >= 0) score += 12;
      if (inst.nearWindow && def.id === 'cardboard-throne') score += 5;
      if ((inst.height || 0) >= 2) score += (p.bold + p.territorial) * 7 * (inst.height - 1);
      if ((inst.height || 0) >= 2 && p.lazy > 0.8) score -= 10;
      // 占用衝突＋關係/記憶修正
      var occ = state.occupancy[inst.instanceId] || [];
      occ = occ.filter(function (id) { return id !== agent.id; });
      if (occ.length >= def.capacity) score -= 38 + (1 - p.territorial) * 22;
      else if (occ.length > 0) score -= 6;
      occ.forEach(function (id) {
        var r = rel(agent, id);
        score += r.love * 0.16 + r.trust * 0.08 - r.rivalry * 0.30;
        score -= grudgeAgainst(agent, id, state.tick) * 4;
        if (def.capacity === 1 && p.territorial > 0.6) score += p.territorial * 16; // 地盤貓想搶
      });
      // 在此物件的壞記憶（例：上次在這被吸塵器嚇）
      for (var i = agent.memory.length - 1; i >= 0 && i >= agent.memory.length - 40; i--) {
        var m = agent.memory[i];
        if (m.objectId === inst.instanceId && m.valence < 0) score += m.valence * 3;
      }
      // 貓砂離魚碗太近 → 扣分（佈局真的有後果）
      if (def.id === 'fish-bowl' || def.id === 'grandma-feeding') {
        state.layout.objects.forEach(function (o) {
          if (o.defId === 'litter' && dist(o, inst) < 2.5) score -= 16;
        });
      }
    }
    score -= def.risk * 42 * (1.25 - p.bold);          // 風險（膽大打折）
    score *= repeatFactor(agent, def.id, state.tick);  // 防刷同一行動
    return score;
  }
  function rankedObjects(agent, state) {
    return state.layout.objects.map(function (inst) {
      return { instanceId: inst.instanceId, defId: inst.defId, score: scoreObject(agent, inst, state) };
    }).sort(function (a, b) { return b.score - a.score; });
  }

  // 自主：Top-K 加權隨機，刻意不選最佳解；只做可逆小事。
  function chooseAutonomous(catRef, state) {
    var agent = agentOf(state, catRef); if (!agent) return null;
    var ranked = rankedObjects(agent, state).filter(function (r) {
      var def = OBJECT_BY_ID[r.defId];
      if (!def.reversible) return false;                       // 自主不開吸塵器這種大事
      if (agent.species === 'cat' && r.defId === 'vacuum') return false;
      var CAT_ONLY = { 'cardboard-throne': 1, 'litter': 1, 'scratcher': 1, 'high-cabinet': 1, 'fish-bowl': 1, 'toy-mouse': 1 };
      if (agent.species === 'human' && CAT_ONLY[r.defId]) return false;
      if (agent.species === 'human' && r.defId === 'grandma-feeding' && agent.role !== 'grandma') return false;
      if (agent.species === 'human' && r.defId === 'fish-stall' && agent.role !== 'fishmonger') return false;
      return r.score > -2;
    });
    if (!ranked.length) return null;
    var K = Math.min(4, ranked.length);
    var top = ranked.slice(0, K);
    var weights = top.map(function (r, i) { return Math.max(1, r.score) / (1 + i * 0.55); });
    var total = weights.reduce(function (s, w) { return s + w; }, 0);
    var roll = nextRandom(state) * total, idx = 0;
    while (idx < top.length - 1 && roll > weights[idx]) { roll -= weights[idx]; idx++; }
    return { agentId: agent.id, instanceId: top[idx].instanceId, defId: top[idx].defId,
             action: top[idx].defId, score: top[idx].score, rank: idx, bestScore: ranked[0].score, source: 'autonomous' };
  }

  // ---------------------------------------------------------- 玩家佇列
  var VERB_TO_DEF = {};
  SMART_OBJECTS.forEach(function (o) { VERB_TO_DEF[o.verb] = o.id; VERB_TO_DEF[o.id] = o.id; VERB_TO_DEF[o.name] = o.id; });
  Object.assign(VERB_TO_DEF, { eat: 'fish-bowl', sleep: 'sofa', play: 'toy-mouse', hide: 'cardboard-throne',
    sun: 'sun-window', litter: 'litter', scratch: 'scratcher', climb: 'high-cabinet', feed: 'grandma-feeding' });

  // queueIntent(state, catId, action, opts{front})：上限 4、可插隊；貓可反抗。
  function queueIntent(state, catId, action, opts) {
    opts = opts || {};
    var agent = state.agents[catId];
    if (!agent) return { ok: false, error: 'unknown-agent' };
    var defId = typeof action === 'string' ? VERB_TO_DEF[action]
      : (action && (action.defId || action.action || action.objectId) ? VERB_TO_DEF[action.defId || action.action || action.objectId] : null);
    var inst = action && action.instanceId ? instanceOf(state, action.instanceId)
      : (defId ? instanceOf(state, defId) : null);
    if (!defId || !inst) return { ok: false, error: 'unknown-action' };
    if (agent.queue.length >= QUEUE_MAX) return { ok: false, error: 'queue-full', queueLength: agent.queue.length };
    var def = OBJECT_BY_ID[defId];
    // 反抗判定：個性倔＋對玩家信任低＋需求衝突＋恐懼物件 → 拒絕並產生事件
    var trust = agent.isPlayerCat ? 55 : (rel(agent, 'player-1').trust);
    var refuseP = 0.04 + agent.personality.stubborn * 0.22 + Math.max(0, (20 - trust)) * 0.006;
    if (agent.species === 'cat' && defId === 'vacuum') refuseP = 0.97;
    agent.desires.fears.forEach(function (f) { if (f.kind === 'object' && f.id === defId) refuseP += 0.45 * f.weight; });
    var adv = advertisesFor(agent, def);
    var helps = Object.keys(adv).some(function (n) { return adv[n] > 8 && agent.needs[n] < 45; });
    if (!helps) refuseP += 0.10;
    if (agent.needs.safe < 25 && def.risk > 0.1) refuseP += 0.35;
    if (nextRandom(state) < clamp(refuseP, 0, 0.98)) {
      state.stats.refusals++;
      emit(state, 'refuse', agent.id, 'player-1', '🙀', 3.5,
        { objectId: inst.instanceId, valence: -0.4, text: agent.name + '扭頭走開，不去' + def.name });
      return { ok: false, refused: true, queueLength: agent.queue.length };
    }
    var intent = { instanceId: inst.instanceId, defId: defId, action: defId, source: 'player', queuedTick: state.tick };
    if (opts.front) agent.queue.unshift(intent); else agent.queue.push(intent);
    return { ok: true, queueLength: agent.queue.length, intent: intent };
  }
  function cancelIntent(state, catId, index) {
    var agent = state.agents[catId]; if (!agent) return { ok: false, error: 'unknown-agent' };
    if (index == null) { var n = agent.queue.length; agent.queue = []; return { ok: true, cancelled: n }; }
    if (index < 0 || index >= agent.queue.length) return { ok: false, error: 'bad-index' };
    agent.queue.splice(index, 1);
    return { ok: true, queueLength: agent.queue.length };
  }
  function moveObject(state, instanceId, x, y, extra) {
    var inst = instanceOf(state, instanceId); if (!inst) return { ok: false, error: 'unknown-object' };
    inst.x = clamp(x, 0, state.layout.width); inst.y = clamp(y, 0, state.layout.height);
    if (extra && extra.height != null) inst.height = clamp(extra.height, 0, 4);
    if (extra && extra.nearWindow != null) inst.nearWindow = !!extra.nearWindow;
    return { ok: true, object: inst };
  }

  // ---------------------------------------------------------- Tick
  var DECAY = { hunger: 0.38, energy: 0.18, fun: 0.23, clean: 0.15, social: 0.17, safe: 0.06 };
  function decayNeeds(state, agent, dt) {
    var p = agent.personality;
    if (agent.caredUntil && state.tick < agent.caredUntil) dt *= 0.4;
    agent.needs.hunger -= DECAY.hunger * dt * (0.75 + p.greedy * 0.6);
    agent.needs.energy -= DECAY.energy * dt * (1.25 - p.lazy * 0.5);
    agent.needs.fun -= DECAY.fun * dt * (0.7 + p.curious * 0.6);
    agent.needs.clean -= DECAY.clean * dt;
    agent.needs.social -= DECAY.social * dt * (0.55 + p.social * 0.9);
    // 安全感朝環境基準回復/下滑：吸塵器開著就崩，躲著慢慢回
    var safeTarget = state.vacuum.active && agent.species === 'cat' ? 8 : 72;
    agent.needs.safe += (safeTarget - agent.needs.safe) * 0.02 * dt - DECAY.safe * dt;
    // 耦合：餓→煩躁（fun 掉）、累→不想社交、髒→不安全感
    if (agent.needs.hunger < 30) agent.needs.fun -= 0.22 * dt;
    if (agent.needs.energy < 30) agent.needs.social -= 0.18 * dt;
    if (agent.needs.clean < 30) agent.needs.safe -= 0.15 * dt;
    if (agent.needs.social < 25 && agent.species === 'cat') agent.needs.fun -= 0.12 * dt;
    if (agent.species === 'human') { // 人類背景生活低細節結算（自己吃飯洗澡，不佔貓的物件）
      ['hunger', 'clean', 'fun'].forEach(function (n) { agent.needs[n] += (68 - agent.needs[n]) * 0.012 * dt; });
    }
    NEEDS.forEach(function (n) { agent.needs[n] = clampNeed(agent.needs[n]); });
  }
  function releaseSlot(state, agent) {
    if (!agent.current) return;
    var occ = state.occupancy[agent.current.instanceId] || [];
    state.occupancy[agent.current.instanceId] = occ.filter(function (id) { return id !== agent.id; });
    agent.current = null;
  }
  function startAction(state, agent, intent) {
    var inst = instanceOf(state, intent.instanceId); if (!inst) return false;
    var def = OBJECT_BY_ID[inst.defId];
    var occ = state.occupancy[inst.instanceId] || (state.occupancy[inst.instanceId] = []);
    if (occ.indexOf(agent.id) >= 0) return true;
    if (occ.length >= def.capacity) {
      // 競標衝突：地盤＋膽量＋記仇決定搶或退；目擊者都記住
      var holderId = occ[0], holder = state.agents[holderId];
      var power = agent.personality.territorial * 0.6 + agent.personality.bold * 0.4
        + grudgeAgainst(agent, holderId, state.tick) * 0.05 + nextRandom(state) * 0.35;
      var holdPower = holder.personality.territorial * 0.6 + holder.personality.bold * 0.4 + 0.18;
      state.stats.conflicts++;
      if (power > holdPower && def.capacity === 1) {
        releaseSlot(state, holder);
        holder.needs.safe = clampNeed(holder.needs.safe - 12);
        emit(state, 'steal-spot', agent.id, holderId, '💢', 7,
          { objectId: inst.instanceId, pos: inst, valence: -1.6, text: agent.name + '擠走' + holder.name + '，搶下' + def.name });
        changeRel(state, holderId, agent.id, -10, -8, 16);
        changeRel(state, agent.id, holderId, -4, -3, 10);
      } else {
        emit(state, 'spot-blocked', agent.id, holderId, '👀', 4.5,
          { objectId: inst.instanceId, pos: inst, valence: -0.9, text: agent.name + '盯著' + def.name + '，' + holder.name + '不讓' });
        changeRel(state, agent.id, holderId, -5, -4, 9);
        agent.idleTicks = 2;
        return false;
      }
    }
    occ = state.occupancy[inst.instanceId];
    occ.push(agent.id);
    agent.pos = { x: inst.x, y: inst.y };
    agent.current = { instanceId: inst.instanceId, defId: def.id, ticksLeft: def.duration,
                      source: intent.source || 'autonomous', startedTick: state.tick };
    agent.lastActionTick = state.tick;
    var r = agent.repeat[def.id] || { count: 0, lastTick: state.tick };
    r.count = (state.tick - r.lastTick > 160) ? 1 : r.count + 1; r.lastTick = state.tick;
    agent.repeat[def.id] = r;
    if (def.id === 'vacuum' && agent.species === 'human') triggerVacuum(state, agent.id);
    return true;
  }
  function triggerVacuum(state, operatorId) {
    if (state.vacuum.active) return;
    state.vacuum = { active: true, untilTick: state.tick + 9, operatorId: operatorId };
    state.stats.disasters++;
    var op = state.agents[operatorId];
    emit(state, 'vacuum-start', operatorId, null, '🌪️', 8,
      { objectId: 'vacuum-1', pos: op ? op.pos : null, valence: -1, text: (op ? op.name : '有人') + '開了吸塵器' });
    // 災難連鎖：附近的貓安全崩潰、逃往藏身處、記仇操作者
    state.agentOrder.forEach(function (id) {
      var a = state.agents[id];
      if (a.species !== 'cat') return;
      var near = op && dist(a.pos, op.pos) <= 5;
      a.needs.safe = clampNeed(a.needs.safe - (near ? 42 : 20));
      if (a.current && OBJECT_BY_ID[a.current.defId].tags.indexOf('hide') < 0) releaseSlot(state, a);
      a.queue = a.queue.filter(function (q) { return q.defId === 'cardboard-throne' || q.defId === 'high-cabinet'; });
      emit(state, 'flee-vacuum', id, operatorId, '🙀', near ? 7 : 5,
        { objectId: 'vacuum-1', valence: -1.8, text: a.name + '炸毛逃開' });
      changeRel(state, id, operatorId, -7, -6, 8);
    });
  }
  function progressAction(state, agent, dt) {
    var cur = agent.current, def = OBJECT_BY_ID[cur.defId];
    var inst = instanceOf(state, cur.instanceId);
    var adv = advertisesFor(agent, def);
    var dim = repeatFactor(agent, def.id, state.tick);
    var careBoost = cur.source === 'player' ? 1.65 : 1;
    for (var need in adv) agent.needs[need] = clampNeed(agent.needs[need] + (adv[need] / def.duration) * dt * (adv[need] > 0 ? dim * careBoost : 1));
    for (var c in def.coupling) agent.needs[c] = clampNeed(agent.needs[c] + def.coupling[c] * dt);
    // 曬太陽暴露：rival 在附近看見 → 關係/安全小衝突
    if (def.id === 'sun-window' && agent.species === 'cat' && nextRandom(state) < 0.05 * dt) {
      var watcher = state.agentOrder.map(function (id) { return state.agents[id]; })
        .filter(function (a) { return a.id !== agent.id && a.species === 'cat' && rel(a, agent.id).rivalry > 40 && dist(a.pos, agent.pos) <= 5; })[0];
      if (watcher) {
        agent.needs.safe = clampNeed(agent.needs.safe - 8);
        emit(state, 'spotted-sunbathing', watcher.id, agent.id, '👁️', 4,
          { objectId: cur.instanceId, valence: -0.7, text: watcher.name + '在窗邊看見' + agent.name + '曬太陽' });
        changeRel(state, watcher.id, agent.id, -2, -2, 5);
      }
    }
    // 同物件共處：社交回補＋關係（冷卻防刷）
    (state.occupancy[cur.instanceId] || []).forEach(function (id) {
      if (id === agent.id) return;
      agent.needs.social = clampNeed(agent.needs.social + 0.35 * dt);
      var r = rel(agent, id);
      if (r.rivalry > 55 && nextRandom(state) < 0.04 * dt) {
        emit(state, 'hiss', agent.id, id, '😾', 5, { objectId: cur.instanceId, pos: inst, valence: -1,
          text: agent.name + '對' + state.agents[id].name + '哈氣' });
        changeRel(state, id, agent.id, -6, -5, 10);
      } else {
        changeRel(state, agent.id, id, 1.2 * dt, 1.0 * dt, -0.4 * dt);
      }
    });
    cur.ticksLeft -= dt;
    if (cur.ticksLeft <= 0) {
      var drama = def.tags.indexOf('ritual') >= 0 ? 5 : (def.capacity === 1 ? 2.5 : 1.8);
      var doneType = { 'fish-bowl': 'eat', 'grandma-feeding': 'eat',
        'fish-stall': 'eat', 'sofa': 'sleep', 'cardboard-throne': 'hide',
        'sun-window': 'sunbathe', 'scratcher': 'scratch', 'litter': 'litter',
        'toy-mouse': 'play', 'high-cabinet': 'climb', 'door': 'guard-door',
        'vacuum': 'vacuum-run' }[def.id] || 'use-object';
      emit(state, doneType, agent.id, null, def.icon, drama,
        { objectId: cur.instanceId, pos: inst, valence: 0.3, text: (agent.role === 'grandma' && def.id === 'grandma-feeding') ? '阿嬤放下魚乾' : agent.name + def.verb });
      agent.desires.wants.forEach(function (w) {
        if (w.kind === 'object' && w.id === def.id)
          emit(state, 'want-fulfilled', agent.id, null, '✨', 3, { objectId: cur.instanceId, pos: inst, valence: 0.8, text: agent.name + '占到' + def.name });
      });
      if (cur.source === 'player' && agent.species === 'cat') {
        agent.needs.social = clampNeed(agent.needs.social + 11);
        agent.needs.fun = clampNeed(agent.needs.fun + 4);
        agent.caredUntil = state.tick + 2000; /* 被照顧過：狀態維持更久 */
      }
      releaseSlot(state, agent);
    }
  }
  // 焗米專屬：餓了大叫（疲勞遞減）、蹭人、霧眼歪頭認錯人
  function jumiBehavior(state, dt) {
    var j = state.agents.jumi; if (!j) return;
    j.shoutFatigue = Math.max(0, j.shoutFatigue - 0.012 * dt);
    if (j.shoutCooldown > 0) j.shoutCooldown -= dt;
    if (j.rubCooldown > 0) j.rubCooldown -= dt;
    if (j.needs.hunger < 62 && j.shoutCooldown <= 0) {
      var volume = clamp(1 - j.shoutFatigue * 0.16, 0.15, 1);   // 大叫疲勞：越叫越沒力
      j.shoutFatigue += 1; j.shoutCooldown = 30; state.stats.shouts++;
      var cry = j.needs.hunger < 28 ? '罐頭呢？' : '飯呢？';
      emit(state, 'jumi-shout', 'jumi', 'grandma', '📣', 3 + volume * 3,
        { valence: 0.2, text: '焗米歪頭大叫「' + cry + '」', cry: cry });
      var grumpy = state.agents.grumpy;
      if (grumpy && dist(grumpy.pos, j.pos) <= 6) {
        grumpy.needs.safe = clampNeed(grumpy.needs.safe - 7 * volume);
        grumpy.needs.fun = clampNeed(grumpy.needs.fun - 5 * volume);
        changeRel(state, 'grumpy', 'jumi', -3 * volume, -3 * volume, 4 * volume);
        if (nextRandom(state) < 0.3) emit(state, 'grumpy-knock', 'grumpy', 'jumi', '🧱', 4.5,
          { valence: -0.8, text: '嫌吵住戶敲牆' });
      }
      var grandma = state.agents.grandma;
      if (grandma && nextRandom(state) < 0.55 * volume) {
        grandma.queue = grandma.queue.slice(0, QUEUE_MAX - 1);
        grandma.queue.unshift({ instanceId: 'feeding-1', defId: 'grandma-feeding', action: 'grandma-feeding', source: 'summoned', queuedTick: state.tick });
        emit(state, 'grandma-summoned', 'grandma', 'jumi', '🍚', 3.5, { valence: 0.7, text: '阿嬤聽見叫聲，摸口袋的魚乾' });
      }
    }
    if (j.needs.social < 55 && j.rubCooldown <= 0 && !j.current) {
      j.rubCooldown = 26;
      var humans = ['grandma', 'guard', 'fishmonger', 'grumpy'].filter(function (id) { return state.agents[id]; });
      var intended = pick(state, humans.slice(0, 3));
      var foggy = (j.identity.foggy + (j.identity.foggyOther || 0)) / 2;
      var target = intended, mis = false;
      if (nextRandom(state) < foggy * 0.42) {           // 兩眼都霧：認錯人機率
        target = pick(state, humans.filter(function (id) { return id !== intended; }));
        mis = true; state.stats.misidentify++;
      }
      state.stats.rubs++;
      j.pos = { x: state.agents[target].pos.x, y: state.agents[target].pos.y };
      j.needs.social = clampNeed(j.needs.social + 16);
      if (mis && target === 'grumpy') {
        emit(state, 'misidentify-rub', 'jumi', target, '😵', 6.5, { valence: -1.2, text: '焗米歪頭看錯，蹭了嫌吵住戶的褲管' });
        changeRel(state, 'grumpy', 'jumi', -8, -8, 12);
        j.needs.safe = clampNeed(j.needs.safe - 10);
      } else {
        emit(state, mis ? 'misidentify-rub' : 'rub-human', 'jumi', target, '🐈', mis ? 5 : 3,
          { valence: 0.9, text: '焗米蹭' + state.agents[target].name + (mis ? '（認錯人）' : '') });
        changeRel(state, target, 'jumi', 4, 5, -2);
        changeRel(state, 'jumi', target, 3, 4, -1);
      }
    }
  }
  function ritualCheck(state) {
    var phase = state.tick % DAY_LENGTH;
    var shouldActive = phase >= FEEDING_TICK && phase < FEEDING_TICK + FEEDING_WINDOW;
    if (shouldActive && !state.ritual.active) {
      state.ritual = { active: true, startedTick: state.tick };
      state.stats.rituals++;
      emit(state, 'ritual-start', 'grandma', null, '🍚', 6,
        { objectId: 'feeding-1', pos: instanceOf(state, 'feeding-1'), valence: 0.5, text: '阿嬤餵食時間，巷子裡的貓都來了' });
      var g = state.agents.grandma;
      if (g && !g.current) { releaseSlot(state, g); g.queue.unshift({ instanceId: 'feeding-1', defId: 'grandma-feeding', action: 'grandma-feeding', source: 'ritual', queuedTick: state.tick }); g.queue = g.queue.slice(0, QUEUE_MAX); }
      // 嫌吵住戶在儀式時最不爽 → 公共場合爆發的火藥
      var gr = state.agents.grumpy;
      if (gr) { gr.needs.social = clampNeed(gr.needs.social - 14); gr.needs.safe = clampNeed(gr.needs.safe - 10); }
    } else if (!shouldActive && state.ritual.active) {
      state.ritual.active = false;
      emit(state, 'ritual-end', 'grandma', null, '🌆', 2.5, { objectId: 'feeding-1', valence: 0.2, text: '餵食結束，貓各自散開' });
    }
    if (state.ritual.active) {
      var occ = state.occupancy['feeding-1'] || [];
      var catsNear = state.agentOrder.filter(function (id) {
        var a = state.agents[id];
        return a.species === 'cat' && dist(a.pos, instanceOf(state, 'feeding-1')) <= 3;
      });
      if ((occ.length >= 2 || catsNear.length >= 3) && nextRandom(state) < 0.16) {
        var a1 = catsNear[0], a2 = catsNear[1];
        if (a1 && a2 && a1 !== a2) {
          state.stats.conflicts++;
          emit(state, 'ritual-clash', a1, a2, '🍚💢', 8,
            { objectId: 'feeding-1', pos: instanceOf(state, 'feeding-1'), valence: -1.5,
              text: state.agents[a1].name + '和' + state.agents[a2].name + '在餵食點撞在一起' });
          changeRel(state, a1, a2, -8, -7, 14); changeRel(state, a2, a1, -8, -7, 14);
          if (state.agents.grumpy && nextRandom(state) < 0.5)
            emit(state, 'grumpy-complain', 'grumpy', 'grandma', '😤', 6, { objectId: 'feeding-1', valence: -1, text: '嫌吵住戶在餵食點旁邊抱怨' });
        }
      }
    }
  }

  function tick(state, dt) {
    dt = clamp(dt == null ? 1 : dt, 0.1, 10);
    state.tick += dt;
    if (state.vacuum.active && state.tick >= state.vacuum.untilTick) {
      state.vacuum.active = false;
      emit(state, 'vacuum-end', state.vacuum.operatorId, null, '🔇', 3, { valence: 0.4, text: '吸塵器停了' });
    }
    ritualCheck(state);
    // 人類偶爾自己開吸塵器（災難連鎖的引信，可避免但來不及）
    if (!state.vacuum.active && nextRandom(state) < 0.004 * dt) {
      var op = pick(state, ['grumpy', 'guard']);
      var a = state.agents[op];
      if (a && !a.current) startAction(state, a, { instanceId: 'vacuum-1', defId: 'vacuum', source: 'autonomous-disaster' });
    }
    state.agentOrder.forEach(function (id) {
      var agent = state.agents[id];
      decayNeeds(state, agent, dt);
      Object.keys(agent.relationships).forEach(function (oid) {
        var r = agent.relationships[oid];
        r.rivalry = clamp(r.rivalry - 0.012 * dt, 0, 100);
        r.trust -= r.trust * 0.0006 * dt; r.love -= r.love * 0.0006 * dt;
      });
      if (agent.idleTicks > 0) { agent.idleTicks -= dt; return; }
      if (agent.current) { progressAction(state, agent, dt); return; }
      var intent = null;
      if (agent.queue.length) intent = agent.queue.shift();       // 玩家佇列優先
      else if (nextRandom(state) < 0.68) intent = chooseAutonomous(agent, state);
      if (intent) {
        if (!startAction(state, agent, intent) && intent.source === 'player' && agent.queue.length < QUEUE_MAX) {
          // 玩家指令被搶位擋下：放回佇列尾端，不消失（自主蠢但不卡住）
          agent.queue.push(intent);
        }
      } else {
        // 無事可做：原地理毛/發呆，小幅回 social/fun，保證不卡死
        agent.needs.fun = clampNeed(agent.needs.fun + 0.4 * dt);
        agent.needs.clean = clampNeed(agent.needs.clean + 0.3 * dt);
        if (nextRandom(state) < 0.30 * dt) {  // 閒晃：不卡死、不原地凍結
          agent.pos = { x: clamp(agent.pos.x + randRange(state, -1.6, 1.6), 0, state.layout.width),
                        y: clamp(agent.pos.y + randRange(state, -1.2, 1.2), 0, state.layout.height) };
          agent.lastActionTick = state.tick;
        }
        if (nextRandom(state) < 0.02 * dt)
          emit(state, 'groom', agent.id, null, '🧼', 1, { valence: 0.2, text: agent.name + '原地理毛' });
      }
    });
    jumiBehavior(state, dt);
    return state;
  }

  // ---------------------------------------------------------- 今日貓日記（4 格）
  function panel(role, ev, fallbackText, fallbackIcon) {
    if (!ev) return { role: role, tick: null, icon: fallbackIcon || '🐾', actor: null, target: null, witnesses: [], drama: 0, text: fallbackText };
    return { role: role, tick: ev.tick, icon: ev.icon, actor: ev.actor, target: ev.target,
             witnesses: ev.witnesses.slice(), drama: ev.drama, text: ev.text || ev.type, type: ev.type };
  }
  function makeDiary(state) {
    var dayStart = Math.floor(state.tick / DAY_LENGTH) * DAY_LENGTH;
    var todays = state.events.filter(function (e) { return e.tick >= dayStart; });
    var pool = todays.length >= 4 ? todays : state.events.slice(-120);
    function diaryScore(e) { return e.drama - (e.type === 'use-object' ? 2.2 : 0) - (e.type === 'groom' ? 1.5 : 0); }
    var byDrama = pool.slice().sort(function (a, b) { return diaryScore(b) - diaryScore(a) || a.tick - b.tick; });
    var used = {}, usedText = {};
    function take(pred) {
      for (var i = 0; i < byDrama.length; i++) {
        if (!used[byDrama[i].seq] && !usedText[byDrama[i].text] && pred(byDrama[i])) { used[byDrama[i].seq] = 1; usedText[byDrama[i].text] = 1; return byDrama[i]; }
      }
      return null;
    }
    var conflict = take(function (e) { return e.drama >= 4; }) || take(function () { return true; });
    var unresolved = take(function (e) {
      return ['steal-spot', 'ritual-clash', 'refuse', 'misidentify-rub', 'grumpy-complain', 'hiss', 'spot-blocked', 'spotted-sunbathing', 'flee-vacuum', 'grumpy-knock'].indexOf(e.type) >= 0;
    }) || take(function () { return true; });
    var witness = take(function (e) { return e.witnesses.length > 0; }) || take(function () { return true; });
    var cause = take(function (e) { return conflict ? e.tick <= conflict.tick : true; }) || take(function () { return true; });
    var panels = [
      panel('cause', cause, '早上，貓窩很安靜', '🌅'),
      panel('conflict', conflict, '今天沒有吵架', '☀️'),
      panel('witness', witness, '沒有貓看見', '👀'),
      panel('unresolved', unresolved, '明天再說', '🌙'),
    ];
    // 未解結尾附上最緊繃的關係（下一集的鉤子）
    var hottest = null;
    state.agentOrder.forEach(function (id) {
      var a = state.agents[id];
      Object.keys(a.relationships).forEach(function (other) {
        var r = a.relationships[other];
        if (!hottest || r.rivalry > hottest.rivalry) hottest = { from: id, to: other, rivalry: r.rivalry };
      });
    });
    return { day: Math.floor(state.tick / DAY_LENGTH) + 1, tick: state.tick, panels: panels, hottestRivalry: hottest };
  }

  // ---------------------------------------------------------- 入住測試
  function evaluateHome(state) {
    var report = { cats: {}, warnings: [] };
    state.agentOrder.forEach(function (id) {
      var a = state.agents[id];
      if (a.species !== 'cat') return;
      var ranked = rankedObjects(a, state);
      report.cats[id] = {
        name: a.name,
        favorite: ranked[0] ? { instanceId: ranked[0].instanceId, defId: ranked[0].defId, score: ranked[0].score } : null,
        leastFavorite: ranked.length ? { instanceId: ranked[ranked.length - 1].instanceId, defId: ranked[ranked.length - 1].defId, score: ranked[ranked.length - 1].score } : null,
        ranking: ranked,
      };
    });
    var litter = instanceOf(state, 'litter'), bowl = instanceOf(state, 'fish-bowl'), throne = instanceOf(state, 'cardboard-throne');
    if (litter && bowl && dist(litter, bowl) < 2.5) report.warnings.push('貓砂離魚碗太近，貓不想在廁所旁邊吃飯');
    if (throne && !throne.nearWindow) report.warnings.push('紙箱不在窗邊，曬不到太陽');
    var sun = instanceOf(state, 'sun-window');
    if (sun && !sun.nearWindow) report.warnings.push('陽光位不在窗邊，等於沒有陽光');
    return report;
  }

  // ---------------------------------------------------------- 存檔
  function serialize(state) { return JSON.stringify(state); }
  function deserialize(json) {
    try {
      var s = typeof json === 'string' ? JSON.parse(json) : json;
      if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
      if (!s.agents || typeof s.agents !== 'object' || !Array.isArray(s.agentOrder)) return null;
      if (!s.layout || !Array.isArray(s.layout.objects)) return null;
      s.tick = clamp(s.tick, 0, 1e9);
      s.rngState = (Number(s.rngState) || 0) >>> 0;
      s.events = Array.isArray(s.events) ? s.events : [];
      s.occupancy = (s.occupancy && typeof s.occupancy === 'object') ? s.occupancy : {};
      s.layout.objects.forEach(function (o) { if (!Array.isArray(s.occupancy[o.instanceId])) s.occupancy[o.instanceId] = []; });
      s.ritual = s.ritual && typeof s.ritual === 'object' ? s.ritual : { active: false, startedTick: -1 };
      s.vacuum = s.vacuum && typeof s.vacuum === 'object' ? s.vacuum : { active: false, untilTick: -1, operatorId: null };
      s.stats = s.stats && typeof s.stats === 'object' ? s.stats : {};
      s.agentOrder = s.agentOrder.filter(function (id) { return s.agents[id]; });
      s.agentOrder.forEach(function (id) {
        var a = s.agents[id];
        a.needs = a.needs || {}; NEEDS.forEach(function (n) { a.needs[n] = clampNeed(a.needs[n] == null ? 60 : a.needs[n]); });
        a.personality = basePersonality(a.personality);
        a.relationships = a.relationships || {}; a.memory = Array.isArray(a.memory) ? a.memory : [];
        a.queue = (Array.isArray(a.queue) ? a.queue : []).slice(0, QUEUE_MAX);
        a.repeat = a.repeat || {}; a.affinityCooldown = a.affinityCooldown || {};
        a.pos = a.pos && isFinite(a.pos.x) ? a.pos : { x: 5, y: 4 };
        a.desires = a.desires && a.desires.wants ? a.desires : { wants: [], fears: [] };
        if (a.current && !OBJECT_BY_ID[a.current.defId]) a.current = null;
      });
      return s;
    } catch (e) { return null; }
  }

  var api = {
    VERSION: VERSION, NEEDS: NEEDS, QUEUE_MAX: QUEUE_MAX, DAY_LENGTH: DAY_LENGTH,
    FEEDING_TICK: FEEDING_TICK, SMART_OBJECTS: SMART_OBJECTS, DEFAULT_LAYOUT: DEFAULT_LAYOUT,
    createWorld: createWorld, scoreObject: scoreObject, chooseAutonomous: chooseAutonomous,
    queueIntent: queueIntent, cancelIntent: cancelIntent, moveObject: moveObject,
    tick: tick, makeDiary: makeDiary, evaluateHome: evaluateHome,
    serialize: serialize, deserialize: deserialize,
    triggerVacuum: triggerVacuum, rankedObjects: rankedObjects,
  };
  global.DollhouseEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
