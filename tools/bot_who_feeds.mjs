// 無頭 bot：用真實 engine 跑 2 種窗序通關，印數字，exit 0/非0。
// 用法：node tools/bot_who_feeds.mjs
import { createState, step, INTERACT_RADIUS, PLATFORMS } from '../src/who-feeds/engine.js';

// bot 像玩家一樣操作（不作弊、不瞬移）：
// 目標窗在上方 → 爬陽台樓梯（跑到跳點、跳+右）；在下方 → 走到邊緣掉下；
// 同層 → 跑過去；進範圍先喵（dark→woken）再蹭（woken→lit）。
// PLATFORMS[0]=地面，[1..5]=五層陽台，窗的樓層 = (y-1.6)/3。
export function runRoute(order, maxSeconds = 180, onFrame = null) {
  const state = createState();
  const dt = 1 / 60;
  let frames = 0;
  for (const id of order) {
    const w = state.windows.find((x) => x.id === id);
    const targetLevel = Math.round((w.y - 1.6) / 3);
    let guard = 0;
    while (w.state !== 'lit' && state.status === 'playing' && guard < maxSeconds * 60) {
      guard++; frames++;
      const c = state.cat;
      const dx = w.x - c.x;
      const dy = w.y - (c.y + 0.7);
      const dist = Math.hypot(dx, dy);
      const input = {};
      if (dist <= INTERACT_RADIUS - 0.4) {
        if (w.state === 'dark') input.meowPressed = true;
        else if (w.state === 'woken') input.interactPressed = true;
      } else if (!c.grounded) {
        if (dy > 1) input.right = true; // 爬樓梯中，往右上
        else if (dy < -2 && dx <= 4) input.left = true; // 掉落中保持方向，不落回同一陽台
        else if (dx > 0.5) input.right = true;
        else if (dx < -0.5) input.left = true;
        if (c.vy < -9 && dy > 0) input.jumpHeld = true; // 高速下墜才滑翔
      } else {
        const curLevel = Math.round(c.y / 3);
        if (targetLevel > curLevel) {
          const jumpPoint = curLevel === 0 ? 17 : PLATFORMS[curLevel].x + PLATFORMS[curLevel].w / 2;
          if (c.x < jumpPoint - 0.6) input.right = true;
          else if (curLevel === 0 && c.x > jumpPoint + 6) input.left = true; // 地面太右，退回跳點
          else { input.jumpPressed = true; input.right = true; }
        } else if (targetLevel < curLevel) {
          input.left = true; // 樓梯往左下：一律走左邊緣掉下，到地面再跑向目標
        } else if (dx > 0.5) input.right = true;
        else if (dx < -0.5) input.left = true;
      }
      step(state, input, dt);
      if (onFrame) onFrame(state, id, input);
    }
    if (w.state !== 'lit') break;
  }
  return {
    order,
    status: state.status,
    lit: state.litCount,
    seconds: +state.t.toFixed(2),
    frames,
    meows: state.meows,
    rubs: state.rubs,
    jumps: state.jumps,
    litOrder: state.events.filter((e) => e.type === 'window-lit').map((e) => e.windowId),
    events: state.events,
    state,
  };
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const routes = [
    [1, 2, 3, 4, 5, 6, 7],
    [7, 6, 5, 4, 3, 2, 1],
  ];
  let ok = true;
  for (const order of routes) {
    const r = runRoute(order);
    const pass = r.status === 'won' && r.lit === 7 &&
      JSON.stringify(r.litOrder) === JSON.stringify(order);
    ok = ok && pass;
    console.log(
      `route ${order.join('>')} status=${r.status} lit=${r.lit}/7 ` +
      `time=${r.seconds}s frames=${r.frames} meows=${r.meows} rubs=${r.rubs} jumps=${r.jumps} ` +
      `litOrder=${r.litOrder.join('>')} ${pass ? 'PASS' : 'FAIL'}`,
    );
  }
  console.log(ok ? 'BOT PASS 2/2 routes' : 'BOT FAIL');
  process.exit(ok ? 0 : 1);
}
