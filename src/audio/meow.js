/* src/audio/meow.js — 由單檔 cat-city/index.html 第 525-541 行機械切出，未重構邏輯。
 * 職責：WebAudio 合成喵聲與靜音開關。
 * 依賴：boot 的 $。
 * 不做什麼：不載外部音檔、不管遊戲狀態。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* ===== 聲音：合成喵 ===== */
let audioCtx=null,muted=false;
function meowSound(pitch,vol){
 if(muted)return;
 try{audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();
  const t=audioCtx.currentTime,o=audioCtx.createOscillator(),g=audioCtx.createGain();
  o.type='sawtooth';const f=520*(pitch||1);
  o.frequency.setValueAtTime(f*0.7,t);o.frequency.exponentialRampToValueAtTime(f*1.5,t+0.09);
  o.frequency.exponentialRampToValueAtTime(f*0.55,t+0.32);
  const fl=audioCtx.createBiquadFilter();fl.type='bandpass';fl.frequency.value=1100*(pitch||1);fl.Q.value=2.2;
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(0.16*(vol||1),t+0.05);
  g.gain.exponentialRampToValueAtTime(0.001,t+0.36);
  o.connect(fl).connect(g).connect(audioCtx.destination);o.start(t);o.stop(t+0.4);
 }catch(e){}
}
$('#soundBtn').onclick=()=>{muted=!muted;$('#soundBtn').textContent=muted?'🔇':'🔊'};
