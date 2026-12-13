// Cat-family share codes.
//
// POST /api/share  { family: { cats: [1-3 cats], ... } }
//   -> { ok: true, shareCode, storage: 'kv' | 'encoded' }
// GET  /api/share?code=<shareCode>
//   -> { ok: true, family, storage: 'kv' | 'encoded' }
//
// Two storage paths, auto-detected via env.CAT_CITY_KV:
// - KV bound: family is stored in KV under a short random code
//   (share:<code>). The code is meaningless without that KV namespace.
// - No KV: pure encoded code, the code IS the data (contracts format
//   JMC1.<b64url>; cat1.<b64url>.<sum> only if contracts is absent),
//   decodable by any instance with zero storage. This is the default
//   until a KV namespace is actually created and bound in wrangler.toml.
// Encoded codes stay decodable even after KV is bound later.
import {
  json,
  apiErrorResponse,
  readJsonBody,
  validateFamily,
  encodeShareCode,
  decodeShareCode,
} from './_lib.js';

function randomKvCode() {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += (b % 36).toString(36);
  return `k${s}`;
}

export async function onRequestPost(context) {
  const body = await readJsonBody(context.request);
  if (!body.ok) return body.response;
  const input = body.value?.family ?? body.value;
  const checked = await validateFamily(input);
  if (!checked.ok) {
    return apiErrorResponse('invalid_family', checked.errors.join('; '), 400);
  }
  const kv = context.env?.CAT_CITY_KV;
  if (kv && typeof kv.put === 'function') {
    const shareCode = randomKvCode();
    await kv.put(`share:${shareCode}`, JSON.stringify(checked.value));
    return json({ ok: true, shareCode, storage: 'kv' }, 201);
  }
  const shareCode = await encodeShareCode(checked.value);
  if (!shareCode) {
    return apiErrorResponse('invalid_family', 'family too large to encode as a share code', 400);
  }
  return json({ ok: true, shareCode, storage: 'encoded' }, 201);
}

export async function onRequestGet(context) {
  const code = new URL(context.request.url).searchParams.get('code');
  if (!code) return apiErrorResponse('missing_code', 'query parameter ?code= is required', 400);
  if (code.length > 8192) return apiErrorResponse('invalid_code', 'share code too long', 400);

  // Self-contained codes (contracts JMC<ver>. or fallback cat1.) decode
  // without touching KV, even when KV is bound.
  if (code.startsWith('cat1.') || /^JMC\d+\./.test(code)) {
    const decoded = await decodeShareCode(code);
    if (!decoded.ok) return apiErrorResponse('invalid_code', decoded.errors.join('; '), 400);
    return json({ ok: true, family: decoded.value, storage: 'encoded' });
  }

  const kv = context.env?.CAT_CITY_KV;
  if (kv && typeof kv.get === 'function') {
    const raw = await kv.get(`share:${code}`);
    if (raw) {
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return apiErrorResponse('corrupt_share', 'stored share data is corrupted', 500);
      }
      const checked = await validateFamily(parsed);
      if (!checked.ok) return apiErrorResponse('corrupt_share', 'stored share data failed validation', 500);
      return json({ ok: true, family: checked.value, storage: 'kv' });
    }
    return apiErrorResponse('share_not_found', 'no family stored under this code', 404);
  }

  // No KV bound: only encoded codes can resolve. Try the contracts decoder
  // (in case it defines another self-contained format), else 404 honestly.
  const decoded = await decodeShareCode(code);
  if (decoded.ok) return json({ ok: true, family: decoded.value, storage: 'encoded' });
  return apiErrorResponse(
    'share_not_found',
    'unknown code format and no KV storage bound on this deployment',
    404,
  );
}
