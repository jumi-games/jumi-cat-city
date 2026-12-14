// 《焗米：今晚誰餵我？》測試 — node --test tests/who-feeds.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createState, step, restart, WINDOW_DEFS, PLATFORMS, VERBS, bestVerb,
  COYOTE, BUFFER,
} from '../src/who-feeds/engine.js';
import { runRoute } from '../tools/bot_who_feeds.mjs';

const run = (s, input, seconds, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) step(s, input, dt);
  return s;
};
// 把貓放到窗下（單元測試招式邏輯；移動通關由 bot 路線證明）
const atWindow = (s, id) => {
  const w = s.windows.find((x) => x.id === id);
  s.cat.x = w.x; s.cat.y = w.y - 1.6; s.cat.vy = 0; s.cat.grounded = true;
  return w;
};
const press = (s, verb) => step(s, { [`${verb}Pressed`]: true }, 1 / 60);
const TABLE = { // 設計表 verb_score，照抄不另發明
  1: { meow: 1, rub: 1, belly: 2 }, 2: { meow: 0, rub: 2, belly: 1 },
  3: { meow: 0, rub: 1, belly: 2 }, 4: { meow: 2, rub: 0, belly: 1 },
  5: { meow: 1, rub: 0, belly: 2 }, 6: { meow: 2, rub: 1, belly: 0 },
  7: { meow: 0, rub: 2, belly: 1 },
};

test('verb_score 照設計表（7窗×3招）', () => {
  for (const d of WINDOW_DEFS) assert.deepEqual(d.score, TABLE[d.id], `W${d.id}`);
});

test('每窗每招結果：2 直接給飯 / 1 進展一半 / 0 笑點+提示', () => {
  for (const id of [1, 2, 3, 4, 5, 6, 7]) for (const verb of VERBS) {
    const s = createState(); const w = atWindow(s, id);
    press(s, verb);
    const ev = s.events.find((e) => e.type === 'verb');
    assert.equal(ev.score, TABLE[id][verb], `W${id} ${verb}`);
    if (TABLE[id][verb] === 2) { assert.equal(w.state, 'fed'); assert.equal(ev.result, 'fed'); }
    if (TABLE[id][verb] === 1) { assert.equal(w.state, 'half'); assert.equal(ev.result, 'half'); }
    if (TABLE[id][verb] === 0) {
      assert.equal(w.state, 'unfed'); assert.equal(ev.result, 'laugh');
      assert.equal(ev.hint, bestVerb(w), '笑點要冒正確招圖示');
    }
  }
});

test('half 後補任一招收尾（含 0 分招）', () => {
  for (const id of [1, 2, 3, 4, 5, 6, 7]) {
    const halfVerb = VERBS.find((v) => TABLE[id][v] === 1);
    for (const verb of VERBS) {
      const s = createState(); const w = atWindow(s, id);
      press(s, halfVerb); press(s, verb);
      assert.equal(w.state, 'fed', `W${id} ${halfVerb}->${verb}`);
    }
  }
});

test('錯招不鎖窗不懲罰：連錯 5 次提示放大，之後正確招照樣給飯', () => {
  for (const id of [2, 3, 4, 5, 6, 7]) {
    const wrong = VERBS.find((v) => TABLE[id][v] === 0);
    const s = createState(); const w = atWindow(s, id);
    for (let i = 0; i < 5; i++) press(s, wrong);
    assert.equal(w.state, 'unfed'); assert.equal(w.wrongs, 5);
    assert.equal(s.events.filter((e) => e.result === 'laugh').at(-1).big, true);
    press(s, bestVerb(w));
    assert.equal(w.state, 'fed', `W${id} 錯招後仍可餵`);
    assert.equal(s.status, 'playing');
  }
});

test('W1 亂按保證首勝：窮舉所有 ≤2 招組合', () => {
  for (const a of VERBS) for (const b of VERBS) {
    const s = createState(); const w = atWindow(s, 1);
    press(s, a);
    if (w.state !== 'fed') press(s, b);
    assert.equal(w.state, 'fed', `W1 ${a}->${b}`);
    assert.ok(s.t < 1, `首勝步數時間 ${s.t}`);
  }
});

test('property：W1 隨機種子 500 局亂按，≤2 招必首勝', () => {
  let seed = 20261214;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  let maxPresses = 0;
  for (let game = 0; game < 500; game++) {
    const s = createState(); const w = atWindow(s, 1);
    let presses = 0;
    while (w.state !== 'fed' && presses < 10) { press(s, VERBS[Math.floor(rnd() * 3)]); presses++; }
    assert.equal(w.state, 'fed', `game ${game}`);
    maxPresses = Math.max(maxPresses, presses);
  }
  assert.ok(maxPresses <= 2, `maxPresses=${maxPresses}`);
});

test('property：任一窗隨機招序列，出現 ≥1 分招後下一招必給飯', () => {
  let seed = 987654321;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let game = 0; game < 300; game++) {
    const id = 1 + Math.floor(rnd() * 7);
    const s = createState(); const w = atWindow(s, id);
    let sawProgress = false, guard = 0;
    while (w.state !== 'fed' && guard++ < 50) {
      const verb = VERBS[Math.floor(rnd() * 3)];
      const wasHalf = w.state === 'half';
      press(s, verb);
      if (wasHalf) assert.equal(w.state, 'fed', 'half 後任一招必收尾');
      if (TABLE[id][verb] >= 1) sawProgress = true;
    }
    assert.ok(sawProgress || w.state === 'fed');
  }
});

test('bot 路線A 1>2>3>4>5>6>7 通關', () => {
  const r = runRoute([1, 2, 3, 4, 5, 6, 7]);
  assert.equal(r.status, 'won'); assert.equal(r.fed, 7);
  assert.deepEqual(r.fedOrder, [1, 2, 3, 4, 5, 6, 7]);
  console.log(`routeA ${r.seconds}s frames=${r.frames}`);
});

test('bot 路線B 7>6>5>4>3>2>1 通關（任意順序）', () => {
  const r = runRoute([7, 6, 5, 4, 3, 2, 1]);
  assert.equal(r.status, 'won'); assert.equal(r.fed, 7);
  assert.deepEqual(r.fedOrder, [7, 6, 5, 4, 3, 2, 1]);
  console.log(`routeB ${r.seconds}s frames=${r.frames}`);
});

test('連動 W1→W7 魚香：先餵 W1，W7 給飯有 link 演出；先去 W7 照樣通', () => {
  const s = createState();
  atWindow(s, 1); press(s, 'belly');
  assert.equal(s.flags.W1_fish_smell, true);
  atWindow(s, 7); press(s, 'rub');
  assert.ok(s.events.some((e) => e.type === 'link' && e.link === 'W1-W7'));
  const s2 = createState(); const w7 = atWindow(s2, 7);
  press(s2, 'rub');
  assert.equal(w7.state, 'fed', '沒魚香不擋通關');
  assert.ok(!s2.events.some((e) => e.link === 'W1-W7'));
});

test('連動 W4→W2 吼醒：W2 未餵時吼完 W4 寫 flag；W2 先餵則無', () => {
  const s = createState();
  atWindow(s, 4); press(s, 'meow');
  assert.equal(s.flags.W2_woken_by_W4, true);
  assert.ok(s.events.some((e) => e.type === 'link' && e.link === 'W4-W2'));
  const w2 = atWindow(s, 2); press(s, 'rub');
  assert.equal(w2.state, 'fed', '被吼醒後蹭照樣給飯');
  const s2 = createState();
  atWindow(s2, 2); press(s2, 'rub');
  atWindow(s2, 4); press(s2, 'meow');
  assert.ok(!s2.flags.W2_woken_by_W4);
});

test('連動 W5↔W3 鐵粉：兩種先後都有 link 彩蛋', () => {
  const s = createState();
  atWindow(s, 3); press(s, 'belly');
  atWindow(s, 5); press(s, 'belly');
  assert.ok(s.events.some((e) => e.link === 'W3-W5' && e.extra === 'fish'));
  const s2 = createState();
  atWindow(s2, 5); press(s2, 'belly');
  atWindow(s2, 3); press(s2, 'belly');
  assert.ok(s2.events.some((e) => e.link === 'W5-W3' && e.extra === 'phone'));
});

test('關係記憶 flags 全套 + 路過 passby 小動作', () => {
  const r = runRoute([1, 2, 3, 4, 5, 6, 7]);
  for (const f of ['W1_fed', 'W2_fed_quiet', 'W3_secret', 'W4_rival_shout', 'W5_viral', 'W6_tribute', 'W7_accepted'])
    assert.equal(r.flags[f], true, f);
  const s = createState();
  atWindow(s, 1); press(s, 'belly');
  s.cat.x = 60; run(s, {}, 0.2); // 離開
  atWindow(s, 1); run(s, {}, 0.2); // 路過回來
  assert.ok(s.events.some((e) => e.type === 'passby' && e.windowId === 1));
});

test('W2 被大喵吵醒寫 W2_woken（關係後果，不懲罰）', () => {
  const s = createState(); atWindow(s, 2);
  press(s, 'meow');
  assert.equal(s.flags.W2_woken, true);
  press(s, 'rub');
  assert.equal(s.windows[1].state, 'fed');
});

test('歪頭資訊動作：窗下停留 2.5s 焗米自己歪頭冒線索（每窗一次）', () => {
  const s = createState(); atWindow(s, 2);
  run(s, {}, 2.4);
  assert.ok(!s.events.some((e) => e.type === 'tilt-hint'), '付時間才換線索');
  run(s, {}, 0.5);
  const ev = s.events.find((e) => e.type === 'tilt-hint');
  assert.ok(ev && ev.hint === 'rub', JSON.stringify(ev));
  run(s, {}, 3);
  assert.equal(s.events.filter((e) => e.type === 'tilt-hint').length, 1);
});

test('自主時刻：第一扇餵完焗米自己插隊大喵（不計分）', () => {
  const s = createState(); atWindow(s, 1);
  press(s, 'belly');
  const meowsBefore = s.counts.meow;
  run(s, {}, 2);
  assert.ok(s.events.some((e) => e.type === 'jumi-auto-meow'));
  assert.equal(s.counts.meow, meowsBefore, '自主喵不算玩家招');
  assert.equal(s.fedCount, 1);
});

test('degenerate：站著不動 10 分鐘不判負（天不全黑）', () => {
  const s = createState();
  run(s, {}, 600, 1 / 10);
  assert.equal(s.status, 'playing');
  assert.equal(s.fedCount, 0);
});

test('degenerate：遠離窗狂按三招不給飯但有回饋事件', () => {
  const s = createState();
  s.cat.x = 50; s.cat.y = 0; // 地面中央，離 W1/W6 都 >4.6
  for (const v of VERBS) press(s, v);
  assert.equal(s.fedCount, 0);
  assert.deepEqual(s.events.filter((e) => e.type === 'verb').map((e) => e.verb), VERBS);
});

test('coyote ≥0.10s / buffer ≥0.15s / 滑翔上限', () => {
  assert.ok(COYOTE >= 0.10 && BUFFER >= 0.15);
  const s = createState();
  s.cat.x = 86; s.cat.y = 3; s.cat.grounded = true;
  run(s, { right: true }, 0.25);
  assert.equal(s.cat.grounded, false);
  step(s, { jumpPressed: true }, 1 / 60);
  assert.ok(s.cat.vy > 5, `coyote vy=${s.cat.vy}`);
  const s2 = createState();
  s2.cat.x = 20; s2.cat.y = 0.55; s2.cat.vy = -6; s2.cat.grounded = false;
  step(s2, { jumpPressed: true }, 1 / 60);
  run(s2, {}, 0.2);
  assert.ok(s2.counts.jumps >= 1, 'buffer 落地即跳');
  const s3 = createState();
  s3.cat.x = 20; s3.cat.y = 14; s3.cat.vy = 0; s3.cat.grounded = false;
  run(s3, { jumpHeld: true }, 1);
  assert.ok(s3.cat.vy >= -3.21 && s3.cat.y > 8, '滑翔緩降');
});

test('fps 矩陣 15/30/60/120 同輸入結果一致（容差 0.05）', () => {
  const results = [15, 30, 60, 120].map((fps) => {
    const s = createState(); const dt = 1 / fps;
    step(s, { right: true, jumpPressed: true }, dt);
    for (let i = 1; i < 3 * fps; i++) step(s, { right: true, jumpHeld: true }, dt);
    return { x: s.cat.x, y: s.cat.y, jumps: s.counts.jumps };
  });
  for (const r of results) {
    assert.ok(Math.abs(r.x - results[2].x) < 0.05, JSON.stringify(results));
    assert.ok(Math.abs(r.y - results[2].y) < 0.05, JSON.stringify(results));
    assert.equal(r.jumps, 1);
  }
});

test('輸入邊界：dt 異常不爆；左右同按不動；不穿牆', () => {
  const s = createState();
  step(s, { right: true }, 0); step(s, { right: true }, -1); step(s, { right: true }, NaN);
  step(s, undefined, 1 / 60);
  assert.equal(s.cat.x, 14);
  run(s, { left: true, right: true }, 1);
  assert.equal(s.cat.x, 14);
  run(s, { left: true }, 3); assert.ok(s.cat.x >= 1);
  const s2 = createState(); run(s2, { right: true }, 30); assert.ok(s2.cat.x <= 99);
});

test('重開歸零：flags/窗/計數全重置', () => {
  const r = runRoute([1, 2, 3, 4, 5, 6, 7]);
  restart(r.state);
  assert.equal(r.state.status, 'playing');
  assert.equal(r.state.fedCount, 0);
  assert.deepEqual(r.state.flags, {});
  assert.ok(r.state.windows.every((w) => w.state === 'unfed' && w.wrongs === 0));
  assert.deepEqual([r.state.cat.x, r.state.cat.y], [14, 0]);
});

test('結構：7窗照設計表樓層、窗下有平台、出生點近 W1', () => {
  assert.equal(WINDOW_DEFS.length, 7);
  const floors = Object.fromEntries(WINDOW_DEFS.map((w) => [w.id, Math.round((w.y - 1.6) / 3)]));
  assert.deepEqual(floors, { 1: 0, 2: 1, 3: 2, 4: 1, 5: 2, 6: 0, 7: 3 });
  for (const w of WINDOW_DEFS) {
    const under = PLATFORMS.some((p) => Math.abs(p.y - (w.y - 1.6)) < 0.01 && w.x >= p.x && w.x <= p.x + p.w);
    assert.ok(under, `W${w.id} 下方要有平台`);
  }
  const s = createState();
  assert.ok(Math.hypot(22 - s.cat.x, 1.6 - 0.7) < 10, '出生走幾步到 W1');
});

test('property：隨機輸入 20000 步不 NaN、不出界、fed 單調', () => {
  let seed = 20261214;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const s = createState();
  let prevFed = 0;
  for (let i = 0; i < 20000 && s.status === 'playing'; i++) {
    step(s, {
      left: rnd() < 0.3, right: rnd() < 0.3,
      jumpPressed: rnd() < 0.05, jumpHeld: rnd() < 0.3,
      meowPressed: rnd() < 0.03, rubPressed: rnd() < 0.03, bellyPressed: rnd() < 0.03,
    }, 1 / 60);
    assert.ok(Number.isFinite(s.cat.x) && Number.isFinite(s.cat.y));
    assert.ok(s.cat.x >= 1 && s.cat.x <= 99 && s.cat.y >= 0);
    assert.ok(s.fedCount >= prevFed && s.fedCount <= 7);
    prevFed = s.fedCount;
  }
});

test('invisible tutorial：guidePhase go→verb→jump→free，不用說明一次一動作', async () => {
  const { guidePhase } = await import('../src/who-feeds/engine.js');
  const s = createState();
  assert.equal(guidePhase(s), 'go', '出生：只亮往右');
  // 照亮的那顆做：按住右走，1 秒內進 verb 階段
  let t = 0;
  while (guidePhase(s) === 'go' && t < 3) { step(s, { right: true }, 1 / 60); t += 1 / 60; }
  assert.equal(guidePhase(s), 'verb');
  assert.ok(t < 1, `走到窗下 ${t.toFixed(2)}s`);
  // 照亮的那顆按：肚 → 首勝，總時間 <2s（10 秒首勝門檻的 1/5）
  press(s, 'belly');
  assert.equal(s.fedCount, 1);
  assert.ok(s.t < 2, `首勝 ${s.t.toFixed(2)}s`);
  assert.equal(guidePhase(s), 'jump', '下一扇在樓上：只亮跳');
  s.cat.y = 3; // 跳上陽台後放行
  assert.equal(guidePhase(s), 'free');
});

test('property：新手只照亮的按鈕做（右→任意招×2）必首勝 <3s，500 種子走速抖動', async () => {
  const { guidePhase } = await import('../src/who-feeds/engine.js');
  let seed = 424242;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let game = 0; game < 500; game++) {
    const s = createState();
    let guard = 0;
    while (guidePhase(s) === 'go' && guard++ < 600) {
      // 新手反應慢：隨機停頓，但方向照箭頭
      step(s, { right: rnd() < 0.7 }, 1 / 60);
    }
    assert.equal(guidePhase(s), 'verb', `game ${game}`);
    press(s, VERBS[Math.floor(rnd() * 3)]);
    if (s.fedCount === 0) press(s, VERBS[Math.floor(rnd() * 3)]);
    assert.equal(s.fedCount, 1, `game ${game} 首勝`);
    assert.ok(s.t < 3, `game ${game} ${s.t.toFixed(2)}s`);
  }
});
