/* src/world/city.js — 由單檔 cat-city/index.html 第 104-321 行機械切出，未重構邏輯。
 * 職責：場景/相機/燈光、分區、地面貼圖、建築/樹/路燈/攤位 instanced、地標、POI 與標記、collide 碰撞（原在實體區段，因 population 載入即呼叫而提前，邏輯未改）。
 * 依賴：THREE（vendor）、boot 的 $/rnd/rr/pick/WORLD/HALF。
 * 不做什麼：不做貓模型、不做 UI、不跑模擬迴圈。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* ===== 場景 ===== */
const renderer=new THREE.WebGLRenderer({canvas:$('#cv'),antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
const scene=new THREE.Scene(); scene.background=new THREE.Color(0x87c5e8);
scene.fog=new THREE.Fog(0x87c5e8,180,520);
const camera=new THREE.PerspectiveCamera(55,1,0.1,900);
const sun=new THREE.DirectionalLight(0xfff2d8,1.25); sun.position.set(120,180,60);
sun.castShadow=true; sun.shadow.mapSize.set(1024,1024);
sun.shadow.camera.left=-90;sun.shadow.camera.right=90;sun.shadow.camera.top=90;sun.shadow.camera.bottom=-90;
scene.add(sun); scene.add(sun.target);
scene.add(new THREE.HemisphereLight(0xbfe3ff,0x8a7a5a,0.75));
function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()}
addEventListener('resize',resize); resize();

/* 分區：整座城市 8 區 */
const DISTRICTS=[
 {name:'🏙️ 中央廣場',x:0,z:0,r:78,tint:0xf2d492},
 {name:'🐟 魚市場',x:-170,z:-150,r:95,tint:0x7fd4c1},
 {name:'🌳 大公園',x:175,z:-155,r:100,tint:0x8fd07a},
 {name:'⛩️ 神社山',x:-185,z:155,r:95,tint:0xf2a0a0},
 {name:'🏫 學校區',x:180,z:150,r:95,tint:0xa0c8f2},
 {name:'🌃 夜市街',x:0,z:-195,r:85,tint:0xc9a0f2},
 {name:'⚓ 港口',x:-60,z:215,r:100,tint:0x7ab8e8},
 {name:'🚉 車站前',x:150,z:10,r:80,tint:0xf2c48d},
 {name:'🏠 住宅巷',x:-175,z:10,r:85,tint:0xe8d8b0}];
function districtAt(x,z){let best=DISTRICTS[0],bd=1e9;for(const d of DISTRICTS){const q=(x-d.x)**2+(z-d.z)**2;if(q<bd){bd=q;best=d}}return best}

/* 地面貼圖：道路格網+公園+廣場+港口水 */
function groundTexture(){
 const c=document.createElement('canvas');c.width=c.height=1024;const g=c.getContext('2d');
 const S=1024/WORLD, X=v=>(v+HALF)*S;
 g.fillStyle='#9aa578';g.fillRect(0,0,1024,1024);
 for(const d of DISTRICTS){g.fillStyle='#'+d.tint.toString(16).padStart(6,'0');g.globalAlpha=.35;
  g.beginPath();g.arc(X(d.x),X(d.z),d.r*S,0,7);g.fill()}
 g.globalAlpha=1;
 g.fillStyle='#7ec850';g.beginPath();g.arc(X(175),X(-155),92*S,0,7);g.fill(); /* 公園 */
 g.fillStyle='#e8dcc0';g.beginPath();g.arc(X(0),X(0),42*S,0,7);g.fill(); /* 廣場 */
 g.fillStyle='#3a8fd8';g.fillRect(0,X(238),1024,1024-X(238)); /* 港口水 */
 g.fillStyle='#c9b896';g.fillRect(0,X(228),1024,10*S);
 const roads=[];for(let v=-234;v<=234;v+=52)roads.push(v);
 for(const v of roads){g.fillStyle='#4a4f58';g.fillRect(X(v-7),0,14*S,1024);g.fillRect(0,X(v-7),1024,14*S)}
 g.strokeStyle='#f7e08a';g.lineWidth=2;g.setLineDash([10,12]);
 for(const v of roads){g.beginPath();g.moveTo(X(v),0);g.lineTo(X(v),1024);g.stroke();
  g.beginPath();g.moveTo(0,X(v));g.lineTo(1024,X(v));g.stroke()}
 g.setLineDash([]);
 const t=new THREE.CanvasTexture(c);t.anisotropy=4;return t;
}
const ground=new THREE.Mesh(new THREE.PlaneGeometry(WORLD,WORLD),
 new THREE.MeshLambertMaterial({map:groundTexture()}));
ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;scene.add(ground);

/* 建築：InstancedMesh 一次畫整城 */
const colliders=[]; /* {x,z,hw,hd} */
function buildingTexture(){
 const c=document.createElement('canvas');c.width=128;c.height=256;const g=c.getContext('2d');
 g.fillStyle='#ffffff';g.fillRect(0,0,128,256);
 for(let y=12;y<240;y+=26)for(let x=10;x<112;x+=24){
  g.fillStyle=rnd()<.18?'#ffd84d':'#33506e';g.fillRect(x,y,15,17);
  g.fillStyle='#ffffff88';g.fillRect(x,y,15,5)}
 return new THREE.CanvasTexture(c);
}
const PALETTE=[0xf6e3c5,0xf2b8a0,0xa8c8e8,0xb8e0c0,0xf2d492,0xe8b8d8,0xd8d8e0,0xf8f0e0,0x9fd4d8,0xf0a888];
(function buildCity(){
 const spots=[];
 for(let bx=-208;bx<=208;bx+=52)for(let bz=-208;bz<=208;bz+=52){
  const cx=bx,cz=bz;
  if(Math.hypot(cx-175,cz+155)<88)continue;          /* 公園不蓋 */
  if(Math.hypot(cx,cz)<48)continue;                   /* 廣場不蓋 */
  if(cz>200)continue;                                 /* 港口 */
  const d=districtAt(cx,cz);
  const offs=[[-12,-12],[12,-12],[-12,12],[12,12],[0,0]];
  const n=d.name.includes('住宅')?5:4;
  for(let i=0;i<n;i++){
   const x=cx+offs[i][0]+rr(-2.5,2.5),z=cz+offs[i][1]+rr(-2.5,2.5);
   const w=rr(11,19),dep=rr(11,19),h=d.name.includes('中央')||d.name.includes('車站')?rr(26,64):rr(12,38);
   spots.push({x,z,w,dep,h,c:pick(PALETTE)});
   colliders.push({x,z,hw:w/2+0.6,hd:dep/2+0.6,h});
  }
 }
 const geo=new THREE.BoxGeometry(1,1,1);geo.translate(0,0.5,0);
 const mat=new THREE.MeshLambertMaterial({map:buildingTexture()});
 const inst=new THREE.InstancedMesh(geo,mat,spots.length);
 const roof=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),
   new THREE.MeshLambertMaterial({color:0xffffff}),spots.length);
 const m=new THREE.Matrix4(),q=new THREE.Quaternion(),col=new THREE.Color();
 spots.forEach((s,i)=>{
  m.compose(new THREE.Vector3(s.x,0,s.z),q,new THREE.Vector3(s.w,s.h,s.dep));
  inst.setMatrixAt(i,m);inst.setColorAt(i,col.setHex(s.c));
  m.compose(new THREE.Vector3(s.x,s.h+0.5,s.z),q,new THREE.Vector3(s.w+0.8,1,s.dep+0.8));
  roof.setMatrixAt(i,m);roof.setColorAt(i,col.setHex(s.c).multiplyScalar(0.72));
 });
 inst.castShadow=true;inst.receiveShadow=true;scene.add(inst,roof);
 window.__buildingCount=spots.length;
})();

/* 樹、路燈、攤位：全部 instanced */
function scatterInstanced(geo,mat,list,shadow){
 const inst=new THREE.InstancedMesh(geo,mat,list.length);
 const m=new THREE.Matrix4(),q=new THREE.Quaternion(),e=new THREE.Euler(),col=new THREE.Color();
 list.forEach((s,i)=>{e.set(0,s.ry||0,0);q.setFromEuler(e);
  m.compose(new THREE.Vector3(s.x,s.y||0,s.z),q,new THREE.Vector3(s.s||1,s.sy||s.s||1,s.s||1));
  inst.setMatrixAt(i,m);if(s.c)inst.setColorAt(i,col.setHex(s.c))});
 if(shadow)inst.castShadow=true;scene.add(inst);return inst;
}
const treeSpots=[];
for(let i=0;i<260;i++){const park=i<110;
 const x=park?175+rr(-85,85):rr(-245,245), z=park?-155+rr(-85,85):rr(-245,225);
 if(!park){const mx=((x+234)%52+52)%52,mz=((z+234)%52+52)%52;if(Math.min(mx,52-mx)<10&&Math.min(mz,52-mz)<52)continue}
 if(Math.hypot(x,z)<54)continue;
 treeSpots.push({x,z,s:rr(.8,1.5),c:pick([0x3f9e4d,0x57b85e,0x2f8f5b,0xf2a8c0,0xf2c14e])})}
scatterInstanced(new THREE.CylinderGeometry(.35,.5,3.4,6).translate(0,1.7,0),
 new THREE.MeshLambertMaterial({color:0x7a5230}),treeSpots);
scatterInstanced(new THREE.SphereGeometry(2.6,10,8).translate(0,5.4,0),
 new THREE.MeshLambertMaterial({color:0xffffff}),treeSpots);
const lampSpots=[];
for(let v=-234;v<=234;v+=52)for(let u=-234;u<=234;u+=26){lampSpots.push({x:v+8,z:u});lampSpots.push({x:u,z:v+8})}
scatterInstanced(new THREE.CylinderGeometry(.14,.14,6,5).translate(0,3,0),
 new THREE.MeshLambertMaterial({color:0x445}),lampSpots);
const lampGlow=scatterInstanced(new THREE.SphereGeometry(.55,8,6).translate(0,6.1,0),
 new THREE.MeshBasicMaterial({color:0xffe9a8}),lampSpots);
lampGlow.visible=false;
/* 市場+夜市攤位 */
const stallSpots=[];
for(let i=0;i<26;i++)stallSpots.push({x:-170+rr(-55,55),z:-150+rr(-55,55),ry:rr(0,6.3),c:pick(PALETTE)});
for(let i=0;i<26;i++)stallSpots.push({x:rr(-60,60),z:-195+rr(-38,38),ry:rr(0,6.3),c:pick([0xff6b6b,0xffd84d,0x6bcbff,0xc084fc])});
scatterInstanced(new THREE.BoxGeometry(5,2.6,3.4).translate(0,1.3,0),
 new THREE.MeshLambertMaterial({color:0xffffff}),stallSpots);
scatterInstanced(new THREE.ConeGeometry(3.6,1.6,4).translate(0,3.6,0),
 new THREE.MeshLambertMaterial({color:0xffffff}),stallSpots);
stallSpots.forEach(s=>colliders.push({x:s.x,z:s.z,hw:2.8,hd:2}));

/* 地標 */
const landmarks=[];
function landmark(name,emoji,x,z,build,poiType){
 const g=new THREE.Group();g.position.set(x,0,z);build(g);scene.add(g);
 landmarks.push({name,emoji,x,z,type:poiType||'mark'});return g;
}
const M=(c)=>new THREE.MeshLambertMaterial({color:c});
function box(g,w,h,d,x,y,z,c,ry){const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),M(c));
 o.position.set(x,y,z);if(ry)o.rotation.y=ry;o.castShadow=true;g.add(o);return o}
landmark('貓塔','🗼',26,-26,g=>{ /* 中央貓塔 */
 const t=new THREE.Mesh(new THREE.CylinderGeometry(3,5,58,10),M(0xf2f2f2));t.position.y=29;t.castShadow=true;g.add(t);
 const ear1=new THREE.Mesh(new THREE.ConeGeometry(3,7,4),M(0xff8a3d));ear1.position.set(-4,62,0);g.add(ear1);
 const ear2=ear1.clone();ear2.position.x=4;g.add(ear2);
 const ball=new THREE.Mesh(new THREE.SphereGeometry(6,14,10),M(0xffd84d));ball.position.y=56;g.add(ball);
 colliders.push({x:26,z:-26,hw:5.5,hd:5.5});
},'mark');
const ferris=landmark('摩天輪','🎡',215,-215,g=>{
 const wheel=new THREE.Group();wheel.position.y=24;g.add(wheel);
 const rim=new THREE.Mesh(new THREE.TorusGeometry(20,0.7,8,36),M(0xff6b9d));wheel.add(rim);
 for(let i=0;i<8;i++){const a=i/8*Math.PI*2;
  const cab=box(wheel,3.4,3.4,3.4,Math.cos(a)*20,Math.sin(a)*20,0,pick(PALETTE));cab.castShadow=false}
 box(g,1.6,26,1.6,-7,12,0,0x8899aa);box(g,1.6,26,1.6,7,12,0,0x8899aa);
 g.userData.wheel=wheel;
},'fun');
landmark('神社','⛩️',-185,155,g=>{
 box(g,2,15,2,-7,7.5,0,0xd83a2e);box(g,2,15,2,7,7.5,0,0xd83a2e);
 box(g,21,2,2.6,0,15.5,0,0xd83a2e);box(g,17,1.6,2.2,0,12,0,0xd83a2e);
 box(g,16,9,12,0,4.5,-16,0xf6e3c5);box(g,19,2,15,0,10,-16,0x5a6e8a);
 colliders.push({x:-185,z:139,hw:8.5,hd:6.5});
},'nap');
landmark('燈塔','🗼',-150,232,g=>{
 const t=new THREE.Mesh(new THREE.CylinderGeometry(3.4,4.6,34,10),M(0xffffff));t.position.y=17;t.castShadow=true;g.add(t);
 const band=new THREE.Mesh(new THREE.CylinderGeometry(3.9,4.2,7,10),M(0xd83a2e));band.position.y=20;g.add(band);
 const lamp=new THREE.Mesh(new THREE.SphereGeometry(2.6,10,8),new THREE.MeshBasicMaterial({color:0xffe9a8}));
 lamp.position.y=36;g.add(lamp);
 colliders.push({x:-150,z:232,hw:5,hd:5});
},'mark');
landmark('車站','🚉',150,10,g=>{
 box(g,34,13,16,0,6.5,-8,0xe8dcc8);box(g,38,2.4,20,0,14,-8,0x3a6ea8);
 box(g,12,20,3,0,10,2,0xf2c48d);
 colliders.push({x:150,z:2,hw:17.5,hd:8.5});
},'fun');
landmark('學校','🏫',180,150,g=>{
 box(g,36,15,15,0,7.5,-10,0xf6e3c5);box(g,39,2.4,18,0,16,-10,0xb85c38);
 box(g,7,24,7,-16,12,-10,0xe8d8b0);
 colliders.push({x:180,z:140,hw:18.5,hd:8});
},'fun');
landmark('噴水池','⛲',0,0,g=>{
 const pool=new THREE.Mesh(new THREE.CylinderGeometry(11,11,1.6,24),M(0x9fd4e8));
 pool.position.y=.8;g.add(pool);
 const pole=new THREE.Mesh(new THREE.CylinderGeometry(.8,1.4,7,8),M(0xd8d8e0));pole.position.y=4;g.add(pole);
 const top=new THREE.Mesh(new THREE.SphereGeometry(2.2,12,9),M(0xff8a3d));top.position.y=8.6;g.add(top);
 colliders.push({x:0,z:0,hw:9,hd:9});
},'drink');
/* POI：全城互動點 */
const emojiTexCache={};
const POIS=[];
function poi(name,emoji,x,z,type){POIS.push({name,emoji,x,z,type})}
poi('魚攤','🐟',-170,-138,'food');poi('罐頭店','🥫',-150,-170,'food');poi('夜市攤','🍢',8,-190,'food');
poi('麵包店','🥐',-160,26,'food');poi('便利商店','🏪',138,34,'food');poi('港口漁船','⛵',-70,226,'food');
poi('大紙箱','📦',-30,40,'nap');poi('公園長椅','🪑',160,-140,'nap');poi('神社緣側','⛩️',-172,148,'nap');
poi('屋頂平台','🌇',44,44,'nap');poi('圖書館門口','📚',196,132,'nap');
poi('抓抓樹','🌳',188,-168,'scratch');poi('噴水池','⛲',13,0,'drink');poi('小溪','💧',150,-185,'drink');
poi('貓塔','🗼',18,-18,'mark');poi('摩天輪','🎡',205,-205,'fun');poi('車站','🚉',150,22,'fun');
poi('學校操場','⚽',180,168,'fun');poi('港口碼頭','⚓',-40,228,'mark');poi('住宅巷口','🏠',-175,10,'mark');
for(const p of POIS){ /* POI 標記柱+浮動emoji */
 p.sprite=emojiSprite(p.emoji,3.4);p.sprite.position.set(p.x,6,p.z);scene.add(p.sprite);
}
function emojiSprite(emoji,scale){
 if(!emojiTexCache[emoji]){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
  g.font='96px serif';g.textAlign='center';g.textBaseline='middle';g.fillText(emoji,64,68);
  emojiTexCache[emoji]=new THREE.CanvasTexture(c)}
 const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:emojiTexCache[emoji],transparent:true,depthWrite:false}));
 sp.scale.set(scale,scale,1);return sp;
}
const bubbleTex={};
function bubbleSprite(emoji){
 if(!bubbleTex[emoji]){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
  g.fillStyle='#ffffffee';g.beginPath();g.arc(64,56,46,0,7);g.fill();
  g.beginPath();g.moveTo(48,96);g.lineTo(64,122);g.lineTo(80,96);g.fill();
  g.font='62px serif';g.textAlign='center';g.textBaseline='middle';g.fillText(emoji,64,58);
  bubbleTex[emoji]=new THREE.CanvasTexture(c)}
 const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:bubbleTex[emoji],transparent:true,depthWrite:false}));
 sp.scale.set(3,3,1);sp.visible=false;return sp;
}

/* collide：原單檔第 662-671 行（實體區段）。population 的 buildPopulation IIFE 在載入時就呼叫它，
 * 單檔靠 function hoisting 跨區段可用；拆成多個 classic script 後 hoisting 不跨檔，故機械移至此處先定義。 */
function collide(e){
 e.x=clamp(e.x,-250,250);e.z=clamp(e.z,-250,232);
 for(const c of colliders){
  const dx=e.x-c.x,dz=e.z-c.z;
  if(Math.abs(dx)<c.hw&&Math.abs(dz)<c.hd){
   if(c.hw-Math.abs(dx)<c.hd-Math.abs(dz))e.x=c.x+Math.sign(dx||1)*c.hw;
   else e.z=c.z+Math.sign(dz||1)*c.hd;
  }
 }
}
