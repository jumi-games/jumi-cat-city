// Big-meow chaos leaderboard.
//
// POST /api/chaos  { nickname, score } -> { ok, entry, rank, persistence }
// GET  /api/chaos                      -> { ok, entries, persistence, note }
//
// Persistence boundary (honest, not pretend):
// - env.CAT_CITY_KV bound: leaderboard JSON lives in KV under
//   'chaos:leaderboard' and survives deploys. KV is eventually
//   consistent and read-modify-write here is not atomic, so simultaneous
//   posts can rarely overwrite each other; acceptable for a free-tier
//   toy leaderboard, not a bank.
// - No KV: entries live in this isolate's memory only. They vanish on
//   redeploy/isolate recycle and different isolates see different boards.
//   The response says persistence:'memory' so the frontend never claims
//   otherwise.
// Rate limiting is likewise per-isolate in-memory (30 posts/min/IP);
// it slows casual spam, it is not a distributed limiter.
import {
  json,
  apiErrorResponse,
  readJsonBody,
  clampChaos,
  validateNickname,
  MAX_CHAOS_SCORE,
} from './_lib.js';

const KV_KEY = 'chaos:leaderboard';
const MAX_ENTRIES = 50;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;

let memoryEntries = [];
const rateMap = new Map(); // ip -> [timestamps]

// Test hook only; not reachable over HTTP.
export function __resetChaosStateForTests() {
  memoryEntries = [];
  rateMap.clear();
}

function clientIp(request) {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'anon'
  );
}

function rateLimited(ip, now) {
  const hits = (rateMap.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT) {
    rateMap.set(ip, hits);
    return true;
  }
  hits.push(now);
  rateMap.set(ip, hits);
  // Opportunistic cleanup so the map cannot grow unboundedly.
  if (rateMap.size > 10000) {
    for (const [key, times] of rateMap) {
      if (times.every((t) => now - t >= RATE_WINDOW_MS)) rateMap.delete(key);
    }
  }
  return false;
}

function sanitizeEntries(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (e) =>
        e &&
        typeof e.nickname === 'string' &&
        typeof e.score === 'number' &&
        Number.isFinite(e.score),
    )
    .map((e) => ({
      nickname: e.nickname.slice(0, 16),
      score: Math.min(MAX_CHAOS_SCORE, Math.max(0, Math.floor(e.score))),
      ts: typeof e.ts === 'string' ? e.ts : new Date(0).toISOString(),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_ENTRIES);
}

async function loadEntries(env) {
  const kv = env?.CAT_CITY_KV;
  if (kv && typeof kv.get === 'function') {
    const raw = await kv.get(KV_KEY);
    if (!raw) return { entries: [], persistence: 'kv' };
    try {
      return { entries: sanitizeEntries(JSON.parse(raw)), persistence: 'kv' };
    } catch {
      return { entries: [], persistence: 'kv' };
    }
  }
  return { entries: sanitizeEntries(memoryEntries), persistence: 'memory' };
}

async function saveEntries(env, entries) {
  const kv = env?.CAT_CITY_KV;
  if (kv && typeof kv.put === 'function') {
    await kv.put(KV_KEY, JSON.stringify(entries));
    return 'kv';
  }
  memoryEntries = entries;
  return 'memory';
}

export async function onRequestGet(context) {
  const { entries, persistence } = await loadEntries(context.env);
  return json({
    ok: true,
    entries,
    persistence,
    note:
      persistence === 'kv'
        ? 'stored in KV (eventually consistent)'
        : 'in-memory only on this isolate; resets on redeploy, not shared across isolates',
  });
}

export async function onRequestPost(context) {
  const now = Date.now();
  if (rateLimited(clientIp(context.request), now)) {
    return apiErrorResponse('rate_limited', `max ${RATE_LIMIT} posts per minute per IP`, 429);
  }
  const body = await readJsonBody(context.request);
  if (!body.ok) return body.response;

  const nickname = validateNickname(body.value?.nickname ?? body.value?.name);
  if (!nickname.ok) return apiErrorResponse('invalid_nickname', nickname.errors.join('; '), 400);

  const score = await clampChaos(body.value?.score);
  if (score === null) {
    return apiErrorResponse('invalid_score', 'score must be a finite number', 400);
  }

  const entry = { nickname: nickname.value, score, ts: new Date(now).toISOString() };
  const { entries } = await loadEntries(context.env);
  const merged = sanitizeEntries([...entries, entry]);
  const persistence = await saveEntries(context.env, merged);
  const rank = merged.indexOf(
    merged.find((e) => e.nickname === entry.nickname && e.score === entry.score && e.ts === entry.ts),
  );
  return json(
    { ok: true, entry, rank: rank === -1 ? null : rank + 1, persistence },
    201,
  );
}
