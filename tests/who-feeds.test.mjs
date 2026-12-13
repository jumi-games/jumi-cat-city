// 《焗米：今晚誰餵我？》灰盒測試 — node --test tests/who-feeds.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createState, step, restart, WINDOW_DEFS, PLATFORMS,
  COYOTE, BUFFER, TIME_LIMIT,
} from '../src/who-feeds/engine.js';
import { runRoute } from '../tools/bot_who_feeds.mjs';

const run = (state, input, seconds, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) step(state, input, dt);
  return state;
};

test('G1 bot 路線A 1>2>3>4>5>6>7 通關', () => {
  const r = runRoute([1, 2, 3, 4, 5, 6, 7]);
  assert.equal(r.status, 'won');
  assert.equal(r.lit, 7);
  assert.deepEqual(r.litOrder, [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(r.seconds < TIME_LIMIT, `time=${r.seconds}`);
});

test('G1 bot 路線B 7>6>5>4>3>2>1 通關（任意順序）', () => {
  const r = runRoute([7, 6, 5, 4, 3, 2, 1]);
  assert.equal(r.status, 'won');
  assert.equal(r.lit, 7);
  assert.deepEqual(r.litOrder, [7, 6, 5, 4, 3, 2, 1]);
});

test('事件序列：每扇窗先 woken 後 lit，最後 won', () => {
  const r = runRoute([3, 1, 7, 2, 6, 4, 5]);
  assert.equal(r.status, 'won');
  const seq = r.events.filter((e) => e.type.startsWith('window') || e.type === 'won');
  for (const id of [1, 2, 3, 4, 5, 6, 7]) {
    const wi = seq.findIndex((e) => e.type === 'window-woken' && e.windowId === id);
    const li = seq.findIndex((e) => e.type === 'window-lit' && e.windowId === id);
    assert.ok(wi >= 0 && li > wi, `window ${id} woken@${wi} lit@${li}`);
  }
  assert.equal(seq.at(-1).type, 'won');
  assert.equal(seq.filter((e) => e.type === 'window-lit').length, 7);
});

test('第一扇窗可快速成功（起點附近喵+蹭）', () => {
  const s = createState();
  run(s, { right: true }, 0.4);
  step(s, { meowPressed: true }, 1 / 60);
  step(s, { interactPressed: true }, 1 / 60);
  assert.equal(s.litCount, 1);
  assert.ok(s.t < 10, `first lit at ${s.t}s`);
});

test('degenerate：站著不動不贏，天黑判負', () => {
  const s = createState();
  run(s, {}, TIME_LIMIT + 1, 1 / 30);
  assert.equal(s.status, 'lost');
  assert.equal(s.litCount, 0);
});

test('degenerate：原地狂喵不直接贏', () => {
  const s = createState();
  for (let i = 0; i < 600; i++) step(s, { meowPressed: true }, 1 / 60);
  assert.equal(s.meows, 600);
  assert.equal(s.litCount, 0);
  assert.notEqual(s.status, 'won');
});

test('degenerate：只蹭不喵點不亮（rub-no-response）', () => {
  const s = createState();
  run(s, { right: true }, 0.4); // 到一樓窗旁
  for (let i = 0; i < 60; i++) step(s, { interactPressed: true }, 1 / 60);
  assert.equal(s.litCount, 0);
  assert.ok(s.events.some((e) => e.type === 'rub-no-response'));
});

test('無目標喵/蹭也有事件回饋（不靜默）', () => {
  const s = createState();
  s.cat.x = 95; // 遠離所有窗的地面
  step(s, { meowPressed: true }, 1 / 60);
  step(s, { interactPressed: true }, 1 / 60);
  assert.deepEqual(s.events.map((e) => e.type), ['meow', 'rub']);
});

test('coyote ≥0.10s：離開邊緣後 0.09s 內按跳仍跳得起來', () => {
  assert.ok(COYOTE >= 0.10);
  const s = createState();
  s.cat.x = 33; s.cat.y = 3; s.cat.grounded = true; // 一樓陽台右緣附近
  run(s, { right: true }, 0.2); // 跑出邊緣開始掉（離地約0.07s）
  assert.equal(s.cat.grounded, false);
  step(s, { jumpPressed: true }, 1 / 60);
  assert.ok(s.cat.vy > 5, `vy=${s.cat.vy}`);
});

test('input buffer ≥0.15s：落地前先按跳，落地即跳', () => {
  assert.ok(BUFFER >= 0.15);
  const s = createState();
  s.cat.x = 10; s.cat.y = 0.55; s.cat.vy = -6; s.cat.grounded = false;
  step(s, { jumpPressed: true }, 1 / 60); // 還沒落地就按
  run(s, {}, 0.2);
  assert.ok(s.jumps >= 1, `jumps=${s.jumps}`);
  assert.ok(s.events.some((e) => e.type === 'jump'));
});

test('滑翔：空中按住跳下降速度被上限壓住', () => {
  const s = createState();
  s.cat.x = 20; s.cat.y = 14; s.cat.vy = 0; s.cat.grounded = false;
  run(s, { jumpHeld: true }, 1.0);
  assert.ok(s.cat.vy >= -3.21, `vy=${s.cat.vy}`);
  assert.ok(s.cat.y > 8, `y=${s.cat.y}（滑翔應緩降）`);
  const s2 = createState();
  s2.cat.x = 20; s2.cat.y = 14; s2.cat.vy = 0; s2.cat.grounded = false;
  run(s2, {}, 1.0);
  assert.ok(s2.cat.y < s.cat.y - 3, '不滑翔掉得明顯更快');
});

test('fps 矩陣 15/30/60/120：同輸入結果一致（容差 0.05）', () => {
  const results = [15, 30, 60, 120].map((fps) => {
    const s = createState();
    const dt = 1 / fps;
    step(s, { right: true, jumpPressed: true }, dt);
    for (let i = 1; i < 3 * fps; i++) step(s, { right: true, jumpHeld: true }, dt);
    return { x: s.cat.x, y: s.cat.y, lit: s.litCount, jumps: s.jumps };
  });
  for (const r of results) {
    assert.ok(Math.abs(r.x - results[2].x) < 0.05, JSON.stringify(results));
    assert.ok(Math.abs(r.y - results[2].y) < 0.05, JSON.stringify(results));
    assert.equal(r.jumps, 1);
  }
});

test('輸入邊界：dt=0/負/NaN 不爆、不推進', () => {
  const s = createState();
  step(s, { right: true }, 0);
  step(s, { right: true }, -1);
  step(s, { right: true }, NaN);
  step(s, undefined, 1 / 60);
  assert.ok(Number.isFinite(s.cat.x) && Number.isFinite(s.t));
  assert.equal(s.cat.x, 5);
});

test('輸入邊界：左右同按不移動；牆邊不穿出世界', () => {
  const s = createState();
  run(s, { left: true, right: true }, 1);
  assert.equal(s.cat.x, 5);
  run(s, { left: true }, 3);
  assert.ok(s.cat.x >= 1);
  const s2 = createState();
  run(s2, { right: true }, 30);
  assert.ok(s2.cat.x <= 99);
});

test('重開歸零：通關後 restart 全部重置', () => {
  const r = runRoute([1, 2, 3, 4, 5, 6, 7]);
  const s = r.state;
  assert.equal(s.status, 'won');
  restart(s);
  assert.equal(s.status, 'playing');
  assert.equal(s.t, 0);
  assert.equal(s.litCount, 0);
  assert.equal(s.meows, 0);
  assert.equal(s.events.length, 0);
  assert.ok(s.windows.every((w) => w.state === 'dark'));
  assert.deepEqual([s.cat.x, s.cat.y], [5, 0]);
});

test('勝負後 step 不再推進（won/lost 鎖定）', () => {
  const r = runRoute([1, 2, 3, 4, 5, 6, 7]);
  const t = r.state.t;
  run(r.state, { right: true, meowPressed: true }, 2);
  assert.equal(r.state.t, t);
});

test('結構：7 窗、6 平台（含地面）、窗都在平台上方 1.6', () => {
  assert.equal(WINDOW_DEFS.length, 7);
  assert.equal(PLATFORMS.length, 6);
  for (const w of WINDOW_DEFS) {
    const under = PLATFORMS.some((p) => Math.abs(p.y - (w.y - 1.6)) < 0.01 &&
      w.x >= p.x && w.x <= p.x + p.w);
    assert.ok(under, `window ${w.id} 下方要有平台`);
  }
});

test('property：隨機輸入 20000 步不 NaN、不出界、lit 單調', () => {
  let seed = 20261214;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const s = createState();
  let prevLit = 0;
  for (let i = 0; i < 20000 && s.status === 'playing'; i++) {
    step(s, {
      left: rnd() < 0.3, right: rnd() < 0.3,
      jumpPressed: rnd() < 0.05, jumpHeld: rnd() < 0.3,
      meowPressed: rnd() < 0.03, interactPressed: rnd() < 0.03,
    }, 1 / 60);
    assert.ok(Number.isFinite(s.cat.x) && Number.isFinite(s.cat.y));
    assert.ok(s.cat.x >= 1 && s.cat.x <= 99 && s.cat.y >= 0);
    assert.ok(s.litCount >= prevLit && s.litCount <= 7);
    prevLit = s.litCount;
  }
});
