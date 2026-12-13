// 《焗米：今晚誰餵我？》灰盒 UI — canvas 渲染 + 輸入 + WebAudio 合成音（無外部檔）
// 單一真相：engine state；UI 只讀 state、送 input、消費 events 做聲光。
import { createState, step, restart, PLATFORMS, TIME_LIMIT } from './engine.js';

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const state = createState();
let started = false;
let muted = false;
let seenEvents = 0;
let animT = 0;
const particles = [];
const input = { left: false, right: false, jumpHeld: false };
const pressed = { jump: false, meow: false, rub: false };

// ---------- 音訊：WebAudio 合成喵 / 鈴 / 琶音 ----------
let AC = null;
function audio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { AC = null; } }
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(f0, f1, dur, type = 'sine', vol = 0.18, delay = 0) {
  const ac = audio(); if (!ac || muted) return;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.05);
}
const sfx = {
  meow() { tone(620, 1180, 0.16, 'sawtooth', 0.07); tone(1180, 560, 0.22, 'sawtooth', 0.07, 0.14); tone(1240, 2360, 0.16, 'triangle', 0.05); },
  bell() { tone(1568, 1568, 0.5, 'sine', 0.14); tone(2093, 2093, 0.35, 'sine', 0.07, 0.02); },
  lit() { [880, 1108, 1318, 1760].forEach((f, i) => tone(f, f, 0.32, 'triangle', 0.14, i * 0.09)); },
  jump() { tone(300, 640, 0.14, 'triangle', 0.08); },
  land() { tone(140, 70, 0.1, 'sine', 0.1); },
  rub() { for (let i = 0; i < 6; i++) tone(90, 70, 0.09, 'sawtooth', 0.05, i * 0.09); }, // 呼嚕
  won() { [660, 880, 1108, 1318, 1760, 2200].forEach((f, i) => tone(f, f, 0.4, 'triangle', 0.15, i * 0.13)); sfx.meow(); },
  lost() { tone(520, 240, 0.7, 'triangle', 0.12); },
  click() { tone(900, 1200, 0.07, 'triangle', 0.1); },
};

// ---------- 輸入：鍵盤 + 觸控（按下立即聲光回饋） ----------
function bindHold(id, on, off) {
  const el = document.getElementById(id);
  const down = (e) => { e.preventDefault(); el.classList.add('down'); on(); };
  const up = (e) => { e.preventDefault(); el.classList.remove('down'); off && off(); };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', up);
}
bindHold('btnLeft', () => { input.left = true; sfx.click(); }, () => { input.left = false; });
bindHold('btnRight', () => { input.right = true; sfx.click(); }, () => { input.right = false; });
bindHold('btnJump', () => { input.jumpHeld = true; pressed.jump = true; },
  () => { input.jumpHeld = false; });
bindHold('btnMeow', () => { pressed.meow = true; sfx.meow(); spawnRing(); });
bindHold('btnRub', () => { pressed.rub = true; sfx.rub(); });

const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};
addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) { input[KEYMAP[e.code]] = true; e.preventDefault(); }
  else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    if (!e.repeat) pressed.jump = true;
    input.jumpHeld = true; e.preventDefault();
  } else if (e.code === 'KeyJ' || e.code === 'KeyF') { if (!e.repeat) { pressed.meow = true; sfx.meow(); spawnRing(); } }
  else if (e.code === 'KeyK' || e.code === 'KeyE') { if (!e.repeat) { pressed.rub = true; sfx.rub(); } }
  else if (e.code === 'Enter' && !started) startGame();
});
addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) input[KEYMAP[e.code]] = false;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') input.jumpHeld = false;
});

// ---------- 流程 ----------
const $ = (id) => document.getElementById(id);
function startGame() {
  audio(); sfx.meow();
  restart(state); seenEvents = 0; particles.length = 0;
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

// ---------- 粒子 ----------
function spawnRing() {
  particles.push({ kind: 'ring', x: state.cat.x, y: state.cat.y + 1, t: 0, life: 0.55 });
}
function spawnSparkle(x, y) {
  for (let i = 0; i < 22; i++) {
    const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 5;
    particles.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 3, t: 0, life: 0.8 + Math.random() * 0.5 });
  }
}
function consumeEvents() {
  for (; seenEvents < state.events.length; seenEvents++) {
    const e = state.events[seenEvents];
    const w = e.windowId ? state.windows.find((x) => x.id === e.windowId) : null;
    if (e.type === 'window-woken') { sfx.bell(); if (w) spawnSparkle(w.x, w.y); }
    else if (e.type === 'window-lit') { sfx.lit(); if (w) spawnSparkle(w.x, w.y); }
    else if (e.type === 'jump') sfx.jump();
    else if (e.type === 'land') sfx.land();
    else if (e.type === 'won') {
      sfx.won();
      $('endTitle').textContent = '今晚有飯吃了！🍚';
      $('endText').textContent = `七扇窗全亮 · 用時 ${state.t.toFixed(0)} 秒 · 喵了 ${state.meows} 聲`;
      $('endOverlay').classList.remove('hidden');
    } else if (e.type === 'lost') {
      sfx.lost();
      $('endTitle').textContent = '天黑了…🌙';
      $('endText').textContent = `亮了 ${state.litCount} / 7 扇窗，飯呢？再喵一次！`;
      $('endOverlay').classList.remove('hidden');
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

const stars = Array.from({ length: 90 }, (_, i) => ({
  x: (i * 37.7) % 100, y: 14 + ((i * 53.3) % 12), r: 0.6 + (i % 3) * 0.5, p: i * 1.7,
}));

function draw() {
  const W = innerWidth, H = innerHeight;
  const aspect = W / H;
  const viewW = aspect >= 1.5 ? 56 : aspect >= 1 ? 46 : 26;
  const scale = W / viewW;
  const camX = Math.max(0, Math.min(100 - viewW, state.cat.x - viewW / 2));
  const groundY = H * (aspect < 1 ? 0.74 : 0.88); // 世界 y=0 的螢幕位置
  const X = (wx) => (wx - camX) * scale;
  const Y = (wy) => groundY - wy * scale;
  const S = scale; // 1 世界單位 = S px
  const dusk = started ? Math.min(1, state.t / TIME_LIMIT) : 0.15;

  // 天空：將夜漸層，隨時間變暗
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, mix('#2b3a6e', '#0d1230', dusk));
  sky.addColorStop(0.55, mix('#7a5a8e', '#2a2450', dusk));
  sky.addColorStop(0.85, mix('#ff9e5f', '#6e3a5e', dusk));
  sky.addColorStop(1, mix('#ffc98a', '#3a2a4e', dusk));
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

  // 星星 + 月亮
  for (const st of stars) {
    const a = 0.25 + 0.75 * dusk * (0.6 + 0.4 * Math.sin(animT * 2 + st.p));
    ctx.fillStyle = `rgba(255,250,220,${a.toFixed(2)})`;
    ctx.beginPath(); ctx.arc(X(st.x), Y(st.y), st.r, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#f7ead0';
  ctx.beginPath(); ctx.arc(W * 0.88, H * 0.13, Math.max(16, S * 1.1), 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(210,190,160,0.55)';
  for (const [ox, oy, r] of [[-0.3, -0.2, 0.22], [0.35, 0.3, 0.3], [0.1, -0.45, 0.16]]) {
    ctx.beginPath(); ctx.arc(W * 0.88 + ox * S, H * 0.13 + oy * S, Math.max(3, r * S), 0, 7); ctx.fill();
  }

  // 遠景屋頂剪影
  ctx.fillStyle = 'rgba(24,28,58,0.75)';
  ctx.beginPath(); ctx.moveTo(0, Y(0));
  for (let i = 0; i <= 10; i++) {
    const wx = i * 10, hh = 15 + ((i * 7) % 5);
    ctx.lineTo(X(wx), Y(hh)); ctx.lineTo(X(wx + 5), Y(hh + 1.6)); ctx.lineTo(X(wx + 10), Y(hh));
  }
  ctx.lineTo(W, Y(0)); ctx.closePath(); ctx.fill();

  // 大樓立面（庭院剖面主牆）
  const bx = X(7), bw = 92 * S, by = Y(19.6), bh = 19.6 * S;
  const wall = ctx.createLinearGradient(0, by, 0, by + bh);
  wall.addColorStop(0, mix('#8a5f52', '#4e3a44', dusk));
  wall.addColorStop(1, mix('#6e4a42', '#382c38', dusk));
  ctx.fillStyle = wall; ctx.fillRect(bx, by, bw, bh);
  // 磚紋
  ctx.strokeStyle = 'rgba(0,0,0,0.13)'; ctx.lineWidth = 1;
  for (let wy = 1; wy < 19.6; wy += 1.1) {
    ctx.beginPath(); ctx.moveTo(bx, Y(wy)); ctx.lineTo(bx + bw, Y(wy)); ctx.stroke();
  }
  // 屋頂
  ctx.fillStyle = mix('#4a3350', '#241c38', dusk);
  ctx.beginPath();
  ctx.moveTo(bx - 1.2 * S, by); ctx.lineTo(bx + bw / 2, by - 2.4 * S); ctx.lineTo(bx + bw + 1.2 * S, by);
  ctx.closePath(); ctx.fill();
  // 裝飾暗窗（非目標，讓樓有生活感）
  for (let fx = 13; fx < 97; fx += 8) for (let fy = 4.6; fy < 19; fy += 3) {
    if (state.windows.some((w) => Math.abs(w.x - fx) < 4 && Math.abs(w.y - fy) < 2)) continue;
    ctx.fillStyle = ((fx * 7 + fy * 13) % 5 < 2) ? 'rgba(255,205,120,0.5)' : 'rgba(30,40,70,0.65)';
    roundRect(X(fx - 1.1), Y(fy + 1.1), 2.2 * S, 2.2 * S, 0.25 * S); ctx.fill();
  }

  // 目標窗 ×7
  for (const w of state.windows) drawWindow(w, X, Y, S);

  // 陽台平台
  for (const p of PLATFORMS) if (p.kind === 'balcony') drawBalcony(p, X, Y, S);

  // 地面庭院
  const gy = Y(0);
  const gnd = ctx.createLinearGradient(0, gy, 0, H);
  gnd.addColorStop(0, mix('#5e7a52', '#2e4038', dusk));
  gnd.addColorStop(1, mix('#3e5a3a', '#1c2c26', dusk));
  ctx.fillStyle = gnd; ctx.fillRect(0, gy, W, H - gy);
  ctx.fillStyle = 'rgba(255,240,200,0.16)'; ctx.fillRect(0, gy, W, 3);
  // 石板路
  ctx.fillStyle = 'rgba(220,200,170,0.35)';
  for (let wx = 2; wx < 100; wx += 6) {
    ctx.beginPath(); ctx.ellipse(X(wx), gy + S * 0.55, S * 1.9, S * 0.34, 0, 0, 7); ctx.fill();
  }
  drawPond(X, Y, S);
  drawTree(X(3.5), gy, S);
  drawLamp(X(48), gy, S); drawLamp(X(84), gy, S);

  // 引導：最近未亮窗的呼吸光圈（不用文字）
  if (started && state.status === 'playing') {
    const target = state.windows.filter((w) => w.state !== 'lit')
      .sort((a, b) => Math.hypot(a.x - state.cat.x, a.y - state.cat.y) -
                      Math.hypot(b.x - state.cat.x, b.y - state.cat.y))[0];
    if (target) {
      const r = (2.6 + Math.sin(animT * 3.2) * 0.35) * S;
      ctx.strokeStyle = 'rgba(255,215,106,0.75)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(target.x), Y(target.y), r, 0, 7); ctx.stroke();
    }
  }

  drawCat(X, Y, S);
  drawParticles(X, Y, S);
  updateHud();
}

function drawWindow(w, X, Y, S) {
  const cx = X(w.x), cy = Y(w.y), ww = 3.4 * S, wh = 3.4 * S;
  const flick = w.state === 'woken' ? 0.75 + 0.25 * Math.sin(animT * 14 + w.id) : 1;
  if (w.state !== 'dark') { // 光暈
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, ww * 1.7);
    g.addColorStop(0, `rgba(255,205,110,${0.5 * flick})`);
    g.addColorStop(1, 'rgba(255,205,110,0)');
    ctx.fillStyle = g; ctx.fillRect(cx - ww * 1.7, cy - ww * 1.7, ww * 3.4, ww * 3.4);
  }
  // 窗框 + 玻璃
  ctx.fillStyle = '#3a2c28'; roundRect(cx - ww / 2 - 4, cy - wh / 2 - 4, ww + 8, wh + 8, 6); ctx.fill();
  const glass = ctx.createLinearGradient(0, cy - wh / 2, 0, cy + wh / 2);
  if (w.state === 'dark') { glass.addColorStop(0, '#2c3a5e'); glass.addColorStop(1, '#1a2440'); }
  else if (w.state === 'woken') { glass.addColorStop(0, '#c98a4a'); glass.addColorStop(1, '#8a5a30'); }
  else { glass.addColorStop(0, '#ffe9a8'); glass.addColorStop(1, '#ffb85e'); }
  ctx.fillStyle = glass; roundRect(cx - ww / 2, cy - wh / 2, ww, wh, 4); ctx.fill();
  // 窗簾
  ctx.fillStyle = w.state === 'dark' ? 'rgba(120,90,110,0.8)' : 'rgba(190,90,80,0.75)';
  const curtain = w.state === 'dark' ? ww * 0.42 : ww * 0.2;
  ctx.fillRect(cx - ww / 2, cy - wh / 2, curtain, wh);
  ctx.fillRect(cx + ww / 2 - curtain, cy - wh / 2, curtain, wh);
  // 住戶剪影（醒了才探頭，不講人話）
  if (w.state !== 'dark') {
    const bob = Math.sin(animT * 2.4 + w.id * 2) * S * 0.08;
    ctx.fillStyle = 'rgba(60,36,28,0.92)';
    ctx.beginPath(); ctx.arc(cx, cy + S * 0.35 + bob, S * 0.62, 0, 7); ctx.fill(); // 頭
    ctx.beginPath(); ctx.ellipse(cx, cy + wh / 2, S * 0.95, S * 0.8, 0, Math.PI, 7); ctx.fill(); // 肩
    if (w.state === 'lit') { // 遞出魚罐頭
      ctx.fillStyle = '#d84a3a';
      roundRect(cx + S * 0.75, cy + S * 0.55 + bob, S * 0.62, S * 0.5, 3); ctx.fill();
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath(); ctx.ellipse(cx + S * 1.06, cy + S * 0.8 + bob, S * 0.2, S * 0.11, 0, 0, 7); ctx.fill();
    }
  }
  // 十字窗格
  ctx.strokeStyle = 'rgba(58,44,40,0.9)'; ctx.lineWidth = Math.max(2, S * 0.12);
  ctx.beginPath();
  ctx.moveTo(cx, cy - wh / 2); ctx.lineTo(cx, cy + wh / 2);
  ctx.moveTo(cx - ww / 2, cy); ctx.lineTo(cx + ww / 2, cy);
  ctx.stroke();
  // 窗台花盆
  ctx.fillStyle = '#a85a3a';
  ctx.beginPath();
  ctx.moveTo(cx - ww * 0.32, cy + wh / 2 + 4); ctx.lineTo(cx + ww * 0.32, cy + wh / 2 + 4);
  ctx.lineTo(cx + ww * 0.24, cy + wh / 2 + S * 0.55); ctx.lineTo(cx - ww * 0.24, cy + wh / 2 + S * 0.55);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#4e8a4a';
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath(); ctx.arc(cx + i * S * 0.42, cy + wh / 2 + 2, S * 0.3, 0, 7); ctx.fill();
  }
}

function drawBalcony(p, X, Y, S) {
  const x = X(p.x), y = Y(p.y), w = p.w * S;
  ctx.fillStyle = '#7a5a48'; ctx.fillRect(x, y, w, S * 0.42); // 板
  ctx.fillStyle = 'rgba(255,240,200,0.35)'; ctx.fillRect(x, y, w, 3);
  ctx.strokeStyle = 'rgba(40,30,36,0.85)'; ctx.lineWidth = Math.max(2, S * 0.09);
  ctx.beginPath(); ctx.moveTo(x, y - S * 0.95); ctx.lineTo(x + w, y - S * 0.95); ctx.stroke();
  for (let wx = p.x + 0.8; wx < p.x + p.w; wx += 1.6) {
    ctx.beginPath(); ctx.moveTo(X(wx), y); ctx.lineTo(X(wx), y - S * 0.95); ctx.stroke();
  }
  // 盆栽
  for (const off of [1.6, p.w - 1.6]) {
    ctx.fillStyle = '#4e8a4a';
    ctx.beginPath(); ctx.arc(X(p.x + off), y - S * 0.35, S * 0.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#a85a3a'; ctx.fillRect(X(p.x + off) - S * 0.32, y - S * 0.3, S * 0.64, S * 0.3);
  }
}

function drawPond(X, Y, S) {
  const cx = X(60), cy = Y(0) + S * 0.85;
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, S * 8);
  g.addColorStop(0, '#7ec8d8'); g.addColorStop(0.7, '#3a7a9e'); g.addColorStop(1, '#2a5a7e');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(cx, cy, S * 8, S * 1.05, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const rr = ((animT * 0.5 + i / 3) % 1);
    ctx.globalAlpha = 0.5 * (1 - rr);
    ctx.beginPath(); ctx.ellipse(cx - S * 3, cy, S * (1 + rr * 3), S * 0.16 * (1 + rr), 0, 0, 7); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // 魚跳出水面
  const ph = (animT % 3.2) / 3.2;
  if (ph < 0.28) {
    const fx = cx + S * 2.5, fy = cy - Math.sin(ph / 0.28 * Math.PI) * S * 1.5;
    ctx.save(); ctx.translate(fx, fy); ctx.rotate((ph / 0.28 - 0.5) * 1.6);
    ctx.fillStyle = '#ff9e5f';
    ctx.beginPath(); ctx.ellipse(0, 0, S * 0.55, S * 0.24, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-S * 0.5, 0); ctx.lineTo(-S * 0.95, -S * 0.32); ctx.lineTo(-S * 0.95, S * 0.32); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawTree(x, gy, S) {
  ctx.fillStyle = '#4a3828';
  ctx.beginPath();
  ctx.moveTo(x - S * 0.4, gy); ctx.quadraticCurveTo(x, gy - S * 4, x + S * 0.25, gy - S * 6.5);
  ctx.lineTo(x + S * 0.75, gy - S * 6.5); ctx.quadraticCurveTo(x + S * 0.6, gy - S * 3, x + S * 0.5, gy);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#33543a';
  for (const [ox, oy, r] of [[0, -7.6, 2.4], [-1.7, -6.6, 1.8], [1.8, -6.8, 1.9], [0.2, -9.2, 1.9]]) {
    ctx.beginPath(); ctx.arc(x + ox * S, gy + oy * S, r * S, 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,190,120,0.25)';
  ctx.beginPath(); ctx.arc(x + S * 0.8, gy - S * 8.2, S * 1.6, 0, 7); ctx.fill();
}

function drawLamp(x, gy, S) {
  ctx.strokeStyle = '#2c2c3a'; ctx.lineWidth = Math.max(3, S * 0.16);
  ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x, gy - S * 3.6); ctx.stroke();
  const g = ctx.createRadialGradient(x, gy - S * 3.8, 2, x, gy - S * 3.8, S * 2.2);
  g.addColorStop(0, 'rgba(255,220,150,0.85)'); g.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, gy - S * 3.8, S * 2.2, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(x, gy - S * 3.8, S * 0.34, 0, 7); ctx.fill();
}

// 焗米：橘白、不穿衣、兩眼都霧（程度不同）、歪頭、很吵
function drawCat(X, Y, S) {
  const c = state.cat;
  const cx = X(c.x), feetY = Y(c.y);
  const running = c.grounded && Math.abs(c.vx) > 0.5;
  const bob = running ? Math.abs(Math.sin(animT * 16)) * S * 0.12 : Math.sin(animT * 2.2) * S * 0.04;
  // 影子
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(cx, Y(0) + 4, S * 1.05, S * 0.2, 0, 0, 7); ctx.fill();

  ctx.save();
  ctx.translate(cx, feetY - bob);
  ctx.scale(c.face, 1);
  if (c.pose === 'rub' && c.poseT > 0) ctx.rotate(Math.sin(animT * 10) * 0.5); // 翻肚打滾
  if (c.gliding) ctx.rotate(-0.18);
  const u = S; // 單位
  // 尾巴（搖）
  ctx.strokeStyle = '#e8862e'; ctx.lineWidth = u * 0.34; ctx.lineCap = 'round';
  const wag = Math.sin(animT * (running ? 10 : 4)) * 0.35;
  ctx.beginPath();
  ctx.moveTo(-u * 0.95, -u * 0.75);
  ctx.quadraticCurveTo(-u * 1.9, -u * (1.1 + wag), -u * 1.75, -u * (2.0 + wag));
  ctx.stroke();
  ctx.strokeStyle = '#fff4e0'; ctx.lineWidth = u * 0.3;
  ctx.beginPath();
  ctx.moveTo(-u * 1.82, -u * (1.65 + wag));
  ctx.quadraticCurveTo(-u * 1.85, -u * (1.9 + wag), -u * 1.75, -u * (2.0 + wag));
  ctx.stroke();
  // 腿（跑步擺動 / 滑翔張牙舞爪）
  ctx.strokeStyle = '#e8862e'; ctx.lineWidth = u * 0.3;
  const legSwing = running ? Math.sin(animT * 16) * 0.55 : 0;
  const legs = c.gliding
    ? [[0.75, -0.25, 1.35, 0.35], [0.45, -0.2, 0.8, 0.55], [-0.7, -0.25, -1.4, 0.3], [-0.4, -0.2, -0.85, 0.55]]
    : [[0.68, -0.45, 0.68 + legSwing, 0], [0.4, -0.45, 0.4 - legSwing, 0],
       [-0.62, -0.45, -0.62 - legSwing, 0], [-0.9, -0.45, -0.9 + legSwing, 0]];
  for (const [x0, y0, x1, y1] of legs) {
    ctx.beginPath(); ctx.moveTo(x0 * u, y0 * u); ctx.lineTo(x1 * u, y1 * u); ctx.stroke();
    ctx.fillStyle = '#fff4e0';
    ctx.beginPath(); ctx.arc(x1 * u, y1 * u, u * 0.17, 0, 7); ctx.fill(); // 白襪
  }
  // 身體：橘背白肚
  const bodyG = ctx.createLinearGradient(0, -u * 1.6, 0, 0);
  bodyG.addColorStop(0, '#f39c3c'); bodyG.addColorStop(0.62, '#f39c3c'); bodyG.addColorStop(0.78, '#fff4e0');
  ctx.fillStyle = bodyG;
  ctx.beginPath(); ctx.ellipse(0, -u * 0.85, u * 1.12, u * 0.72, 0, 0, 7); ctx.fill();
  // 背上條紋
  ctx.strokeStyle = 'rgba(180,95,25,0.8)'; ctx.lineWidth = u * 0.14;
  for (const ox of [-0.55, -0.15, 0.25]) {
    ctx.beginPath(); ctx.arc(ox * u, -u * 0.85, u * 0.62, Math.PI * 1.15, Math.PI * 1.55); ctx.stroke();
  }
  // 頭：歪頭看世界
  ctx.save();
  ctx.translate(u * 1.02, -u * 1.5);
  ctx.rotate(-0.16 + Math.sin(animT * 1.8) * 0.05);
  // 耳朵
  ctx.fillStyle = '#f39c3c';
  for (const [ex, flip] of [[-0.42, -1], [0.38, 1]]) {
    ctx.beginPath();
    ctx.moveTo((ex - 0.3) * u, -u * 0.42); ctx.lineTo(ex * u, -u * 1.05); ctx.lineTo((ex + 0.34) * u, -u * 0.4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f7b8a0';
    ctx.beginPath();
    ctx.moveTo((ex - 0.14) * u, -u * 0.48); ctx.lineTo(ex * u, -u * 0.85); ctx.lineTo((ex + 0.17) * u, -u * 0.46);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f39c3c';
  }
  // 臉：橘上白下
  const faceG = ctx.createLinearGradient(0, -u * 0.7, 0, u * 0.7);
  faceG.addColorStop(0, '#f7a844'); faceG.addColorStop(0.55, '#f7a844'); faceG.addColorStop(0.72, '#fff4e0');
  ctx.fillStyle = faceG;
  ctx.beginPath(); ctx.arc(0, 0, u * 0.68, 0, 7); ctx.fill();
  // 眼睛：兩隻都霧，程度不同（左眼很霧、右眼小塊霧）— 不可修好
  drawCloudyEye(-u * 0.27, -u * 0.08, u * 0.17, 0.92);
  drawCloudyEye(u * 0.3, -u * 0.08, u * 0.17, 0.45);
  // 鼻 + 嘴（喵的時候張大）
  ctx.fillStyle = '#e87a8a';
  ctx.beginPath(); ctx.ellipse(u * 0.05, u * 0.22, u * 0.11, u * 0.08, 0, 0, 7); ctx.fill();
  if (c.pose === 'meow' && c.poseT > 0) {
    ctx.fillStyle = '#7a2c34';
    ctx.beginPath(); ctx.ellipse(u * 0.08, u * 0.48, u * 0.2, u * 0.26, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#f28a9a';
    ctx.beginPath(); ctx.ellipse(u * 0.08, u * 0.58, u * 0.13, u * 0.1, 0, 0, 7); ctx.fill();
  } else {
    ctx.strokeStyle = '#8a5a3a'; ctx.lineWidth = u * 0.06;
    ctx.beginPath(); ctx.arc(u * 0.0, u * 0.34, u * 0.14, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(u * 0.22, u * 0.34, u * 0.14, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  }
  // 鬍鬚
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1, u * 0.035);
  for (const sgn of [-1, 1]) for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(sgn * u * 0.3, u * (0.18 + i * 0.12));
    ctx.lineTo(sgn * u * 1.05, u * (0.05 + i * 0.2));
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
}

function drawCloudyEye(x, y, r, cloudiness) {
  // 虹膜底色 + 霧面覆蓋：cloudiness 越高越霧白
  ctx.fillStyle = '#7a9a5e';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.fillStyle = '#2c2418';
  ctx.beginPath(); ctx.ellipse(x, y, r * 0.32, r * 0.72, 0, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  g.addColorStop(0, `rgba(235,242,248,${cloudiness})`);
  g.addColorStop(0.7, `rgba(205,222,235,${cloudiness * 0.85})`);
  g.addColorStop(1, `rgba(180,205,225,${cloudiness * 0.45})`);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.4, r * 0.22, 0, 7); ctx.fill();
}

function drawParticles(X, Y, S) {
  for (const p of particles) {
    const a = 1 - p.t / p.life;
    if (p.kind === 'ring') {
      ctx.strokeStyle = `rgba(255,240,200,${(a * 0.8).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (0.5 + p.t * 9) * S, 0, 7); ctx.stroke();
    } else {
      ctx.fillStyle = `rgba(255,215,106,${a.toFixed(2)})`;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), Math.max(2, S * 0.14), 0, 7); ctx.fill();
    }
  }
}

let hudCache = '';
function updateHud() {
  const dots = state.windows.map((w) =>
    `<span class="${w.state === 'lit' ? 'on' : 'off'}" style="color:${w.state === 'lit' ? '#ffd76a' : '#8a94b8'}">●</span>`).join('');
  if (dots !== hudCache) { hudCache = dots; $('dots').innerHTML = dots; }
  $('duskFill').style.width = `${Math.max(0, 100 * (1 - state.t / TIME_LIMIT))}%`;
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function mix(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
}

// ---------- 主迴圈 ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  animT += dt;
  if (started && state.status === 'playing') {
    step(state, {
      left: input.left, right: input.right,
      jumpHeld: input.jumpHeld,
      jumpPressed: pressed.jump, meowPressed: pressed.meow, interactPressed: pressed.rub,
    }, dt);
    pressed.jump = pressed.meow = pressed.rub = false;
    consumeEvents();
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.t += dt;
    if (p.kind === 'spark') { p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 6 * dt; }
    if (p.t >= p.life) particles.splice(i, 1);
  }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
