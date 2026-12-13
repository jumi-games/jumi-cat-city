/* src/cats/models.js — 由單檔 cat-city/index.html 第 322-422 行機械切出，未重構邏輯。
 * 職責：貓/人/狗模型幾何合併與材質（焗米兩眼都霧、程度不同，勿改）。
 * 依賴：THREE、city 的 scene（間接）、boot 工具。
 * 不做什麼：不 spawn 實體、不處理捏貓 UI、不跑 AI。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* ===== 貓模型：合併幾何+頂點色，一隻貓 2 個 draw call ===== */
function mergeParts(parts){
 let pos=[],nor=[],col=[];
 const c=new THREE.Color();
 for(const p of parts){
  const g=p.geo.index?p.geo.toNonIndexed():p.geo;
  const m=new THREE.Matrix4().compose(
   new THREE.Vector3(...(p.at||[0,0,0])),
   new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot||[0,0,0]))),
   new THREE.Vector3(...(p.sc||[1,1,1])));
  g.applyMatrix4(m);
  pos.push(...g.attributes.position.array);nor.push(...g.attributes.normal.array);
  c.set(p.color);const n=g.attributes.position.count;
  for(let i=0;i<n;i++)col.push(c.r,c.g,c.b);
 }
 const geo=new THREE.BufferGeometry();
 geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 geo.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));
 geo.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
 return geo;
}
const catMat=new THREE.MeshLambertMaterial({vertexColors:true});
function buildCat(cfg){
 const fur=new THREE.Color(cfg.fur).multiplyScalar(cfg.shade||1).getHex(),belly=cfg.belly,s=cfg.size;
 const P=[];
 const sph=(r,w,h)=>new THREE.SphereGeometry(r,w||9,h||7);
 P.push({geo:sph(1.05),at:[0,1.05,0],sc:[0.92,0.85,1.35],color:fur});            /* 身體 */
 P.push({geo:sph(0.8),at:[0,0.82,0.55],sc:[0.8,0.72,1.0],color:belly});          /* 肚子 */
 P.push({geo:sph(0.78),at:[0,1.72,1.15],sc:[1,0.92,0.95],color:fur});            /* 頭 */
 P.push({geo:sph(0.42),at:[0,1.5,1.72],sc:[1.05,0.7,0.8],color:belly});          /* 口鼻 */
 const earGeo=new THREE.ConeGeometry(0.34,0.78,4);
 if(cfg.ear==='fold'){P.push({geo:earGeo,at:[-0.48,2.28,1.05],rot:[0.9,0,0.5],color:fur});
  P.push({geo:earGeo.clone(),at:[0.48,2.28,1.05],rot:[0.9,0,-0.5],color:fur})}
 else if(cfg.ear==='round'){P.push({geo:sph(0.34,8,6),at:[-0.52,2.3,1.05],sc:[1,1,0.55],color:fur});
  P.push({geo:sph(0.34,8,6),at:[0.52,2.3,1.05],sc:[1,1,0.55],color:fur})}
 else{P.push({geo:earGeo,at:[-0.48,2.42,1.08],rot:[0,0,0.22],color:fur});
  P.push({geo:earGeo.clone(),at:[0.48,2.42,1.08],rot:[0,0,-0.22],color:fur});
  P.push({geo:new THREE.ConeGeometry(0.17,0.42,4),at:[-0.48,2.4,1.2],rot:[0,0,0.22],color:0xf6a8b8});
  P.push({geo:new THREE.ConeGeometry(0.17,0.42,4),at:[0.48,2.4,1.2],rot:[0,0,-0.22],color:0xf6a8b8})}
 for(const [lx,lz] of [[-0.52,0.78],[0.52,0.78],[-0.55,-0.82],[0.55,-0.82]]){
  P.push({geo:new THREE.CylinderGeometry(0.21,0.24,0.95,7),at:[lx,0.48,lz],color:fur});
  P.push({geo:sph(0.27,8,6),at:[lx,0.16,lz+0.12],sc:[1,0.6,1.25],color:cfg.pattern==='tuxedo'?0xffffff:belly})}
 /* 眼睛：焗米兩眼都霧、程度不同 */
 const eyeL=cfg.cloudy?0xb8c8cc:cfg.eye, eyeR=cfg.cloudy?0x7e939c:cfg.eye;
 P.push({geo:sph(0.15,8,6),at:[-0.3,1.84,1.82],color:eyeL});
 P.push({geo:sph(0.15,8,6),at:[0.3,1.84,1.82],color:eyeR});
 if(cfg.cloudy){P.push({geo:sph(0.09,7,5),at:[0.34,1.76,1.94],color:0xc4d2d6})} /* 右眼小塊霧 */
 P.push({geo:new THREE.ConeGeometry(0.11,0.12,4),at:[0,1.62,2.05],rot:[1.5,0,0.78],color:0xf2789a}); /* 鼻 */
 if(!cfg.cloudy){const pr=0.07*(cfg.pupil||1);
  P.push({geo:sph(pr,7,5),at:[-0.3,1.84,1.95],color:0x1a1410});
  P.push({geo:sph(pr,7,5),at:[0.3,1.84,1.95],color:0x1a1410})}
 if(cfg.whisker){const wl=0.85*cfg.whisker;
  for(const sx of[-1,1])for(let wi=0;wi<3;wi++)
   P.push({geo:new THREE.CylinderGeometry(0.014,0.014,wl,3),
    at:[sx*(0.42+wl/2),1.58-wi*0.09,1.88],rot:[0,0,Math.PI/2+sx*(wi-1)*0.22],color:0xffffff})}
 /* 花紋 */
 if(cfg.pattern==='tabby'){for(let i=0;i<5;i++)
  P.push({geo:new THREE.BoxGeometry(1.12,0.14,0.3),at:[0,1.72-Math.abs(i-2)*0.12,-0.75+i*0.42],
   rot:[0.25,0,0],color:new THREE.Color(fur).multiplyScalar(0.62).getHex()})}
 if(cfg.pattern==='spots'||cfg.pattern==='calico'){
  const cols=cfg.pattern==='calico'?[0x3a3230,0xf08a3c]:[new THREE.Color(fur).multiplyScalar(0.6).getHex()];
  const spots=[[-0.8,1.3,0.2],[0.82,1.15,-0.5],[-0.6,1.7,-0.8],[0.55,1.75,0.55],[0,1.95,-0.2],[-0.45,2.1,1.35]];
  spots.forEach((p,i)=>P.push({geo:sph(0.42,8,6),at:p,sc:[0.55,0.8,0.9],color:cols[i%cols.length]}))}
 if(cfg.pattern==='patch')P.push({geo:sph(0.62,9,7),at:[-0.42,1.95,1.3],sc:[0.8,0.75,0.8],
  color:new THREE.Color(fur).multiplyScalar(0.45).getHex()});
 const body=new THREE.Mesh(mergeParts(P),catMat);
 /* 尾巴獨立搖 */
 const tailLen={short:0.55,normal:1,long:1.45,fluffy:1.1}[cfg.tail]||1;
 const tailR=cfg.tail==='fluffy'?0.36:0.23;
 const TP=[];let tx=0,ty=0,tz=0;
 for(let i=0;i<4;i++){TP.push({geo:sph(tailR*(1-i*0.1),7,5),at:[tx,ty,tz],color:i===3?belly:fur});
  tz-=0.33*tailLen;ty+=0.23*tailLen}
 const tail=new THREE.Mesh(mergeParts(TP),catMat);
 tail.position.set(0,1.25,-1.35);
 const grp=new THREE.Group();grp.add(body,tail);grp.scale.setScalar(s);
 grp.userData.tail=tail;grp.userData.body=body;
 return grp;
}
function buildHuman(cfg){
 const P=[];
 P.push({geo:new THREE.CylinderGeometry(0.55,0.72,2.1,8),at:[0,2.1,0],color:cfg.shirt});
 P.push({geo:new THREE.SphereGeometry(0.52,10,8),at:[0,3.75,0],color:cfg.skin});
 P.push({geo:new THREE.SphereGeometry(0.55,10,6),at:[0,3.95,-0.06],sc:[1,0.72,1],color:cfg.hair});
 for(const lx of[-0.3,0.3])P.push({geo:new THREE.CylinderGeometry(0.2,0.22,1.5,6),at:[lx,0.75,0],color:cfg.pants});
 for(const ax of[-0.78,0.78])P.push({geo:new THREE.CylinderGeometry(0.16,0.16,1.6,6),at:[ax,2.2,0],rot:[0,0,ax>0?-0.25:0.25],color:cfg.shirt});
 if(cfg.hat)P.push({geo:new THREE.CylinderGeometry(0.78,0.82,0.22,10),at:[0,4.18,0],color:cfg.hat});
 const mesh=new THREE.Mesh(mergeParts(P),catMat);
 const grp=new THREE.Group();grp.add(mesh);grp.scale.setScalar(cfg.scale||1);return grp;
}
function buildDog(){
 const P=[{geo:new THREE.SphereGeometry(0.95,11,8),at:[0,1.15,0],sc:[0.85,0.85,1.4],color:0xb08954},
 {geo:new THREE.SphereGeometry(0.62,10,8),at:[0,1.85,1.25],color:0xc09a63},
 {geo:new THREE.BoxGeometry(0.55,0.42,0.8),at:[0,1.68,1.85],color:0xa37c46},
 {geo:new THREE.ConeGeometry(0.24,0.7,4),at:[-0.4,2.45,1.15],rot:[0,0,0.3],color:0x8a683c},
 {geo:new THREE.ConeGeometry(0.24,0.7,4),at:[0.4,2.45,1.15],rot:[0,0,-0.3],color:0x8a683c}];
 for(const[lx,lz]of[[-0.45,0.75],[0.45,0.75],[-0.48,-0.8],[0.48,-0.8]])
  P.push({geo:new THREE.CylinderGeometry(0.19,0.2,1.05,6),at:[lx,0.52,lz],color:0xa37c46});
 const mesh=new THREE.Mesh(mergeParts(P),catMat);
 const grp=new THREE.Group();grp.add(mesh);return grp;
}
