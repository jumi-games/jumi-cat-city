/* src/sim/population.js — 由單檔 cat-city/index.html 第 542-580 行機械切出，未重構邏輯。
 * 職責：背景人口（統計貓 instanced 活著）。
 * 依賴：THREE、city 的 scene/colliders/collide（載入時 IIFE 即呼叫）、creator 的 FURS、models 的 mergeParts、boot 工具。
 * 不做什麼：不做可互動實體、不做 UI。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* ===== 背景人口：3000隻統計貓，1個draw call活著 ===== */
const POP_N=3000;let popInst=null;const popCats=[];
(function buildPopulation(){
 const geo=mergeParts([
  {geo:new THREE.SphereGeometry(0.62,7,5),at:[0,0.62,0],sc:[0.85,0.8,1.3],color:0xffffff},
  {geo:new THREE.SphereGeometry(0.44,7,5),at:[0,1.05,0.72],color:0xffffff},
  {geo:new THREE.ConeGeometry(0.18,0.4,4),at:[-0.26,1.48,0.66],color:0xffffff},
  {geo:new THREE.ConeGeometry(0.18,0.4,4),at:[0.26,1.48,0.66],color:0xffffff},
  {geo:new THREE.CylinderGeometry(0.09,0.09,1.0,4),at:[0,1.0,-0.85],rot:[0.7,0,0],color:0xffffff}]);
 popInst=new THREE.InstancedMesh(geo,new THREE.MeshLambertMaterial({color:0xffffff}),POP_N);
 const col=new THREE.Color();const m=new THREE.Matrix4();
 for(let i=0;i<POP_N;i++){const d=DISTRICTS[i%DISTRICTS.length];
  const pc={x:clamp(d.x+rr(-95,95),-248,248),z:clamp(d.z+rr(-95,95),-248,228),
   a:rr(0,6.3),sp:rr(1.2,3.4),s:rr(.55,.95),ph:rr(0,9)};
  collide(pc);popCats.push(pc);
  popInst.setColorAt(i,col.setHex(pick(FURS)[1]).multiplyScalar(rr(.75,1.2)));
  m.makeTranslation(popCats[i].x,0,popCats[i].z);popInst.setMatrixAt(i,m)}
 popInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
 scene.add(popInst);
})();
let popCursor=0;
const _pm=new THREE.Matrix4(),_pq=new THREE.Quaternion(),_pe=new THREE.Euler(),_pv=new THREE.Vector3(),_ps=new THREE.Vector3();
function updatePopulation(dt){
 if(!popInst)return;
 const night=dayT>19*60||dayT<6*60, N=250;
 for(let k=0;k<N;k++){const i=(popCursor+k)%POP_N,c=popCats[i];
  if(!night||k%3===0){c.a+=Math.sin(simT*0.4+c.ph)*dt*0.7;
   c.x+=Math.sin(c.a)*c.sp*dt*7.5;c.z+=Math.cos(c.a)*c.sp*dt*7.5;
   if(c.x<-248||c.x>248||c.z<-248||c.z>228)c.a+=Math.PI}
  const bob=night?0:Math.abs(Math.sin(simT*6+c.ph))*0.16;
  _pe.set(0,c.a,0);_pq.setFromEuler(_pe);_pv.set(c.x,bob,c.z);_ps.set(c.s,c.s,c.s);
  _pm.compose(_pv,_pq,_ps);popInst.setMatrixAt(i,_pm)}
 const start=popCursor;popCursor=(popCursor+N)%POP_N;
 if(start+N<=POP_N){popInst.instanceMatrix.updateRange.offset=start*16;
  popInst.instanceMatrix.updateRange.count=N*16}
 else{popInst.instanceMatrix.updateRange.offset=0;popInst.instanceMatrix.updateRange.count=-1}
 popInst.instanceMatrix.needsUpdate=true;
}
