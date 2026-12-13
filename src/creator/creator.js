/* src/creator/creator.js — 由單檔 cat-city/index.html 第 423-524 行機械切出，未重構邏輯。
 * 職責：捏貓選項表、family 狀態、預覽貓、creator UI 渲染與事件。
 * 依賴：models 的 buildCat/buildDog/buildHuman、city 的 scene、audio 的 meowSound（僅點擊時呼叫，載入順序在後亦可）。
 * 不做什麼：不進城、不 spawn 居民、不跑主迴圈。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* ===== 捏貓選項 ===== */
const FURS=[['橘',0xf08a3c],['奶油',0xf2d8a8],['黑',0x35302e],['白',0xf7f3ea],['灰',0x9aa3ab],['棕',0x8a5a3a],['粉灰',0xd8b8b0],['藍灰',0x7e97ad]];
const BELLIES=[['白',0xffffff],['奶油',0xfdf0d5],['粉',0xfbd8dd],['同色',null]];
const PATTERNS=[['純色','solid'],['虎斑','tabby'],['斑點','spots'],['賓士','tuxedo'],['三花','calico'],['眼罩','patch']];
const EARS=[['尖耳','point'],['摺耳','fold'],['圓耳','round']];
const TAILS=[['長尾','long'],['普通','normal'],['短尾','short'],['蓬尾','fluffy']];
const SIZES=[['小隻',0.82],['普通',1],['大隻',1.22],['巨貓',1.45]];
const EYES=[['琥珀',0xd88a1e],['綠',0x3f9e4d],['藍',0x3a7bd8],['金',0xf2c14e],['異色',0x8a5fd8]];
const VOICES=[['吵死人',1.5],['奶音',1.9],['低沉',0.75],['普通',1.1]];
const TRAITS=[['📣超吵','loud'],['🍗超餓','hungry'],['😴超懶','lazy'],['💨超瘋','wild'],['🫣膽小','shy'],['💛親人','friendly'],['👑地頭','boss'],['🕵️好奇','curious']];
const SHADES=[['原色',1],['淺',1.25],['深',0.72],['霧',0.9],['亮',1.45]];
const PUPILS=[['圓瞳',1],['細瞳',0.45],['大瞳',1.5],['星星眼',1.25]];
const WHISKERS=[['長鬍',1.5],['普通',1],['短鬍',0.55],['無鬍',0]];
const CAT_NAMES=['小橘','阿福','奶茶','布丁','麻糬','豆花','黑糖','雪球','阿虎','咪咪','柚子','芝麻'];
function defaultCfg(){return{name:pick(CAT_NAMES),fur:pick(FURS)[1],belly:0xffffff,pattern:pick(PATTERNS)[1],
 ear:pick(EARS)[1],tail:pick(TAILS)[1],size:1,eye:pick(EYES)[1],voice:1.1,shade:1,pupil:1,whisker:1,traits:['loud','hungry']}}
let family=[Object.assign(defaultCfg(),{name:'小橘',fur:0xf08a3c,pattern:'tabby'})];
try{const saved=JSON.parse(localStorage.getItem('cat-city-family')||'null');
 if(saved&&saved.length)family=saved}catch(e){}
function sanitizeFamily(arr){
 if(!Array.isArray(arr))return null;
 const out=arr.slice(0,3).map(c=>{if(!c||typeof c!=='object')return null;
  const d=defaultCfg();
  d.name=String(c.name||'貓').replace(/[<>&"'`]/g,'').slice(0,6)||'貓';
  for(const k of['fur','belly','eye'])if(Number.isFinite(c[k]))d[k]=c[k]&0xffffff;
  if(PATTERNS.some(p=>p[1]===c.pattern))d.pattern=c.pattern;
  if(EARS.some(p=>p[1]===c.ear))d.ear=c.ear;
  if(TAILS.some(p=>p[1]===c.tail))d.tail=c.tail;
  d.size=clamp(Number(c.size)||1,0.6,1.6);d.voice=clamp(Number(c.voice)||1.1,0.5,2.2);
  d.shade=clamp(Number(c.shade)||1,0.5,1.6);d.pupil=clamp(Number(c.pupil)||1,0.3,1.8);
  d.whisker=clamp(Number(c.whisker??1),0,1.8);
  d.traits=Array.isArray(c.traits)?c.traits.filter(t=>TRAITS.some(x=>x[1]===t)).slice(0,2):['loud'];
  return d}).filter(Boolean);
 return out.length?out:null;
}
try{const saved2=sanitizeFamily(family);if(saved2)family=saved2}catch(e){}
try{const q=new URLSearchParams(location.search).get('cat');
 if(q){const parsed=sanitizeFamily(JSON.parse(decodeURIComponent(escape(atob(q)))));
  if(parsed)family=parsed}}catch(e){}
let editIdx=0, playing=false;

/* 預覽貓站在廣場 */
let preview=null;
function disposeGroup(g){g.traverse(o=>{if(o.geometry)o.geometry.dispose()})}
function refreshPreview(){
 if(preview){scene.remove(preview);disposeGroup(preview)}
 preview=buildCat(family[editIdx]);preview.scale.multiplyScalar(1.3);preview.position.set(-9,0,14);preview.rotation.y=0.4;
 scene.add(preview);
}
function chipRow(label,items,get,set,isSwatch){
 const row=document.createElement('div');row.className='row';
 row.innerHTML='<b>'+label+'</b>';
 const box=document.createElement('div');box.className='chips';
 items.forEach(([txt,val])=>{
  const b=document.createElement('button');b.className='chip'+(isSwatch?' sw':'');
  b.textContent=txt;
  if(isSwatch&&val)b.style.background='#'+val.toString(16).padStart(6,'0');
  if(get()===val)b.classList.add('on');
  b.onclick=()=>{set(val);refreshPreview();renderCreator();meowSound(family[editIdx].voice,0.5)};
  box.appendChild(b)});
 row.appendChild(box);return row;
}
function renderCreator(){
 const combos=8*4*6*3*4*4*5*4*5*4*4*28;
 const cn=$('#comboN');if(cn)cn.textContent='🎲 '+combos.toLocaleString()+' 種捏法，每隻都不一樣';
 const cfg=family[editIdx];
 const tabs=$('#famTabs');tabs.innerHTML='';
 family.forEach((f,i)=>{const b=document.createElement('button');
  b.className='ftab'+(i===editIdx?' on':'');b.textContent='🐱 '+f.name;
  b.onclick=()=>{editIdx=i;refreshPreview();renderCreator()};tabs.appendChild(b)});
 if(family.length<3){const b=document.createElement('button');b.className='ftab add';
  b.textContent='＋ 加家人';b.onclick=()=>{family.push(defaultCfg());editIdx=family.length-1;
   refreshPreview();renderCreator()};tabs.appendChild(b)}
 if(family.length>1){const b=document.createElement('button');b.className='ftab';
  b.textContent='✕';b.style.flex='0 0 52px';b.onclick=()=>{family.splice(editIdx,1);
   editIdx=0;refreshPreview();renderCreator()};tabs.appendChild(b)}
 $('#nameIn').value=cfg.name;
 const rows=$('#optRows');rows.innerHTML='';
 rows.appendChild(chipRow('毛色',FURS,()=>cfg.fur,v=>cfg.fur=v,true));
 rows.appendChild(chipRow('肚子',BELLIES,()=>cfg.belly,v=>cfg.belly=v||cfg.fur,true));
 rows.appendChild(chipRow('花紋',PATTERNS,()=>cfg.pattern,v=>cfg.pattern=v));
 rows.appendChild(chipRow('耳朵',EARS,()=>cfg.ear,v=>cfg.ear=v));
 rows.appendChild(chipRow('尾巴',TAILS,()=>cfg.tail,v=>cfg.tail=v));
 rows.appendChild(chipRow('體型',SIZES,()=>cfg.size,v=>cfg.size=v));
 rows.appendChild(chipRow('眼睛',EYES,()=>cfg.eye,v=>cfg.eye=v,true));
 rows.appendChild(chipRow('叫聲',VOICES,()=>cfg.voice,v=>cfg.voice=v));
 rows.appendChild(chipRow('毛色調',SHADES,()=>cfg.shade||1,v=>cfg.shade=v));
 rows.appendChild(chipRow('瞳孔',PUPILS,()=>cfg.pupil||1,v=>cfg.pupil=v));
 rows.appendChild(chipRow('鬍鬚',WHISKERS,()=>cfg.whisker??1,v=>cfg.whisker=v));
 const trow=document.createElement('div');trow.className='row';trow.innerHTML='<b>個性</b>';
 const tbox=document.createElement('div');tbox.className='chips';
 TRAITS.forEach(([txt,val])=>{const b=document.createElement('button');
  b.className='chip'+(cfg.traits.includes(val)?' on':'');b.textContent=txt;
  b.onclick=()=>{if(cfg.traits.includes(val))cfg.traits=cfg.traits.filter(t=>t!==val);
   else{if(cfg.traits.length>=2)cfg.traits.shift();cfg.traits.push(val)}
   renderCreator()};tbox.appendChild(b)});
 trow.appendChild(tbox);rows.appendChild(trow);
}
$('#nameIn').addEventListener('input',e=>{family[editIdx].name=e.target.value||'貓';renderCreator()});
$('#diceBtn').onclick=()=>{const n=family[editIdx].name;family[editIdx]=defaultCfg();family[editIdx].name=n;
 refreshPreview();renderCreator();meowSound(family[editIdx].voice,1)};
