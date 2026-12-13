// tests/shared.test.mjs — shared/contracts.mjs 契約測試
// 跑法：node --test tests/shared.test.mjs
// property-style：用固定 seed 的 RNG 產生 1000 組隨機合法 DNA，
// 測試本身完全決定性（同 seed 同資料），失敗可重現。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CONTRACT_VERSION, LIMITS,
  COAT_COLORS, COAT_PATTERNS, EYE_COLORS, BODY_TYPES,
  PERSONALITY_TRAITS, FAVORITE_FOODS, ERROR_CODES,
  validateCatDNA, validateFamily,
  hashSeed, createRng, chunkSeed,
  encodeShareCode, decodeShareCode,
  clampChaosScore, apiOk, apiError, isApiError,
} from '../shared/contracts.mjs';

const validCat = (overrides = {}) => ({
  name: '小橘',
  coatColor: 'orange',
  coatPattern: 'tabby',
  eyeColor: 'amber',
  leftEyeCloudiness: 0.1,
  rightEyeCloudiness: 0.2,
  bodyType: 'normal',
  size: 1.0,
  ageYears: 3,
  traits: ['noisy', 'hungry'],
  favoriteFood: 'canned-food',
  meowVolume: 8,
  ...overrides,
});

// ---------------------------------------------------------------------------
// Cat DNA 基本驗證
// ---------------------------------------------------------------------------

test('合法 DNA 通過且回傳新物件（非原引用）', () => {
  const input = validCat();
  const r = validateCatDNA(input);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, input);
  assert.notEqual(r.value, input);
});

test('名字前後空白被 trim', () => {
  const r = validateCatDNA(validCat({ name: '  小橘  ' }));
  assert.equal(r.ok, true);
  assert.equal(r.value.name, '小橘');
});

test('可選欄位 id / secondaryColor 缺席也合法', () => {
  assert.equal(validateCatDNA(validCat()).ok, true);
  assert.equal(
    validateCatDNA(validCat({ id: 'cat-01', secondaryColor: 'white' })).ok,
    true,
  );
});

// ---------------------------------------------------------------------------
// 惡意 / 壞輸入拒絕（不 throw、回 ok:false）
// ---------------------------------------------------------------------------

test('非物件輸入全部拒絕且不 throw', () => {
  for (const bad of [null, undefined, 42, 'cat', [], true, () => {}]) {
    const r = validateCatDNA(bad);
    assert.equal(r.ok, false, String(bad));
    assert.ok(r.errors.length >= 1);
  }
});

test('未知欄位拒絕（含 __proto__ / constructor 注入）', () => {
  assert.equal(validateCatDNA(validCat({ admin: true })).ok, false);
  const polluted = JSON.parse(
    JSON.stringify(validCat()).slice(0, -1) +
    ',"__proto__":{"polluted":true}}',
  );
  assert.equal(validateCatDNA(polluted).ok, false);
  assert.equal({}.polluted, undefined); // 原型沒被污染
  const ctor = JSON.parse(
    JSON.stringify(validCat()).slice(0, -1) + ',"constructor":1}',
  );
  assert.equal(validateCatDNA(ctor).ok, false);
});

test('白名單外 enum 拒絕', () => {
  for (const patch of [
    { coatColor: 'rainbow' }, { coatPattern: 'plaid' },
    { eyeColor: 'red' }, { bodyType: 'huge' },
    { favoriteFood: 'pizza' }, { traits: ['evil'] },
    { coatColor: 123 }, { traits: [null] },
  ]) {
    assert.equal(validateCatDNA(validCat(patch)).ok, false, JSON.stringify(patch));
  }
});

test('數字邊界：NaN / Infinity / 超界拒絕，端點合法', () => {
  for (const patch of [
    { size: NaN }, { size: Infinity }, { size: 0.69 }, { size: 1.31 },
    { ageYears: -1 }, { ageYears: 26 }, { ageYears: '3' },
    { leftEyeCloudiness: -0.1 }, { rightEyeCloudiness: 1.1 },
    { meowVolume: -1 }, { meowVolume: 11 }, { meowVolume: null },
  ]) {
    assert.equal(validateCatDNA(validCat(patch)).ok, false, JSON.stringify(patch));
  }
  for (const patch of [
    { size: LIMITS.sizeMin }, { size: LIMITS.sizeMax },
    { leftEyeCloudiness: 0, rightEyeCloudiness: 1 },
    { meowVolume: 0 }, { meowVolume: 10 }, { ageYears: 0 },
  ]) {
    assert.equal(validateCatDNA(validCat(patch)).ok, true, JSON.stringify(patch));
  }
});

test('名字：空、超長、控制字元、非字串拒絕', () => {
  for (const name of ['', '   ', '喵'.repeat(17), 'a\nb', 'a\u0000b', 42, null, ['x']]) {
    assert.equal(validateCatDNA(validCat({ name })).ok, false, JSON.stringify(name));
  }
  assert.equal(validateCatDNA(validCat({ name: '喵'.repeat(16) })).ok, true);
});

test('traits：數量與重複檢查', () => {
  assert.equal(validateCatDNA(validCat({ traits: [] })).ok, false);
  assert.equal(
    validateCatDNA(validCat({ traits: PERSONALITY_TRAITS.slice(0, 5) })).ok,
    false,
  );
  assert.equal(
    validateCatDNA(validCat({ traits: ['noisy', 'noisy'] })).ok, false);
  assert.equal(validateCatDNA(validCat({ traits: 'noisy' })).ok, false);
  assert.equal(
    validateCatDNA(validCat({ traits: PERSONALITY_TRAITS.slice(0, 4) })).ok,
    true,
  );
});

test('地頭貓鄰居保留 id / 名字不可冒用', () => {
  assert.equal(validateCatDNA(validCat({ id: 'jumi' })).ok, false);
  assert.equal(validateCatDNA(validCat({ name: '焗米' })).ok, false);
  assert.equal(validateCatDNA(validCat({ name: ' 焗米 ' })).ok, false);
});

test('id 格式檢查', () => {
  for (const id of ['', 'Cat', 'a b', '-abc', 'a'.repeat(33), 42]) {
    assert.equal(validateCatDNA(validCat({ id })).ok, false, String(id));
  }
  assert.equal(validateCatDNA(validCat({ id: 'a'.repeat(32) })).ok, true);
});

test('缺必填欄位拒絕且一次回全部錯誤', () => {
  const r = validateCatDNA({ name: '只有名字' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.length >= 5);
});

// ---------------------------------------------------------------------------
// Family 驗證
// ---------------------------------------------------------------------------

test('family 1–3 隻合法，0 / 4 隻拒絕', () => {
  const cats = [validCat({ name: '甲' }), validCat({ name: '乙' }),
    validCat({ name: '丙' }), validCat({ name: '丁' })];
  assert.equal(validateFamily({ cats: cats.slice(0, 1) }).ok, true);
  assert.equal(validateFamily({ cats: cats.slice(0, 3) }).ok, true);
  assert.equal(validateFamily({ cats: [] }).ok, false);
  assert.equal(validateFamily({ cats }).ok, false);
  assert.equal(validateFamily({}).ok, false);
  assert.equal(validateFamily(null).ok, false);
  assert.equal(validateFamily({ cats: '三隻' }).ok, false);
});

test('family 內貓名 / id 重複拒絕', () => {
  assert.equal(validateFamily({
    cats: [validCat({ name: '同名' }), validCat({ name: '同名' })],
  }).ok, false);
  assert.equal(validateFamily({
    cats: [validCat({ name: '甲', id: 'x1' }), validCat({ name: '乙', id: 'x1' })],
  }).ok, false);
});

test('family 未知欄位與壞貓錯誤路徑正確', () => {
  assert.equal(validateFamily({ cats: [validCat()], cheat: 1 }).ok, false);
  const r = validateFamily({ cats: [validCat(), validCat({ size: 99 })] });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.field === 'cats[1].size'));
});

test('familyName 可選、超長拒絕', () => {
  assert.equal(
    validateFamily({ familyName: '吵鬧之家', cats: [validCat()] }).ok, true);
  assert.equal(
    validateFamily({ familyName: '家'.repeat(25), cats: [validCat()] }).ok,
    false,
  );
});

// ---------------------------------------------------------------------------
// RNG 決定性
// ---------------------------------------------------------------------------

test('同 seed 同序列（100 個值逐一相等）', () => {
  const a = createRng('jumi-city-001');
  const b = createRng('jumi-city-001');
  for (let i = 0; i < 100; i++) assert.equal(a.next(), b.next());
});

test('不同 seed 不同序列；數字與字串 seed 穩定', () => {
  const seq = (seed) => {
    const r = createRng(seed);
    return Array.from({ length: 10 }, () => r.next());
  };
  assert.notDeepEqual(seq('seed-a'), seq('seed-b'));
  assert.deepEqual(seq(42), seq(42));
  assert.equal(hashSeed('x'), hashSeed('x'));
  assert.notEqual(hashSeed('x'), hashSeed('y'));
});

test('rng.next 落在 [0,1)，int 落在含端點範圍，pick 在陣列內', () => {
  const r = createRng('range-check');
  for (let i = 0; i < 5000; i++) {
    const v = r.next();
    assert.ok(v >= 0 && v < 1);
  }
  const r2 = createRng('int-check');
  const seen = new Set();
  for (let i = 0; i < 5000; i++) {
    const v = r2.int(3, 7);
    assert.ok(Number.isInteger(v) && v >= 3 && v <= 7);
    seen.add(v);
  }
  assert.equal(seen.size, 5); // 五個值都出現過（固定 seed，結果決定性）
  const r3 = createRng('pick-check');
  for (let i = 0; i < 100; i++) assert.ok(['a', 'b'].includes(r3.pick(['a', 'b'])));
  assert.throws(() => r3.int(5, 4), RangeError);
  assert.throws(() => r3.pick([]), RangeError);
});

test('fork 子串流與呼叫順序無關且彼此不同', () => {
  const world1 = createRng('world');
  const npcFirst = world1.fork('npc:1').next();
  world1.next(); world1.next(); // 主串流先消耗，子串流不受影響
  const npcAfter = world1.fork('npc:1').next();
  assert.equal(npcFirst, npcAfter);
  assert.notEqual(
    createRng('world').fork('npc:1').next(),
    createRng('world').fork('npc:2').next(),
  );
});

test('chunkSeed 決定性、鄰居不同、非整數座標拒絕', () => {
  assert.equal(chunkSeed('w', 3, -2), chunkSeed('w', 3, -2));
  assert.notEqual(chunkSeed('w', 3, -2), chunkSeed('w', 3, -1));
  assert.notEqual(chunkSeed('w', 3, -2), chunkSeed('w2', 3, -2));
  const a = createRng(chunkSeed('w', 0, 0));
  const b = createRng(chunkSeed('w', 0, 0));
  assert.equal(a.next(), b.next());
  assert.throws(() => chunkSeed('w', 1.5, 0), RangeError);
});

// ---------------------------------------------------------------------------
// Share code
// ---------------------------------------------------------------------------

test('share code 往返：編碼再解碼 deepEqual 原家庭', () => {
  const family = {
    familyName: '吵鬧之家',
    cats: [validCat({ name: '甲貓' }), validCat({ name: '乙貓', id: 'cat-b' })],
  };
  const enc = encodeShareCode(family);
  assert.equal(enc.ok, true);
  assert.ok(enc.value.startsWith(`JMC${CONTRACT_VERSION}.`));
  assert.ok(enc.value.length <= LIMITS.shareCodeMaxChars);
  const dec = decodeShareCode(enc.value);
  assert.equal(dec.ok, true);
  assert.deepEqual(dec.value, validateFamily(family).value);
});

test('不合法家庭不准編碼', () => {
  assert.equal(encodeShareCode({ cats: [] }).ok, false);
  assert.equal(encodeShareCode(null).ok, false);
  assert.equal(encodeShareCode({ cats: [validCat({ name: '焗米' })] }).ok, false);
});

test('壞 share code 全部拒絕且不 throw', () => {
  const good = encodeShareCode({ cats: [validCat()] }).value;
  const badCodes = [
    null, undefined, 42, '', '   ', 'hello',
    'JMC99.' + good.split('.')[1],          // 錯誤版本
    good.slice(0, -3),                       // 截斷
    good + '!!!',                            // 非法字元
    'JMC1.',                                 // 空內容
    'JMC1.A',                                // 不可能長度
    'JMC1.' + 'A'.repeat(5000),              // 超長
    'JMC1.' + Buffer.from('not json').toString('base64url'),
    'JMC1.' + Buffer.from('{"v":1}').toString('base64url'),
    'JMC1.' + Buffer.from('{"v":2,"family":{"cats":[]}}').toString('base64url'),
    'JMC1.' + Buffer.from(
      '{"v":1,"family":{"cats":[]},"extra":1}').toString('base64url'),
    'JMC1.' + Buffer.from(
      '{"v":1,"family":{"cats":[{"name":"焗米"}]}}').toString('base64url'),
  ];
  for (const code of badCodes) {
    const r = decodeShareCode(code);
    assert.equal(r.ok, false, String(code).slice(0, 60));
  }
});

test('share code 前後空白可容忍，竄改內容被 schema 擋下', () => {
  const good = encodeShareCode({ cats: [validCat()] }).value;
  assert.equal(decodeShareCode(`  ${good}  `).ok, true);
  // 把 payload 換成合法 JSON 但 cats 超量 → schema 拒絕
  const evil = 'JMC1.' + Buffer.from(JSON.stringify({
    v: 1,
    family: { cats: [validCat(), validCat(), validCat(), validCat()] },
  })).toString('base64url');
  assert.equal(decodeShareCode(evil).ok, false);
});

// ---------------------------------------------------------------------------
// Chaos score clamp
// ---------------------------------------------------------------------------

test('clampChaosScore 邊界與壞輸入', () => {
  assert.equal(clampChaosScore(0), 0);
  assert.equal(clampChaosScore(123.9), 123);
  assert.equal(clampChaosScore(-50), 0);
  assert.equal(clampChaosScore(10 ** 12), LIMITS.chaosScoreMax);
  assert.equal(clampChaosScore(LIMITS.chaosScoreMax), LIMITS.chaosScoreMax);
  for (const bad of [NaN, Infinity, -Infinity, '999', null, undefined, {}]) {
    assert.equal(clampChaosScore(bad), 0, String(bad));
  }
});

// ---------------------------------------------------------------------------
// API 格式
// ---------------------------------------------------------------------------

test('apiOk / apiError / isApiError 形狀', () => {
  assert.deepEqual(apiOk({ a: 1 }), { ok: true, data: { a: 1 } });
  const e = apiError('validation_failed', '欄位錯誤', [{ field: 'name' }]);
  assert.equal(e.ok, false);
  assert.equal(e.error.code, 'validation_failed');
  assert.equal(e.error.message, '欄位錯誤');
  assert.deepEqual(e.error.details, [{ field: 'name' }]);
  assert.equal(isApiError(e), true);
  assert.equal(isApiError(apiOk(null)), false);
  assert.equal(isApiError(null), false);
  assert.equal(isApiError({ ok: false, error: { code: 'nope', message: 'x' } }),
    false);
});

test('apiError 未知 code 降級 internal、空 message 給預設', () => {
  const e = apiError('drop_table', '');
  assert.equal(e.error.code, 'internal');
  assert.ok(e.error.message.length > 0);
  for (const code of ERROR_CODES) {
    assert.equal(apiError(code, 'x').error.code, code);
  }
});

// ---------------------------------------------------------------------------
// Property-style：1000 組隨機合法 DNA 驗證 + share 往返
// ---------------------------------------------------------------------------

function randomCat(rng, i) {
  const traitCount = rng.int(1, 4);
  const pool = [...PERSONALITY_TRAITS];
  const traits = [];
  for (let t = 0; t < traitCount; t++) {
    traits.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]);
  }
  const cat = {
    name: `貓${i}`, // 保證家庭內不重名、長度合法
    coatColor: rng.pick(COAT_COLORS),
    coatPattern: rng.pick(COAT_PATTERNS),
    eyeColor: rng.pick(EYE_COLORS),
    leftEyeCloudiness: rng.next(),
    rightEyeCloudiness: rng.next(),
    bodyType: rng.pick(BODY_TYPES),
    size: LIMITS.sizeMin + rng.next() * (LIMITS.sizeMax - LIMITS.sizeMin),
    ageYears: rng.int(0, 25),
    traits,
    favoriteFood: rng.pick(FAVORITE_FOODS),
    meowVolume: rng.int(0, 10),
  };
  if (rng.next() < 0.5) cat.secondaryColor = rng.pick(COAT_COLORS);
  if (rng.next() < 0.5) cat.id = `cat-${i}`;
  return cat;
}

test('property: 1000 組隨機 DNA 全通過驗證', () => {
  const rng = createRng('property-dna-1000');
  for (let i = 0; i < 1000; i++) {
    const cat = randomCat(rng, i);
    const r = validateCatDNA(cat);
    assert.equal(r.ok, true, `第 ${i} 組失敗: ${JSON.stringify(r.errors)}`);
    assert.deepEqual(r.value, cat);
  }
});

test('property: 1000 組隨機家庭 share code 往返一致', () => {
  const rng = createRng('property-share-1000');
  for (let i = 0; i < 1000; i++) {
    const catCount = rng.int(1, 3);
    const family = {
      cats: Array.from({ length: catCount }, (_, k) => randomCat(rng, i * 3 + k)),
    };
    if (rng.next() < 0.5) family.familyName = `家庭${i}`;
    const enc = encodeShareCode(family);
    assert.equal(enc.ok, true, `第 ${i} 組編碼失敗`);
    const dec = decodeShareCode(enc.value);
    assert.equal(dec.ok, true, `第 ${i} 組解碼失敗`);
    assert.deepEqual(dec.value, validateFamily(family).value);
  }
});

test('property: 隨機竄改 share code 一個字元不會解出不同家庭還宣稱合法結構外資料', () => {
  // 竄改可能仍是合法 JSON 的機率極低；這裡只斷言「不 throw、
  // 且若解碼成功，結果必通過 family schema」——即解碼器永不放行壞資料。
  const rng = createRng('property-tamper');
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  for (let i = 0; i < 1000; i++) {
    const family = { cats: [randomCat(rng, i)] };
    const code = encodeShareCode(family).value;
    const pos = rng.int(5, code.length - 1);
    const replacement = alphabet[rng.int(0, alphabet.length - 1)];
    const tampered = code.slice(0, pos) + replacement + code.slice(pos + 1);
    const dec = decodeShareCode(tampered);
    if (dec.ok) {
      assert.equal(validateFamily(dec.value).ok, true);
    }
  }
});

test('property: 隨機垃圾輸入餵所有驗證函數都不 throw', () => {
  const rng = createRng('property-garbage');
  const garbage = () => {
    const kind = rng.int(0, 7);
    switch (kind) {
      case 0: return null;
      case 1: return rng.next() * 1e9;
      case 2: return 'x'.repeat(rng.int(0, 5000));
      case 3: return Array.from({ length: rng.int(0, 5) }, () => garbageShallow(rng));
      case 4: return { name: garbageShallow(rng), traits: garbageShallow(rng) };
      case 5: return { cats: garbageShallow(rng) };
      case 6: return NaN;
      default: return undefined;
    }
  };
  const garbageShallow = (r) =>
    [null, 1, 'a', [], {}, true, NaN][r.int(0, 6)];
  for (let i = 0; i < 1000; i++) {
    const g = garbage();
    for (const fn of [validateCatDNA, validateFamily, decodeShareCode]) {
      const r = fn(g);
      assert.equal(typeof r.ok, 'boolean');
      if (!r.ok) assert.ok(Array.isArray(r.errors) && r.errors.length >= 1);
    }
    assert.ok(clampChaosScore(g) >= 0);
  }
});
