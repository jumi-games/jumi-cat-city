// 《焗米：今晚誰餵我？》純邏輯 engine，零 DOM，可 Node import。
// 模式 A 主演共犯：玩家下意圖（喵/蹭/翻肚），焗米會自己歪頭看線索、自己插隊喵。
// 設計真相：WHO-FEEDS-7WINDOWS-2026-12-14.md。錯招=笑點+提示，不懲罰、不鎖窗、天不全黑。

export const WORLD = { w: 100, h: 22 };
export const COYOTE = 0.12;
export const BUFFER = 0.18;
export const VERB_RADIUS = 4.6;
export const VERBS = ['meow', 'rub', 'belly'];

const GRAVITY = 30, RUN_SPEED = 10.5, JUMP_VEL = 16, GLIDE_FALL = -3.2;
const SUBSTEP = 1 / 240;

// 地面 + 三層陽台 + 頂樓平台（單向，貓由下跳上；樓層距 3 < 跳高 4.27）
export const PLATFORMS = [
  { x: 0, y: 0, w: 100, kind: 'ground' },
  { x: 12, y: 3, w: 76, kind: 'balcony' },
  { x: 12, y: 6, w: 76, kind: 'balcony' },
  { x: 30, y: 9, w: 40, kind: 'roof' },
];

// 7 窗照設計表：位置、燈色、verb_score（2 直接給飯 / 1 進展一半再補一招 / 0 笑點+提示）
export const WINDOW_DEFS = [
  { id: 1, x: 22, y: 1.6, who: 'grandma', light: '#ffb85e', score: { meow: 1, rub: 1, belly: 2 } },
  { id: 2, x: 76, y: 4.6, who: 'nurse',   light: '#7ec8e8', score: { meow: 0, rub: 2, belly: 1 } },
  { id: 3, x: 22, y: 7.6, who: 'kid',     light: '#ffd76a', score: { meow: 0, rub: 1, belly: 2 } },
  { id: 4, x: 22, y: 4.6, who: 'coach',   light: '#c89ae8', score: { meow: 2, rub: 0, belly: 1 } },
  { id: 5, x: 76, y: 7.6, who: 'streamer',light: '#ff9ec8', score: { meow: 1, rub: 0, belly: 2 } },
  { id: 6, x: 76, y: 1.6, who: 'clerk',   light: '#8ae8a8', score: { meow: 2, rub: 1, belly: 0 } },
  { id: 7, x: 50, y: 10.6, who: 'grandpa',light: '#ffc98a', score: { meow: 0, rub: 2, belly: 1 } },
];
export const bestVerb = (w) => VERBS.find((v) => w.score[v] === 2);

// Invisible tutorial：不用說明就懂 = 一次只給一個明顯動作。
// go（往目標窗走）→ verb（窗下按招，W1 亂按 ≤2 招首勝）→ jump（下一扇在樓上）→ free。
// 純函數，UI 只負責把對應按鈕亮起來、其他壓暗；玩家隨時可偏離，不鎖死。
export function guidePhase(state) {
  if (state.status !== 'playing') return 'free';
  if (state.fedCount === 0) {
    const w1 = state.windows[0];
    return distTo(state, w1) <= VERB_RADIUS ? 'verb' : 'go';
  }
  if (state.fedCount === 1 && state.cat.grounded && state.cat.y < 3) {
    const target = state.windows.filter((w) => w.state !== 'fed')
      .sort((a, b) => distTo(state, a) - distTo(state, b))[0];
    if (target && target.y > state.cat.y + 2) return 'jump';
  }
  return 'free';
}

export function createState() {
  return {
    t: 0, status: 'playing', // 'playing' | 'won'（沒有 lost：天不全黑）
    cat: { x: 14, y: 0, vx: 0, vy: 0, face: 1, grounded: true, gliding: false, pose: 'idle', poseT: 0 },
    windows: WINDOW_DEFS.map((d) => ({
      ...d, score: { ...d.score }, state: 'unfed', // unfed | half | fed
      wrongs: 0, presses: { meow: 0, rub: 0, belly: 0 }, fedAt: null, fedBy: null, hintShown: false,
    })),
    fedCount: 0, flags: {}, events: [],
    counts: { meow: 0, rub: 0, belly: 0, jumps: 0 },
    coyoteT: 0, bufferT: 0,
    nearId: null, nearT: 0, passbyId: null, autoMeowAt: null, autoMeowed: false,
  };
}

export function restart(state) {
  const fresh = createState();
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, fresh);
  return state;
}

function emit(state, type, windowId, extra = {}) {
  const e = { t: +state.t.toFixed(3), type, ...extra };
  if (windowId != null) e.windowId = windowId;
  state.events.push(e);
  return e;
}

const distTo = (state, w) => Math.hypot(w.x - state.cat.x, w.y - (state.cat.y + 0.7));
function nearest(state, radius, states) {
  let best = null, bestD = Infinity;
  for (const w of state.windows) {
    if (!states.includes(w.state)) continue;
    const d = distTo(state, w);
    if (d <= radius && d < bestD) { best = w; bestD = d; }
  }
  return best;
}

function setFlag(state, flag, windowId) {
  if (state.flags[flag]) return;
  state.flags[flag] = true;
  emit(state, 'flag', windowId, { flag });
}

function feed(state, w, verb) {
  const f = state.flags;
  // 連動先讀舊 flags（演出彩蛋，不擋通關）
  if (w.id === 7 && f.W1_fish_smell) emit(state, 'link', 7, { link: 'W1-W7' });
  if (w.id === 5 && f.W3_secret) emit(state, 'link', 5, { link: 'W3-W5', extra: 'fish' });
  if (w.id === 3 && f.W5_viral) emit(state, 'link', 3, { link: 'W5-W3', extra: 'phone' });
  w.state = 'fed'; w.fedAt = state.t; w.fedBy = verb; state.passbyId = w.id;
  state.fedCount++;
  emit(state, 'window-fed', w.id, { verb });
  // 關係記憶 flags
  if (w.id === 1) { setFlag(state, 'W1_fed', 1); setFlag(state, 'W1_fish_smell', 1); }
  if (w.id === 2) setFlag(state, 'W2_fed_quiet', 2);
  if (w.id === 3) setFlag(state, 'W3_secret', 3);
  if (w.id === 4) {
    setFlag(state, 'W4_rival_shout', 4);
    const w2 = state.windows[1];
    if (w2.state !== 'fed') { setFlag(state, 'W2_woken_by_W4', 2); emit(state, 'link', 2, { link: 'W4-W2' }); }
  }
  if (w.id === 5) setFlag(state, 'W5_viral', 5);
  if (w.id === 6) setFlag(state, 'W6_tribute', 6);
  if (w.id === 7) setFlag(state, 'W7_accepted', 7);
  // 自主時刻：第一扇餵完，焗米自己插隊大喵催下一扇（不計分，純個性）
  if (state.fedCount === 1 && !state.autoMeowed) state.autoMeowAt = state.t + 1.2;
  if (state.fedCount >= state.windows.length) {
    state.status = 'won';
    emit(state, 'won');
  }
}

function doVerb(state, verb) {
  state.counts[verb]++;
  state.cat.pose = verb; state.cat.poseT = verb === 'meow' ? 0.45 : 0.7;
  state.nearT = 0;
  const w = nearest(state, VERB_RADIUS, ['unfed', 'half']);
  if (!w) {
    const fed = nearest(state, VERB_RADIUS, ['fed']);
    emit(state, fed ? 'passby-verb' : 'verb', fed?.id ?? null, { verb });
    return;
  }
  w.presses[verb]++;
  if (w.id === 2 && verb === 'meow') setFlag(state, 'W2_woken', 2);
  if (w.state === 'half') { // 進展一半，再補任一招收尾
    emit(state, 'verb', w.id, { verb, score: w.score[verb], result: 'fed' });
    feed(state, w, verb);
    return;
  }
  const score = w.score[verb];
  if (score === 2) {
    emit(state, 'verb', w.id, { verb, score, result: 'fed' });
    feed(state, w, verb);
  } else if (score === 1) {
    w.state = 'half';
    emit(state, 'verb', w.id, { verb, score, result: 'half' });
  } else {
    w.wrongs++;
    emit(state, 'verb', w.id, {
      verb, score, result: 'laugh', hint: bestVerb(w), big: w.wrongs >= 2,
    }); // 笑點+圖示提示，不懲罰、可重試、不鎖窗
  }
}

// input: {left,right,jumpPressed,jumpHeld,meowPressed,rubPressed,bellyPressed}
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
  if (c.poseT > 0) { c.poseT -= h; if (c.poseT <= 0) c.pose = 'idle'; }

  if (isFirst) {
    if (input.jumpPressed) state.bufferT = BUFFER;
    if (input.meowPressed) doVerb(state, 'meow');
    if (input.rubPressed) doVerb(state, 'rub');
    if (input.bellyPressed) doVerb(state, 'belly');
    if (state.status !== 'playing') return;
  }

  // 自主插隊喵
  if (state.autoMeowAt != null && state.t >= state.autoMeowAt) {
    state.autoMeowAt = null; state.autoMeowed = true;
    c.pose = 'meow'; c.poseT = 0.6;
    emit(state, 'jumi-auto-meow');
  }

  // 歪頭是資訊動作：窗下停留付時間，焗米自己歪頭看，冒正確招圖示（每窗一次）
  const near = nearest(state, VERB_RADIUS, ['unfed', 'half']);
  if (near && c.grounded) {
    if (state.nearId !== near.id) { state.nearId = near.id; state.nearT = 0; }
    state.nearT += h;
    if (state.nearT >= 2.5 && !near.hintShown) {
      near.hintShown = true;
      c.pose = 'tilt'; c.poseT = 0.9;
      emit(state, 'tilt-hint', near.id, { hint: bestVerb(near) });
    }
  } else { state.nearId = null; state.nearT = 0; }

  // 路過已餵窗：關係記憶小動作（進範圍邊緣觸發一次）
  const fedNear = nearest(state, VERB_RADIUS, ['fed']);
  if (fedNear && state.passbyId !== fedNear.id) {
    state.passbyId = fedNear.id;
    emit(state, 'passby', fedNear.id);
  } else if (!fedNear) state.passbyId = null;

  if (state.bufferT > 0) state.bufferT -= h;
  if (c.grounded) state.coyoteT = COYOTE;
  else if (state.coyoteT > 0) state.coyoteT -= h;

  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  c.vx = dir * RUN_SPEED;
  if (dir !== 0) c.face = dir;

  if (state.bufferT > 0 && (c.grounded || state.coyoteT > 0)) {
    c.vy = JUMP_VEL; c.grounded = false;
    state.coyoteT = 0; state.bufferT = 0; state.counts.jumps++;
    emit(state, 'jump');
  }

  c.gliding = !c.grounded && !!input.jumpHeld && c.vy < 0;
  c.vy -= GRAVITY * h;
  if (c.gliding && c.vy < GLIDE_FALL) c.vy = GLIDE_FALL;

  const prevY = c.y;
  c.x = Math.min(WORLD.w - 1, Math.max(1, c.x + c.vx * h));
  c.y += c.vy * h;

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
