/* src/sim/actions.js — 由單檔 cat-city/index.html 第 748-1000 行機械切出，未重構邏輯。
 * 職責：互動 doAction、建造、AI導演、大喵連鎖、點選目標/地圖點選、搖桿+鍵盤輸入。
 * 依賴：entities/hud/creator/audio/city 全部全域。
 * 不做什麼：不跑居民自主 AI（sim/ai.js）、不跑主迴圈。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* ===== 互動 ===== */
function nearest(list,x,z,maxD){let best=null,bd=maxD||1e9;
 for(const e of list){const d=Math.hypot(e.x-x,e.z-z);if(d<bd){bd=d;best=e}}return best}
function doAction(p,intent){
 const t=intent.target;
 if(intent.kind==='go'){toast('🐾 '+p.name+' 出發！')}
 if(intent.kind==='eatFood'&&t&&foods.includes(t)){
  scene.remove(t.grp);foods=foods.filter(f=>f!==t);
  p.needs.hunger=clamp(p.needs.hunger+42,0,100);p.needs.fun=clamp(p.needs.fun+8,0,100);
  stats.meals++;say(p,'😋',2);meowSound(p.cfg.voice,.8);toast('🍗 '+p.name+' 吃飽了！');
  setTimeout(()=>{const poi=pick(POIS.filter(q=>q.type==='food'));
   spawnFood(poi.x+rr(-9,9),poi.z+rr(-9,9))},4000);
 }
 if(intent.kind==='beg'&&t){
  const friendly=p.cfg.traits.includes('friendly')?0.25:0;
  if(rnd()<0.62+friendly+t.rel/300){spawnFood(p.x+rr(-2,2),p.z+rr(2,4));
   t.rel=clamp(t.rel+6,-100,100);say(t,'🍗',2);say(p,'💛',2);
   toast('🍗 '+t.name+' 給了食物！');addIntent({kind:'eatFood',emoji:'🍗',target:foods[foods.length-1]});
  }else{say(t,'🙅',1.6);say(p,'🥺',1.6);toast('🥺 '+t.name+' 現在沒空…換個人討！')}
 }
 if(intent.kind==='befriend'&&t){
  if(t.friendCD&&simT<t.friendCD){say(t,'💭',1.6);toast('💛 '+t.name+' 想先自己待一下，換隻貓交朋友');return}
  t.friendCD=simT+20;
  const before=t.rel;
  const gain=rr(14,26)*Math.exp(-Math.max(before,0)/45); /* 好感遞減，刷不滿 */
  t.rel=clamp(t.rel+gain,-100,100);
  p.needs.social=clamp(p.needs.social+26,0,100);p.needs.fun=clamp(p.needs.fun+14,0,100);
  say(t,'💛',2.2);say(p,'💛',2.2);meowSound(t.cfg.voice||1.2,.7);
  if(before<40&&t.rel>=40){stats.friends++;toast('💛 跟 '+t.name+' 變朋友了！全城朋友 '+stats.friends);rumorSpread(t,4)}
  else toast('💛 '+t.name+' 好感 '+Math.round(t.rel));
  if(t.isJumi&&t.rel>=60)ticker('焗米跟 '+p.name+' 變麻吉了，全城都知道！');
 }
 if(intent.kind==='share'&&t){
  if(p.needs.hunger>35){p.needs.hunger-=22;t.rel=clamp(t.rel+30*Math.exp(-Math.max(t.rel,0)/50),-100,100);
   p.needs.social=clamp(p.needs.social+30,0,100);say(t,'😋',2.2);say(p,'💛',2.2);
   toast('🐟 分食物給 '+t.name+'，感情大增！')}
  else toast('🍗 你自己都餓了，先找飯！');
 }
 if(intent.kind==='chase'&&t){
  t.state='flee';t.timer=3;t.tx=t.x+rr(-40,40);t.tz=t.z+rr(-40,40);
  p.needs.fun=clamp(p.needs.fun+24,0,100);p.needs.energy=clamp(p.needs.energy-10,0,100);
  stats.chaos++;say(t,'💨',2);say(p,'😼',2);toast('💨 追逐戰！混亂+1');
 }
 if(intent.kind==='napWith'&&t){p.act='sleep';p.actT=4;t.act='sleep';t.actT=4;
  p.needs.energy=clamp(p.needs.energy+45,0,100);t.rel=clamp(t.rel+12,-100,100);
  say(p,'💤',3);say(t,'💤',3);toast('💤 跟 '+t.name+' 一起睡')}
 if(intent.kind==='poi'&&t){
  if(t.type==='food'){const f=nearest(foods,t.x,t.z,26);
   if(f)addIntent({kind:'eatFood',emoji:'🍗',target:f});
   else{spawnFood(t.x+rr(-3,3),t.z+rr(-3,3));
    addIntent({kind:'eatFood',emoji:'🍗',target:foods[foods.length-1]});
    toast(t.emoji+' '+t.name+' 老闆丟出食物！')}}
  if(t.type==='nap'){p.act='sleep';p.actT=5;p.needs.energy=clamp(p.needs.energy+55,0,100);
   say(p,'💤',3.4);toast('😴 在'+t.name+'睡飽了')}
  if(t.type==='scratch'){p.act='dance';p.actT=2.4;p.needs.fun=clamp(p.needs.fun+30,0,100);
   p.needs.territory=clamp(p.needs.territory+16,0,100);say(p,'🐾',2);toast('🌳 抓抓！這棵樹是我的')}
  if(t.type==='drink'){p.needs.clean=clamp(p.needs.clean+18,0,100);p.needs.fun=clamp(p.needs.fun+12,0,100);
   say(p,'💧',2);toast('💧 喝水玩水！')}
  if(t.type==='fun'){p.act='dance';p.actT=3;p.needs.fun=clamp(p.needs.fun+38,0,100);
   stats.chaos++;say(p,'🎉',2.4);toast(t.emoji+' '+t.name+' 超好玩！')}
  if(t.type==='mark')claimMark(p,t);
 }
 renderNeeds();
}
function claimMark(p,t){
 p.act='tilt';p.actT=1.6;
 if(!t.claimed){t.claimed=true;stats.marks++;
  p.needs.territory=clamp(p.needs.territory+30,0,100);
  say(p,'🚩',2.4);toast('🚩 佔領 '+t.name+'！地盤 '+stats.marks+'/'+POIS.filter(q=>q.type==='mark').length);
  ticker(p.name+' 佔領了'+t.name+'，地頭貓焗米表示關注');
  if(stats.marks>=4)ticker('全城都在談 '+p.name+'，新的地頭貓誕生了？');
 }else toast('🚩 '+t.name+' 已經是你的地盤');
 renderNeeds();
}
/* ===== 建造：蓋貓窩變成全城新地點 ===== */
let houses=[];
function buildHouse(p){
 if(houses.length>=12){toast('🏠 全城已經12個窩了，地頭貓都羨慕');return}
 if(stats.marks<1&&houses.length>=1){toast('🚩 先佔一個地盤，才能蓋更多窩');return}
 const x=clamp(p.x+4,-244,244),z=clamp(p.z+4,-244,224);
 const g=new THREE.Group();g.position.set(x,0,z);
 box(g,3.8,2.5,3.6,0,1.25,0,pick(PALETTE));
 const roof=new THREE.Mesh(new THREE.ConeGeometry(3.1,1.8,4),M(0xd83a2e));
 roof.position.y=3.4;roof.rotation.y=Math.PI/4;roof.castShadow=true;g.add(roof);
 box(g,1.4,1.7,0.3,0,0.85,1.85,0x5a3a22);
 scene.add(g);colliders.push({x,z,hw:2.6,hd:2.4});
 const poi={name:p.name+'的窩',emoji:'🏠',x:x+4,z,type:'nap',claimed:true};
 poi.sprite=emojiSprite('🏠',3.4);poi.sprite.position.set(poi.x,6,poi.z);scene.add(poi.sprite);
 POIS.push(poi);houses.push(poi);
 p.needs.territory=clamp(p.needs.territory+22,0,100);p.needs.energy=clamp(p.needs.energy+10,0,100);
 say(p,'🏠',2.4);meowSound(p.cfg.voice,1);
 toast('🏠 蓋好 '+poi.name+'！全城窩 '+houses.length+'/12');
 ticker(p.name+' 在'+districtAt(x,z).name+'蓋了新窩，鄰居貓都來看');
 renderNeeds();
}
/* ===== AI導演：事件自己發生，城市自己演 ===== */
let directorT=38;
const DIRECTOR_EVENTS=[
 ()=>{for(let i=0;i<7;i++){const poi=pick(POIS.filter(q=>q.type==='food'));
   spawnFood(poi.x+rr(-12,12),poi.z+rr(-12,12))}
  ticker('🐟 魚市場大豐收！食物滿街，貓群暴動');toast('🐟 魚雨來了！快去吃')},
 ()=>{gulls.forEach(g=>g.flee=6);stats.chaos+=3;
  ticker('🕊️ 海鷗大軍掠過夜市，攤販尖叫');toast('🕊️ 海鷗來襲！')},
 ()=>{dogs.forEach(d=>{d.state='flee';d.timer=5;d.tx=d.x+rr(-70,70);d.tz=d.z+rr(-70,70)});
  ticker('🐶 狗狗遊行被貓群嚇跑，全城笑翻');toast('🐶 狗跑了，貓贏了')},
 ()=>{if(jumi){jumi.state='come';jumi.timer=10;ticker('👑 焗米巡城，聽說要來找你');toast('👑 焗米來巡城了')}},
 ()=>{npcCats.slice(1,14).forEach(e=>{e.state='walk';const poi=pick(POIS);e.tx=poi.x;e.tz=poi.z});
  ticker('🐱 貓群大遷徙，整條街都是貓');toast('🐱 貓群出動！')},
 ()=>{humans.slice(0,10).forEach(h=>spawnFood(h.x+rr(-3,3),h.z+rr(-3,3)));
  ticker('🍗 好心人類大放送，街上都是食物');toast('🍗 人類請客！')},
];
function directorEvent(force){
 pick(DIRECTOR_EVENTS)();directorT=rr(42,78);
}
function rumorSpread(source,amount){
 let n=0;
 for(const e of npcCats){if(e!==source&&Math.hypot(e.x-source.x,e.z-source.z)<52){
  e.rel=clamp(e.rel+amount,-100,100);n++}}
 if(n>=5)ticker('👂 謠言傳開了：'+source.name+' 說你是好貓，'+n+'隻貓都聽到了');
 return n;
}
/* 大喵衝擊波 */
const shockwaves=[];
function spawnShockwave(x,z,R){
 const ring=new THREE.Mesh(new THREE.RingGeometry(0.92,1,40),
  new THREE.MeshBasicMaterial({color:0xffd84d,transparent:true,opacity:0.85,side:THREE.DoubleSide,depthWrite:false}));
 ring.rotation.x=-Math.PI/2;ring.position.set(x,0.6,z);scene.add(ring);
 shockwaves.push({ring,t:0,R});
}
/* 大喵連鎖 */
let meowCD=0,meowFatigue=0;
function bigMeow(){
 if(!playing||meowCD>0)return;
 meowFatigue=Math.min(6,meowFatigue+1);
 meowCD=2.4+meowFatigue*1.1; /* 連續狂喵冷卻拉長，degenerate無效 */
 const p=players[activeIdx];
 meowSound(p.cfg.voice,1.4);say(p,'📣',1.6);spawnShockwave(p.x,p.z,36);
 if(navigator.vibrate)navigator.vibrate(60);
 const loud=(p.cfg.traits.includes('loud')?1.5:1)/(1+meowFatigue*0.16)*(p.needs.hunger<20?0.55:1), R=36*loud;
 p.needs.hunger=clamp(p.needs.hunger-1.6,0,100); /* 吵也要吃飯 */
 let chain=0;
 for(const e of npcCats){const d=Math.hypot(e.x-p.x,e.z-p.z);
  if(d<R){chain++;setTimeout(()=>{say(e,'📣',1.6);meowSound(e.cfg.voice||1.2,.5)},d*22);
   if(e.isJumi){e.state='come';e.tx=p.x;e.tz=p.z;e.timer=8}}}
 for(const h of humans){const d=Math.hypot(h.x-p.x,h.z-p.z);
  if(d<R){chain++;say(h,'😲',1.6);
   if(rnd()<0.4){spawnFood(h.x+rr(-3,3),h.z+rr(-3,3));say(h,'🍗',2)}}}
 for(const g of gulls){if(Math.hypot(g.cx-p.x,g.cz-p.z)<R+16){g.flee=4;chain++}}
 for(const d of dogs){if(Math.hypot(d.x-p.x,d.z-p.z)<R){d.state='flee';d.timer=3;
  d.tx=d.x+rr(-50,50);d.tz=d.z+rr(-50,50);say(d,'😱',1.8);chain++}}
 const dName=districtAt(p.x,p.z).name;
 if(bigMeow._d===dName&&simT-(bigMeow._t||0)<45)bigMeow._k=(bigMeow._k||0)+1;else bigMeow._k=0;
 bigMeow._d=dName;bigMeow._t=simT;
 const chaosGain=Math.max(0,Math.round(chain/4*Math.pow(0.55,bigMeow._k)));
 stats.chaos+=chaosGain;
 if(bigMeow._k>=2)toast('📣 這區已經吵翻了，換區吵才有混亂值');
 toast('📣 喵！！連鎖 '+chain+' 個反應！混亂 '+stats.chaos);
 if(chain>=14)ticker(p.name+' 一聲喵吵醒半個'+districtAt(p.x,p.z).name+'！');
 renderNeeds();
}
$('#meow').onclick=bigMeow;
document.querySelectorAll('.act').forEach(b=>b.onclick=()=>{
 const p=players[activeIdx];if(!p)return;const a=b.dataset.act;
 if(a==='eat'){const f=nearest(foods,p.x,p.z,999);
  if(f)addIntent({kind:'eatFood',emoji:'🍗',target:f,x:f.x,z:f.z});
  else{const poi=nearest(POIS.filter(q=>q.type==='food'),p.x,p.z,999);
   addIntent({kind:'poi',emoji:'🍗',target:poi,x:poi.x,z:poi.z})}}
 if(a==='nap'){const poi=nearest(POIS.filter(q=>q.type==='nap'),p.x,p.z,999);
  addIntent({kind:'poi',emoji:'😴',target:poi,x:poi.x,z:poi.z})}
 if(a==='groom'){p.act='belly';p.actT=2.6;p.needs.clean=clamp(p.needs.clean+42,0,100);
  p.needs.fun=clamp(p.needs.fun+10,0,100);say(p,'🫧',2);renderNeeds()}
 if(a==='mark'){const poi=nearest(POIS.filter(q=>q.type==='mark'&&!q.claimed),p.x,p.z,999)
   ||nearest(POIS.filter(q=>q.type==='mark'),p.x,p.z,999);
  addIntent({kind:'poi',emoji:'🚩',target:poi,x:poi.x,z:poi.z})}
 if(a==='tilt'){p.act='tilt';p.actT=2.2;
  const f=nearest(foods,p.x,p.z,90),c=nearest(npcCats,p.x,p.z,90);
  toast(f?'🫣 歪頭看…那邊有食物的味道！':c?'🫣 歪頭看…'+c.name+' 在那邊':'🫣 歪頭看…城市好大');
  say(p,'👀',2)}
 if(a==='zoom'){p.zoomT=3.2;say(p,'💨',2);stats.chaos++;meowSound(p.cfg.voice,1)}
 if(a==='call'){players.forEach((f,i)=>{if(i!==activeIdx){f.followT=14;say(f,'🐾',1.6)}});
  toast('📣 家人集合！')}
 if(a==='build'){buildHouse(p)}
 if(a==='edit'){playing=false;editIdx=activeIdx;$('#creator').classList.remove('hidden');
  $('#bottom').classList.add('hidden');$('#map').classList.add('hidden');$('#top').classList.add('hidden');$('#ticker').classList.add('hidden');
  refreshPreview();renderCreator();$('#startBtn').textContent='🐾 回到全城！'}
});

/* 點選目標 */
const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
let downAt=null;
$('#cv').addEventListener('pointerdown',e=>{downAt=[e.clientX,e.clientY,performance.now()]});
$('#cv').addEventListener('pointerup',e=>{
 if(!playing||!downAt)return;
 if(Math.hypot(e.clientX-downAt[0],e.clientY-downAt[1])>14)return;
 pointer.set(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1);
 ray.setFromCamera(pointer,camera);
 const hits=ray.intersectObjects(scene.children,true);
 for(const h of hits){
  let o=h.object;
  if(o.userData.food){const f=o.userData.food;
   addIntent({kind:'eatFood',emoji:'🍗',target:f,x:f.x,z:f.z});toast('🍗 去吃！');return}
  if(o.userData.entity){const t=o.userData.entity;
   if(t.isPlayer){activeIdx=players.indexOf(t);queue=[];renderFamily();renderQueue();return}
   openTargetSheet(t);return}
  if(o===ground){addIntent({kind:'go',emoji:'🐾',x:h.point.x,z:h.point.z});return}
 }
});
function openTargetSheet(t){
 const p=players[activeIdx];
 if(t.kind==='human'){
  openSheet(t.cfg.role+' '+t.name+'（好感'+Math.round(t.rel)+'）',[
   {emoji:'🥺',label:'討飯',sub:'裝可憐',fn:()=>addIntent({kind:'beg',emoji:'🥺',target:t})},
   {emoji:'💛',label:'蹭蹭交朋友',fn:()=>addIntent({kind:'befriend',emoji:'💛',target:t})},
   {emoji:'📣',label:'對他大喵',fn:()=>{addIntent({kind:'go',emoji:'📣',x:t.x,z:t.z});setTimeout(bigMeow,900)}},
  ]);return;
 }
 if(t.kind==='dog'){
  openSheet('🐶 汪汪',[
   {emoji:'💨',label:'追他',fn:()=>addIntent({kind:'chase',emoji:'💨',target:t})},
   {emoji:'📣',label:'喵嚇他',fn:()=>{addIntent({kind:'go',emoji:'📣',x:t.x,z:t.z});setTimeout(bigMeow,700)}},
  ]);return;
 }
 openSheet((t.isJumi?'👑 ':'🐱 ')+t.name+(t.isJumi?'（地頭貓）':'')+' 好感'+Math.round(t.rel),[
  {emoji:'💛',label:'交朋友',fn:()=>addIntent({kind:'befriend',emoji:'💛',target:t})},
  {emoji:'🐟',label:'分食物',sub:'感情大增',fn:()=>addIntent({kind:'share',emoji:'🐟',target:t})},
  {emoji:'💨',label:'追逐玩',fn:()=>addIntent({kind:'chase',emoji:'💨',target:t})},
  {emoji:'😴',label:'一起睡',fn:()=>addIntent({kind:'napWith',emoji:'😴',target:t})},
 ]);
}
/* 地圖點選：去全城任何地方 */
$('#map').addEventListener('pointerdown',e=>{
 if(!playing)return;e.stopPropagation();
 const r=e.target.getBoundingClientRect();
 const x=(e.clientX-r.left)/r.width*WORLD-HALF, z=(e.clientY-r.top)/r.height*WORLD-HALF;
 addIntent({kind:'go',emoji:'🗺️',x,z});
 toast('🗺️ 前往 '+districtAt(x,z).name);
});
/* 搖桿+鍵盤 */
let joyVec=null;const keys={};
const joy=$('#joy'),stick=$('#stick');
function joyMove(e){const r=joy.getBoundingClientRect();
 let dx=e.clientX-(r.left+r.width/2),dy=e.clientY-(r.top+r.height/2);
 const d=Math.hypot(dx,dy),max=r.width/2-8;
 if(d>max){dx*=max/d;dy*=max/d}
 stick.style.left=(r.width/2-26+dx)+'px';stick.style.top=(r.height/2-26+dy)+'px';
 joyVec=d>9?[dx/max,dy/max]:null}
joy.addEventListener('pointerdown',e=>{joy.setPointerCapture(e.pointerId);joyMove(e)});
joy.addEventListener('pointermove',e=>{if(e.buttons)joyMove(e)});
joy.addEventListener('pointerup',()=>{joyVec=null;stick.style.left='';stick.style.top=''});
addEventListener('keydown',e=>{keys[e.key.toLowerCase()]=true;
 if(e.key===' '){e.preventDefault();bigMeow()}});
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
