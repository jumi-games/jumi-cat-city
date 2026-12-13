// Backend tests: node --test tests/backend.test.mjs
// Handlers are imported directly and driven with real Request objects.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { onRequestGet as healthGet } from '../functions/api/health.js';
import {
  onRequestGet as shareGet,
  onRequestPost as sharePost,
} from '../functions/api/share.js';
import {
  onRequestGet as chaosGet,
  onRequestPost as chaosPost,
  __resetChaosStateForTests,
} from '../functions/api/chaos.js';
import { onRequestGet as dailyGet } from '../functions/api/daily.js';
import { onRequest as middleware } from '../functions/_middleware.js';

const BASE = 'https://jumi-cat-city.pages.dev';

function ctx(path, { method = 'GET', body, env = {}, headers = {} } = {}) {
  const init = { method, headers: { 'content-type': 'application/json', ...headers } };
  if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  return { request: new Request(BASE + path, init), env };
}

function fakeKv() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      store.set(key, value);
    },
  };
}

// Full cat DNA per shared/contracts.mjs whitelist (reserved neighbour
// name/id must not be used by player families).
function makeCat(overrides = {}) {
  return {
    name: '小橘',
    coatColor: 'orange',
    coatPattern: 'tabby',
    eyeColor: 'amber',
    leftEyeCloudiness: 0.6,
    rightEyeCloudiness: 0.2,
    bodyType: 'normal',
    size: 1,
    ageYears: 3,
    traits: ['noisy', 'hungry'],
    favoriteFood: 'canned-food',
    meowVolume: 9,
    ...overrides,
  };
}

const FAMILY = {
  familyName: '吵吵一家',
  cats: [makeCat(), makeCat({ name: '阿吵', coatColor: 'white', traits: ['sleeper'] })],
};

beforeEach(() => __resetChaosStateForTests());

// ---------- health ----------

test('health returns ok/service/version/ts', async () => {
  const res = await healthGet(ctx('/api/health'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, 'jumi-cat-city');
  assert.ok(body.version);
  assert.ok(!Number.isNaN(Date.parse(body.ts)));
});

// ---------- share: encoded path (no KV) ----------

test('share POST then GET round-trips the family (encoded, no KV)', async () => {
  const post = await sharePost(ctx('/api/share', { method: 'POST', body: { family: FAMILY } }));
  assert.equal(post.status, 201);
  const { shareCode, storage } = await post.json();
  assert.equal(storage, 'encoded');
  assert.match(shareCode, /^(JMC\d+\.|cat1\.)/);

  const get = await shareGet(ctx(`/api/share?code=${encodeURIComponent(shareCode)}`));
  assert.equal(get.status, 200);
  const body = await get.json();
  assert.deepEqual(body.family, FAMILY);
});

test('share accepts a bare cat array and 1 or 3 cats', async () => {
  for (const cats of [[FAMILY.cats[0]], [...FAMILY.cats, makeCat({ name: '三號', coatColor: 'black' })]]) {
    const post = await sharePost(ctx('/api/share', { method: 'POST', body: { family: { cats } } }));
    assert.equal(post.status, 201);
  }
});

test('share rejects 0 cats and 4 cats', async () => {
  for (const cats of [[], [1, 2, 3, 4].map((n) => makeCat({ name: `貓${n}` }))]) {
    const res = await sharePost(ctx('/api/share', { method: 'POST', body: { family: { cats } } }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).ok, false);
  }
});

test('share rejects malicious / oversized input', async () => {
  const cases = [
    { family: { cats: [makeCat({ name: '<script>x</script>' })] } }, // markup chars
    { family: { cats: [makeCat({ name: 'x'.repeat(100) })] } }, // oversized name
    { family: { cats: [makeCat({ nested: { deep: true } })] } }, // unknown field
    { family: { cats: [makeCat({ coatColor: 'rainbow' })] } }, // enum whitelist
    { family: { cats: [makeCat({ name: '焗米' })] } }, // reserved neighbour name
    { family: 'not-an-object' },
    { family: { familyName: 'y'.repeat(5000), cats: [makeCat()] } }, // family > 4KiB
  ];
  for (const body of cases) {
    const res = await sharePost(ctx('/api/share', { method: 'POST', body }));
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.equal({}.polluted, undefined);
});

test('share rejects invalid JSON and missing/tampered code', async () => {
  const badJson = await sharePost(ctx('/api/share', { method: 'POST', body: '{nope' }));
  assert.equal(badJson.status, 400);

  const missing = await shareGet(ctx('/api/share'));
  assert.equal(missing.status, 400);

  const post = await sharePost(ctx('/api/share', { method: 'POST', body: { family: FAMILY } }));
  const { shareCode } = await post.json();
  const tampered = `${shareCode}!!!`; // invalid base64url chars
  const res = await shareGet(ctx(`/api/share?code=${encodeURIComponent(tampered)}`));
  assert.equal(res.status, 400);

  const unknown = await shareGet(ctx('/api/share?code=kdoesnotexist'));
  assert.equal(unknown.status, 404);
});

// ---------- share: KV path ----------

test('share uses KV when bound: short code round-trips, unknown 404', async () => {
  const env = { CAT_CITY_KV: fakeKv() };
  const post = await sharePost(ctx('/api/share', { method: 'POST', body: { family: FAMILY }, env }));
  assert.equal(post.status, 201);
  const { shareCode, storage } = await post.json();
  assert.equal(storage, 'kv');
  assert.ok(!/^(JMC\d+\.|cat1\.)/.test(shareCode));
  assert.equal(env.CAT_CITY_KV.store.size, 1);

  const get = await shareGet(ctx(`/api/share?code=${shareCode}`, { env }));
  assert.equal(get.status, 200);
  assert.deepEqual((await get.json()).family, FAMILY);

  const missing = await shareGet(ctx('/api/share?code=knope', { env }));
  assert.equal(missing.status, 404);
});

test('encoded codes still decode after KV is bound', async () => {
  const post = await sharePost(ctx('/api/share', { method: 'POST', body: { family: FAMILY } }));
  const { shareCode } = await post.json();
  const env = { CAT_CITY_KV: fakeKv() };
  const get = await shareGet(ctx(`/api/share?code=${encodeURIComponent(shareCode)}`, { env }));
  assert.equal(get.status, 200);
  assert.deepEqual((await get.json()).family, FAMILY);
});

// ---------- chaos ----------

test('chaos POST clamps score to [0, 100000] and floors', async () => {
  const over = await chaosPost(ctx('/api/chaos', { method: 'POST', body: { nickname: '吵王', score: 999999999 } }));
  assert.equal(over.status, 201);
  assert.equal((await over.json()).entry.score, 100000);

  const under = await chaosPost(ctx('/api/chaos', { method: 'POST', body: { nickname: '安靜貓', score: -50 } }));
  assert.equal((await under.json()).entry.score, 0);

  const frac = await chaosPost(ctx('/api/chaos', { method: 'POST', body: { nickname: 'frac', score: 12.9 } }));
  assert.equal((await frac.json()).entry.score, 12);
});

test('chaos rejects bad nickname and non-numeric score', async () => {
  const bad = [
    { nickname: '<b>x</b>', score: 10 },
    { nickname: 'x'.repeat(17), score: 10 },
    { nickname: '', score: 10 },
    { nickname: 'ok', score: 'lots' },
    { nickname: 'ok' },
    { score: 10 },
  ];
  for (const body of bad) {
    const res = await chaosPost(ctx('/api/chaos', { method: 'POST', body }));
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test('chaos GET returns sorted leaderboard labelled memory persistence', async () => {
  await chaosPost(ctx('/api/chaos', { method: 'POST', body: { nickname: 'low', score: 5 } }));
  await chaosPost(ctx('/api/chaos', { method: 'POST', body: { nickname: 'high', score: 500 } }));
  await chaosPost(ctx('/api/chaos', { method: 'POST', body: { nickname: 'mid', score: 50 } }));
  const res = await chaosGet(ctx('/api/chaos'));
  const body = await res.json();
  assert.equal(body.persistence, 'memory');
  assert.match(body.note, /in-memory/);
  assert.deepEqual(body.entries.map((e) => e.nickname), ['high', 'mid', 'low']);
});

test('chaos uses KV when bound and says so', async () => {
  const env = { CAT_CITY_KV: fakeKv() };
  const post = await chaosPost(ctx('/api/chaos', { method: 'POST', body: { nickname: 'kv貓', score: 42 }, env }));
  assert.equal((await post.json()).persistence, 'kv');
  const get = await chaosGet(ctx('/api/chaos', { env }));
  const body = await get.json();
  assert.equal(body.persistence, 'kv');
  assert.equal(body.entries.length, 1);
  assert.equal(body.entries[0].score, 42);
});

test('chaos rate-limits after 30 posts/min from one IP', async () => {
  const headers = { 'cf-connecting-ip': '203.0.113.7' };
  let last;
  for (let i = 0; i < 31; i++) {
    last = await chaosPost(ctx('/api/chaos', { method: 'POST', body: { nickname: 'spam', score: i }, headers }));
  }
  assert.equal(last.status, 429);
  // A different IP is unaffected.
  const other = await chaosPost(
    ctx('/api/chaos', { method: 'POST', body: { nickname: 'spam', score: 1 }, headers: { 'cf-connecting-ip': '203.0.113.8' } }),
  );
  assert.equal(other.status, 201);
});

// ---------- daily ----------

test('daily is deterministic for a given date', async () => {
  const a = await (await dailyGet(ctx('/api/daily?date=2026-12-14'))).json();
  const b = await (await dailyGet(ctx('/api/daily?date=2026-12-14'))).json();
  assert.deepEqual(a, b);
  assert.equal(a.date, '2026-12-14');
  assert.equal(typeof a.seed, 'number');
  assert.ok(a.weather.code && a.event.code);
  assert.ok(a.seeds.weather !== a.seeds.event);
});

test('daily differs across dates and rejects fake dates', async () => {
  const a = await (await dailyGet(ctx('/api/daily?date=2026-12-14'))).json();
  const b = await (await dailyGet(ctx('/api/daily?date=2026-12-15'))).json();
  assert.notEqual(a.seed, b.seed);

  for (const bad of ['2026-02-30', '14-12-2026', 'tomorrow', '1999-01-01']) {
    const res = await dailyGet(ctx(`/api/daily?date=${bad}`));
    assert.equal(res.status, 400, bad);
  }
});

test('daily without date returns a Taipei date', async () => {
  const body = await (await dailyGet(ctx('/api/daily'))).json();
  assert.match(body.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(body.timezone, 'Asia/Taipei');
});

// ---------- middleware ----------

test('middleware answers CORS preflight for /api/*', async () => {
  const res = await middleware({
    request: new Request(`${BASE}/api/share`, { method: 'OPTIONS' }),
    env: {},
    next: async () => new Response('should not run'),
  });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});

test('middleware rejects oversized body with unified error shape', async () => {
  const res = await middleware({
    request: new Request(`${BASE}/api/share`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ blob: 'x'.repeat(20000) }),
    }),
    env: {},
    next: async () => new Response('should not run'),
  });
  assert.equal(res.status, 413);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'payload_too_large');
});

test('middleware adds CORS + no-store to API responses, passes static through', async () => {
  const api = await middleware({
    request: new Request(`${BASE}/api/health`),
    env: {},
    next: async () => new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }),
  });
  assert.equal(api.headers.get('access-control-allow-origin'), '*');
  assert.equal(api.headers.get('cache-control'), 'no-store');

  const statik = await middleware({
    request: new Request(`${BASE}/index.html`),
    env: {},
    next: async () => new Response('<html></html>', { headers: { 'cache-control': 'public' } }),
  });
  assert.equal(statik.headers.get('cache-control'), 'public');
  assert.equal(statik.headers.get('access-control-allow-origin'), null);
});

test('middleware converts handler throws to unified 500', async () => {
  const res = await middleware({
    request: new Request(`${BASE}/api/health`),
    env: {},
    next: async () => {
      throw new Error('boom');
    },
  });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error.code, 'internal');
});
