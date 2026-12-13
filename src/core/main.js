/* src/core/main.js — 由單檔 cat-city/index.html 第 1084-1225 行機械切出，未重構邏輯。
 * 職責：地圖繪製、主迴圈 loop、日夜/相機、開始/分享、初始化與 window.__catCity 測試介面。
 * 依賴：前面全部 slice。分享已移除主站 core 依賴，改 clipboard fallback；分享 URL 改用目前頁面。
 * 不做什麼：不定義新玩法邏輯。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* 地圖 */
const mapCtx=$('#map').getContext('2d');
function drawMap(){
 const g=mapCtx,S=264/WORLD,X=v=>(v+HALF)*S;
 g.fillStyle='#3d5a3a';g.fillRect(0,0,264,264);
 for(const d of DISTRICTS){g.fillStyle='#'+d.tint.toString(16).padStart(6,'0');
  g.globalAlpha=.55;g.beginPath();g.arc(X(d.x),X(d.z),d.r*S,0,7);g.fill()}
 g.globalAlpha=1;g.strokeStyle='#00000044';g.lineWidth=3;
 for(let v=-234;v<=234;v+=52){g.beginPath();g.moveTo(X(v),0);g.lineTo(X(v),264);g.stroke();
  g.beginPath();g.moveTo(0,X(v));g.lineTo(264,X(v));g.stroke()}
 g.fillStyle='#3a8fd8';g.fillRect(0,X(238),264,264-X(238));
 for(const p of POIS){g.fillStyle=p.claimed?'#ffd84d':'#ffffff';
  g.beginPath();g.arc(X(p.x),X(p.z),3.4,0,7);g.fill()}
 g.fillStyle='#ffb03a';g.beginPath();g.arc(X(jumi.x),X(jumi.z),5.5,0,7);g.fill();
 g.strokeStyle='#fff';g.lineWidth=2;g.stroke();
 players.forEach((p,i)=>{g.fillStyle=i===activeIdx?'#ffffff':'#a8e6ff';
  g.beginPath();g.arc(X(p.x),X(p.z),i===activeIdx?6:4.5,0,7);g.fill();
  g.strokeStyle='#10243b';g.lineWidth=2;g.stroke()});
}
/* 主迴圈 */
let lastT=performance.now(),simT=0,mapT=0,needT=0,lastDistrict='',frameN=0;
function loop(now){
 requestAnimationFrame(loop);
 if(window.__dollhouseActive){lastT=now;return} /* 娃娃屋前景時城市退背景，不燒 GPU */
 const dt=Math.min(0.05,(now-lastT)/1000);lastT=now;simT+=dt;
 if(meowCD>0)meowCD-=dt; if(meowFatigue>0)meowFatigue=Math.max(0,meowFatigue-dt*0.22);
 /* 日夜 */
 if(playing){dayT+=dt*2.2;if(dayT>=1440){dayT-=1440;dayN++;ticker('新的一天！全城貓都餓了');
   [...players,...npcCats].forEach(e=>{e.age=(e.age||1)+0.25;
    const st=e.age<1?'幼貓':e.age<8?'成貓':'老貓';
    if(e.isPlayer)ticker('🎂 '+e.name+' 長大了，現在是'+st+'（'+e.age.toFixed(1)+'歲）')});
   directorEvent(true)}}
 const hour=dayT/60,dayness=clamp(Math.sin((hour-6)/12*Math.PI),0,1);
 const sky=new THREE.Color().setHSL(0.58,0.62,0.16+dayness*0.5);
 if(hour>16.5&&hour<19.5)sky.lerp(new THREE.Color(0xf2995c),0.45);
 scene.background.copy(sky);scene.fog.color.copy(sky);
 sun.intensity=0.22+dayness*1.1;lampGlow.visible=dayness<0.35;
 const hh=String(Math.floor(hour)).padStart(2,'0'),mm=String(Math.floor(dayT%60)).padStart(2,'0');
 $('#clock').textContent=(dayness>0.4?'☀️':hour>16?'🌇':'🌙')+' Day'+dayN+' '+hh+':'+mm;
 /* 實體 */
 if(playing){
  players.forEach(p=>playerUpdate(p,dt));
  npcCats.forEach(e=>npcThink(e,dt));
  humans.forEach(e=>npcThink(e,dt));
  dogs.forEach(e=>npcThink(e,dt));
  /* 需求衰減 */
  needT+=dt;
  if(needT>1){needT=0;players.forEach(p=>{
   const hungry=p.cfg.traits.includes('hungry')?1.5:1;
   p.needs.hunger=clamp(p.needs.hunger-0.32*hungry,0,100);
   p.needs.energy=clamp(p.needs.energy-0.2,0,100);
   p.needs.fun=clamp(p.needs.fun-0.24,0,100);
   p.needs.clean=clamp(p.needs.clean-0.13,0,100);
   p.needs.social=clamp(p.needs.social-0.16,0,100)});
   renderNeeds()}
  const p=players[activeIdx],d=districtAt(p.x,p.z);
  if(d.name!==lastDistrict){lastDistrict=d.name;$('#district').textContent=d.name;
   toast(d.name)}
  mapT+=dt;if(mapT>0.25){mapT=0;drawMap()}
  directorT-=dt;if(directorT<=0)directorEvent();
 }
 [...players,...npcCats,...humans,...dogs].forEach(e=>animateEntity(e,dt,simT));
 if((frameN=(frameN||0)+1)%24===0){const c=players[activeIdx]||{x:0,z:34};
  for(const e of[...npcCats,...humans,...dogs]){const vis=Math.hypot(e.x-c.x,e.z-c.z)<165;
   e.grp.visible=vis;if(!vis)e.bubble.visible=false}
  for(const f of foods)f.grp.visible=Math.hypot(f.x-c.x,f.z-c.z)<165}
 foods.forEach(f=>{f.t+=dt;f.grp.rotation.y+=dt*1.6;f.grp.position.y=Math.sin(simT*3+f.x)*0.14});
 gulls.forEach(g=>{g.a+=dt*g.sp*(g.flee>0?2.4:1);if(g.flee>0)g.flee-=dt;
  g.grp.position.set(g.cx+Math.cos(g.a)*g.r,g.h+(g.flee>0?9:Math.sin(simT*2+g.r)*1.6),g.cz+Math.sin(g.a)*g.r);
  g.grp.rotation.y=-g.a;g.grp.rotation.z=Math.sin(simT*7+g.r)*0.28});
 const m4=new THREE.Matrix4(),q4=new THREE.Quaternion(),e4=new THREE.Euler();
 cars.forEach(c=>{
  if(playing){const p=players[activeIdx];
   const cx=c.vertical?c.road+c.lane:c.pos,cz=c.vertical?c.pos:c.road+c.lane;
   if(p&&Math.hypot(p.x-cx,p.z-cz)<10)c.stop=1.2;
   if(c.stop>0)c.stop-=dt;else c.pos+=c.sp*dt;
   if(c.pos>252)c.pos=-252;if(c.pos<-252)c.pos=252}
  const x=c.vertical?c.road+c.lane:c.pos,z=c.vertical?c.pos:c.road+c.lane;
  e4.set(0,c.vertical?(c.sp>0?0:Math.PI):(c.sp>0?Math.PI/2:-Math.PI/2),0);q4.setFromEuler(e4);
  m4.compose(new THREE.Vector3(x,0,z),q4,new THREE.Vector3(1,1,1));
  c.inst.setMatrixAt(c.i,m4);
 });
 if(cars[0])cars[0].inst.instanceMatrix.needsUpdate=true;
 if(ferris.userData.wheel)ferris.userData.wheel.rotation.z+=dt*0.14;
 updatePopulation(dt);
 for(let i=shockwaves.length-1;i>=0;i--){const w=shockwaves[i];w.t+=dt*1.6;
  const sc=1+w.t*w.R;w.ring.scale.set(sc,sc,1);w.ring.material.opacity=Math.max(0,0.85-w.t*0.85);
  if(w.t>=1){scene.remove(w.ring);w.ring.geometry.dispose();w.ring.material.dispose();shockwaves.splice(i,1)}}
 POIS.forEach((p,i)=>{p.sprite.position.y=6+Math.sin(simT*2.4+i)*0.55});
 /* 相機 */
 if(!playing&&preview){
  const a=simT*0.35;
  camera.position.set(-9+Math.sin(a)*21,9,14+Math.cos(a)*21);
  camera.lookAt(-9,-1.2,14);
  preview.rotation.y=0.4+Math.sin(simT*0.8)*0.35;
  preview.position.y=Math.abs(Math.sin(simT*3.2))*0.35;
  const tail=preview.userData.tail;if(tail)tail.rotation.y=Math.sin(simT*5)*0.6;
 }else if(players[activeIdx]){
  const p=players[activeIdx];
  _pv.set(p.x,44,p.z+29);
  for(const c of colliders){if(Math.abs(_pv.x-c.x)<c.hw+2&&Math.abs(_pv.z-c.z)<c.hd+2&&_pv.y<(c.h||18)+4){_pv.y=(c.h||18)+20;_pv.z=p.z+20;break}}
  camera.position.lerp(_pv,0.12);
  camera.lookAt(p.x,1.6,p.z-3);
  sun.position.set(p.x+120,180,p.z+60);sun.target.position.set(p.x,0,p.z);
 }
 renderer.render(scene,camera);
}
/* 開始/分享 */
$('#startBtn').onclick=()=>{
 ensureWorld();
 try{localStorage.setItem('cat-city-family',JSON.stringify(family))}catch(e){}
 if(preview){scene.remove(preview);disposeGroup(preview);preview=null}
 spawnPlayers();playing=true;
 $('#creator').classList.add('hidden');
 $('#bottom').classList.remove('hidden');$('#map').classList.remove('hidden');$('#top').classList.remove('hidden');$('#ticker').classList.remove('hidden');
 renderFamily();renderNeeds();renderQueue();drawMap();
 const p=players[0];camera.position.set(p.x,44,p.z+29);
 for(const c of colliders){if(Math.abs(camera.position.x-c.x)<c.hw+2&&Math.abs(camera.position.z-c.z)<c.hd+2&&camera.position.y<(c.h||18)+4){camera.position.set(p.x,(c.h||18)+20,p.z+20);break}}meowSound(p.cfg.voice,1.2);say(p,'📣',2);
 toast('🏙️ '+p.name+' 住進全城！點人討飯，大喵吵全城！');
 ticker(p.name+' 家族搬進中央廣場，焗米在魚市場等著');
};
$('#shareBtn').onclick=async()=>{
 const code=btoa(unescape(encodeURIComponent(JSON.stringify(family))));
 const url=location.href.split('?')[0]+'?cat='+code; /* 獨立 repo：分享連回本頁 */
 const text='🐱 我捏的貓家族住進全城了！朋友'+stats.friends+'、地盤'+stats.marks+'、混亂'+stats.chaos+'。你也來捏一隻：';
 try{await navigator.clipboard.writeText(text+url);toast('↗ 連結複製好了')}catch(e){toast(url)} /* 獨立 repo：原 主站 share 已移除，保留原 clipboard fallback */
};
/* 初始化：先出捏貓畫面，居民延後生成不擋載入 */
let worldSpawned=false;
function ensureWorld(){if(!worldSpawned){worldSpawned=true;spawnWorld()}}
setTimeout(ensureWorld,60);
$('#bottom').classList.add('hidden');$('#map').classList.add('hidden');$('#top').classList.add('hidden');$('#ticker').classList.add('hidden');
refreshPreview();renderCreator();
requestAnimationFrame(loop);
window.__catCity={get players(){return players},get npcCats(){return npcCats},
 get humans(){return humans},get queue(){return queue},get stats(){return stats},
 get playing(){return playing},family:()=>family,buildings:()=>window.__buildingCount,
 start:()=>$('#startBtn').click(),meow:bigMeow,
 intent:addIntent,pois:POIS,foods:()=>foods,pop:()=>POP_N,houses:()=>houses,
 build:()=>buildHouse(players[activeIdx]),director:directorEvent,
 combos:8*4*6*3*4*4*5*4*5*4*4*28};
