// 《焗米：今晚誰餵我？》UI — canvas + WebAudio 合成，零外部檔。
// 只讀 engine state、送 input、消費 events 做聲光。住戶不講人話：動作+圖示。
import { createState, step, restart, PLATFORMS, VERB_RADIUS } from './engine.js';
import { JUMI_TOKENS } from './jumi-tokens.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const state = createState();
let started = false, muted = false, seenEvents = 0, animT = 0, wonAt = null;
const particles = [], reactions = new Map(), bubbleQueue = []; // windowId -> {icon,anim,t0,big,hint}
const input = { left: false, right: false, jumpHeld: false };
const pressed = { jump: false, meow: false, rub: false, belly: false };
const VERB_ICON = { meow: '喵', rub: '蹭', belly: '肚' };
const PASSBY_ICON = { 1: '🐟', 2: '📝', 3: '🎐', 4: '💪', 5: '❤️', 6: '🥫', 7: '🐟' };
// 每窗每招不同反應：[圖示, 住戶動作]（照設計表笑點）
const REACT = {
  '1:meow': ['🍳', 'shake'], '1:rub': ['👃', 'lean'], '1:belly': ['❤️', 'hop'],
  '2:meow': ['❗', 'duck'], '2:rub': ['💤', 'lean'], '2:belly': ['😴', 'hop'],
  '3:meow': ['🤫', 'freeze'], '3:rub': ['⚡', 'shake'], '3:belly': ['🥫', 'spin'],
  '4:meow': ['📣', 'hop'], '4:rub': ['🧱', 'shake'], '4:belly': ['💪', 'lean'],
  '5:meow': ['🎤', 'lean'], '5:rub': ['🧽', 'shake'], '5:belly': ['❤️', 'hop'],
  '6:meow': ['🥫', 'hop'], '6:rub': ['👆', 'lean'], '6:belly': ['❗', 'hop'],
  '7:meow': ['😾', 'duck'], '7:rub': ['🐟', 'lean'], '7:belly': ['🍵', 'shake'],
};

// ---------- 音訊 ----------
let AC = null;
function audio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { AC = null; } }
  if (AC?.state === 'suspended') AC.resume();
  return AC;
}
function tone(f0, f1, dur, type = 'sine', vol = 0.16, delay = 0) {
  const ac = audio(); if (!ac || muted) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.05);
}
const sfx = {
  meow(big = false) { const k = big ? 1.25 : 1; tone(620 * k, 1180 * k, .16, 'sawtooth', .07); tone(1180 * k, 560 * k, .22, 'sawtooth', .07, .14); },
  rub() { tone(1400, 1900, .12, 'sine', .06); for (let i = 0; i < 5; i++) tone(90, 70, .09, 'sawtooth', .045, i * .09); },
  belly() { tone(300, 90, .25, 'sine', .14); for (let i = 0; i < 6; i++) tone(95, 72, .09, 'sawtooth', .05, .1 + i * .09); },
  laugh() { tone(900, 300, .35, 'triangle', .1); tone(300, 700, .2, 'triangle', .08, .3); },
  half() { tone(880, 880, .18, 'triangle', .12); tone(1175, 1175, .25, 'triangle', .12, .12); },
  fed(floor) { const b = 660 + floor * 110; [1, 1.25, 1.5, 2].forEach((m, i) => tone(b * m, b * m, .32, 'triangle', .14, i * .09)); },
  jump() { tone(300, 640, .14, 'triangle', .08); },
  land() { tone(140, 70, .1, 'sine', .09); },
  click() { tone(900, 1200, .07, 'triangle', .09); },
  won() { [660, 880, 1108, 1318, 1760, 2200].forEach((f, i) => tone(f, f, .42, 'triangle', .15, i * .13)); sfx.meow(true); },
};

// ---------- 輸入（按下立即聲光，100ms 內） ----------
function bindHold(id, on, off) {
  const el = $(id);
  const down = (e) => { e.preventDefault(); el.classList.add('down'); on(); };
  const up = (e) => { e.preventDefault(); el.classList.remove('down'); off?.(); };
  el.addEventListener('pointerdown', down);
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, up);
}
bindHold('btnLeft', () => { input.left = true; }, () => { input.left = false; });
bindHold('btnRight', () => { input.right = true; }, () => { input.right = false; });
bindHold('btnJump', () => { input.jumpHeld = true; pressed.jump = true; }, () => { input.jumpHeld = false; });
for (const v of ['meow', 'rub', 'belly']) {
  bindHold(`btn-${v}`, () => { pressed[v] = true; sfx[v](); if (v === 'meow') spawnRing(); });
}
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
addEventListener('keydown', (e) => {
  if (KEYS[e.code]) { input[KEYS[e.code]] = true; e.preventDefault(); }
  else if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) { if (!e.repeat) pressed.jump = true; input.jumpHeld = true; e.preventDefault(); }
  else if (['KeyJ', 'KeyF'].includes(e.code) && !e.repeat) { pressed.meow = true; sfx.meow(); spawnRing(); }
  else if (['KeyK', 'KeyE'].includes(e.code) && !e.repeat) { pressed.rub = true; sfx.rub(); }
  else if (['KeyL', 'KeyR'].includes(e.code) && !e.repeat) { pressed.belly = true; sfx.belly(); }
  else if (e.code === 'Enter' && !started) startGame();
});
addEventListener('keyup', (e) => {
  if (KEYS[e.code]) input[KEYS[e.code]] = false;
  if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) input.jumpHeld = false;
});

// ---------- 流程 ----------
function startGame() {
  audio(); sfx.meow(true);
  restart(state); seenEvents = 0; particles.length = 0; reactions.clear(); wonAt = null;
  started = true;
  $('titleOverlay').classList.add('hidden');
  $('endOverlay').classList.add('hidden');
}
$('startBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('restartBtn').addEventListener('click', () => { if (started) startGame(); });
$('muteBtn').addEventListener('click', () => {
  muted = !muted;
  $('muteBtn').textContent = muted ? '🔇' : '🔊';
  if (!muted) sfx.click();
});
if (new URLSearchParams(location.search).has('auto')) startGame();
window.__whoFeeds = { state, start: startGame }; // 截圖/自動驗證用

// ---------- 事件 → 演出 ----------
function react(id, icon, anim, extra = {}) {
  reactions.set(id, { icon, anim, t0: animT, ...extra });
}
function spawnRing() { particles.push({ kind: 'ring', x: state.cat.x, y: state.cat.y + 1, t: 0, life: .55 }); }
function burst(x, y, icon, n = 10) {
  for (let i = 0; i < n; i++) particles.push({
    kind: 'icon', icon, x, y, vx: (Math.random() - .5) * 6, vy: 2 + Math.random() * 4,
    t: 0, life: .9 + Math.random() * .6,
  });
}
function consumeEvents() {
  for (; seenEvents < state.events.length; seenEvents++) {
    const e = state.events[seenEvents];
    const w = e.windowId ? state.windows.find((x) => x.id === e.windowId) : null;
    if (e.type === 'verb' && w) {
      const [icon, anim] = REACT[`${w.id}:${e.verb}`] || ['❗', 'hop'];
      react(w.id, icon, anim, { hint: e.result === 'laugh' ? VERB_ICON[e.hint] : null, big: e.big });
      if (e.result === 'laugh') sfx.laugh();
      else if (e.result === 'half') { sfx.half(); burst(w.x, w.y, '❤️', 5); }
    } else if (e.type === 'window-fed' && w) {
      sfx.fed(Math.round((w.y - 1.6) / 3));
      burst(w.x, w.y, w.id === 1 || w.id === 7 ? '🐟' : '🥫', 12);
      particles.push({ kind: 'food', icon: w.id === 1 || w.id === 7 ? '🐟' : '🥫', x: w.x, y: w.y, t: 0, life: .8 });
    } else if (e.type === 'link' && w) {
      react(w.id, { 'W1-W7': '🐟', 'W4-W2': '❗', 'W3-W5': '🐟', 'W5-W3': '📱' }[e.link], 'hop');
      burst(w.x, w.y, '✨', 8); sfx.half();
    } else if (e.type === 'tilt-hint' && w) {
      react(w.id, VERB_ICON[e.hint], 'lean'); sfx.click();
    } else if (e.type === 'passby' && w) {
      react(w.id, PASSBY_ICON[w.id], 'lean');
    } else if (e.type === 'jumi-auto-meow') { sfx.meow(true); spawnRing(); }
    else if (e.type === 'jump') sfx.jump();
    else if (e.type === 'land') sfx.land();
    else if (e.type === 'won') {
      sfx.won(); wonAt = animT;
      $('endText').textContent = `七扇全亮 · ${state.t.toFixed(0)} 秒 · 喵 ${state.counts.meow} 聲`;
      setTimeout(() => $('endOverlay').classList.remove('hidden'), 1600);
    }
  }
}

// ---------- 渲染 ----------
function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize); resize();

function draw() {
  const W = innerWidth, H = innerHeight, aspect = W / H;
  const viewW = aspect >= 1.5 ? 36 : aspect >= 1 ? 30 : 15; // 拉近：貓夠大、樓填滿畫面
  const S = W / viewW;
  const camX = Math.max(0, Math.min(100 - viewW, state.cat.x - viewW * 0.38));
  const groundY = H * (aspect < 1 ? 0.80 : 0.86) + Math.min(9, Math.max(0, state.cat.y)) * S * 0.42;
  const X = (wx) => (wx - camX) * S, Y = (wy) => groundY - wy * S;

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#232f5e'); sky.addColorStop(.6, '#6e4a72'); sky.addColorStop(1, '#ff9e5f');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#f7ead0';
  ctx.beginPath(); ctx.arc(W * .9, H * .1, Math.max(15, S), 0, 7); ctx.fill();
  for (let i = 0; i < 70; i++) { // 星星
    const sx = ((i * 137.5) % 100) / 100 * W, sy = ((i * 89.3) % 45) / 100 * H;
    ctx.fillStyle = `rgba(255,250,220,${.35 + .4 * Math.abs(Math.sin(animT * 1.5 + i))})`;
    ctx.beginPath(); ctx.arc(sx, sy, 1.6, 0, 7); ctx.fill();
  }

  // 大樓立面
  const bx = X(6), bw = 88 * S, by = Y(13.4);
  const wall = ctx.createLinearGradient(0, by, 0, groundY);
  wall.addColorStop(0, '#7a5648'); wall.addColorStop(1, '#5e4038');
  ctx.fillStyle = wall; ctx.fillRect(bx, by, bw, groundY - by);
  ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 1;
  for (let wy = 1; wy < 13.4; wy += 1.1) { ctx.beginPath(); ctx.moveTo(bx, Y(wy)); ctx.lineTo(bx + bw, Y(wy)); ctx.stroke(); }
  ctx.fillStyle = '#3a2c44';
  ctx.beginPath(); ctx.moveTo(bx - S, by); ctx.lineTo(bx + bw / 2, by - 2.2 * S); ctx.lineTo(bx + bw + S, by); ctx.closePath(); ctx.fill();

  // 庭院燈串（填空 + 暖）
  ctx.strokeStyle = 'rgba(40,30,36,.55)'; ctx.lineWidth = 2;
  for (const [y0, sag] of [[12.6, 1.1], [9.8, 0.9]]) {
    ctx.beginPath();
    for (let wx = 4; wx <= 96; wx += 4) {
      const yy = y0 - Math.sin((wx - 4) / 92 * Math.PI * 4) ** 2 * sag;
      wx === 4 ? ctx.moveTo(X(wx), Y(yy)) : ctx.lineTo(X(wx), Y(yy));
      if (wx % 8 === 4) {
        ctx.fillStyle = ['#ffd76a', '#ff9e5f', '#ff9ec8'][(wx / 8 | 0) % 3];
        ctx.beginPath(); ctx.arc(X(wx), Y(yy) + S * .18, S * .16, 0, 7); ctx.fill();
      }
    }
    ctx.stroke();
  }
  // 中段暗窗（立面生活感，不搶目標窗）
  for (const fx of [36, 49, 62]) for (const fy of [1.6, 4.6, 7.6]) {
    ctx.fillStyle = (fx + fy) % 2 < 1 ? 'rgba(255,205,120,.28)' : 'rgba(30,40,70,.5)';
    roundRect(X(fx - 1.3), Y(fy + 1.1), 2.6 * S, 2.2 * S, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(51,38,31,.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(X(fx), Y(fy + 1.1)); ctx.lineTo(X(fx), Y(fy - 1.1)); ctx.stroke();
  }
  bubbleQueue.length = 0;
  for (const w of state.windows) drawWindow(w, X, Y, S);
  for (const p of PLATFORMS) if (p.kind !== 'ground') drawBalcony(p, X, Y, S);
  for (const b of bubbleQueue) b(); // 泡泡/徽章最後畫，不被樓上窗蓋

  // 地面庭院
  const gnd = ctx.createLinearGradient(0, groundY, 0, H);
  gnd.addColorStop(0, '#4e6a48'); gnd.addColorStop(1, '#2e4630');
  ctx.fillStyle = gnd; ctx.fillRect(0, groundY, W, H - groundY);
  ctx.fillStyle = 'rgba(255,240,200,.18)'; ctx.fillRect(0, groundY, W, 3);

  // 目標窗呼吸圈：最近未餵（窗下時三招按鈕亮起，見 updateHud）
  if (started && state.status === 'playing') {
    const target = nearestUnfed();
    if (target) {
      const near = Math.hypot(target.x - state.cat.x, target.y - state.cat.y - .7) <= VERB_RADIUS;
      ctx.strokeStyle = near ? 'rgba(255,215,106,.95)' : 'rgba(255,215,106,.45)';
      ctx.lineWidth = near ? 4 : 3;
      ctx.beginPath(); ctx.arc(X(target.x), Y(target.y), (3.1 + Math.sin(animT * 3.2) * .25) * S, 0, 7); ctx.stroke();
    }
  }
  drawJumi(X, Y, S);
  drawParticles(X, Y, S);
  updateHud();
}

function nearestUnfed() {
  return state.windows.filter((w) => w.state !== 'fed')
    .sort((a, b) => Math.hypot(a.x - state.cat.x, a.y - state.cat.y) -
                    Math.hypot(b.x - state.cat.x, b.y - state.cat.y))[0] || null;
}

function drawWindow(w, X, Y, S) {
  const cx = X(w.x), cy = Y(w.y), ww = 5.4 * S, wh = 2.9 * S;
  const r = reactions.get(w.id);
  const rAge = r ? animT - r.t0 : 99;
  // 燈：已餵暖黃常亮 / 半進展漸亮 / 未餵各色呼吸燈；靜音時反應閃燈
  const breathe = .55 + .45 * Math.sin(animT * 2.2 + w.id * 1.7);
  const glowA = w.state === 'fed' ? .55 : w.state === 'half' ? .42 : .16 + .2 * breathe;
  const flash = rAge < .5 ? (0.5 - rAge) * .8 : 0;
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, ww * 1.15);
  g.addColorStop(0, hexA(w.state === 'fed' ? '#ffd76a' : w.light, Math.min(1, glowA + flash)));
  g.addColorStop(1, 'rgba(255,205,110,0)');
  ctx.fillStyle = g; ctx.fillRect(cx - ww * 1.15, cy - ww * 1.15, ww * 2.3, ww * 2.3);

  ctx.fillStyle = '#33261f'; roundRect(cx - ww / 2 - 4, cy - wh / 2 - 4, ww + 8, wh + 8, 8); ctx.fill();
  const glass = ctx.createLinearGradient(0, cy - wh / 2, 0, cy + wh / 2);
  if (w.state === 'fed') { glass.addColorStop(0, '#ffeeb0'); glass.addColorStop(1, '#ffb85e'); }
  else if (w.state === 'half') { glass.addColorStop(0, '#e8b878'); glass.addColorStop(1, '#a8743c'); }
  else { glass.addColorStop(0, hexA(w.light, .55)); glass.addColorStop(1, '#26304e'); }
  ctx.fillStyle = glass; roundRect(cx - ww / 2, cy - wh / 2, ww, wh, 5); ctx.fill();
  ctx.save();
  roundRect(cx - ww / 2, cy - wh / 2, ww, wh, 5); ctx.clip();
  drawResident(w, cx, cy, S, rAge < 2.2 ? r : null);
  ctx.restore();
  // 窗格（half 時一扇推開）
  ctx.strokeStyle = 'rgba(51,38,31,.9)'; ctx.lineWidth = Math.max(2, S * .1);
  ctx.beginPath();
  ctx.moveTo(cx + (w.state === 'half' ? ww * .18 : 0), cy - wh / 2);
  ctx.lineTo(cx + (w.state === 'half' ? ww * .18 : 0), cy + wh / 2);
  ctx.moveTo(cx - ww / 2, cy); ctx.lineTo(cx + ww / 2, cy); ctx.stroke();
  // 已餵徽章 + 反應泡泡排第二層（笑點 → 提示招）
  if (w.state === 'fed') bubbleQueue.push(() => badge(cx + ww / 2, cy - wh / 2, S, w.id === 1 || w.id === 7 ? '🐟' : '🥫'));
  if (w.state === 'half') bubbleQueue.push(() => badge(cx + ww / 2, cy - wh / 2, S, '❤️'));
  if (r && rAge < 2.2) {
    const showHint = r.hint && rAge > 1.1;
    const scale = (r.big && showHint ? 1.5 : 1) * (1 + Math.max(0, .35 - rAge) * .8);
    const icon = showHint ? r.hint : r.icon;
    bubbleQueue.push(() => bubble(cx + ww * .32, cy - wh / 2 - S * .95, S * .9 * scale, icon));
  }
}

function badge(x, y, S, icon) {
  ctx.fillStyle = '#fff7e8';
  ctx.beginPath(); ctx.arc(x, y, S * .62, 0, 7); ctx.fill();
  ctx.font = `${S * .85}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(icon, x, y + 1);
}
function bubble(x, y, r, icon) {
  ctx.fillStyle = 'rgba(255,247,232,.96)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x - r * .3, y + r * .8); ctx.lineTo(x + r * .1, y + r * 1.35); ctx.lineTo(x + r * .45, y + r * .75); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7a3b12';
  ctx.font = `800 ${r * 1.05}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(icon, x, y + 1);
}

// 住戶：各有 idle 與反應動作，只用形狀+圖示
function drawResident(w, cx, cy, S, r) {
  const t = animT;
  let dx = 0, dy = Math.sin(t * 2.2 + w.id * 2) * S * .05, rot = 0;
  if (r) {
    const a = Math.min(1, (t - r.t0) / .45), decay = Math.max(0, 1 - (t - r.t0) / 2.2);
    if (r.anim === 'shake') dx = Math.sin(t * 34) * S * .12 * decay;
    else if (r.anim === 'hop') dy -= Math.abs(Math.sin(a * Math.PI * 2)) * S * .45 * decay;
    else if (r.anim === 'duck') dy += S * .55 * Math.sin(Math.min(1, a * 1.4) * Math.PI) ;
    else if (r.anim === 'lean') { dx = S * .35 * Math.sin(a * Math.PI); rot = .18 * Math.sin(a * Math.PI); }
    else if (r.anim === 'spin') rot = a * Math.PI * 2 * decay;
    else if (r.anim === 'freeze') { dx = 0; dy = 0; }
  }
  ctx.save(); ctx.translate(cx - S * .95 + dx, cy + dy); ctx.rotate(rot); // 住戶左移，臉不被焗米擋
  const u = S, skin = ['#f2c49b', '#e8b088', '#f7cf9f', '#c98a5e', '#f2c49b', '#e8b088', '#e0aa80'][w.id - 1];
  const shirt = ['#b85c4a', '#5e8ab8', '#e8a83c', '#7a4a9e', '#e86aa8', '#3c9e6a', '#6a7a8a'][w.id - 1];
  // 身體+頭
  ctx.fillStyle = shirt;
  ctx.beginPath(); ctx.ellipse(0, u * 1.55, u * 1.05, u * 1.0, 0, Math.PI, 7); ctx.fill();
  ctx.fillStyle = skin;
  ctx.beginPath(); ctx.arc(0, u * .18, u * .66, 0, 7); ctx.fill();
  // 眼（W2 睡著閉眼；其他看向焗米方向）
  const look = Math.sign(state.cat.x - w.x) * u * .09;
  ctx.fillStyle = '#2c2418';
  if (w.id === 2 && w.state !== 'fed') {
    ctx.strokeStyle = '#2c2418'; ctx.lineWidth = Math.max(2, u * .07);
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * u * .26, u * .12, u * .13, .15 * Math.PI, .85 * Math.PI); ctx.stroke(); }
  } else for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * u * .26 + look, u * .1, u * .085, 0, 7); ctx.fill(); }
  ctx.strokeStyle = '#8a5a3a'; ctx.lineWidth = Math.max(2, u * .06);
  ctx.beginPath(); ctx.arc(0, u * .38, u * .2, .15 * Math.PI, .85 * Math.PI); ctx.stroke();

  if (w.id === 1) { // 阿嬤：灰髮髻+圍裙+煎鍋魚
    ctx.fillStyle = '#d8d8d8'; ctx.beginPath(); ctx.arc(0, -u * .52, u * .34, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff4e0'; ctx.fillRect(-u * .55, u * .85, u * 1.1, u * .8);
    const flip = Math.abs(Math.sin(t * 2.6));
    ctx.fillStyle = '#3a3a42'; ctx.beginPath(); ctx.ellipse(u * 1.35, u * .75, u * .62, u * .2, -.15, 0, 7); ctx.fill();
    ctx.font = `${u * .8}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('🐟', u * 1.35, u * (.55 - flip * .45));
  } else if (w.id === 2) { // 護理師：帽+Zzz+枕頭
    ctx.fillStyle = '#fff'; roundRect(-u * .5, -u * .78, u, u * .42, 4); ctx.fill();
    ctx.fillStyle = '#e84a5a'; ctx.fillRect(-u * .07, -u * .72, u * .14, u * .3); ctx.fillRect(-u * .17, -u * .64, u * .34, u * .14);
    ctx.font = `${u * .75}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('💤', u * 1.25, -u * (.5 + (t % 1.6) / 1.6 * .7));
    ctx.fillStyle = '#cfe0f2'; roundRect(-u * 1.9, u * .55, u * 1.1, u * .6, u * .25); ctx.fill();
  } else if (w.id === 3) { // 小孩：呆毛+書包罐頭
    ctx.strokeStyle = '#4a3428'; ctx.lineWidth = Math.max(2, u * .1);
    ctx.beginPath(); ctx.moveTo(0, -u * .48); ctx.quadraticCurveTo(u * .3, -u * .95, u * .55, -u * .7); ctx.stroke();
    ctx.fillStyle = '#4a7ab8'; roundRect(u * 1.05, u * .7, u * .85, u * .95, 5); ctx.fill();
    ctx.font = `${u * .7}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('🥫', u * 1.48, u * .62);
  } else if (w.id === 4) { // 教練：頭帶+啞鈴
    ctx.fillStyle = '#e84a5a'; ctx.fillRect(-u * .68, -u * .38, u * 1.36, u * .3);
    const lift = Math.sin(t * 3.4) * u * .3;
    for (const s of [-1, 1]) {
      ctx.strokeStyle = skin; ctx.lineWidth = u * .3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s * u * .8, u * 1.0); ctx.lineTo(s * u * 1.55, u * (.55 - lift / u)); ctx.stroke();
      ctx.fillStyle = '#3a3a42';
      ctx.fillRect(s * u * 1.55 - u * .16, u * (.2 - lift / u), u * .32, u * .7);
    }
  } else if (w.id === 5) { // 直播主：環形燈+手機+愛心
    ctx.strokeStyle = '#fff'; ctx.lineWidth = u * .16;
    ctx.beginPath(); ctx.arc(u * 1.55, u * .1, u * .72, 0, 7); ctx.stroke();
    ctx.fillStyle = '#2c2c3a'; roundRect(u * 1.38, -u * .28, u * .34, u * .62, 3); ctx.fill();
    ctx.font = `${u * .65}px sans-serif`; ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) ctx.fillText('❤️', -u * 1.5 + i * u * .5, -u * (.4 + ((t * .7 + i / 3) % 1) * .9));
  } else if (w.id === 6) { // 店員：帽+罐頭塔，貓靠近就抖
    ctx.fillStyle = '#2e7a4e'; ctx.beginPath(); ctx.arc(0, -u * .3, u * .68, Math.PI, 7); ctx.fill();
    ctx.fillRect(-u * .85, -u * .34, u * 1.7, u * .14);
    ctx.font = `${u * .72}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('🥫', u * 1.6, u * 1.15); ctx.fillText('🥫', u * 1.6, u * .45); ctx.fillText('🥫', u * 2.15, u * 1.15);
  } else if (w.id === 7) { // 爺爺：白鬍+茶+老貓+空墊
    ctx.fillStyle = '#e8e8e8';
    ctx.beginPath(); ctx.ellipse(0, u * .62, u * .42, u * .55, 0, 0, 7); ctx.fill();
    ctx.font = `${u * .7}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('🍵', -u * 1.35, u * .95);
    // 老橘貓（花紋深、眼睛清澈，跟焗米不同隻）
    ctx.fillStyle = '#c8742c';
    ctx.beginPath(); ctx.ellipse(u * 1.55, u * 1.05, u * .62, u * .42, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(u * 2.05, u * .72, u * .36, 0, 7); ctx.fill();
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(u * 2.05 + s * u * .3, u * .48); ctx.lineTo(u * 2.05 + s * u * .36, u * .12); ctx.lineTo(u * 2.05 + s * u * .05, u * .4);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#2c4a2c';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(u * 2.05 + s * u * .14, u * .7, u * .055, 0, 7); ctx.fill(); }
    ctx.fillStyle = state.flags.W7_accepted ? '#f39c3c' : '#8a94a8';
    ctx.beginPath(); ctx.ellipse(-u * 1.7, u * 1.35, u * .7, u * .24, 0, 0, 7); ctx.fill(); // 空貓墊
  }
  ctx.restore();
}

function drawBalcony(p, X, Y, S) {
  const x = X(p.x), y = Y(p.y), w = p.w * S;
  ctx.fillStyle = '#6e5040'; ctx.fillRect(x, y, w, S * .3);
  ctx.fillStyle = 'rgba(255,240,200,.4)'; ctx.fillRect(x, y, w, 3);
  ctx.strokeStyle = 'rgba(40,30,36,.4)'; ctx.lineWidth = Math.max(1.5, S * .06);
  ctx.beginPath(); ctx.moveTo(x, y - S * .62); ctx.lineTo(x + w, y - S * .62); ctx.stroke();
  for (let wx = p.x + 1; wx < p.x + p.w; wx += 4) {
    ctx.beginPath(); ctx.moveTo(X(wx), y); ctx.lineTo(X(wx), y - S * .62); ctx.stroke();
  }
}

// 焗米官方 renderer：橘白、不穿衣、兩眼都霧程度不同、歪頭、很吵、愛蹭。
// 外觀色票/霧度只讀 JUMI_TOKENS（jumi-tokens.js，provisional），本檔不寫死。
function drawJumi(X, Y, S) {
  const { coat, face, eyes } = JUMI_TOKENS;
  const c = state.cat, cx = X(c.x), feetY = Y(c.y);
  const running = c.grounded && Math.abs(c.vx) > .5;
  const dance = state.status === 'won';
  const bob = dance ? Math.abs(Math.sin(animT * 9)) * S * .5
    : running ? Math.abs(Math.sin(animT * 16)) * S * .12 : Math.sin(animT * 2.2) * S * .04;
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.ellipse(cx, feetY + 4, S * 1.3, S * .22, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(cx, feetY - bob); ctx.scale(c.face, 1);
  if (c.pose === 'belly' && c.poseT > 0) ctx.rotate(Math.sin(animT * 10) * .55);
  if (c.pose === 'rub' && c.poseT > 0) ctx.translate(Math.sin(animT * 14) * S * .12, 0);
  if (dance) ctx.rotate(Math.sin(animT * 9) * .28);
  if (c.gliding) ctx.rotate(-.18);
  const u = S * 1.3; // 放大：手機首屏一眼找到
  ctx.strokeStyle = coat.limbOrange; ctx.lineWidth = u * .34; ctx.lineCap = 'round';
  const wag = Math.sin(animT * (running || dance ? 11 : 4)) * .35;
  ctx.beginPath(); ctx.moveTo(-u * .95, -u * .75);
  ctx.quadraticCurveTo(-u * 1.9, -u * (1.1 + wag), -u * 1.75, -u * (2 + wag)); ctx.stroke();
  ctx.strokeStyle = coat.cream; ctx.lineWidth = u * .3;
  ctx.beginPath(); ctx.moveTo(-u * 1.82, -u * (1.65 + wag));
  ctx.quadraticCurveTo(-u * 1.85, -u * (1.9 + wag), -u * 1.75, -u * (2 + wag)); ctx.stroke();
  ctx.strokeStyle = coat.limbOrange; ctx.lineWidth = u * .3;
  const swing = running ? Math.sin(animT * 16) * .55 : 0;
  const legs = (c.gliding || dance)
    ? [[.75, -.25, 1.4, .3], [.45, -.2, .85, .55], [-.7, -.25, -1.45, .25], [-.4, -.2, -.9, .55]] // 張牙舞爪
    : [[.68, -.45, .68 + swing, 0], [.4, -.45, .4 - swing, 0], [-.62, -.45, -.62 - swing, 0], [-.9, -.45, -.9 + swing, 0]];
  for (const [x0, y0, x1, y1] of legs) {
    ctx.beginPath(); ctx.moveTo(x0 * u, y0 * u); ctx.lineTo(x1 * u, y1 * u); ctx.stroke();
    ctx.fillStyle = coat.cream;
    ctx.beginPath(); ctx.arc(x1 * u, y1 * u, u * .17, 0, 7); ctx.fill();
  }
  const bodyG = ctx.createLinearGradient(0, -u * 1.6, 0, 0);
  bodyG.addColorStop(0, coat.bodyOrange); bodyG.addColorStop(.62, coat.bodyOrange); bodyG.addColorStop(.78, coat.cream);
  ctx.fillStyle = bodyG;
  ctx.beginPath(); ctx.ellipse(0, -u * .85, u * 1.12, u * .72, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = coat.stripe; ctx.lineWidth = u * .14;
  for (const ox of [-.55, -.15, .25]) { ctx.beginPath(); ctx.arc(ox * u, -u * .85, u * .62, Math.PI * 1.15, Math.PI * 1.55); ctx.stroke(); }
  // 頭：歪頭（tilt pose 歪更多，是在看線索）
  ctx.save(); ctx.translate(u * 1.02, -u * 1.5);
  ctx.rotate((c.pose === 'tilt' && c.poseT > 0 ? -.48 : -.16) + Math.sin(animT * 1.8) * .05);
  ctx.fillStyle = coat.bodyOrange;
  for (const ex of [-.42, .38]) {
    ctx.beginPath();
    ctx.moveTo((ex - .3) * u, -u * .42); ctx.lineTo(ex * u, -u * 1.05); ctx.lineTo((ex + .34) * u, -u * .4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = coat.innerEar;
    ctx.beginPath();
    ctx.moveTo((ex - .14) * u, -u * .48); ctx.lineTo(ex * u, -u * .85); ctx.lineTo((ex + .17) * u, -u * .46);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = coat.bodyOrange;
  }
  const faceG = ctx.createLinearGradient(0, -u * .7, 0, u * .7);
  faceG.addColorStop(0, coat.faceOrange); faceG.addColorStop(.55, coat.faceOrange); faceG.addColorStop(.72, coat.cream);
  ctx.fillStyle = faceG;
  ctx.beginPath(); ctx.arc(0, 0, u * .68, 0, 7); ctx.fill();
  drawGaze(-u * .27, -u * .08, u * .17, eyes.cloudinessDrawLeft);  // 繪製座標 -x 側很霧
  drawGaze(u * .3, -u * .08, u * .17, eyes.cloudinessDrawRight);   // 繪製座標 +x 側小塊霧（兩隻都霧）
  ctx.fillStyle = face.nose;
  ctx.beginPath(); ctx.ellipse(u * .05, u * .22, u * .11, u * .08, 0, 0, 7); ctx.fill();
  if ((c.pose === 'meow' && c.poseT > 0) || dance) {
    ctx.fillStyle = face.mouthInner;
    ctx.beginPath(); ctx.ellipse(u * .08, u * .48, u * .2, u * .26, 0, 0, 7); ctx.fill();
    ctx.fillStyle = face.tongue;
    ctx.beginPath(); ctx.ellipse(u * .08, u * .58, u * .13, u * .1, 0, 0, 7); ctx.fill();
  } else {
    ctx.strokeStyle = face.mouthLine; ctx.lineWidth = u * .06;
    for (const ox of [0, .22]) { ctx.beginPath(); ctx.arc(ox * u, u * .34, u * .14, .15 * Math.PI, .85 * Math.PI); ctx.stroke(); }
  }
  ctx.strokeStyle = face.whisker; ctx.lineWidth = Math.max(1, u * .035);
  for (const sgn of [-1, 1]) for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(sgn * u * .3, u * (.18 + i * .12));
    ctx.lineTo(sgn * u * 1.05, u * (.05 + i * .2));
    ctx.stroke();
  }
  ctx.restore(); ctx.restore();
}
function drawGaze(x, y, r, cloudiness) {
  const { eyes } = JUMI_TOKENS;
  ctx.fillStyle = eyes.iris;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.fillStyle = eyes.pupil;
  ctx.beginPath(); ctx.ellipse(x, y, r * .32, r * .72, 0, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(x, y, r * .1, x, y, r);
  for (const stop of eyes.fogStops) {
    g.addColorStop(stop.at, `rgba(${stop.rgb},${cloudiness * stop.alphaScale})`);
  }
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.fillStyle = eyes.highlight;
  ctx.beginPath(); ctx.arc(x - r * .35, y - r * .4, r * .22, 0, 7); ctx.fill();
}

function drawParticles(X, Y, S) {
  for (const p of particles) {
    const a = 1 - p.t / p.life;
    if (p.kind === 'ring') {
      ctx.strokeStyle = `rgba(255,240,200,${(a * .8).toFixed(2)})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (.5 + p.t * 9) * S, 0, 7); ctx.stroke();
    } else if (p.kind === 'food') {
      const k = p.t / p.life;
      const fx = p.x + (state.cat.x - p.x) * k, fy = p.y + (state.cat.y + 1 - p.y) * k + Math.sin(k * Math.PI) * 1.6;
      ctx.font = `${S * 1.5}px sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(p.icon, X(fx), Y(fy));
    } else {
      ctx.globalAlpha = a;
      ctx.font = `${S * .95}px sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(p.icon, X(p.x), Y(p.y));
      ctx.globalAlpha = 1;
    }
  }
}

let hudCache = '';
function updateHud() {
  const dots = state.windows.map((w) =>
    `<span class="${w.state}">${w.state === 'fed' ? '🐟' : w.state === 'half' ? '❤️' : '●'}</span>`).join('');
  if (dots !== hudCache) { hudCache = dots; $('dots').innerHTML = dots; }
  const target = nearestUnfed();
  const near = started && target &&
    Math.hypot(target.x - state.cat.x, target.y - state.cat.y - .7) <= VERB_RADIUS;
  document.body.classList.toggle('near-window', !!near);
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function hexA(hex, a) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${a.toFixed(2)})`;
}

// ---------- 主迴圈 ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000);
  last = now; animT += dt;
  if (started && state.status === 'playing') {
    step(state, {
      left: input.left, right: input.right, jumpHeld: input.jumpHeld,
      jumpPressed: pressed.jump, meowPressed: pressed.meow,
      rubPressed: pressed.rub, bellyPressed: pressed.belly,
    }, dt);
    pressed.jump = pressed.meow = pressed.rub = pressed.belly = false;
    consumeEvents();
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.t += dt;
    if (p.kind === 'icon') { p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 5 * dt; }
    if (p.t >= p.life) particles.splice(i, 1);
  }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
