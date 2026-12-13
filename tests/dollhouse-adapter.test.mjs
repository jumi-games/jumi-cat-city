import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Engine = require('../src/dollhouse/engine.js');
const Adapter = require('../src/dollhouse/adapter.js');

function world() {
  const eng = Adapter.wrap(Engine);
  const st = eng.createWorld('TESTSEED', { family: [{
    name: '奶茶', quirk: 'rub',
    identity: { color: 'cream', patch: 'right', socks: true,
      earNotch: true, foggy: 0.3, voice: 'soft' } }] });
  return { eng, st };
}

test('adapter 形狀：cats/humans/objects/tickCount 齊全，焗米霧眼不被改', () => {
  const { st } = world();
  assert.ok(Array.isArray(st.cats) && st.cats.length >= 5);
  assert.ok(Array.isArray(st.humans) && st.humans.length >= 4);
  assert.ok(Array.isArray(st.objects) && st.objects.length >= 11);
  const jumi = st.cats.find(c => c.isJumi);
  assert.ok(jumi, '焗米要在場');
  assert.equal(jumi.identity.foggy, 0.85);
  assert.equal(jumi.identity.foggyOther, 0.45);
  const player = st.cats.find(c => c.isPlayer);
  assert.equal(player.name, '奶茶');
  assert.equal(player.identity.socks, true);
  for (const c of [...st.cats, ...st.humans]) {
    assert.ok(c.pos.x >= 0 && c.pos.x <= 100 && c.pos.y >= 0 && c.pos.y <= 100);
    assert.ok(c.relations && typeof c.relations === 'object');
  }
});

test('adapter tick 同步 view 且事件有 catId', () => {
  const { eng, st } = world();
  for (let i = 0; i < 300; i++) eng.tick(st, 0.1);
  assert.ok(st.tickCount > 0);
  assert.ok(st.events.length > 5);
  assert.ok(st.events.every(e => e.catId));
});

test('意圖翻譯：use/social/call/build 都進真引擎', () => {
  const { eng, st } = world();
  const player = st.cats.find(c => c.isPlayer);
  const bowl = st.objects.find(o => o.defId === 'fish-bowl');
  let okUse = false;
  for (let i = 0; i < 20 && !okUse; i++)
    okUse = eng.queueIntent(st, player.id, { type: 'use', objectId: bowl.id }).ok;
  assert.ok(okUse, 'use 意圖應被接受（反抗是機率，20 次內要有一次）');
  const before = st.events.length;
  let socialOk = false;
  for (let i = 0; i < 20 && !socialOk; i++)
    socialOk = eng.queueIntent(st, player.id,
      { type: 'social', targetId: 'grandma', verb: 'rub' }).ok;
  assert.ok(socialOk);
  assert.ok(st.events.length > before);
  assert.ok(st.agents[player.id].relationships.grandma.love > 40);
  st.objects.push({ id: 'obj-test', name: '紙箱', icon: '📦',
    pos: { x: 30, y: 60 }, capacity: 1, occupants: [], gives: 'energy' });
  const r = eng.queueIntent(st, player.id,
    { type: 'build', objectId: 'obj-test', verb: 'place' });
  assert.ok(r.ok);
  assert.ok(st.layout.objects.some(o => o.instanceId === 'obj-test'),
    '建造新物件要進引擎 layout（佈局影響行為）');
});

test('日記四格 + 入住測試形狀', () => {
  const { eng, st } = world();
  for (let i = 0; i < 600; i++) eng.tick(st, 0.1);
  const diary = eng.makeDiary(st);
  assert.equal(diary.panels.length, 4);
  assert.ok(diary.panels.every(p => p.icon && p.text));
  const ev = eng.evaluateHome(st);
  assert.ok(ev.score >= 0 && ev.score <= 100);
  assert.ok(ev.verdict && Array.isArray(ev.reactions));
});
