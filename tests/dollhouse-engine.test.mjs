// tests/dollhouse-engine.test.mjs — 娃娃屋模擬引擎測試
// 跑法：node --test tests/dollhouse-engine.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/dollhouse/engine.js');

const run = (s, n) => { for (let i = 0; i < n; i++) E.tick(s, 1); return s; };
const fam = (over = {}) => ({ family: [{ name: '小橘', patch: 'orange-white', socks: true, earNotch: false, foggy: 0.2, voice: 'loud', quirk: '愛紙箱', ...over }] });

test('cast：玩家貓 identity 注入、焗米固定不可編輯、鄰貓與人類齊全', () => {
  const s = E.createWorld(42, { family: [
    { name: '小橘', patch: 'tabby', socks: true, earNotch: true, foggy: 0.3, voice: 'soft', quirk: '睡臉盆', personality: { greedy: 0.9 } },
    { name: '阿黑' }, { name: '多餘的第四隻' }, { name: '不該出現' },
  ] });
  assert.equal(s.agents['player-1'].name, '小橘');
  assert.equal(s.agents['player-1'].identity.socks, true);
  assert.equal(s.agents['player-1'].identity.earNotch, true);
  assert.equal(s.agents['player-1'].personality.greedy, 0.9);
  assert.equal(s.agents['player-4'], undefined, '家族上限 3');
  const jumi = s.agents.jumi;
  assert.equal(jumi.editable, false);
  assert.ok(jumi.identity.foggy > 0.7 && jumi.identity.foggyOther > 0.25, '兩眼都霧、程度不同');
  assert.ok(jumi.personality.noisy >= 0.95 && jumi.personality.greedy > 0.9);
  for (const id of ['roommate', 'rival', 'elder', 'grandma', 'grumpy', 'fishmonger', 'guard']) assert.ok(s.agents[id], id);
  for (const a of Object.values(s.agents)) {
    for (const n of E.NEEDS) assert.ok(a.needs[n] >= 0 && a.needs[n] <= 100);
    assert.ok(Array.isArray(a.desires.wants) && Array.isArray(a.desires.fears));
    assert.ok(Array.isArray(a.memory) && a.relationships && typeof a.relationships === 'object');
  }
});

test('smart objects：規格物件齊全、物種廣播相反', () => {
  const ids = E.SMART_OBJECTS.map((o) => o.id);
  for (const id of ['cardboard-throne', 'fish-bowl', 'sun-window', 'scratcher', 'sofa', 'litter',
    'toy-mouse', 'high-cabinet', 'vacuum', 'grandma-feeding', 'door']) assert.ok(ids.includes(id), id);
  const throne = E.SMART_OBJECTS.find((o) => o.id === 'cardboard-throne');
  assert.equal(throne.capacity, 1);
  const s = E.createWorld(1, fam());
  assert.ok(E.scoreObject(s.agents.jumi, 'vacuum', s) < -50, '吸塵器對貓是災難');
  assert.ok(E.scoreObject(s.agents.grumpy, 'vacuum', s) > 0, '吸塵器對人是家務');
  assert.ok(E.scoreObject(s.agents.grumpy, 'grandma-feeding', s) < 0, '餵食點對嫌吵住戶是負的');
  assert.ok(E.scoreObject(s.agents.jumi, 'grandma-feeding', s) > 0, '餵食點對貓是正的');
});

test('決定性：同 seed 同結果、不同 seed 不同', () => {
  const a = run(E.createWorld(123, fam()), 600);
  const b = run(E.createWorld(123, fam()), 600);
  assert.deepEqual(a.events, b.events);
  assert.deepEqual(a.agents.jumi.needs, b.agents.jumi.needs);
  const c = run(E.createWorld(124, fam()), 600);
  assert.notDeepEqual(c.events.map((e) => e.type), a.events.map((e) => e.type));
});

test('property：1000 seed 需求不爆、無 NaN、佇列與占用不超限', () => {
  const cap = Object.fromEntries(E.SMART_OBJECTS.map((o) => [o.id, o.capacity]));
  for (let seed = 0; seed < 1000; seed++) {
    const s = run(E.createWorld(seed, fam()), 30);
    for (const a of Object.values(s.agents)) {
      for (const n of E.NEEDS) assert.ok(Number.isFinite(a.needs[n]) && a.needs[n] >= 0 && a.needs[n] <= 100, `${seed} ${a.id} ${n}=${a.needs[n]}`);
      assert.ok(a.queue.length <= E.QUEUE_MAX);
    }
    for (const inst of s.layout.objects) assert.ok((s.occupancy[inst.instanceId] || []).length <= cap[inst.defId], `${seed} ${inst.instanceId}`);
  }
});

test('個性真的改選擇：貪吃貓選魚碗、懶黏貓選沙發', () => {
  const mk = (p) => {
    const s = E.createWorld(1, { family: [{ name: 'A', personality: p }] });
    const c = s.agents['player-1'];
    Object.keys(c.needs).forEach((n) => { c.needs[n] = 40; });
    c.pos = { x: 5, y: 5 };
    return [s, c];
  };
  const [s1, greedy] = mk({ greedy: 0.95, lazy: 0.05, social: 0.1, territorial: 0.1, curious: 0.1, bold: 0.5 });
  const [s2, lazy] = mk({ greedy: 0.05, lazy: 0.95, social: 0.9, territorial: 0.1, curious: 0.1, bold: 0.5 });
  assert.ok(E.scoreObject(greedy, 'fish-bowl', s1) > E.scoreObject(greedy, 'sofa', s1));
  assert.ok(E.scoreObject(lazy, 'sofa', s2) > E.scoreObject(lazy, 'fish-bowl', s2));
});

test('自主 Top-K：不永遠選最佳解、只做可逆小事', () => {
  const s = run(E.createWorld(9, fam()), 50);
  let best = 0, notBest = 0;
  for (let i = 0; i < 400; i++) {
    const choice = E.chooseAutonomous(s.agents['player-1'], s);
    assert.ok(choice);
    assert.notEqual(choice.defId, 'vacuum');
    if (choice.rank === 0) best++; else notBest++;
  }
  assert.ok(notBest > 40, `Top-K 應常選非最佳，notBest=${notBest}`);
  assert.ok(best > 40, `但也不能完全亂選，best=${best}`);
});

test('玩家佇列：上限 4、插隊、取消、貓會反抗', () => {
  const s = E.createWorld(5, fam());
  let queued = 0, refusals = 0;
  for (let i = 0; i < 40 && queued < 4; i++) {
    const r = E.queueIntent(s, 'player-1', 'fish-bowl');
    if (r.ok) queued++; else if (r.refused) refusals++;
  }
  assert.equal(s.agents['player-1'].queue.length, 4);
  assert.equal(E.queueIntent(s, 'player-1', 'sofa').error, 'queue-full');
  assert.equal(E.cancelIntent(s, 'player-1', 0).ok, true);
  assert.equal(s.agents['player-1'].queue.length, 3);
  const before = s.agents['player-1'].queue.length;
  let frontOk = false;
  for (let i = 0; i < 30 && !frontOk; i++) frontOk = E.queueIntent(s, 'player-1', 'door', { front: true }).ok;
  assert.ok(frontOk && s.agents['player-1'].queue[0].defId === 'door', '插隊到佇列頭');
  assert.ok(s.agents['player-1'].queue.length <= before + 1);
  // 命令貓去吸塵器：幾乎必反抗並產生事件
  let refused = false;
  for (let seed = 0; seed < 20 && !refused; seed++) {
    const s2 = E.createWorld(seed, fam());
    const r = E.queueIntent(s2, 'jumi', 'vacuum');
    if (r.refused) {
      refused = true;
      assert.ok(s2.events.some((e) => e.type === 'refuse' && e.actor === 'jumi'));
      assert.equal(s2.agents.jumi.queue.length, 0);
    }
  }
  assert.ok(refused, '貓應反抗吸塵器指令');
  assert.equal(E.queueIntent(s, 'nobody', 'sofa').ok, false);
  assert.equal(E.queueIntent(s, 'player-1', '不存在的東西').ok, false);
});

test('需求耦合：吃→想睡+想上貓砂、玩→餓', () => {
  const setup = (defId) => {
    const s = E.createWorld(3, fam());
    Object.values(s.agents).forEach((a) => { a.idleTicks = 999; a.queue = []; a.current = null; });
    const cat = s.agents['player-1'];
    Object.keys(cat.needs).forEach((n) => { cat.needs[n] = 60; });
    cat.idleTicks = 0;
    const inst = s.layout.objects.find((o) => o.defId === defId);
    cat.current = { instanceId: inst.instanceId, defId, ticksLeft: 99, source: 'test', startedTick: 0 };
    s.occupancy[inst.instanceId] = [cat.id];
    return [s, cat];
  };
  const [sEat, eater] = setup('fish-bowl');
  const [sIdle, idler] = setup('fish-bowl'); idler.current = null; idler.idleTicks = 999; sIdle.occupancy['bowl-1'] = [];
  run(sEat, 6); run(sIdle, 6);
  assert.ok(eater.needs.hunger > idler.needs.hunger + 20, '吃飯補 hunger');
  assert.ok(eater.needs.energy < idler.needs.energy - 2, '吃→想睡');
  assert.ok(eater.needs.clean < idler.needs.clean - 2, '吃→想上貓砂');
  const [sPlay, player] = setup('toy-mouse');
  run(sPlay, 6);
  assert.ok(player.needs.fun > 75, '玩補 fun');
  assert.ok(player.needs.hunger < idler.needs.hunger - 3, '玩→餓');
});

test('記憶/目擊/記仇：吸塵器災難被記住、關係變差、影響打分', () => {
  const s = run(E.createWorld(11, fam()), 30);
  const rivalryBefore = s.agents.jumi.relationships.grumpy.rivalry;
  E.triggerVacuum(s, 'grumpy');
  assert.ok(s.events.some((e) => e.type === 'vacuum-start'));
  assert.ok(s.events.some((e) => e.type === 'flee-vacuum' && e.actor === 'jumi'));
  assert.ok(s.agents.jumi.memory.some((m) => m.type === 'flee-vacuum' && m.actor === 'jumi'));
  assert.ok(s.agents.jumi.relationships.grumpy.rivalry > rivalryBefore, '記仇');
  const ev = s.events.find((e) => e.type === 'vacuum-start');
  assert.ok(Array.isArray(ev.witnesses) && ev.icon && typeof ev.drama === 'number' && ev.tick > 0);
  // 被 rival 占住的紙箱，對玩家貓分數低於空紙箱（占用+關係+記仇修正）
  const s2 = E.createWorld(11, fam());
  const empty = E.scoreObject(s2.agents['player-1'], 'cardboard-throne', s2);
  s2.occupancy['throne-1'] = ['rival'];
  s2.agents.rival.pos = { x: 2, y: 2 };
  const occupied = E.scoreObject(s2.agents['player-1'], 'cardboard-throne', s2);
  assert.ok(occupied < empty - 10, `occupied=${occupied} empty=${empty}`);
});

test('公共儀式：餵食時間觸發、衝突會爆發', () => {
  const s = run(E.createWorld(42, fam()), E.FEEDING_TICK + 30);
  assert.ok(s.events.some((e) => e.type === 'ritual-start'));
  assert.ok(s.stats.rituals >= 1);
  let clash = false;
  for (let seed = 0; seed < 12 && !clash; seed++) {
    const s2 = run(E.createWorld(seed, fam()), E.DAY_LENGTH * 4);
    clash = s2.events.some((e) => e.type === 'ritual-clash' && e.witnesses.length >= 0 && e.drama >= 7);
  }
  assert.ok(clash, '餵食儀式應偶爾爆發衝突');
});

test('焗米：餓了喊飯呢/罐頭呢、蹭人、霧眼認錯人', () => {
  const s = E.createWorld(42, fam());
  s.agents.jumi.needs.hunger = 20; s.agents.jumi.shoutCooldown = 0;
  run(s, 3);
  const shout = s.events.find((e) => e.type === 'jumi-shout');
  assert.ok(shout && /飯呢|罐頭呢/.test(shout.text), shout && shout.text);
  const s2 = run(E.createWorld(42, fam()), 6000);
  assert.ok(s2.stats.rubs > 5, `rubs=${s2.stats.rubs}`);
  assert.ok(s2.stats.misidentify > 0, `misidentify=${s2.stats.misidentify}`);
});

test('佈局真的影響 score 與入住測試', () => {
  const s = E.createWorld(2, fam());
  const cat = s.agents['player-1']; cat.pos = { x: 7, y: 6 }; cat.needs.hunger = 30;
  const near = E.scoreObject(cat, 'fish-bowl', s);
  E.moveObject(s, 'bowl-1', 0, 0);
  const far = E.scoreObject(cat, 'fish-bowl', s);
  assert.ok(far < near - 5, `far=${far} near=${near}`);
  E.moveObject(s, 'bowl-1', 7, 6);
  E.moveObject(s, 'litter-1', 7, 5); // 貓砂搬到魚碗旁
  const litterNear = E.scoreObject(cat, 'fish-bowl', s);
  assert.ok(litterNear < near - 8, '貓砂靠魚碗扣分');
  const home = E.evaluateHome(s);
  assert.ok(home.warnings.some((w) => w.includes('貓砂')));
  for (const id of ['player-1', 'jumi', 'rival', 'elder']) {
    assert.ok(home.cats[id].favorite && home.cats[id].leastFavorite);
    assert.ok(home.cats[id].favorite.score >= home.cats[id].leastFavorite.score);
  }
  const sunScore = E.scoreObject(s.agents.elder, 'sun-window', s);
  E.moveObject(s, 'sun-1', 5, 0, { nearWindow: false });
  assert.ok(E.scoreObject(s.agents.elder, 'sun-window', s) < sunScore, '陽光位離窗扣分');
});

test('今日貓日記：4 格結構（起因/衝突/目擊/未解）', () => {
  const s = run(E.createWorld(42, fam()), 900);
  const diary = E.makeDiary(s);
  assert.equal(diary.panels.length, 4);
  assert.deepEqual(diary.panels.map((p) => p.role), ['cause', 'conflict', 'witness', 'unresolved']);
  for (const p of diary.panels) {
    assert.ok(p.icon && p.text && Array.isArray(p.witnesses));
    assert.ok(!/心想|覺得自己|內心/.test(p.text), '只給具體行為，不給內心獨白');
  }
  assert.ok(diary.hottestRivalry && diary.hottestRivalry.rivalry >= 0);
  const empty = E.makeDiary(E.createWorld(1, fam()));
  assert.equal(empty.panels.length, 4, '沒事件也不 crash');
});

test('存檔往返一致、垃圾輸入不 crash', () => {
  const s = run(E.createWorld(77, fam()), 300);
  const restored = E.deserialize(E.serialize(s));
  assert.ok(restored);
  run(s, 300); run(restored, 300);
  assert.deepEqual(restored.events, s.events);
  assert.deepEqual(restored.agents.jumi.needs, s.agents.jumi.needs);
  for (const junk of [null, undefined, '', 'not json', '{}', '[]', 42, { agents: 1 }, '{"agents":{}}']) {
    assert.equal(E.deserialize(junk), null, JSON.stringify(junk));
  }
});

test('防 degenerate：同行動遞減、大叫有冷卻', () => {
  const s = E.createWorld(4, fam());
  const cat = s.agents['player-1']; cat.needs.hunger = 25; cat.pos = { x: 7, y: 6 };
  const fresh = E.scoreObject(cat, 'fish-bowl', s);
  cat.repeat['fish-bowl'] = { count: 6, lastTick: s.tick };
  const farmed = E.scoreObject(cat, 'fish-bowl', s);
  assert.ok(farmed < fresh * 0.75, `farmed=${farmed} fresh=${fresh}`);
  const s2 = E.createWorld(4, fam());
  s2.agents.jumi.needs.hunger = 5;
  run(s2, 100);
  assert.ok(s2.stats.shouts <= 5, `大叫冷卻，shouts=${s2.stats.shouts}`);
  assert.ok(s2.stats.shouts >= 1);
});

test('bot 大軍：隨機玩家 20000 tick 無卡死、事件多樣、關係有變化', () => {
  // 測試端自己的 seeded RNG（決定性，不用 Math.random）
  let rs = 987654321;
  const rnd = () => { rs = (Math.imul(rs, 1103515245) + 12345) >>> 0; return rs / 4294967296; };
  const s = E.createWorld(2026, { family: [{ name: '小橘', personality: { greedy: 0.8 } }, { name: '阿包二號', personality: { lazy: 0.9 } }, { name: '衝衝', personality: { bold: 0.95, curious: 0.9 } }] });
  const rivalryStart = Object.values(s.agents).reduce((sum, a) => sum + Object.values(a.relationships).reduce((x, r) => x + r.rivalry, 0), 0);
  const typeCounts = {}; let lastSeq = 0;
  const lastActive = {}; const maxGap = {};
  Object.keys(s.agents).forEach((id) => { lastActive[id] = 0; maxGap[id] = 0; });
  const actions = ['fish-bowl', 'sofa', 'cardboard-throne', 'toy-mouse', 'sun-window', 'litter', 'door', 'high-cabinet', 'grandma-feeding', 'scratcher'];
  let playerOrders = 0;
  for (let i = 0; i < 20000; i++) {
    if (i % 7 === 0) {
      const catId = 'player-' + (1 + Math.floor(rnd() * 3));
      const r = E.queueIntent(s, catId, actions[Math.floor(rnd() * actions.length)], { front: rnd() < 0.2 });
      if (r.ok) playerOrders++;
    }
    E.tick(s, 1);
    for (const a of Object.values(s.agents)) {
      if (a.current || a.lastActionTick === s.tick) { maxGap[a.id] = Math.max(maxGap[a.id], s.tick - lastActive[a.id]); lastActive[a.id] = s.tick; }
      assert.ok(a.queue.length <= E.QUEUE_MAX);
    }
    if (i % 200 === 199) {
      for (const e of s.events) if (e.seq > lastSeq) { typeCounts[e.type] = (typeCounts[e.type] || 0) + 1; lastSeq = e.seq; }
    }
  }
  for (const e of s.events) if (e.seq > lastSeq) typeCounts[e.type] = (typeCounts[e.type] || 0) + 1;
  const rivalryEnd = Object.values(s.agents).reduce((sum, a) => sum + Object.values(a.relationships).reduce((x, r) => x + r.rivalry, 0), 0);
  const distinct = Object.keys(typeCounts).length;
  console.log('BOT 20000 tick:', JSON.stringify({ stats: s.stats, distinctEventTypes: distinct, typeCounts, playerOrders,
    maxGap: Math.max(...Object.values(maxGap)), rivalryStart: Math.round(rivalryStart), rivalryEnd: Math.round(rivalryEnd) }));
  assert.ok(distinct >= 12, `事件種類 ${distinct}`);
  assert.ok(s.stats.conflicts > 50, `conflicts=${s.stats.conflicts}`);
  assert.ok(s.stats.rituals > 50, `rituals=${s.stats.rituals}`);
  assert.ok(s.stats.shouts > 3, `shouts=${s.stats.shouts}`);
  assert.ok(s.stats.disasters > 3, `disasters=${s.stats.disasters}`);
  assert.ok(s.stats.misidentify > 3, `misidentify=${s.stats.misidentify}`);
  assert.ok(s.stats.refusals > 0, `refusals=${s.stats.refusals}`);
  assert.ok(playerOrders > 500, `playerOrders=${playerOrders}`);
  assert.ok(Math.max(...Object.values(maxGap)) < 120, `maxGap=${Math.max(...Object.values(maxGap))}`);
  assert.ok(Math.abs(rivalryEnd - rivalryStart) > 50, '關係總量應有明顯變化');
  for (const a of Object.values(s.agents)) for (const n of E.NEEDS) assert.ok(Number.isFinite(a.needs[n]));
});
