// 無頭 bot：真實操作 engine（不瞬移），每窗用最有效招，跑任意窗序。
// 用法：node tools/bot_who_feeds.mjs
import { createState, step, bestVerb, VERB_RADIUS, PLATFORMS } from '../src/who-feeds/engine.js';

const levelOf = (w) => Math.round((w.y - 1.6) / 3);

export function runRoute(order, maxSeconds = 240) {
  const state = createState();
  const dt = 1 / 60;
  let frames = 0, verbCooldown = 0;
  for (const id of order) {
    const w = state.windows.find((x) => x.id === id);
    let guard = 0;
    while (w.state !== 'fed' && state.status === 'playing' && guard < maxSeconds * 60) {
      guard++; frames++;
      const c = state.cat;
      const dx = w.x - c.x;
      const dist = Math.hypot(dx, w.y - (c.y + 0.7));
      const input = {};
      if (verbCooldown > 0) verbCooldown--;
      if (dist <= VERB_RADIUS - 0.6 && Math.abs(w.y - (c.y + 0.7)) < 1.5 && c.grounded) {
        if (verbCooldown === 0) { input[`${bestVerb(w)}Pressed`] = true; verbCooldown = 30; }
      } else if (!c.grounded) {
        if (w.y < c.y - 1) input[c.x < 50 ? 'left' : 'right'] = true; // 下樓中：保持往邊緣掉，別被 dx 拉回平台
        else if (Math.abs(dx) > 0.5) input[dx > 0 ? 'right' : 'left'] = true;
        if (c.vy < -9 && w.y > c.y + 1) input.jumpHeld = true;
      } else {
        const cur = Math.round(c.y / 3), tgt = levelOf(w);
        if (tgt > cur) {
          const p = PLATFORMS[tgt]; // 上一層平台範圍內才跳
          const lo = p.x + 2, hi = p.x + p.w - 2;
          if (c.x < lo) input.right = true;
          else if (c.x > hi) input.left = true;
          else { input.jumpPressed = true; if (Math.abs(dx) > 3) input[dx > 0 ? 'right' : 'left'] = true; }
        } else if (tgt < cur) {
          input[c.x < 50 ? 'left' : 'right'] = true; // 走到邊緣掉下，再爬回目標層
        } else if (Math.abs(dx) > 0.5) input[dx > 0 ? 'right' : 'left'] = true;
      }
      step(state, input, dt);
    }
    if (w.state !== 'fed') break;
  }
  return {
    order, status: state.status, fed: state.fedCount,
    seconds: +state.t.toFixed(2), frames,
    counts: state.counts, flags: state.flags,
    fedOrder: state.events.filter((e) => e.type === 'window-fed').map((e) => e.windowId),
    events: state.events, state,
  };
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const routes = [[1, 2, 3, 4, 5, 6, 7], [7, 6, 5, 4, 3, 2, 1]];
  let ok = true;
  for (const order of routes) {
    const r = runRoute(order);
    const pass = r.status === 'won' && r.fed === 7 && JSON.stringify(r.fedOrder) === JSON.stringify(order);
    ok = ok && pass;
    console.log(`route ${order.join('>')} status=${r.status} fed=${r.fed}/7 time=${r.seconds}s frames=${r.frames} ` +
      `verbs=${JSON.stringify(r.counts)} fedOrder=${r.fedOrder.join('>')} ${pass ? 'PASS' : 'FAIL'}`);
  }
  console.log(ok ? 'BOT PASS 2/2 routes' : 'BOT FAIL');
  process.exit(ok ? 0 : 1);
}
