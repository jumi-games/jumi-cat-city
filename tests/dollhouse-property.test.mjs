// tests/dollhouse-property.test.mjs — 貓窩娃娃屋 property tests（QA 睜睜）
// 跑法：node --test tests/dollhouse-property.test.mjs
//
// 誠實規則：engine 不存在或 API 不符時全部 test.skip 並註明原因，
// 禁止假綠（skip 會在 TAP 輸出裡明講，不算通過）。
// engine 存在時真跑：決定性、有限性、占用、關係有界、事件多樣性、
// 記憶變化、玩家介入、存檔往返（有 serialize 才測，沒有就單項 skip）。
// API 規格見 docs/DOLLHOUSE-REDO.md §5；adapter 與門檻共用 tools/bot_dollhouse.mjs。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  THRESHOLDS, loadEngineModule, createAdapter, runStrategy, catWelfare,
  normalizeState, unwrapModule,
} from '../tools/bot_dollhouse.mjs';

const loaded = await loadEngineModule();
let skipReason = null;
if (!loaded.ok) {
  skipReason = `engine 未交付或載入失敗 [${loaded.code}] ${loaded.message}`;
} else {
  const probe = createAdapter(loaded.module, 20261214);
  if (!probe.ok) skipReason = `engine API 不符 [${probe.code}] ${probe.message}`;
  else if (!probe.actionName) {
    skipReason = 'engine 沒有玩家動作入口（applyAction 或 tick(actions)），見 docs/DOLLHOUSE-REDO.md §5';
  }
}
const opts = skipReason ? { skip: skipReason } : {};

// 用 adapter 跑 n tick，回傳 {adapter, state, eventTypes:Set}
function runTicks(seed, ticks, actionsAt = null) {
  const adapter = createAdapter(loaded.module, seed);
  assert.equal(adapter.ok, true, adapter.message);
  const eventTypes = new Set();
  let state = null;
  let cursor = 0;
  for (let t = 0; t < ticks; t++) {
    const actions = actionsAt ? actionsAt(t, state) ?? [] : [];
    let queued = [];
    for (const a of actions) {
      if (adapter.queuedActions) queued.push(a);
      else adapter.applyAction(a);
    }
    const ret = adapter.step(queued);
    if (Array.isArray(ret)) for (const e of ret) if (e?.type) eventTypes.add(String(e.type));
    for (const e of adapter.drainEvents()) eventTypes.add(e.type);
    state = adapter.readState();
    assert.ok(state, `tick ${t} 後讀不到含 cats 的 state`);
    if (state.events.length > cursor) {
      for (const e of state.events.slice(cursor)) eventTypes.add(e.type);
      cursor = state.events.length;
    }
  }
  return { adapter, state, eventTypes };
}

function deepFinite(value, path = 'state', depth = 0) {
  if (depth > 8) return;
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${path} 非有限數字：${value}`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => deepFinite(v, `${path}[${i}]`, depth + 1));
  } else if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) deepFinite(v, `${path}.${k}`, depth + 1);
  }
}

test('決定性：同 seed 兩次跑 1000 tick，事件種類與貓狀態一致', opts, () => {
  const a = runTicks(42, 1000);
  const b = runTicks(42, 1000);
  assert.deepEqual([...a.eventTypes].sort(), [...b.eventTypes].sort());
  const sig = (s) => s.cats.map((c) => [c.id, c.action,
    Object.values(c.needs).map((v) => Math.round(v * 1000))]);
  assert.deepEqual(sig(a.state), sig(b.state),
    '同 seed 必須同世界（世界生成禁止 Math.random，見 ARCHITECTURE §3.2）');
});

test('不同 seed 產生不同世界（seed 真的有作用）', opts, () => {
  const a = runTicks(1, 500);
  const b = runTicks(2, 500);
  const sig = (s) => JSON.stringify(s.cats.map((c) => [c.id, c.action,
    Object.values(c.needs).map((v) => Math.round(v * 100))]));
  assert.notEqual(sig(a.state), sig(b.state));
});

test('有限性：2000 tick 內 state 無 NaN/Infinity，需求有界', opts, () => {
  const adapter = createAdapter(loaded.module, 7);
  for (let t = 0; t < 2000; t++) {
    adapter.step([]);
    if (t % 100 === 0) {
      const state = adapter.readState();
      deepFinite(state.raw);
      for (const cat of state.cats) {
        for (const [k, v] of Object.entries(cat.needs)) {
          assert.ok(v >= -0.001 && v <= 100.001,
            `${cat.id} 需求 ${k}=${v} 超出 0–1 / 0–100 範圍`);
        }
        const w = catWelfare(cat);
        if (w !== null) assert.ok(w >= 0 && w <= 1, `${cat.id} 福利 ${w} 超界`);
      }
    }
  }
});

test('占用不變式：物件占用者不超過 slots、貓不分身、占用者存在', opts, () => {
  const adapter = createAdapter(loaded.module, 11);
  for (let t = 0; t < 2000; t++) {
    adapter.step([]);
    const state = adapter.readState();
    const catIds = new Set((state.agents ?? state.cats).map((c) => c.id)); // 人類也能占用物件
    const occupying = new Map();
    for (const o of state.objects) {
      if (o.slots !== null) {
        assert.ok(o.occupants.length <= o.slots,
          `tick ${t} ${o.id} occupants=${o.occupants.length} > slots=${o.slots}（紙箱只能塞一隻）`);
      }
      for (const id of o.occupants) {
        assert.ok(catIds.has(id), `tick ${t} ${o.id} 占用者 ${id} 不是存在的角色`);
        occupying.set(id, (occupying.get(id) ?? 0) + 1);
      }
    }
    for (const [id, n] of occupying) {
      assert.equal(n, 1, `tick ${t} ${id} 同時占用 ${n} 個物件（分身）`);
    }
  }
});

test('關係有界且會變：2000 tick 內有變化、值在 -1..1（正規化後）', opts, () => {
  const adapter = createAdapter(loaded.module, 13);
  let prev = new Map(); let changes = 0;
  for (let t = 0; t < 2000; t++) {
    adapter.step([]);
    const state = adapter.readState();
    assert.ok(state.relationships.length > 0,
      'state 必須暴露 relationships（關係記憶是核心，不准藏在內部）');
    for (const r of state.relationships) {
      assert.ok(r.value >= -1.001 && r.value <= 1.001,
        `關係 ${r.a}|${r.b}=${r.value} 超界`);
      const key = `${r.a}|${r.b}`;
      if (prev.has(key) && Math.abs(r.value - prev.get(key)) >= 0.01) changes += 1;
      prev.set(key, r.value);
    }
  }
  assert.ok(changes >= 10, `2000 tick 關係只變了 ${changes} 次，記憶是死的`);
});

test('事件多樣性：2000 tick 自主運轉至少 6 種事件（完整門檻見 bot）', opts, () => {
  const { eventTypes } = runTicks(17, 2000);
  assert.ok(eventTypes.size >= 6,
    `只有 ${eventTypes.size} 種事件：${[...eventTypes].join(', ')}`);
});

test('前景貓數在親密尺度內（有名有姓，不是背景數量）', opts, () => {
  const { state } = runTicks(19, 10);
  assert.ok(state.cats.length >= THRESHOLDS.minForegroundCats &&
    state.cats.length <= THRESHOLDS.maxForegroundCats,
    `前景貓 ${state.cats.length} 隻，門檻 ${THRESHOLDS.minForegroundCats}–${THRESHOLDS.maxForegroundCats}`);
  const ids = state.cats.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, '貓 id 重複');
});

test('玩家介入有入口且不全被拒（照顧動作至少部分生效）', opts, () => {
  const run = runStrategy(loaded.module, 'caretaker', { ticks: 1000, seed: 23 });
  assert.equal(run.ok, true, run.crash ?? '');
  assert.ok(run.actionsIssued > 0, 'bot 沒有發出任何動作');
  assert.ok(run.rejectedShare <= THRESHOLDS.maxRejectedActionShare,
    `照顧動作被拒 ${run.actionsRejected}/${run.actionsIssued}`);
});

test('搗蛋策略跑得完且不崩（後果判定在 bot 門檻，這裡只測不崩）', opts, () => {
  const run = runStrategy(loaded.module, 'mischief', { ticks: 1000, seed: 29 });
  assert.equal(run.ok, true, run.crash ?? '');
  assert.equal(run.occupancyViolations, 0, run.occupancySamples.join('; '));
  assert.equal(run.nanIssues.length, 0, run.nanIssues.join('; '));
});

test('存檔往返：serialize/deserialize 存在時必須還原關係與貓', opts, (t) => {
  const adapter = createAdapter(loaded.module, 31);
  const mod = unwrapModule(loaded.module);
  // 兩種形狀都接受：functional serialize(state)/deserialize(json)，
  // 或 instance.serialize()/module.deserialize(json)
  const save = typeof mod.serialize === 'function'
    ? () => mod.serialize(adapter.raw)
    : typeof adapter.raw.serialize === 'function'
      ? () => adapter.raw.serialize() : null;
  const load = mod.deserialize ?? mod.load ?? mod.fromSave;
  if (!save || typeof load !== 'function') {
    t.skip('engine 未提供 serialize/deserialize（存檔是情感資產，' +
      '見 docs/DOLLHOUSE-REDO.md 盲點 B6，上線前必須補）');
    return;
  }
  for (let i = 0; i < 500; i++) adapter.step([]);
  const before = adapter.readState();
  const data = save();
  const restoredRaw = load(typeof data === 'string' ? data
    : JSON.parse(JSON.stringify(data)));
  assert.ok(restoredRaw, 'deserialize 回傳空（存檔損壞不准默默吞掉）');
  const restored = normalizeState(
    typeof restoredRaw.getState === 'function' ? restoredRaw.getState() : restoredRaw);
  assert.ok(restored, '還原後讀不到含 cats 的 state');
  assert.equal(restored.cats.length, before.cats.length, '還原後貓數不同');
  const relBefore = new Map(before.relationships.map((r) => [`${r.a}|${r.b}`, r.value]));
  let compared = 0;
  for (const r of restored.relationships) {
    const v = relBefore.get(`${r.a}|${r.b}`);
    if (v !== undefined) {
      compared += 1;
      assert.ok(Math.abs(r.value - v) < 0.05,
        `關係 ${r.a}|${r.b} 存檔往返後 ${v} -> ${r.value}（情感資產遺失）`);
    }
  }
  assert.ok(compared >= 5, `只比對到 ${compared} 條關係，存檔可能掉了關係圖`);
  // 損壞存檔必須被拒絕或安全降級，不准 throw 炸掉遊戲
  for (const bad of ['{壞掉', '{"agents":42}', 'null', '']) {
    let out; let threw = false;
    try { out = load(bad); } catch { threw = true; }
    assert.ok(!threw, `deserialize(${JSON.stringify(bad)}) throw 了`);
    assert.ok(out === null || out === undefined || normalizeState(out),
      `deserialize(${JSON.stringify(bad)}) 回傳了半壞的 state`);
  }
});
