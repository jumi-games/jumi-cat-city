// tools/bot_dollhouse.mjs — 貓窩娃娃屋 bot 大軍（QA 睜睜）
//
// 用法：
//   node tools/bot_dollhouse.mjs [--ticks 5000] [--seed 20261214]
//                                [--engine src/dollhouse/engine.js] [--json]
// Exit code：0 = 全部門檻通過；1 = engine 可跑但門檻未過（設計問題）；
//            2 = engine 不存在或 API 不符（不是通過，是沒得測）。
// 禁止假綠：載不到、API 對不上、動作全被拒，一律 exit 2 並說明缺什麼。
//
// Canonical engine API（規格見 docs/DOLLHOUSE-REDO.md §5）：
//   export function createDollhouse({ seed } = {})
//     -> { tick(actions = []), applyAction(action), getState(), drainEvents() }
//   1 tick = 1 遊戲分鐘。getState() 回傳純資料快照：
//     { tick, cats: [{ id, needs: {hunger,...}, action, objectId }],
//       objects: [{ id, type, slots, occupants: [catId] }],
//       relationships: [{ a, b, value }],   // value 正規化 -1..1（或 -100..100）
//       events: [{ tick, type, actors: [id], objectId }] }
//   applyAction(action) 回傳 { ok: boolean } 或 throw 表示拒絕。
// Adapter 另容忍常見別名（createEngine/step/snapshot/dispatch…），
// 但容忍不等於猜測：找不到 step 或讀不到 cats 就直接報 API 不符。

import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_ENGINE_PATH = resolve(ROOT, 'src/dollhouse/engine.js');

// ---------------------------------------------------------------------------
// 門檻（單一真相來源；docs/DOLLHOUSE-REDO.md §6 與此同步，改一邊要改另一邊）
// ---------------------------------------------------------------------------
export const THRESHOLDS = Object.freeze({
  minTicksPerStrategy: 5000,
  minForegroundCats: 4,          // 少於 4 隻有名貓，關係戲無從發生
  maxForegroundCats: 20,         // 超過 = 親密尺度被數量稀釋
  minEventTypesTotal: 12,        // 四策略合計事件種類
  minEventTypesPerStrategy: 8,
  maxTopEventShare: 0.60,        // 單一事件佔比上限（超過 = 假多樣性）
  minEventEntropyBits: 1.8,      // 每策略事件熵下限
  minRelationshipChanges: 40,     // 每 run 關係值變化次數（|Δ|>=0.01 正規化）
  minRelationshipPairsChanged: 6,
  minSignFlipsPerRun: 1,         // 關係由正轉負或反之（記憶真的翻臉/和好）
  minStrongPairsAtEnd: 3,        // 結尾 |value|>=0.2 的關係對（記憶留得下來）
  maxEventGapTicks: 240,         // 全域無事件最長間隔（4 遊戲小時沒事發生）
  maxCatStuckTicks: 480,         // 單貓同狀態/同物件卡住上限（8 遊戲小時）
  caretakerWelfareFloor: 0.35,   // 照顧者結尾平均福利下限
  welfareCollapseFloor: 0.15,    // 任一策略福利崩盤線
  maxStrategyDominance: 0.30,    // 最佳策略福利 - 中位數上限（degenerate）
  maxSingleActionShare: 0.85,    // 單一動作佔比上限（連按一顆鈕最優 = 退化）
  agencyMarginOverIdle: 0.02,    // 照顧者必須贏過什麼都不做的對照組
  mischiefRelationshipCost: 0.05,// 搗蛋必須在關係均值上付出代價
  maxRejectedActionShare: 0.5,   // 動作被拒比例上限（超過視為 API 不符）
});

export const STRATEGIES = Object.freeze(['random', 'greedy', 'mischief', 'caretaker']);

// Canonical 玩家動作詞彙（engine 若在 state.availableActions 宣告自己的，優先用它的）
export const CANONICAL_ACTIONS = Object.freeze([
  'feed', 'giveWater', 'play', 'comfort', 'pet', 'clean', 'call',
  'placeObject', 'moveObject', 'removeObject',
  'startle', 'tease', 'hideFood', 'closeDoor', 'makeNoise',
]);
const CARE_RE = /feed|food|water|comfort|pet|clean|heal|play|call|brush|treat|care/i;
const MISCHIEF_RE = /startle|tease|hide|scare|noise|chase|steal|block|close|remove|move|prank|annoy/i;

// ---------------------------------------------------------------------------
// 小工具（決定性 RNG，bot 自己也要可重現）
// ---------------------------------------------------------------------------
export function createBotRng(seed) {
  let s = 2166136261 >>> 0;
  for (const ch of String(seed)) { s ^= ch.codePointAt(0); s = Math.imul(s, 16777619); }
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const asArray = (v) => (Array.isArray(v) ? v : isObj(v) ? Object.values(v) : []);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ---------------------------------------------------------------------------
// Engine 載入與 adapter
// ---------------------------------------------------------------------------
export async function loadEngineModule(enginePath = DEFAULT_ENGINE_PATH) {
  if (!existsSync(enginePath)) {
    return { ok: false, code: 'ENGINE_MISSING',
      message: `engine 不存在：${enginePath}（平行路尚未交付，這不是通過，是沒得測）` };
  }
  try {
    const mod = await import(pathToFileURL(enginePath).href);
    return { ok: true, module: unwrapModule(mod), path: enginePath };
  } catch (e) {
    return { ok: false, code: 'ENGINE_LOAD_ERROR',
      message: `engine 載入失敗：${enginePath} — ${e?.message ?? e}` };
  }
}

/** classic script / CJS engine 經 ESM import 後 API 在 default 上，攤平它。 */
export function unwrapModule(mod) {
  if (mod && typeof mod === 'object' && mod.default &&
      typeof mod.default === 'object') {
    return { ...mod.default, ...mod, default: mod.default };
  }
  return mod;
}

const FACTORY_NAMES = ['createDollhouse', 'createEngine', 'createWorld',
  'createSimulation', 'createGame', 'Dollhouse', 'Engine', 'default'];
const STEP_NAMES = ['tick', 'step', 'update', 'advance', 'simulate'];
const ACTION_NAMES = ['applyAction', 'dispatch', 'command', 'act', 'playerAction', 'interact', 'doAction'];
const STATE_NAMES = ['getState', 'snapshot', 'serialize', 'getSnapshot', 'state', 'world'];

function pickFn(obj, names) {
  for (const n of names) if (obj && typeof obj[n] === 'function') return { name: n, fn: obj[n] };
  return null;
}

/** 把任意形狀的 state 正規化成 bot 看得懂的快照；讀不到 cats 回 null。
 *  objectDefs：engine 匯出的物件定義表（id -> {capacity}），用來補 slots。 */
export function normalizeState(raw, objectDefs = null) {
  if (!isObj(raw)) return null;
  const agentsRaw = raw.cats ?? raw.agents ?? raw.actors ?? raw.entities ?? raw.characters;
  if (!agentsRaw) return null;
  const agents = asArray(agentsRaw).filter(isObj).map((c, i) => ({
    id: String(c.id ?? c.name ?? `cat-${i}`),
    name: String(c.name ?? c.id ?? ''),
    species: String(c.species ?? 'cat'),
    role: String(c.role ?? ''),
    isPlayerCat: Boolean(c.isPlayerCat ?? c.editable),
    needs: extractNeeds(c),
    action: String(c.action ?? c.current?.defId ?? c.state ?? c.activity ?? c.currentAction ?? ''),
    objectId: c.objectId ?? c.current?.instanceId ?? c.usingObjectId ?? c.occupying ?? null,
    x: num(c.x ?? c.pos?.x ?? c.position?.x), y: num(c.y ?? c.pos?.y ?? c.position?.y ?? c.position?.z),
    raw: c,
  }));
  const cats = agents.filter((a) => a.species === 'cat');
  if (cats.length === 0) return null;

  const layoutObjects = raw.layout?.objects;
  const objectsRaw = raw.objects ?? raw.items ?? raw.smartObjects ?? raw.furniture ?? layoutObjects;
  const occupancy = isObj(raw.occupancy) ? raw.occupancy : {};
  const objects = asArray(objectsRaw).filter(isObj).map((o, i) => {
    const id = String(o.instanceId ?? o.id ?? o.type ?? `obj-${i}`);
    const defId = String(o.defId ?? o.type ?? o.kind ?? '');
    return {
      id, type: defId,
      slots: num(o.slots ?? o.capacity ?? o.slotCount ??
        objectDefs?.[defId]?.capacity ?? objectDefs?.[id]?.capacity),
      occupants: asArray(o.occupants ?? o.occupiedBy ?? o.users ?? o.reservedBy ??
        occupancy[id] ?? [])
        .map((v) => String(isObj(v) ? (v.id ?? v.catId) : v)),
      x: num(o.x), y: num(o.y),
    };
  });

  const relationships = extractRelationships(raw, agents);
  // 只正規化最近 60 筆事件：全量映射在 5000 tick × 4000 事件下是效能陷阱；
  // 每 tick 新增事件遠少於 60，seq cursor 不會漏（漏了事件多樣性會低估，保守方向）。
  const eventsAll = asArray(raw.events ?? raw.log ?? raw.history ?? raw.eventLog);
  const events = eventsAll.slice(-60).filter(isObj).map(normalizeEvent);
  const availableActions = asArray(raw.availableActions ?? raw.actions ?? raw.affordances)
    .map((a) => (typeof a === 'string' ? a : isObj(a) ? String(a.type ?? a.id ?? '') : ''))
    .filter(Boolean);

  return {
    tick: num(raw.tick ?? raw.time ?? raw.stepCount ?? raw.minute),
    cats, agents, objects, relationships, events, availableActions, raw,
  };
}

const NEED_KEYS = ['hunger', 'thirst', 'energy', 'sleep', 'bladder', 'comfort',
  'fun', 'play', 'social', 'hygiene', 'cleanliness', 'safety', 'stress',
  'fear', 'loneliness', 'boredom', 'affection', 'health', 'mood'];
function extractNeeds(cat) {
  const src = isObj(cat.needs) ? cat.needs : cat;
  const needs = {};
  for (const k of NEED_KEYS) if (num(src[k]) !== null) needs[k] = src[k];
  if (isObj(cat.needs)) {
    for (const [k, v] of Object.entries(cat.needs)) if (num(v) !== null) needs[k] = v;
  }
  return needs;
}

// Canonical 需求語意：滿足度（hunger=吃飽程度，energy=精神），高 = 好。
// 只有名字本身是負面狀態的鍵才反轉；engine 若用「飢餓程度」語意，
// 必須在 getState 轉成滿足度再暴露（見 docs/DOLLHOUSE-REDO.md §5）。
const NEGATIVE_NEEDS = new Set(['stress', 'fear']);
export function catWelfare(cat) {
  const entries = Object.entries(cat.needs);
  if (entries.length === 0) return null;
  let sum = 0;
  for (const [k, v] of entries) {
    const scale = Math.abs(v) > 1.5 ? 100 : 1;
    const n = Math.min(1, Math.max(0, v / scale));
    sum += NEGATIVE_NEEDS.has(k) ? 1 - n : n;
  }
  return sum / entries.length;
}

// 關係值正規化：單值直接用；{trust,love,rivalry} 三軸合成
// (trust+love-rivalry)/2，尺度同輸入（-100..100 時後續再除 100）。
function relValue(v) {
  if (!isObj(v)) return v;
  const direct = v.value ?? v.score ?? v.affinity ?? v.bond ?? v.strength;
  if (num(direct) !== null) return direct;
  const parts = [v.trust, v.love].filter((x) => num(x) !== null);
  if (parts.length === 0 && num(v.rivalry) === null) return null;
  const pos = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
  return pos - (num(v.rivalry) !== null ? v.rivalry / 2 : 0);
}

function extractRelationships(raw, cats) {
  const out = [];
  const push = (a, b, v) => {
    if (a == null || b == null || num(v) === null || String(a) === String(b)) return;
    out.push({ a: String(a), b: String(b), value: v });
  };
  const rel = raw.relationships ?? raw.relations ?? raw.bonds ?? raw.edges ?? raw.affinity;
  if (Array.isArray(rel)) {
    for (const e of rel.filter(isObj)) {
      push(e.a ?? e.from ?? e.source ?? e.catA ?? e.actor,
           e.b ?? e.to ?? e.target ?? e.catB ?? e.other, relValue(e));
    }
  } else if (isObj(rel)) {
    for (const [a, inner] of Object.entries(rel)) {
      if (isObj(inner)) for (const [b, v] of Object.entries(inner)) {
        push(a, b, isObj(v) ? relValue(v) : v);
      }
    }
  }
  if (out.length === 0) {
    for (const c of cats) {
      const inner = c.raw.relationships ?? c.raw.relations ?? c.raw.bonds;
      if (isObj(inner)) for (const [b, v] of Object.entries(inner)) {
        push(c.id, b, isObj(v) ? relValue(v) : v);
      } else if (Array.isArray(inner)) {
        for (const e of inner.filter(isObj)) {
          push(c.id, e.b ?? e.to ?? e.target ?? e.other, relValue(e));
        }
      }
    }
  }
  // 正規化尺度：任一 |value|>1.5 視為 -100..100
  const scale = out.some((r) => Math.abs(r.value) > 1.5) ? 100 : 1;
  return out.map((r) => ({ ...r, value: r.value / scale }));
}

function normalizeEvent(e) {
  return {
    seq: num(e.seq),
    tick: num(e.tick ?? e.time ?? e.at),
    type: String(e.type ?? e.kind ?? e.name ?? 'unknown'),
    actors: asArray(e.actors ?? e.actorIds ??
      [e.actor, e.target, e.catId].filter((v) => v != null))
      .map((v) => String(isObj(v) ? v.id : v)),
    objectId: e.objectId ?? e.targetId ?? null,
    raw: e,
  };
}

function deepScanIssues(value, path, issues, depth = 0) {
  if (issues.length >= 20 || depth > 8) return;
  if (typeof value === 'number' && !Number.isFinite(value)) {
    issues.push(`non-finite number at ${path}: ${value}`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => deepScanIssues(v, `${path}[${i}]`, issues, depth + 1));
  } else if (isObj(value)) {
    for (const [k, v] of Object.entries(value)) {
      deepScanIssues(v, `${path}.${k}`, issues, depth + 1);
    }
  }
}

/**
 * 建立可跑的 instance。探測 factory 參數形狀 × step 呼叫方式的全部組合，
 * 以「狀態有限可讀 + 每步 tick 前進約 1 + seed 有反映」評分選最佳；
 * 這避免 tick(state, []) 被 dt 型 engine 當成 dt≈0 而偷偷縮水。
 * 全部組合失敗 = API 不符，附探測紀錄，不假裝通過。
 */
export function createAdapter(mod, seed) {
  mod = unwrapModule(mod);
  const factoryPick = pickFn(mod, FACTORY_NAMES);
  if (!factoryPick) {
    return { ok: false, code: 'API_MISMATCH',
      message: `engine 沒有可辨識的 factory export（找過：${FACTORY_NAMES.join('/')}）。` +
        '請依 docs/DOLLHOUSE-REDO.md §5 匯出 createDollhouse({seed}) 或 createWorld(seed)。' };
  }
  const objectDefs = {};
  for (const d of asArray(mod.SMART_OBJECTS ?? mod.OBJECT_DEFS ?? mod.objects)) {
    if (isObj(d) && d.id) objectDefs[d.id] = d;
  }
  const readStateOf = (raw) => {
    for (const n of STATE_NAMES) {
      try {
        const v = typeof raw[n] === 'function' ? raw[n]() : raw[n];
        const st = normalizeState(v, objectDefs);
        if (st) return st;
      } catch { /* 試下一個 */ }
    }
    return normalizeState(raw, objectDefs);
  };
  const argVariants = [
    ['(seed)', () => factoryPick.fn(seed)],
    ['{seed}', () => factoryPick.fn({ seed })],
    ['()', () => factoryPick.fn()],
    ['new {seed}', () => new factoryPick.fn({ seed })],
    ['new ()', () => new factoryPick.fn()],
  ];
  const stepModes = ['dt=1', 'actions', 'none', 'dt=0.016'];
  const attempts = [];
  let best = null;

  for (const [argName, make] of argVariants) {
    let probeRaw;
    try { probeRaw = make(); } catch (e) { attempts.push(`${argName}: throw ${e?.message}`); continue; }
    if (!isObj(probeRaw)) { attempts.push(`${argName}: 回傳非物件`); continue; }
    if (!readStateOf(probeRaw)) { attempts.push(`${argName}: 讀不到含 cats 的 state`); continue; }
    for (const modeName of stepModes) {
      let raw;
      try { raw = make(); } catch { continue; }
      const stepPick = pickFn(raw, STEP_NAMES) ?? pickFn(mod, STEP_NAMES);
      if (!stepPick) { attempts.push(`${argName}: 找不到 step 方法（${STEP_NAMES.join('/')}）`); break; }
      const onModule = !pickFn(raw, STEP_NAMES);
      const callStep = (target, actions) => {
        const fn = pickFn(target, STEP_NAMES) ?? stepPick;
        const modLevel = !pickFn(target, STEP_NAMES);
        if (modeName === 'actions') return modLevel ? fn.fn(target, actions) : fn.fn.call(target, actions);
        if (modeName === 'none') return modLevel ? fn.fn(target) : fn.fn.call(target);
        const dt = modeName === 'dt=1' ? 1 : 0.016;
        return modLevel ? fn.fn(target, dt) : fn.fn.call(target, dt);
      };
      let score = 0; let okProbe = true;
      try {
        const before = readStateOf(raw);
        for (let i = 0; i < 5; i++) callStep(raw, []);
        const after = readStateOf(raw);
        if (!after) okProbe = false;
        else {
          const issues = []; deepScanIssues(after.cats.map((c) => c.needs), 'needs', issues);
          if (issues.length > 0) okProbe = false;
          const delta = (before?.tick != null && after.tick != null)
            ? (after.tick - before.tick) / 5 : null;
          if (delta !== null) score += Math.max(0, 10 - Math.abs(delta - 1) * 10);
          if (String(raw.seed ?? after.raw?.seed ?? '') === String(seed)) score += 3;
          if (onModule && modeName === 'dt=1') score += 2; // functional tick(state,dt) 慣例
          if (!onModule && modeName === 'actions') score += 2; // canonical tick(actions)
        }
      } catch (e) { okProbe = false; attempts.push(`${argName}+${modeName}: throw ${e?.message}`); }
      if (okProbe && (!best || score > best.score)) {
        best = { score, argName, make, modeName, stepName: stepPick.name, onModule };
      }
    }
  }
  if (!best) {
    return { ok: false, code: 'API_MISMATCH',
      message: `engine API 不符，探測紀錄：\n  - ${[...new Set(attempts)].join('\n  - ')}\n` +
        '請依 docs/DOLLHOUSE-REDO.md §5 提供 createDollhouse({seed}) -> {tick, applyAction, getState} ' +
        '或 createWorld(seed) + tick(state,dt) + queueIntent(state,catId,action)。' };
  }

  const fresh = best.make();
  const modeName = best.modeName;
  const actionPick = pickFn(fresh, ACTION_NAMES);
  const hasQueueIntent = typeof mod.queueIntent === 'function';
  const hasMoveObject = typeof mod.moveObject === 'function';
  const actionName = actionPick?.name ??
    (hasQueueIntent ? 'queueIntent(+moveObject)' :
      modeName === 'actions' ? '(via tick actions)' : null);

  // canonical 動作 -> queueIntent/moveObject 翻譯（functional engine 用）
  const VERB_MAP = {
    feed: 'feed', giveWater: 'feed', play: 'play', comfort: 'hide',
    pet: 'sun', clean: 'litter', call: 'feed',
    startle: 'vacuum', tease: 'vacuum', makeNoise: 'vacuum', closeDoor: 'door',
  };
  const translate = (action) => {
    const state = fresh;
    if (action.type === 'placeObject' || action.type === 'moveObject' ||
        action.type === 'removeObject' || action.type === 'hideFood') {
      if (!hasMoveObject) return { ok: false, error: 'unknown-action' };
      const objs = readStateOf(state)?.objects ?? [];
      const target = action.type === 'hideFood'
        ? objs.find((o) => /fish-bowl|food|bowl/.test(o.type))
        : objs.find((o) => o.id === action.objectId) ??
          objs.find((o) => /cardboard|box|throne/.test(o.type)) ?? objs[0];
      if (!target) return { ok: false, error: 'unknown-object' };
      const w = num(state.layout?.width) ?? 11; const h = num(state.layout?.height) ?? 8;
      const corner = action.type === 'removeObject' || action.type === 'hideFood';
      return mod.moveObject(state, target.id,
        corner ? 0 : Math.min(w, (target.x ?? 5) + 2),
        corner ? 0 : Math.min(h, (target.y ?? 4) + 1),
        action.type === 'placeObject' ? { nearWindow: true } : undefined);
    }
    const verb = VERB_MAP[action.type] ?? action.type;
    // 吸塵器要人類操作才成立：搗蛋玩家是叫嫌吵住戶去開，不是叫貓去開
    const actorId = verb === 'vacuum'
      ? (readStateOf(state)?.agents.find((a) => a.role === 'grumpy')?.id ??
         readStateOf(state)?.agents.find((a) => a.species === 'human')?.id ??
         action.catId)
      : action.catId;
    return mod.queueIntent(state, actorId, verb, { front: true });
  };

  return {
    ok: true,
    factoryName: factoryPick.name, argVariant: best.argName,
    stepName: best.stepName, stepMode: modeName, actionName,
    raw: fresh, module: mod,
    step(actions) {
      const fn = pickFn(fresh, STEP_NAMES) ?? pickFn(mod, STEP_NAMES);
      const modLevel = !pickFn(fresh, STEP_NAMES);
      if (modeName === 'actions') return modLevel ? fn.fn(fresh, actions) : fn.fn.call(fresh, actions);
      if (modeName === 'none') return modLevel ? fn.fn(fresh) : fn.fn.call(fresh);
      const dt = modeName === 'dt=1' ? 1 : 0.016;
      return modLevel ? fn.fn(fresh, dt) : fn.fn.call(fresh, dt);
    },
    applyAction(action) {
      if (actionPick) return actionPick.fn.call(fresh, action);
      if (hasQueueIntent) return translate(action);
      if (modeName === 'actions') return { ok: true, queued: true, viaTick: true };
      return { ok: false, error: 'no-action-entry' };
    },
    queuedActions: modeName === 'actions' && !actionPick && !hasQueueIntent,
    readState: () => readStateOf(fresh),
    drainEvents() {
      const d = pickFn(fresh, ['drainEvents', 'takeEvents', 'pollEvents']);
      if (!d) return [];
      try { return asArray(d.fn.call(fresh)).filter(isObj).map(normalizeEvent); }
      catch { return []; }
    },
  };
}

// ---------------------------------------------------------------------------
// 玩家策略
// ---------------------------------------------------------------------------
function chooseAction(strategy, state, rng, tickIndex) {
  const vocab = state.availableActions.length > 0 ? state.availableActions : CANONICAL_ACTIONS;
  const care = vocab.filter((a) => CARE_RE.test(a));
  const mischief = vocab.filter((a) => MISCHIEF_RE.test(a));
  const cats = state.cats;
  // 照顧/貪婪玩家主要指揮自己捏的貓；沒有標記時退回全體
  const own = cats.filter((c) => c.isPlayerCat);
  const commandable = own.length ? own : cats;
  const welfare = commandable.map((c) => ({ cat: c, w: catWelfare(c) ?? 0.5 }));
  const worst = [...welfare].sort((a, b) => a.w - b.w)[0]?.cat;
  const allWelfare = cats.map((c) => ({ cat: c, w: catWelfare(c) ?? 0.5 }));
  const happiest = [...allWelfare].sort((a, b) => b.w - a.w)[0]?.cat;
  const pick = (arr) => arr[Math.floor(rng() * arr.length)] ?? vocab[0];

  let type; let target = worst;
  if (strategy === 'random') {
    type = pick(vocab); target = pick(cats);
  } else if (strategy === 'caretaker') {
    // 稱職照顧者：開局擺一次物件（建造回饋），之後只在貓真的需要時插隊，
    // 不跟自主行為搶方向盤——一直下令的玩家本來就該比放手更差。
    if (tickIndex === 0 && vocab.includes('placeObject')) type = 'placeObject';
    else if ((catWelfare(worst) ?? 1) >= 0.62) return null;
    else type = pick(care.length ? care : vocab);
  } else if (strategy === 'greedy') {
    // 貪婪：只修最急迫的需求鍵。若需求真的耦合，動作自然分散；
    // 若單一動作永遠最優，singleActionShare 會抓到 degenerate。
    const needToAction = [
      [/hunger|thirst/, 'feed'], [/energy|sleep/, 'comfort'],
      [/fun|play|boredom/, 'play'], [/social|loneliness|affection/, 'pet'],
      [/hygiene|cleanliness|clean/, 'clean'], [/safe|fear|stress/, 'comfort'],
      [/bladder/, 'clean'], [/comfort/, 'pet'],
    ];
    let worstKey = null; let worstScore = -1;
    for (const [k, v] of Object.entries(worst?.needs ?? {})) {
      const scale = Math.abs(v) > 1.5 ? 100 : 1;
      const badness = NEGATIVE_NEEDS.has(k) ? v / scale : 1 - v / scale;
      if (badness > worstScore) { worstScore = badness; worstKey = k; }
    }
    type = needToAction.find(([re, a]) => worstKey && re.test(worstKey) && vocab.includes(a))?.[1]
      ?? pick(care.length ? care : vocab);
  } else if (strategy === 'mischief') {
    type = pick(mischief.length ? mischief : vocab);
    target = happiest; // 專挑過得最好的下手，測後果有沒有回來
    if (type === 'moveObject' || type === 'removeObject') target = worst;
  } else {
    return null; // idle 對照組
  }
  return {
    type, catId: target?.id, targetId: target?.id,
    objectId: state.objects.length ? pick(state.objects).id : undefined,
    objectType: type === 'placeObject' ? pick(['cardboard-box', 'cushion', 'scratcher', 'window-perch']) : undefined,
  };
}

// ---------------------------------------------------------------------------
// 單一策略 run
// ---------------------------------------------------------------------------
export function runStrategy(mod, strategy, { ticks = 5000, seed = 1 } = {}) {
  const adapter = createAdapter(mod, seed);
  if (!adapter.ok) return { strategy, ok: false, code: adapter.code, message: adapter.message };
  const rng = createBotRng(`${seed}:${strategy}`);
  const actionEvery = 10;
  const eventCounts = new Map();
  const actionCounts = new Map();
  let eventsTotal = 0; let lastEventTick = 0; let maxEventGap = 0;
  let actionsIssued = 0; let actionsRejected = 0; let actionsRefused = 0;
  let occupancyViolations = 0; const occupancySamples = [];
  const nanIssues = [];
  let prevRel = new Map(); let relChanges = 0; let signFlips = 0;
  const relPairsChanged = new Set();
  const catSignature = new Map(); const catStuck = new Map(); let maxStuck = 0;
  let welfareSum = 0; let welfareSamples = 0; let finalWelfare = null;
  let finalState = null; let seenEventKeys = new Set(); let lastEventSeq = -1;
  let crash = null;

  const recordEvents = (events, tickIndex) => {
    for (const e of events) {
      const key = `${e.tick ?? tickIndex}|${e.type}|${e.actors.join(',')}|${e.objectId ?? ''}`;
      if (seenEventKeys.has(key)) continue;
      seenEventKeys.add(key);
      eventCounts.set(e.type, (eventCounts.get(e.type) ?? 0) + 1);
      eventsTotal += 1;
      maxEventGap = Math.max(maxEventGap, tickIndex - lastEventTick);
      lastEventTick = tickIndex;
    }
  };

  for (let t = 0; t < ticks; t++) {
    let queued = [];
    if (strategy !== 'idle' && t % actionEvery === 0) {
      const stateBefore = adapter.readState();
      if (stateBefore) {
        const action = chooseAction(strategy, stateBefore, rng, t);
        if (action) {
          actionsIssued += 1;
          actionCounts.set(action.type, (actionCounts.get(action.type) ?? 0) + 1);
          if (adapter.queuedActions) queued = [action];
          else {
            try {
              const r = adapter.applyAction(action);
              // refused = 貓反抗（設計）；unknown-* = API 不符，兩者分開計
              if (isObj(r) && r.ok === false) {
                if (r.refused) actionsRefused += 1; else actionsRejected += 1;
              }
            } catch { actionsRejected += 1; }
          }
        }
      }
    }
    let stepReturn;
    try { stepReturn = adapter.step(queued); }
    catch (e) { crash = `tick ${t} throw: ${e?.message ?? e}`; break; }

    if (Array.isArray(stepReturn)) recordEvents(stepReturn.filter(isObj).map(normalizeEvent), t);
    else if (isObj(stepReturn) && stepReturn !== adapter.raw &&
             Array.isArray(stepReturn.events)) {
      // step 回傳 state 本身時走下方 state.events seq cursor，不重掃全歷史
      recordEvents(stepReturn.events.slice(-60).filter(isObj).map(normalizeEvent), t);
    }
    recordEvents(adapter.drainEvents(), t);

    const state = adapter.readState();
    if (!state) { crash = `tick ${t} 後讀不到 state`; break; }
    finalState = state;
    const freshEvents = state.events.filter((e) =>
      e.seq !== null ? e.seq > lastEventSeq : true);
    if (freshEvents.length) {
      recordEvents(freshEvents, t);
      const seqs = freshEvents.map((e) => e.seq).filter((v) => v !== null);
      if (seqs.length) lastEventSeq = Math.max(lastEventSeq, ...seqs);
    }

    // 關係變化（每 tick 比對；5000 tick × 關係對數，量級可控）
    const curRel = new Map();
    for (const r of state.relationships) {
      const key = `${r.a}|${r.b}`;
      curRel.set(key, r.value);
      const prev = prevRel.get(key);
      if (prev !== undefined && Math.abs(r.value - prev) >= 0.01) {
        relChanges += 1; relPairsChanged.add(key);
        if ((prev > 0.02 && r.value < -0.02) || (prev < -0.02 && r.value > 0.02)) signFlips += 1;
      }
    }
    if (curRel.size > 0) prevRel = curRel;

    // 占用違規：超過 slots、同一貓同時占多個物件、占不存在的貓
    const catIds = new Set((state.agents ?? state.cats).map((c) => c.id));
    const occupying = new Map();
    for (const o of state.objects) {
      if (o.slots !== null && o.occupants.length > o.slots) {
        occupancyViolations += 1;
        if (occupancySamples.length < 5) occupancySamples.push(
          `tick ${t} ${o.id} occupants=${o.occupants.length} > slots=${o.slots}`);
      }
      for (const id of o.occupants) {
        if (!catIds.has(id)) {
          occupancyViolations += 1;
          if (occupancySamples.length < 5) occupancySamples.push(`tick ${t} ${o.id} 占用者 ${id} 不存在`);
        }
        occupying.set(id, (occupying.get(id) ?? 0) + 1);
      }
    }
    for (const [id, n] of occupying) if (n > 1) occupancyViolations += 1;

    // 卡死：同貓簽名（動作+物件+粗位置）不變
    for (const c of state.cats) {
      const sig = `${c.action}|${c.objectId ?? ''}|${c.x === null ? '' : Math.round(c.x)}|${c.y === null ? '' : Math.round(c.y)}`;
      if (catSignature.get(c.id) === sig && sig !== '||') {
        const n = (catStuck.get(c.id) ?? 0) + 1;
        catStuck.set(c.id, n); maxStuck = Math.max(maxStuck, n);
      } else { catSignature.set(c.id, sig); catStuck.set(c.id, 0); }
    }

    if (t % 50 === 0 || t === ticks - 1) {
      // 只掃模擬數值本體，不掃事件/記憶歷史（那是 log，不是狀態）
      deepScanIssues({ cats: state.cats.map((c) => c.needs),
        relationships: state.relationships, tick: state.tick }, 'state', nanIssues);
      const ws = state.cats.map(catWelfare).filter((w) => w !== null);
      if (ws.length) {
        const mean = ws.reduce((a, b) => a + b, 0) / ws.length;
        welfareSum += mean; welfareSamples += 1; finalWelfare = mean;
      }
    }
  }
  maxEventGap = Math.max(maxEventGap, ticks - lastEventTick);

  const distinctTypes = eventCounts.size;
  const topEvent = [...eventCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const entropy = eventsTotal === 0 ? 0
    : [...eventCounts.values()].reduce((acc, n) => {
        const p = n / eventsTotal; return acc - p * Math.log2(p);
      }, 0);
  const topAction = [...actionCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const finalRel = finalState?.relationships ?? [];
  return {
    strategy, ok: !crash, crash,
    adapter: { factory: adapter.factoryName, step: adapter.stepName,
      stepMode: adapter.stepMode, action: adapter.actionName },
    ticks, cats: finalState?.cats.length ?? 0,
    eventsTotal, distinctEventTypes: distinctTypes,
    eventTypes: Object.fromEntries([...eventCounts.entries()].sort((a, b) => b[1] - a[1])),
    topEventShare: eventsTotal ? topEvent[1] / eventsTotal : 1,
    topEventType: topEvent[0], eventEntropyBits: Number(entropy.toFixed(3)),
    maxEventGapTicks: maxEventGap,
    relationshipChanges: relChanges,
    relationshipPairsChanged: relPairsChanged.size,
    signFlips,
    strongPairsAtEnd: finalRel.filter((r) => Math.abs(r.value) >= 0.2).length,
    relationshipMean: finalRel.length
      ? Number((finalRel.reduce((a, r) => a + r.value, 0) / finalRel.length).toFixed(4)) : null,
    actionsIssued, actionsRejected, actionsRefused,
    rejectedShare: actionsIssued ? actionsRejected / actionsIssued : 0,
    topActionType: topAction[0],
    singleActionShare: actionsIssued ? topAction[1] / actionsIssued : 0,
    occupancyViolations, occupancySamples,
    nanIssues: nanIssues.slice(0, 10),
    maxCatStuckTicks: maxStuck,
    meanWelfare: welfareSamples ? Number((welfareSum / welfareSamples).toFixed(4)) : null,
    finalWelfare: finalWelfare === null ? null : Number(finalWelfare.toFixed(4)),
  };
}

// ---------------------------------------------------------------------------
// 全策略 + 門檻判定
// ---------------------------------------------------------------------------
export function judgeRuns(runs, idle) {
  const T = THRESHOLDS;
  const gates = [];
  const gate = (name, pass, detail) => gates.push({ name, pass: Boolean(pass), detail });
  const allTypes = new Set(runs.flatMap((r) => Object.keys(r.eventTypes ?? {})));

  for (const r of runs) {
    gate(`${r.strategy}: 不崩潰`, r.ok && !r.crash, r.crash ?? 'ok');
    gate(`${r.strategy}: 前景貓數 ${T.minForegroundCats}–${T.maxForegroundCats}`,
      r.cats >= T.minForegroundCats && r.cats <= T.maxForegroundCats, `cats=${r.cats}`);
    gate(`${r.strategy}: 事件種類 >= ${T.minEventTypesPerStrategy}`,
      r.distinctEventTypes >= T.minEventTypesPerStrategy, `types=${r.distinctEventTypes}`);
    gate(`${r.strategy}: 單一事件佔比 <= ${T.maxTopEventShare}`,
      r.topEventShare <= T.maxTopEventShare,
      `${r.topEventType}=${r.topEventShare.toFixed(2)}`);
    gate(`${r.strategy}: 事件熵 >= ${T.minEventEntropyBits} bits`,
      r.eventEntropyBits >= T.minEventEntropyBits, `entropy=${r.eventEntropyBits}`);
    gate(`${r.strategy}: 關係變化 >= ${T.minRelationshipChanges}`,
      r.relationshipChanges >= T.minRelationshipChanges, `changes=${r.relationshipChanges}`);
    gate(`${r.strategy}: 關係變化對數 >= ${T.minRelationshipPairsChanged}`,
      r.relationshipPairsChanged >= T.minRelationshipPairsChanged, `pairs=${r.relationshipPairsChanged}`);
    gate(`${r.strategy}: 關係翻轉 >= ${T.minSignFlipsPerRun}`,
      r.signFlips >= T.minSignFlipsPerRun, `flips=${r.signFlips}`);
    gate(`${r.strategy}: 結尾強關係對 >= ${T.minStrongPairsAtEnd}`,
      r.strongPairsAtEnd >= T.minStrongPairsAtEnd, `strong=${r.strongPairsAtEnd}`);
    gate(`${r.strategy}: 無事件間隔 <= ${T.maxEventGapTicks} tick`,
      r.maxEventGapTicks <= T.maxEventGapTicks, `gap=${r.maxEventGapTicks}`);
    gate(`${r.strategy}: 單貓卡住 <= ${T.maxCatStuckTicks} tick`,
      r.maxCatStuckTicks <= T.maxCatStuckTicks, `stuck=${r.maxCatStuckTicks}`);
    gate(`${r.strategy}: 占用違規 = 0`, r.occupancyViolations === 0,
      `violations=${r.occupancyViolations} ${r.occupancySamples.join('; ')}`);
    gate(`${r.strategy}: 無 NaN/Infinity`, r.nanIssues.length === 0, r.nanIssues.join('; ') || 'clean');
    gate(`${r.strategy}: 福利不崩盤 >= ${T.welfareCollapseFloor}`,
      r.finalWelfare !== null && r.finalWelfare >= T.welfareCollapseFloor,
      `finalWelfare=${r.finalWelfare}`);
    gate(`${r.strategy}: 動作被拒比例 <= ${T.maxRejectedActionShare}`,
      r.rejectedShare <= T.maxRejectedActionShare,
      `rejected=${r.actionsRejected}/${r.actionsIssued}`);
  }

  gate(`合計事件種類 >= ${T.minEventTypesTotal}`, allTypes.size >= T.minEventTypesTotal,
    `types=${allTypes.size} [${[...allTypes].sort().join(', ')}]`);

  const welfares = runs.map((r) => r.finalWelfare ?? 0).sort((a, b) => a - b);
  const median = welfares.length ? welfares[Math.floor(welfares.length / 2)] : 0;
  const best = runs.reduce((a, b) => ((b.finalWelfare ?? 0) > (a.finalWelfare ?? 0) ? b : a), runs[0]);
  gate(`degenerate: 最佳策略不碾壓（優勢 <= ${T.maxStrategyDominance}）`,
    best && (best.finalWelfare ?? 0) - median <= T.maxStrategyDominance,
    `best=${best?.strategy}:${best?.finalWelfare} median=${median.toFixed(3)}`);

  for (const r of runs) {
    const spamWins = r.singleActionShare > T.maxSingleActionShare &&
      (r.finalWelfare ?? 0) >= (best?.finalWelfare ?? 0) - 0.05;
    gate(`degenerate: ${r.strategy} 不是連按一顆鈕最優`, !spamWins,
      `topAction=${r.topActionType} share=${r.singleActionShare.toFixed(2)} welfare=${r.finalWelfare}`);
  }

  const caretaker = runs.find((r) => r.strategy === 'caretaker');
  const mischief = runs.find((r) => r.strategy === 'mischief');
  gate(`照顧者福利 >= ${T.caretakerWelfareFloor}`,
    caretaker && caretaker.finalWelfare >= T.caretakerWelfareFloor,
    `caretaker=${caretaker?.finalWelfare}`);
  if (idle?.ok) {
    gate(`玩家介入有意義（照顧者贏 idle >= ${T.agencyMarginOverIdle}）`,
      caretaker && caretaker.finalWelfare >= (idle.finalWelfare ?? 0) + T.agencyMarginOverIdle,
      `caretaker=${caretaker?.finalWelfare} idle=${idle.finalWelfare}`);
  }
  gate(`搗蛋有關係代價（關係均值低於照顧者 >= ${T.mischiefRelationshipCost}）`,
    mischief && caretaker && mischief.relationshipMean !== null &&
      caretaker.relationshipMean !== null &&
      mischief.relationshipMean <= caretaker.relationshipMean - T.mischiefRelationshipCost,
    `mischiefRel=${mischief?.relationshipMean} caretakerRel=${caretaker?.relationshipMean}`);

  return { gates, passed: gates.filter((g) => g.pass).length,
    failed: gates.filter((g) => !g.pass), allPass: gates.every((g) => g.pass) };
}

export async function runAll({ enginePath = DEFAULT_ENGINE_PATH, ticks = 5000, seed = 20261214 } = {}) {
  if (ticks < THRESHOLDS.minTicksPerStrategy) {
    return { ok: false, code: 'TICKS_TOO_FEW',
      message: `--ticks ${ticks} 低於門檻 ${THRESHOLDS.minTicksPerStrategy}，不准縮水測完宣稱通過` };
  }
  const loaded = await loadEngineModule(enginePath);
  if (!loaded.ok) return { ok: false, code: loaded.code, message: loaded.message };
  const probe = createAdapter(loaded.module, seed);
  if (!probe.ok) return { ok: false, code: probe.code, message: probe.message };
  if (!probe.actionName) {
    return { ok: false, code: 'API_MISMATCH',
      message: 'engine 沒有玩家動作入口（applyAction 或 tick(actions)），' +
        '四種玩家策略無從介入，無法驗證 degenerate。請依 docs/DOLLHOUSE-REDO.md §5 補上。' };
  }
  const runs = STRATEGIES.map((s) => runStrategy(loaded.module, s, { ticks, seed }));
  const idle = runStrategy(loaded.module, 'idle', { ticks, seed });
  const verdict = judgeRuns(runs, idle);
  return { ok: verdict.allPass, code: verdict.allPass ? 'PASS' : 'GATES_FAILED',
    enginePath, ticks, seed, adapter: runs[0]?.adapter, runs, idle, verdict };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const args = { ticks: 5000, seed: 20261214, enginePath: DEFAULT_ENGINE_PATH, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ticks') args.ticks = Number(argv[++i]);
    else if (argv[i] === '--seed') args.seed = Number(argv[++i]);
    else if (argv[i] === '--engine') args.enginePath = resolve(argv[++i]);
    else if (argv[i] === '--json') args.json = true;
  }
  return args;
}

const isMain = process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const result = await runAll(args);
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.runs) {
    console.error(`BOT 無法執行 [${result.code}] ${result.message}`);
  } else {
    console.log(`engine=${result.enginePath} ticks/strategy=${result.ticks} seed=${result.seed}`);
    console.log(`adapter=${JSON.stringify(result.adapter)}`);
    for (const r of [...result.runs, result.idle]) {
      console.log(
        `${r.strategy.padEnd(10)} cats=${r.cats} events=${r.eventsTotal} types=${r.distinctEventTypes} ` +
        `entropy=${r.eventEntropyBits} relChanges=${r.relationshipChanges} flips=${r.signFlips} ` +
        `welfare=${r.finalWelfare} relMean=${r.relationshipMean} gap=${r.maxEventGapTicks} ` +
        `stuck=${r.maxCatStuckTicks} occViol=${r.occupancyViolations} nan=${r.nanIssues.length} ` +
        `rejected=${r.actionsRejected} refused=${r.actionsRefused}/${r.actionsIssued} topAction=${r.topActionType}(${r.singleActionShare.toFixed(2)})`);
    }
    console.log(`\n門檻 ${result.verdict.passed}/${result.verdict.gates.length} 通過`);
    for (const g of result.verdict.failed) console.log(`FAIL  ${g.name} — ${g.detail}`);
    console.log(result.verdict.allPass ? 'BOT VERDICT: PASS' : 'BOT VERDICT: FAIL（設計門檻未過，回去修關係與物件，不加地圖掩蓋）');
  }
  process.exit(result.code === 'PASS' ? 0 : result.runs ? 1 : 2);
}
