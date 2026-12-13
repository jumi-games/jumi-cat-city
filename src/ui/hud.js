/* src/ui/hud.js — 由單檔 cat-city/index.html 第 707-747 行機械切出，未重構邏輯。
 * 職責：toast/ticker、family/needs/queue 渲染、sheet、addIntent。
 * 依賴：entities 的 players/queue/stats、creator 的 family/playing、audio。
 * 不做什麼：不執行互動結果（那是 actions）、不跑主迴圈。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* ===== UI ===== */
let toastT=null;
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('on');
 clearTimeout(toastT);toastT=setTimeout(()=>el.classList.remove('on'),2600)}
function ticker(msg){$('#ticker').textContent='📰 '+msg}
function renderFamily(){
 const box=$('#family');box.innerHTML='';
 players.forEach((p,i)=>{const b=document.createElement('button');
  b.className='face'+(i===activeIdx?' on':'');
  b.innerHTML='<span>🐱</span>';b.appendChild(document.createTextNode(p.name));
  b.onclick=()=>{activeIdx=i;queue=[];renderFamily();renderQueue();meowSound(p.cfg.voice,.7)};
  box.appendChild(b)});
}
function renderNeeds(){
 const p=players[activeIdx];if(!p)return;
 $('#needs').innerHTML=NEEDS.map(([k,e,label])=>{
  const v=Math.round(clamp(p.needs[k],0,100));
  return '<div class="need'+(v<28?' low':'')+'"><label><span>'+e+label+'</span><span>'+v+'</span></label>'+
   '<div class="bar"><i style="width:'+v+'%"></i></div></div>'}).join('');
 $('#score').textContent='🐾 朋友'+stats.friends+' 地盤'+stats.marks+' 窩'+houses.length+' 全城貓'+(POP_N+npcCats.length);
}
function renderQueue(){
 $('#queue').innerHTML='';
 queue.forEach((q,i)=>{const b=document.createElement('button');b.className='q';
  b.textContent=q.emoji;b.title='取消';
  b.onclick=()=>{queue.splice(i,1);renderQueue()};$('#queue').appendChild(b)});
}
function addIntent(intent){
 if(queue.length>=4){toast('佇列滿了！先做完這4件喵');return}
 queue.push(intent);renderQueue();
}
function openSheet(title,opts){
 const sh=$('#sheet');sh.className='hud on';
 sh.innerHTML='<h3>'+title+'<button id="sheetX">✕</button></h3><div class="opts"></div>';
 sh.querySelector('#sheetX').onclick=()=>sh.classList.remove('on');
 const box=sh.querySelector('.opts');
 opts.forEach(o=>{const b=document.createElement('button');b.className='opt';
  b.innerHTML='<span>'+o.emoji+'</span>'+o.label+(o.sub?'<small>'+o.sub+'</small>':'');
  b.onclick=()=>{sh.classList.remove('on');o.fn()};box.appendChild(b)});
}
