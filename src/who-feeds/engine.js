// 《焗米：今晚誰餵我？》灰盒 — 純邏輯 engine，零 DOM，可 Node import。
// 單一真相：createState() 回傳的 state 同時餵渲染 / 物理 / HUD / 音訊事件。
// 動詞 ≤5：跑、跳、滑翔（空中按住跳）、喵、蹭翻肚（互動鍵）。
// 目標：天黑前（TIME_LIMIT 秒）任意順序喵醒並蹭亮 7 扇窗。

export const WORLD = { w: 100, h: 22 };
export const TIME_LIMIT = 180; // 秒，天黑
export const COYOTE = 0.12;    // ≥0.10s
export const BUFFER = 0.18;    // ≥0.15s
export const INTERACT_RADIUS = 4.4;
export const MEOW_RADIUS = 5.2;

const GRAVITY = 30;
const RUN_SPEED = 10.5;
const JUMP_VEL = 16;
const GLIDE_FALL = -3.2; // 滑翔時下降速度上限
const SUBSTEP = 1 / 240; // 固定子步進：15/30/60/120Hz 結果一致

// 一棟樓庭院剖面：地面 + 5 層陽台（單向平台，貓可由下跳上）
export const PLATFORMS = [
  { x: 0,  y: 0,  w: 100, kind: 'ground' },
  { x: 16, y: 3,  w: 18,  kind: 'balcony' },
  { x: 32, y: 6,  w: 18,  kind: 'balcony' },
  { x: 48, y: 9,  w: 18,  kind: 'balcony' },
  { x: 64, y: 12, w: 18,  kind: 'balcony' },
  { x: 80, y: 15, w: 18,  kind: 'balcony' },
];

// 7 扇窗：任意順序。state: 'dark' →(喵)→ 'woken' →(蹭翻肚)→ 'lit'
export const WINDOW_DEFS = [
  { id: 1, x: 10, y: 1.6,  label: '一樓窗' },
  { id: 2, x: 25, y: 4.6,  label: '二樓左窗' },
  { id: 3, x: 41, y: 7.6,  label: '三樓窗' },
  { id: 4, x: 57, y: 10.6, label: '四樓窗' },
  { id: 5, x: 73, y: 13.6, label: '五樓窗' },
  { id: 6, x: 89, y: 16.6, label: '頂樓窗' },
  { id: 7, x: 35, y: 1.6,  label: '大門邊窗' },
];

export function createState() {
  return {
    t: 0,
    status: 'playing', // 'playing' | 'won' | 'lost'
    cat: { x: 5, y: 0, vx: 0, vy: 0, face: 1, grounded: true, gliding: false, pose: 'idle', poseT: 0 },
    windows: WINDOW_DEFS.map((d) => ({ ...d, state: 'dark', wokenAt: null, litAt: null })),
    litCount: 0,
    meows: 0,
    rubs: 0,
    jumps: 0,
    coyoteT: 0,
    bufferT: 0,
    events: [], // {t, type, windowId?} 事件序列（bot/測試斷言用）
  };
}

export function restart(state) {
  const fresh = createState();
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, fresh);
  return state;
}

function emit(state, type, windowId) {
  const e = { t: +state.t.toFixed(3), type };
  if (windowId != null) e.windowId = windowId;
  state.events.push(e);
  return e;
}

function nearestWindow(state, radius, states) {
  const c = state.cat;
  let best = null, bestD = Infinity;
  for (const w of state.windows) {
    if (!states.includes(w.state)) continue;
    const d = Math.hypot(w.x - c.x, w.y - (c.y + 0.7));
    if (d <= radius && d < bestD) { best = w; bestD = d; }
  }
  return best;
}

function doMeow(state) {
  state.meows++;
  state.cat.pose = 'meow'; state.cat.poseT = 0.45;
  const w = nearestWindow(state, MEOW_RADIUS, ['dark']);
  if (w) {
    w.state = 'woken'; w.wokenAt = state.t;
    emit(state, 'window-woken', w.id);
  } else {
    emit(state, 'meow'); // 無目標也要有回饋（聲光），但不推進進度
  }
}

function doInteract(state) {
  state.rubs++;
  state.cat.pose = 'rub'; state.cat.poseT = 0.6;
  const w = nearestWindow(state, INTERACT_RADIUS, ['woken']);
  if (w) {
    w.state = 'lit'; w.litAt = state.t;
    state.litCount++;
    emit(state, 'window-lit', w.id);
    if (state.litCount >= state.windows.length) {
      state.status = 'won';
      emit(state, 'won');
    }
  } else if (nearestWindow(state, INTERACT_RADIUS, ['dark'])) {
    emit(state, 'rub-no-response'); // 還沒喵醒就蹭：沒反應，先喵
  } else {
    emit(state, 'rub'); // 翻肚打滾，純回饋
  }
}

// input: {left,right,jumpPressed,jumpHeld,meowPressed,interactPressed}
export function step(state, input = {}, dt = 1 / 60) {
  if (state.status !== 'playing') return state;
  if (!(dt > 0) || !Number.isFinite(dt)) return state;
  const steps = Math.max(1, Math.round(dt / SUBSTEP));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    substep(state, input, h, i === 0);
    if (state.status !== 'playing') break;
  }
  return state;
}

function substep(state, input, h, isFirst) {
  const c = state.cat;
  state.t += h;
  if (state.t >= TIME_LIMIT) {
    state.status = 'lost';
    emit(state, 'lost');
    return;
  }
  if (c.poseT > 0) { c.poseT -= h; if (c.poseT <= 0) c.pose = 'idle'; }

  // 邊緣輸入只在第一個子步進觸發；跳躍進 buffer，寬容判定
  if (isFirst) {
    if (input.jumpPressed) state.bufferT = BUFFER;
    if (input.meowPressed) doMeow(state);
    if (input.interactPressed) doInteract(state);
    if (state.status !== 'playing') return;
  }
  if (state.bufferT > 0) state.bufferT -= h;
  if (c.grounded) state.coyoteT = COYOTE;
  else if (state.coyoteT > 0) state.coyoteT -= h;

  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  c.vx = dir * RUN_SPEED;
  if (dir !== 0) c.face = dir;

  if (state.bufferT > 0 && (c.grounded || state.coyoteT > 0)) {
    c.vy = JUMP_VEL;
    c.grounded = false;
    state.coyoteT = 0;
    state.bufferT = 0;
    state.jumps++;
    emit(state, 'jump');
  }

  // 滑翔：空中按住跳且正在下降 → 張牙舞爪緩降
  c.gliding = !c.grounded && !!input.jumpHeld && c.vy < 0;
  c.vy -= GRAVITY * h;
  if (c.gliding && c.vy < GLIDE_FALL) c.vy = GLIDE_FALL;

  const prevY = c.y;
  c.x = Math.min(WORLD.w - 1, Math.max(1, c.x + c.vx * h));
  c.y += c.vy * h;

  // 單向平台落地
  const wasGrounded = c.grounded;
  c.grounded = false;
  if (c.vy <= 0) {
    for (const p of PLATFORMS) {
      if (c.x >= p.x - 0.4 && c.x <= p.x + p.w + 0.4 && prevY >= p.y - 0.001 && c.y <= p.y) {
        c.y = p.y; c.vy = 0; c.grounded = true;
        break;
      }
    }
  }
  if (c.y < 0) { c.y = 0; c.vy = 0; c.grounded = true; }
  if (c.grounded && !wasGrounded) emit(state, 'land');
}
