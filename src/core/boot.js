/* src/core/boot.js — 由單檔 cat-city/index.html 第 98-103 行機械切出，未重構邏輯。
 * 職責：strict模式、$ / clamp / seeded rnd / rr / pick、WORLD/HALF 常數。
 * 依賴：無（第一支載入）。
 * 不做什麼：不建場景、不碰 DOM 內容、不啟動遊戲。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict';
const $=s=>document.querySelector(s), clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
let seed=20261213; const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff};
const rr=(a,b)=>a+rnd()*(b-a), pick=a=>a[Math.floor(rnd()*a.length)];
const WORLD=520, HALF=WORLD/2;
