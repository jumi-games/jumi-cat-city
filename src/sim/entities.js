/* src/sim/entities.js — 由單檔 cat-city/index.html 第 581-706 行機械切出，未重構邏輯。
 * 職責：實體定義、spawnWorld/spawnPlayers/spawnFood、移動/動畫（collide 在 city.js，見該檔註解）。
 * 依賴：models、city 的 colliders/POIS、creator 的 family、audio。
 * 不做什麼：不渲染 HUD、不決定玩家指令佇列。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* ===== 實體 ===== */
const NEEDS=[['hunger','🍗','肚子'],['energy','⚡','精神'],['fun','🎉','開心'],['clean','🫧','乾淨'],['social','💛','朋友'],['territory','🚩','地盤']];
let players=[],npcCats=[],humans=[],dogs=[],foods=[],gulls=[],cars=[];
let activeIdx=0,queue=[],stats={friends:0,meals:0,chaos:0,marks:0},dayT=9*60,dayN=1;
const JUMI_CFG={name:'焗米',fur:0xf08a3c,belly:0xffffff,pattern:'tabby',ear:'point',tail:'long',
 size:1.15,eye:0x9db4ba,voice:1.5,traits:['loud','hungry'],cloudy:true};
function makeEntity(cfg,x,z,kind){
 const grp=kind==='human'?buildHuman(cfg):kind==='dog'?buildDog():buildCat(cfg);
 grp.position.set(x,0,z);scene.add(grp);
 const e={cfg,grp,x,z,ry:rr(0,6.3),speed:0,kind,name:cfg.name||'貓',
  needs:{hunger:rr(55,90),energy:rr(55,95),fun:rr(50,90),clean:rr(60,95),social:50,territory:30},
  rel:0,state:'idle',tx:x,tz:z,timer:rr(0,3),bubble:bubbleSprite('💭'),bubbleT:0,
  home:districtAt(x,z),phase:rr(0,9),act:null,actT:0,lastX:x,lastZ:z,age:kind==='cat'?rr(0.4,9):0};
 collide(e);grp.position.set(e.x,0,e.z);
 e.bubble.position.set(e.x,4.6*(cfg.size||1),e.z);scene.add(e.bubble);
 grp.traverse(o=>o.userData.entity=e);
 return e;
}
function say(e,emoji,secs){e.bubble.material.map=bubbleTex[emoji]||bubbleSprite(emoji).material.map;
 e.bubble.visible=true;e.bubbleT=secs||1.8}
const NPC_NAMES=['阿慢','爪爪','壩壩','變變','睜睜','嗡嗡','鉗鉗','彈彈','鑽鑽','算算','疊疊','順順',
 '老王','小花','阿財','胖虎','雪兒','黑仔','阿珍','豆豆','毛毛','球球','阿豹','小玉',
 '鐵雄','阿珠','大頭','小不點','阿勇','美美','阿國','小芬','阿龍','小鳳','阿明','小麗',
 '阿強','小慧','阿杰','小玲','阿偉','小敏','阿俊','小芳','阿凱','小雯','阿翔','小琪'];
const HUMAN_ROLES=[['魚攤老闆','🐟'],['阿嬤','👵'],['小朋友','🧒'],['警衛','💂'],['慢跑者','🏃'],['麵包師傅','🥐'],
 ['郵差','📮'],['學生','🎒'],['釣客','🎣'],['夜市老闆','🍢'],['老師','👩‍🏫'],['清潔員','🧹']];
let jumi=null;
function spawnWorld(){
 /* 焗米：地頭貓鄰居，固定不可編輯 */
 jumi=makeEntity(JUMI_CFG,-158,-132,'cat');jumi.isJumi=true;jumi.rel=20;
 npcCats.push(jumi);
 NPC_NAMES.forEach((name,i)=>{
  const d=DISTRICTS[i%DISTRICTS.length];
  const cfg=defaultCfg();cfg.name=name;cfg.size=rr(.8,1.3);
  const e=makeEntity(cfg,clamp(d.x+rr(-55,55),-245,245),clamp(d.z+rr(-55,55),-245,225),'cat');
  npcCats.push(e);
 });
 for(let i=0;i<36;i++){
  const d=DISTRICTS[i%DISTRICTS.length],role=HUMAN_ROLES[i%HUMAN_ROLES.length];
  const cfg={name:role[0],role:role[1],skin:pick([0xf2c8a0,0xe0a878,0xc88858]),
   hair:pick([0x2e2a28,0x5a4632,0x888888,0xd8d8d8]),shirt:pick(PALETTE),
   pants:pick([0x44546e,0x6e5544,0x3a3a44,0x7a8a6a]),hat:rnd()<.3?pick(PALETTE):null,scale:rr(.92,1.08)};
  humans.push(makeEntity(cfg,clamp(d.x+rr(-60,60),-245,245),clamp(d.z+rr(-60,60),-245,225),'human'));
 }
 for(let i=0;i<6;i++){const d=pick(DISTRICTS);
  dogs.push(makeEntity({name:'汪汪',size:1.1},d.x+rr(-40,40),d.z+rr(-40,40),'dog'))}
 /* 海鷗 */
 for(let i=0;i<14;i++){const g=new THREE.Group();
  const w1=new THREE.Mesh(new THREE.BoxGeometry(2.6,.12,.8),M(0xffffff));w1.position.x=-1.3;w1.rotation.z=.35;
  const w2=w1.clone();w2.position.x=1.3;w2.rotation.z=-.35;g.add(w1,w2);scene.add(g);
  gulls.push({grp:g,cx:pick([-170,0,175]),cz:pick([-150,-195,215]),r:rr(18,46),h:rr(22,40),a:rr(0,6.3),sp:rr(.25,.5),flee:0})}
 /* 車 */
 const carGeo=new THREE.BoxGeometry(3.4,1.7,6.4);carGeo.translate(0,1.05,0);
 const carInst=new THREE.InstancedMesh(carGeo,new THREE.MeshLambertMaterial({color:0xffffff}),26);
 carInst.castShadow=true;scene.add(carInst);
 const col=new THREE.Color();
 for(let i=0;i<26;i++){const vertical=rnd()<.5,road=-234+52*Math.floor(rnd()*10);
  cars.push({inst:carInst,i,vertical,road,lane:rnd()<.5?-3.4:3.4,pos:rr(-245,245),sp:rr(13,22)*(rnd()<.5?1:-1),stop:0});
  carInst.setColorAt(i,col.setHex(pick([0xd83a2e,0x3a7bd8,0xf2f2f2,0xf2c14e,0x3f9e4d,0x888e99])))}
 /* 食物散布 */
 for(let i=0;i<26;i++){const p=pick(POIS.filter(p=>p.type==='food'));
  spawnFood(p.x+rr(-9,9),p.z+rr(-9,9))}
}
function spawnFood(x,z){
 while(foods.length>=60){const old=foods.shift();scene.remove(old.grp)}
 const kinds=[['🐟',0x9fd4e8],['🍗',0xc47a3a],['🥫',0xd83a2e],['🍞',0xe8c888]];
 const k=pick(kinds);
 const grp=new THREE.Group();
 const base=new THREE.Mesh(new THREE.SphereGeometry(.62,9,7),M(k[1]));
 base.scale.set(1,.62,1.35);base.position.y=.4;base.castShadow=true;grp.add(base);
 const sp=emojiSprite(k[0],1.7);sp.position.y=1.7;grp.add(sp);
 grp.position.set(x,0,z);scene.add(grp);
 const f={grp,x,z,emoji:k[0],t:0};grp.traverse(o=>o.userData.food=f);foods.push(f);return f;
}
function spawnPlayers(){
 players.forEach(p=>{scene.remove(p.grp);scene.remove(p.bubble)});players=[];
 family.forEach((cfg,i)=>{
  const e=makeEntity(cfg,-3+i*4.5,24+i*1.5,'cat');e.isPlayer=true;e.grp.traverse(o=>o.castShadow=true);players.push(e);
 });
 activeIdx=0;
}
/* collide 已移至 world/city.js 尾：population 載入時 IIFE 就呼叫它，單檔靠 function hoisting，拆檔後必須先定義。 */
function moveToward(e,tx,tz,speed,dt){
 const realD=Math.hypot(tx-e.x,tz-e.z);
 if(e.detourT>0&&realD>2.6){e.detourT-=dt;tx=e.detourX;tz=e.detourZ}
 const dx=tx-e.x,dz=tz-e.z,d=Math.hypot(dx,dz);
 e.stuckT=(e.stuckT||0)+dt;
 if(e.stuckT>0.9){const moved=Math.hypot(e.x-(e.lastX??e.x),e.z-(e.lastZ??e.z));
  if(moved<speed*0.32&&d>4){const side=rnd()<0.5?1:-1;
   e.detourX=e.x+Math.cos(e.ry)*side*16;e.detourZ=e.z-Math.sin(e.ry)*side*16;e.detourT=1.1}
  e.lastX=e.x;e.lastZ=e.z;e.stuckT=0}
 if(realD<1.6)return true;
 if(d<1.6&&e.detourT>0){e.detourT=0;return false}
 const targetRy=Math.atan2(dx,dz);
 let diff=targetRy-e.ry;while(diff>Math.PI)diff-=Math.PI*2;while(diff<-Math.PI)diff+=Math.PI*2;
 e.ry+=clamp(diff,-7*dt,7*dt);
 e.x+=Math.sin(e.ry)*speed*dt;e.z+=Math.cos(e.ry)*speed*dt;
 e.speed=speed;collide(e);return realD<2.6&&e.detourT<=0;
}
function animateEntity(e,dt,t){
 e.grp.position.set(e.x,0,e.z);e.grp.rotation.y=e.ry;
 const moving=e.speed>0.4;
 const bob=moving?Math.abs(Math.sin(t*11+e.phase))*0.22*(e.speed/12+0.5):Math.sin(t*2+e.phase)*0.045;
 e.grp.position.y=bob;
 e.grp.rotation.z=moving?Math.sin(t*11+e.phase)*0.05:0;
 if(e.act==='sleep'){e.grp.rotation.z=1.25;e.grp.position.y=0.25}
 else if(e.act==='belly'){e.grp.rotation.z=2.6;e.grp.position.y=0.5}
 else if(e.act==='tilt'){e.grp.rotation.z=0.42}
 else if(e.act==='dance'){e.grp.position.y=Math.abs(Math.sin(t*9+e.phase))*0.9;
  e.grp.rotation.y=e.ry+Math.sin(t*9+e.phase)*0.7}
 const tail=e.grp.userData.tail;
 if(tail)tail.rotation.y=Math.sin(t*(moving?7:3)+e.phase)*0.55;
 e.bubble.position.set(e.x,4.7*(e.cfg.size||1),e.z);
 if(e.bubbleT>0){e.bubbleT-=dt;if(e.bubbleT<=0)e.bubble.visible=false}
 e.speed*=0.6;
}
