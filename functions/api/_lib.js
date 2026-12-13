// Shared helpers for the cat-city API (underscore file: not a route).
//
// shared/contracts.mjs (teammate slice, verified against the landed file)
// is the authority when present, imported relatively from
// ../../shared/contracts.mjs:
//   validateFamily(family)   -> { ok:true, value } | { ok:false, errors:[{field,code,message}] }
//   encodeShareCode(family)  -> { ok:true, value:'JMC1....' } | { ok:false, errors }
//   decodeShareCode(code)    -> same shape as validateFamily
//   clampChaosScore(score)   -> number in [0, LIMITS.chaosScoreMax]
//   apiError(code, message, details?) -> { ok:false, error:{code,message,details?} }
//                               code must be in contracts' ERROR_CODES whitelist
// The import is dynamic + try/catch with inline fallbacks below so the
// backend still runs if that file is ever absent; when present, contracts
// validation wins (strict whitelist, full cat DNA) and fallbacks only add
// outer bounds (size caps, markup-char scan, score re-clamp).

export const SERVICE = 'jumi-cat-city';
export const VERSION = '0.1.0';
export const MAX_BODY_BYTES = 16 * 1024;
export const MAX_FAMILY_BYTES = 4 * 1024;
export const MAX_CHAOS_SCORE = 100000;
export const MAX_NICKNAME_LEN = 16;

let contractsPromise = null;
export function loadContracts() {
  if (!contractsPromise) {
    contractsPromise = import('../../shared/contracts.mjs').catch((err) => {
      // Missing file is expected until integration; a present-but-broken
      // file also lands here, so log loudly rather than failing silently.
      console.error('shared/contracts.mjs unavailable, using inline fallback:', err?.message || err);
      return null;
    });
  }
  return contractsPromise;
}

// ---------- response helpers ----------

export function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

// Unified error shape (contracts apiError):
// { ok: false, error: { code, message, details? } } with code restricted
// to contracts' ERROR_CODES whitelist. Semantic internal codes are mapped
// onto the whitelist and preserved in details.reason.
const ERROR_CODE_MAP = {
  invalid_json: 'bad_request',
  missing_code: 'bad_request',
  invalid_family: 'validation_failed',
  invalid_code: 'validation_failed',
  invalid_nickname: 'validation_failed',
  invalid_score: 'validation_failed',
  invalid_date: 'validation_failed',
  share_not_found: 'not_found',
  body_too_large: 'payload_too_large',
  corrupt_share: 'internal',
  internal_error: 'internal',
  rate_limited: 'rate_limited',
};

export async function apiErrorResponse(code, message, status = 400, details) {
  const mapped = ERROR_CODE_MAP[code] || code;
  const mergedDetails = {
    ...(mapped !== code ? { reason: code } : {}),
    ...(details && typeof details === 'object' ? details : {}),
  };
  const hasDetails = Object.keys(mergedDetails).length > 0;
  const contracts = await loadContracts();
  if (contracts && typeof contracts.apiError === 'function') {
    try {
      const out = contracts.apiError(mapped, message, hasDetails ? mergedDetails : undefined);
      if (out && typeof out === 'object' && out.ok === false && out.error) {
        return json(out, status);
      }
    } catch {
      // fall through to inline shape
    }
  }
  const error = { code: mapped, message };
  if (hasDetails) error.details = mergedDetails;
  return json({ ok: false, error }, status);
}

function normalizeErrors(errors, fallbackMsg) {
  if (!Array.isArray(errors) || errors.length === 0) return [fallbackMsg];
  return errors.map((e) =>
    e && typeof e === 'object' ? `${e.field || '(root)'}: ${e.message || e.code || 'invalid'}` : String(e),
  );
}

export async function readJsonBody(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return { ok: false, response: await apiErrorResponse('body_too_large', `body exceeds ${MAX_BODY_BYTES} bytes`, 413) };
  }
  if (!text.trim()) {
    return { ok: false, response: await apiErrorResponse('invalid_json', 'request body must be JSON', 400) };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, response: await apiErrorResponse('invalid_json', 'request body is not valid JSON', 400) };
  }
}

// ---------- family validation (inline fallback) ----------

const KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function checkScalarFields(obj, label, errors) {
  const keys = Object.keys(obj);
  if (keys.length > 24) errors.push(`${label}: too many fields (max 24)`);
  for (const key of keys) {
    if (!KEY_RE.test(key) || FORBIDDEN_KEYS.has(key)) {
      errors.push(`${label}: invalid field name "${key}"`);
      continue;
    }
    const v = obj[key];
    if (typeof v === 'string') {
      if (v.length > 64) errors.push(`${label}.${key}: string too long (max 64)`);
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u001f\u007f<>]/.test(v)) errors.push(`${label}.${key}: forbidden characters`);
    } else if (typeof v === 'number') {
      if (!Number.isFinite(v)) errors.push(`${label}.${key}: number must be finite`);
    } else if (typeof v !== 'boolean' && v !== null) {
      errors.push(`${label}.${key}: only string/number/boolean/null allowed`);
    }
  }
}

// Accepts { cats: [...] , ...scalar family fields } or a bare cat array.
// Returns { ok: true, value: normalizedFamily } | { ok: false, errors: [] }
export function validateFamilyFallback(input) {
  const errors = [];
  let family = input;
  if (Array.isArray(input)) family = { cats: input };
  if (!isPlainObject(family)) {
    return { ok: false, errors: ['family must be an object with a cats array (or a cat array)'] };
  }
  let serialized;
  try {
    serialized = JSON.stringify(family);
  } catch {
    return { ok: false, errors: ['family is not JSON-serializable'] };
  }
  if (new TextEncoder().encode(serialized).length > MAX_FAMILY_BYTES) {
    errors.push(`family too large (max ${MAX_FAMILY_BYTES} bytes)`);
  }
  const { cats, ...rest } = family;
  checkScalarFields(rest, 'family', errors);
  if (!Array.isArray(cats)) {
    errors.push('family.cats must be an array');
  } else {
    if (cats.length < 1 || cats.length > 3) {
      errors.push('family must contain 1-3 cats');
    }
    cats.forEach((cat, i) => {
      if (!isPlainObject(cat) || Object.keys(cat).length === 0) {
        errors.push(`cats[${i}] must be a non-empty object`);
        return;
      }
      checkScalarFields(cat, `cats[${i}]`, errors);
      if (cat.name !== undefined && (typeof cat.name !== 'string' || cat.name.trim().length < 1 || cat.name.length > 24)) {
        errors.push(`cats[${i}].name must be a string of 1-24 chars`);
      }
    });
  }
  if (errors.length) return { ok: false, errors };
  // Deep copy through JSON so callers never share references with input.
  return { ok: true, value: JSON.parse(serialized) };
}

function scanForMarkup(value, depth = 0) {
  if (depth > 6) return true;
  if (typeof value === 'string') return /[<>\u0000-\u001f\u007f]/.test(value);
  if (Array.isArray(value)) return value.some((v) => scanForMarkup(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.values(value).some((v) => scanForMarkup(v, depth + 1));
  }
  return false;
}

// Contracts is the authority when present (strict whitelist + full cat
// DNA); the inline fallback only runs when contracts is unavailable.
// Outer bounds (byte cap, markup/control scan) apply either way.
export async function validateFamily(input) {
  const family = Array.isArray(input) ? { cats: input } : input;
  let serialized;
  try {
    serialized = JSON.stringify(family);
  } catch {
    return { ok: false, errors: ['family is not JSON-serializable'] };
  }
  if (serialized === undefined) return { ok: false, errors: ['family is required'] };
  if (new TextEncoder().encode(serialized).length > MAX_FAMILY_BYTES) {
    return { ok: false, errors: [`family too large (max ${MAX_FAMILY_BYTES} bytes)`] };
  }
  if (scanForMarkup(family)) {
    return { ok: false, errors: ['family contains forbidden markup/control characters'] };
  }
  const contracts = await loadContracts();
  if (contracts && typeof contracts.validateFamily === 'function') {
    try {
      const out = contracts.validateFamily(family);
      if (out && out.ok === true && out.value) return { ok: true, value: out.value };
      if (out && out.ok === false) {
        return { ok: false, errors: normalizeErrors(out.errors, 'family rejected by shared/contracts validateFamily') };
      }
      console.error('contracts.validateFamily returned unexpected shape, using fallback');
    } catch (err) {
      console.error('contracts.validateFamily threw, using fallback:', err?.message || err);
    }
  }
  return validateFamilyFallback(family);
}

// ---------- share code encode/decode (inline fallback) ----------
// Format: cat1.<base64url(utf8 JSON)>.<fnv1a hex checksum>
// The code IS the data: no storage needed, works on any instance.

function fnv1aHex(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function encodeShareCodeFallback(family) {
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(family)));
  return `cat1.${payload}.${fnv1aHex(payload)}`;
}

export function decodeShareCodeFallback(code) {
  if (typeof code !== 'string' || code.length > 8192) return { ok: false, errors: ['code too long or not a string'] };
  const parts = code.split('.');
  if (parts.length !== 3 || parts[0] !== 'cat1') return { ok: false, errors: ['unrecognized share code format'] };
  const [, payload, checksum] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || fnv1aHex(payload) !== checksum) {
    return { ok: false, errors: ['share code checksum mismatch (corrupted or tampered)'] };
  }
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload)));
  } catch {
    return { ok: false, errors: ['share code payload is not valid JSON'] };
  }
  return validateFamilyFallback(parsed);
}

// Returns the share code string, or null if contracts refuses to encode
// (e.g. payload over its byte cap) -- never silently emit a fallback-format
// code the frontend's contracts decoder cannot read.
export async function encodeShareCode(family) {
  const contracts = await loadContracts();
  if (contracts && typeof contracts.encodeShareCode === 'function') {
    try {
      const out = contracts.encodeShareCode(family);
      if (out && out.ok === true && typeof out.value === 'string') return out.value;
      if (out && out.ok === false) return null;
      if (typeof out === 'string') return out;
    } catch (err) {
      console.error('contracts.encodeShareCode threw:', err?.message || err);
      return null;
    }
  }
  return encodeShareCodeFallback(family);
}

export async function decodeShareCode(code) {
  // Our own format always decodes locally, even if contracts lands later,
  // so previously issued codes never break.
  if (typeof code === 'string' && code.startsWith('cat1.')) return decodeShareCodeFallback(code);
  const contracts = await loadContracts();
  if (contracts && typeof contracts.decodeShareCode === 'function') {
    try {
      const out = contracts.decodeShareCode(code);
      if (out && out.ok === true && out.value) return { ok: true, value: out.value };
      if (out && out.ok === false) {
        return { ok: false, errors: normalizeErrors(out.errors, 'share code rejected by shared/contracts decodeShareCode') };
      }
    } catch (err) {
      console.error('contracts.decodeShareCode threw, using fallback:', err?.message || err);
    }
  }
  return decodeShareCodeFallback(code);
}

// ---------- chaos score clamp ----------

export function clampChaosFallback(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  return Math.min(MAX_CHAOS_SCORE, Math.max(0, Math.floor(score)));
}

export async function clampChaos(score) {
  const base = clampChaosFallback(score);
  if (base === null) return null;
  const contracts = await loadContracts();
  const contractsClamp = contracts?.clampChaosScore || contracts?.clampChaos;
  if (typeof contractsClamp === 'function') {
    try {
      const out = contractsClamp(base);
      const rebounded = clampChaosFallback(typeof out === 'number' ? out : NaN);
      if (rebounded !== null) return rebounded;
    } catch (err) {
      console.error('contracts clamp threw, keeping fallback:', err?.message || err);
    }
  }
  return base;
}

// Nickname: 1-16 code points, letters/numbers/space/_/- only (CJK counts
// as letters). No markup, no control chars, no emoji-by-default.
const NICKNAME_RE = /^[\p{L}\p{N} _-]+$/u;
export function validateNickname(name) {
  if (typeof name !== 'string') return { ok: false, errors: ['nickname must be a string'] };
  const trimmed = name.trim();
  const len = [...trimmed].length;
  if (len < 1 || len > MAX_NICKNAME_LEN) {
    return { ok: false, errors: [`nickname must be 1-${MAX_NICKNAME_LEN} characters`] };
  }
  if (!NICKNAME_RE.test(trimmed)) {
    return { ok: false, errors: ['nickname may only contain letters, numbers, space, _ and -'] };
  }
  return { ok: true, value: trimmed };
}
