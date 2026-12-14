// 《今晚誰餵我？》場景 slice：天空/立面/庭院，純繪製、零狀態。
// 從 ui.js 拆出守 40KiB 預算；參數由 ui.js 每幀傳入。
export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
const rr = roundRect;

export function drawBackdrop(ctx, { W, H, S, camX, animT, groundY }) {
// 月亮光暈 + 慢雲（視差 0.15）
const moonG = ctx.createRadialGradient(W * .9, H * .1, 4, W * .9, H * .1, S * 4.2);
moonG.addColorStop(0, 'rgba(247,234,208,.5)'); moonG.addColorStop(1, 'rgba(247,234,208,0)');
ctx.fillStyle = moonG; ctx.fillRect(W * .9 - S * 4.2, H * .1 - S * 4.2, S * 8.4, S * 8.4);
ctx.fillStyle = '#f7ead0';
ctx.beginPath(); ctx.arc(W * .9, H * .1, Math.max(15, S), 0, 7); ctx.fill();
ctx.fillStyle = 'rgba(84,70,110,.34)';
for (let i = 0; i < 5; i++) {
  const cxp = ((i * 263 - camX * S * .15 + animT * 4) % (W + 260)) - 130, cyp = H * (.06 + (i % 3) * .07);
  ctx.beginPath();
  ctx.ellipse(cxp, cyp, S * 2.6, S * .62, 0, 0, 7);
  ctx.ellipse(cxp + S * 1.6, cyp + S * .18, S * 1.8, S * .5, 0, 0, 7);
  ctx.fill();
}
// 遠景屋頂剪影（視差 0.35，填天空與大樓之間的空）
ctx.fillStyle = 'rgba(38,34,66,.8)';
const horizon = groundY - 11.2 * S;
ctx.beginPath(); ctx.moveTo(0, horizon + 3 * S);
for (let i = 0; i <= 10; i++) {
  const px = i / 10 * W, ph = horizon + ((i * 37) % 3) * S * .8;
  ctx.lineTo(px, ph); ctx.lineTo(px + W / 20, ph);
}
ctx.lineTo(W, horizon + 3 * S); ctx.closePath(); ctx.fill();
for (let i = 0; i < 70; i++) { // 星星
  const sx = ((i * 137.5) % 100) / 100 * W, sy = ((i * 89.3) % 45) / 100 * H;
  ctx.fillStyle = `rgba(255,250,220,${.35 + .4 * Math.abs(Math.sin(animT * 1.5 + i))})`;
  ctx.beginPath(); ctx.arc(sx, sy, 1.6, 0, 7); ctx.fill();
}
}

export function drawFacade(ctx, { X, Y, S, animT, by }) {
  const roundRect = (x, y, w, h, r) => rr(ctx, x, y, w, h, r);
// 屋頂水塔 + 天線紅燈（頂樓窗的舞台）
ctx.fillStyle = '#4a3a52';
ctx.fillRect(X(38), by - 2.6 * S, 3.4 * S, 2.6 * S);
ctx.beginPath(); ctx.moveTo(X(37.7), by - 2.6 * S); ctx.lineTo(X(39.7), by - 3.6 * S); ctx.lineTo(X(41.7), by - 2.6 * S); ctx.closePath(); ctx.fill();
ctx.strokeStyle = '#2c2438'; ctx.lineWidth = Math.max(2, S * .09);
ctx.beginPath(); ctx.moveTo(X(63), by - 1.2 * S); ctx.lineTo(X(63), by - 4.4 * S); ctx.stroke();
if (Math.sin(animT * 2.4) > 0) { ctx.fillStyle = '#ff5a5a'; ctx.beginPath(); ctx.arc(X(63), by - 4.5 * S, S * .17, 0, 7); ctx.fill(); }
// 立面生活感：冷氣機、水管、晾衣（確定性位置，不搶目標窗）
for (const [ax, ay] of [[31, 2.2], [66, 5.2], [36, 8.2], [71, 2.2], [58, 8.2]]) {
  ctx.fillStyle = '#9aa4ae'; roundRect(X(ax), Y(ay + .9), 2.1 * S, .95 * S, 3); ctx.fill();
  ctx.strokeStyle = 'rgba(40,46,56,.55)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(X(ax + .62), Y(ay + .42), S * .3, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(X(ax + 1.25), Y(ay + .68)); ctx.lineTo(X(ax + 1.95), Y(ay + .68));
  ctx.moveTo(X(ax + 1.25), Y(ay + .42)); ctx.lineTo(X(ax + 1.95), Y(ay + .42)); ctx.stroke();
}
ctx.strokeStyle = 'rgba(52,40,36,.65)'; ctx.lineWidth = Math.max(2, S * .13);
for (const px of [14.5, 85.5]) { ctx.beginPath(); ctx.moveTo(X(px), Y(12.8)); ctx.lineTo(X(px), Y(0)); ctx.stroke(); }
ctx.strokeStyle = 'rgba(255,247,232,.5)'; ctx.lineWidth = 1.6;
ctx.beginPath(); ctx.moveTo(X(40), Y(6.9)); ctx.lineTo(X(60), Y(6.55)); ctx.stroke();
const laundry = ['#e86aa8', '#7ec8e8', '#ffd76a', '#fff4e0', '#8ae8a8'];
laundry.forEach((col, i) => {
  const lx = 42 + i * 3.6, sway = Math.sin(animT * 1.7 + i * 1.3) * S * .14;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(X(lx), Y(6.86 - i * .06));
  ctx.lineTo(X(lx + 2.2), Y(6.82 - i * .06));
  ctx.lineTo(X(lx + 2.2) + sway, Y(5.95 - i * .06));
  ctx.lineTo(X(lx) + sway, Y(5.95 - i * .06));
  ctx.closePath(); ctx.fill();
});

// 大門 + 藤蔓 + 海報（左右空牆的生活感）
for (const doorX of [10.5, 89.5]) {
  ctx.fillStyle = '#4a3428'; roundRect(X(doorX - 1.5), Y(2.9), 3 * S, 2.9 * S, 6); ctx.fill();
  ctx.fillStyle = 'rgba(255,205,120,.75)'; roundRect(X(doorX - 1.1), Y(2.55), 2.2 * S, .8 * S, 4); ctx.fill();
  ctx.fillStyle = '#ffd76a'; ctx.beginPath(); ctx.arc(X(doorX + 1.05), Y(1.35), S * .13, 0, 7); ctx.fill();
  ctx.fillStyle = '#5e8a52';
  ctx.beginPath(); ctx.ellipse(X(doorX - 2.1), Y(.45), S * .75, S * .5, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(X(doorX + 2.1), Y(.4), S * .65, S * .45, 0, 0, 7); ctx.fill();
}
for (const vineX of [16.8, 83.2]) {
  ctx.strokeStyle = 'rgba(74,122,66,.8)'; ctx.lineWidth = Math.max(2, S * .09);
  ctx.beginPath(); ctx.moveTo(X(vineX), Y(0));
  for (let vy = 1; vy <= 9; vy++) ctx.lineTo(X(vineX + Math.sin(vy * 1.4) * .55), Y(vy));
  ctx.stroke();
  ctx.fillStyle = 'rgba(96,150,80,.9)';
  for (let i = 0; i < 14; i++) {
    const vy = .6 + i * .62, vx = vineX + Math.sin(vy * 1.4) * .55 + (i % 2 ? .5 : -.5);
    ctx.beginPath(); ctx.ellipse(X(vx), Y(vy), S * .34, S * .2, i, 0, 7); ctx.fill();
  }
}
for (const [px2, py2, col] of [[13.2, 3.6, '#e86aa8'], [86.8, 6.6, '#7ec8e8']]) {
  ctx.fillStyle = '#fff4e0'; ctx.fillRect(X(px2), Y(py2 + 1.5), 1.7 * S, 1.5 * S);
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(px2 + .85), Y(py2 + .85), S * .42, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(60,44,36,.7)';
  ctx.fillRect(X(px2 + .25), Y(py2 + .32), 1.2 * S, S * .11);
  ctx.fillRect(X(px2 + .25), Y(py2 + .14), .85 * S, S * .11);
}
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
}

export function drawCourtyard(ctx, { X, S, W, H, groundY, animT, windows }) {
// 地面庭院：石板路、魚池、草叢花、窗下光池（brief 的庭院剖面）
const gnd = ctx.createLinearGradient(0, groundY, 0, H);
gnd.addColorStop(0, '#4e6a48'); gnd.addColorStop(1, '#2e4630');
ctx.fillStyle = gnd; ctx.fillRect(0, groundY, W, H - groundY);
ctx.fillStyle = 'rgba(255,240,200,.18)'; ctx.fillRect(0, groundY, W, 3);
for (const w of windows) { // 已餵窗的光灑到地上
  if (w.state === 'unfed') continue;
  const pool = ctx.createRadialGradient(X(w.x), groundY + S * .5, 2, X(w.x), groundY + S * .5, S * 4.4);
  pool.addColorStop(0, w.state === 'fed' ? 'rgba(255,205,110,.4)' : 'rgba(255,205,110,.18)');
  pool.addColorStop(1, 'rgba(255,205,110,0)');
  ctx.fillStyle = pool;
  ctx.beginPath(); ctx.ellipse(X(w.x), groundY + S * .5, S * 4.4, S * .85, 0, 0, 7); ctx.fill();
}
ctx.fillStyle = 'rgba(216,204,182,.34)'; // 石板
for (let i = 0; i < 26; i++) {
  const sx = 3 + i * 3.8 + ((i * 29) % 10) / 6;
  ctx.beginPath(); ctx.ellipse(X(sx), groundY + S * (.55 + (i % 3) * .5), S * 1.05, S * .24, 0, 0, 7); ctx.fill();
}
// 魚池（前景，貓在池邊跑）
const pondX = X(50), pondY = groundY + S * 1.65;
ctx.fillStyle = '#8a7a64';
ctx.beginPath(); ctx.ellipse(pondX, pondY, S * 8.6, S * 1.05, 0, 0, 7); ctx.fill();
const pondG = ctx.createLinearGradient(0, pondY - S, 0, pondY + S);
pondG.addColorStop(0, '#3a6a8a'); pondG.addColorStop(1, '#22465e');
ctx.fillStyle = pondG;
ctx.beginPath(); ctx.ellipse(pondX, pondY, S * 8.1, S * .88, 0, 0, 7); ctx.fill();
ctx.strokeStyle = 'rgba(200,230,255,.45)'; ctx.lineWidth = 1.6;
for (let i = 0; i < 3; i++) {
  const rr = ((animT * .35 + i / 3) % 1);
  ctx.beginPath(); ctx.ellipse(pondX - S * 3 + i * S * 3, pondY, S * (0.5 + rr * 1.6), S * (0.12 + rr * .34), 0, 0, 7); ctx.stroke();
}
ctx.font = `${S * .8}px sans-serif`; ctx.textAlign = 'center';
ctx.fillText('🐟', pondX + Math.sin(animT * .8) * S * 4.6, pondY + S * .28);
// 草叢 + 小花（確定性偽隨機）
for (let i = 0; i < 60; i++) {
  const gx = ((i * 173) % 1000) / 10, gy = groundY + S * (.3 + ((i * 71) % 20) / 9);
  if (gx > 41 && gx < 59 && gy > pondY - S * .8) continue;
  ctx.strokeStyle = i % 4 ? 'rgba(90,140,84,.85)' : 'rgba(120,170,100,.9)';
  ctx.lineWidth = Math.max(1.4, S * .05);
  ctx.beginPath();
  ctx.moveTo(X(gx), gy); ctx.lineTo(X(gx) - S * .14, gy - S * .42);
  ctx.moveTo(X(gx), gy); ctx.lineTo(X(gx) + S * .05, gy - S * .52);
  ctx.moveTo(X(gx), gy); ctx.lineTo(X(gx) + S * .2, gy - S * .38);
  ctx.stroke();
  if (i % 7 === 0) { ctx.fillStyle = ['#ff9ec8', '#ffd76a', '#fff4e0'][i % 3]; ctx.beginPath(); ctx.arc(X(gx), gy - S * .55, S * .11, 0, 7); ctx.fill(); }
}
}
