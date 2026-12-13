/* src/sim/ai.js — 由單檔 cat-city/index.html 第 1001-1083 行機械切出，未重構邏輯。
 * 職責：居民自主 AI npcThink（需求、狗追貓、家人跟隨/自主）。原區段在輸入之後、主迴圈之前，故獨立成 slice 保持原載入順序。
 * 依賴：entities/actions/hud/audio 全域。
 * 不做什麼：不接玩家輸入、不渲染。
 * 載入：classic script、全域 scope、順序見 index.html，勿改成 module（跨 slice 共用 let/const）。
 */
'use strict'; /* 原單檔整支 strict；拆檔後每支各自宣告以保持語意 */
/* ===== AI：全城居民自己過日子 ===== */
function npcThink(e,dt){
 e.timer-=dt;
 const night=dayT>19*60||dayT<6*60;
 if(e.state==='flee'){
  if(moveToward(e,e.tx,e.tz,e.kind==='dog'?15:13,dt)||e.timer<=0){e.state='idle';e.timer=rr(1,3)}
  return;
 }
 if(e.state==='come'){ /* 焗米被大喵叫來 */
  const p=players[activeIdx];
  if(!p||moveToward(e,p.x+3,p.z+3,15,dt)||e.timer<=0){e.state='idle';e.timer=2;
   if(e.isJumi){say(e,'🍗',2.4);meowSound(1.5,1);toast('👑 焗米來了：飯呢？！')}}
  return;
 }
 if(e.actT>0){e.actT-=dt;if(e.actT<=0)e.act=null;return}
 if(e.timer<=0){
  e.timer=rr(2.5,7);
  const roll=rnd();
  if(night&&roll<0.42){e.act='sleep';e.actT=rr(4,9);say(e,'💤',2.4)}
  else if(roll<0.3){const poi=pick(POIS);e.tx=poi.x+rr(-6,6);e.tz=poi.z+rr(-6,6);e.state='walk'}
  else if(roll<0.45){const other=nearest(npcCats.filter(c=>c!==e),e.x,e.z,70);
   if(other){e.tx=other.x+rr(-3,3);e.tz=other.z+rr(-3,3);e.state='walk';e.socialWith=other}}
  else if(roll<0.55){say(e,pick(['📣','🍗','💭','🎵']),1.8);
   if(rnd()<0.4)meowSound(e.cfg.voice||1.2,0.22)}
  else{e.tx=clamp(e.home.x+rr(-70,70),-245,245);e.tz=clamp(e.home.z+rr(-70,70),-245,225);e.state='walk'}
 }
 if(e.state==='walk'){
  const sp=e.kind==='human'?6.5:e.kind==='dog'?9:10.5;
  if(moveToward(e,e.tx,e.tz,sp,dt)){e.state='idle';
   if(e.socialWith){say(e,'💛',1.8);say(e.socialWith,'💛',1.8);e.socialWith=null}
   if(e.kind==='cat'&&rnd()<0.3){e.act=pick(['sleep','belly','tilt','dance']);e.actT=rr(2,4.5)}}}

 /* 狗追貓 */
 if(e.kind==='dog'&&playing){
  const p=players[activeIdx];
  if(p&&Math.hypot(p.x-e.x,p.z-e.z)<20&&e.state!=='flee'){
   e.state='walk';e.tx=p.x;e.tz=p.z;
   if(Math.hypot(p.x-e.x,p.z-e.z)<4.5){say(e,'🐶',1.6);say(p,'😱',1.6);
    p.needs.fun=clamp(p.needs.fun-6,0,100);e.state='flee';e.timer=2.5;
    e.tx=e.x+rr(-36,36);e.tz=e.z+rr(-36,36);stats.chaos++;renderNeeds()}
  }
 }
}
function playerUpdate(p,dt){
 if(p.actT>0){p.actT-=dt;if(p.actT<=0)p.act=null;return}
 const isActive=p===players[activeIdx];
 /* 手動操作 */
 if(isActive&&(joyVec||keys.w||keys.a||keys.s||keys.d||keys.arrowup||keys.arrowdown||keys.arrowleft||keys.arrowright)){
  let dx=0,dz=0;
  if(joyVec){dx=joyVec[0];dz=joyVec[1]}
  if(keys.w||keys.arrowup)dz-=1;if(keys.s||keys.arrowdown)dz+=1;
  if(keys.a||keys.arrowleft)dx-=1;if(keys.d||keys.arrowright)dx+=1;
  const d=Math.hypot(dx,dz)||1;
  const sp=(p.zoomT>0?30:17);
  p.ry=Math.atan2(dx/d,dz/d);
  p.x+=dx/d*sp*dt;p.z+=dz/d*sp*dt;p.speed=sp;collide(p);
  return;
 }
 if(p.zoomT>0)p.zoomT-=dt;
 if(isActive&&queue.length){
  const q=queue[0];
  const tx=q.target?q.target.x:q.x, tz=q.target?q.target.z:q.z;
  const far=Math.hypot(tx-p.x,tz-p.z)>90;
  if(moveToward(p,tx,tz,far?27:16,dt)){queue.shift();renderQueue();doAction(p,q)}
  return;
 }
 /* 家人跟隨/自主 */
 if(!isActive){
  const lead=players[activeIdx];
  const d=Math.hypot(lead.x-p.x,lead.z-p.z);
  if(p.followT>0)p.followT-=dt;
  if(d>9||p.followT>0)moveToward(p,lead.x+rr(-1,1),lead.z+3,15.5,dt);
  else if(rnd()<dt*0.08){p.act=pick(['belly','tilt','dance']);p.actT=rr(1.6,3);say(p,pick(['🎵','💭','📣']),1.6)}
 }
 /* 需求太低自己找 */
 if(isActive&&!queue.length){
  if(p.needs.hunger<16){const f=nearest(foods,p.x,p.z,999);
   if(f)addIntent({kind:'eatFood',emoji:'🍗',target:f,x:f.x,z:f.z});
   toast('🍗 '+p.name+' 肚子咕咕叫，自己去找飯！')}
  else if(p.needs.energy<14){p.act='sleep';p.actT=5;
   p.needs.energy=clamp(p.needs.energy+50,0,100);say(p,'💤',3);toast('😴 '+p.name+' 累到睡著了')}
 }
}
