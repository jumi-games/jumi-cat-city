// shared/contracts.mjs — 前後端共用契約層（Elephant 規格，見 docs/ARCHITECTURE.md）
//
// 鐵律：
// - 零外部依賴、無 DOM、無 Node 專屬 API（不用 Node 的 buffer/process/fs 模組）。
//   瀏覽器、Cloudflare Workers、Node 測試三邊都能直接 import。
// - 所有驗證函數對任意輸入（null、陣列、惡意物件）都不 throw，
//   一律回傳 { ok: true, value } 或 { ok: false, errors: [...] }。
// - 白名單制：未知欄位直接拒絕，不默默吞掉。後端不信任 client，
//   前端驗證只是體驗，後端必須用同一份函數再驗一次。

export const CONTRACT_VERSION = 1;

// ---------------------------------------------------------------------------
// 上限與白名單（單一真相來源：前後端都從這裡讀，不要各自抄一份）
// ---------------------------------------------------------------------------

export const LIMITS = Object.freeze({
  catNameMax: 16, // 貓名長度（code point 計）
  familyNameMax: 24,
  familyMinCats: 1,
  familyMaxCats: 3,
  traitsMin: 1,
  traitsMax: 4,
  sizeMin: 0.7, // 體型縮放
  sizeMax: 1.3,
  ageYearsMin: 0,
  ageYearsMax: 25,
  cloudinessMin: 0, // 眼睛霧度 0=清澈 1=全霧
  cloudinessMax: 1,
  meowVolumeMin: 0, // 吵度
  meowVolumeMax: 10,
  shareCodeMaxChars: 4096, // share code 字串長度上限
  sharePayloadMaxBytes: 3072, // 解碼後 JSON bytes 上限
  chaosScoreMax: 100000,
});

export const COAT_COLORS = Object.freeze([
  'orange', 'white', 'black', 'gray', 'brown', 'cream',
  'ginger-light', 'charcoal', 'silver', 'chocolate', 'lilac', 'gold',
]);

export const COAT_PATTERNS = Object.freeze([
  'solid', 'tabby', 'calico', 'tuxedo', 'spots', 'stripes', 'socks', 'patched',
]);

export const EYE_COLORS = Object.freeze([
  'amber', 'green', 'blue', 'copper', 'gold', 'hazel', 'odd',
]);

export const BODY_TYPES = Object.freeze(['slim', 'normal', 'chonk']);

export const PERSONALITY_TRAITS = Object.freeze([
  'noisy', 'hungry', 'lazy', 'curious', 'aloof', 'clingy',
  'chaotic', 'gentle', 'brave', 'shy', 'proud', 'silly',
  'hunter', 'sleeper', 'talker', 'explorer',
]);

export const FAVORITE_FOODS = Object.freeze([
  'canned-food', 'fish', 'chicken', 'shrimp', 'catnip', 'milk', 'anything',
]);

// 地頭貓鄰居：遊戲內建角色，玩家不可編輯、不可冒名建立。
// 焗米是橘白貓、不穿衣服、兩眼都霧但程度不同——他的 DNA 由遊戲寫死，
// 不走玩家捏貓流程，所以這裡直接保留 id 與名字。
export const RESERVED_CAT_IDS = Object.freeze(['jumi']);
export const RESERVED_CAT_NAMES = Object.freeze(['焗米']);

// ---------------------------------------------------------------------------
// 內部小工具
// ---------------------------------------------------------------------------

const isPlainObject = (v) =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const charLen = (s) => [...s].length;

// 控制字元（含換行、NUL、DEL）不准進名字，避免 log 注入與版面破壞。
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

function err(field, code, message) {
  return { field, code, message };
}

function checkEnum(errors, field, value, allowed) {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    errors.push(err(field, 'not_in_whitelist',
      `${field} 必須是 ${allowed.join('/')} 其中之一`));
    return undefined;
  }
  return value;
}

function checkNumber(errors, field, value, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) ||
      value < min || value > max) {
    errors.push(err(field, 'out_of_range',
      `${field} 必須是 ${min}–${max} 的有限數字`));
    return undefined;
  }
  return value;
}

function checkName(errors, field, value, maxLen) {
  if (typeof value !== 'string') {
    errors.push(err(field, 'not_string', `${field} 必須是字串`));
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    errors.push(err(field, 'empty', `${field} 不可為空`));
    return undefined;
  }
  if (charLen(trimmed) > maxLen) {
    errors.push(err(field, 'too_long', `${field} 最多 ${maxLen} 字`));
    return undefined;
  }
  if (CONTROL_RE.test(trimmed)) {
    errors.push(err(field, 'control_chars', `${field} 不可含控制字元`));
    return undefined;
  }
  return trimmed;
}

// ---------------------------------------------------------------------------
// Cat DNA 驗證
// ---------------------------------------------------------------------------

const CAT_FIELDS = Object.freeze([
  'id', 'name', 'coatColor', 'coatPattern', 'secondaryColor',
  'eyeColor', 'leftEyeCloudiness', 'rightEyeCloudiness',
  'bodyType', 'size', 'ageYears', 'traits', 'favoriteFood', 'meowVolume',
]);

const CAT_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * 驗證一隻玩家捏的貓。成功回傳正規化後的新物件（不回傳原物件引用，
 * 避免呼叫端之後改到已驗證的資料）；失敗回傳全部錯誤清單。
 */
export function validateCatDNA(input) {
  const errors = [];
  if (!isPlainObject(input)) {
    return { ok: false, errors: [err('(root)', 'not_object', 'cat DNA 必須是物件')] };
  }
  for (const key of Object.keys(input)) {
    if (!CAT_FIELDS.includes(key)) {
      errors.push(err(key, 'unknown_field', `未知欄位 ${key}`));
    }
  }

  const value = {};

  if (input.id !== undefined) {
    if (typeof input.id !== 'string' || !CAT_ID_RE.test(input.id)) {
      errors.push(err('id', 'bad_format', 'id 必須是 1–32 字小寫英數與連字號'));
    } else if (RESERVED_CAT_IDS.includes(input.id)) {
      errors.push(err('id', 'reserved', '這個 id 是地頭貓鄰居專用，不可編輯或冒用'));
    } else {
      value.id = input.id;
    }
  }

  const name = checkName(errors, 'name', input.name, LIMITS.catNameMax);
  if (name !== undefined) {
    if (RESERVED_CAT_NAMES.includes(name)) {
      errors.push(err('name', 'reserved', '這個名字是地頭貓鄰居專用，不可冒用'));
    } else {
      value.name = name;
    }
  }

  const coatColor = checkEnum(errors, 'coatColor', input.coatColor, COAT_COLORS);
  if (coatColor !== undefined) value.coatColor = coatColor;

  const coatPattern = checkEnum(errors, 'coatPattern', input.coatPattern, COAT_PATTERNS);
  if (coatPattern !== undefined) value.coatPattern = coatPattern;

  if (input.secondaryColor !== undefined) {
    const secondary = checkEnum(errors, 'secondaryColor', input.secondaryColor, COAT_COLORS);
    if (secondary !== undefined) value.secondaryColor = secondary;
  }

  const eyeColor = checkEnum(errors, 'eyeColor', input.eyeColor, EYE_COLORS);
  if (eyeColor !== undefined) value.eyeColor = eyeColor;

  const leftCloud = checkNumber(errors, 'leftEyeCloudiness',
    input.leftEyeCloudiness, LIMITS.cloudinessMin, LIMITS.cloudinessMax);
  if (leftCloud !== undefined) value.leftEyeCloudiness = leftCloud;

  const rightCloud = checkNumber(errors, 'rightEyeCloudiness',
    input.rightEyeCloudiness, LIMITS.cloudinessMin, LIMITS.cloudinessMax);
  if (rightCloud !== undefined) value.rightEyeCloudiness = rightCloud;

  const bodyType = checkEnum(errors, 'bodyType', input.bodyType, BODY_TYPES);
  if (bodyType !== undefined) value.bodyType = bodyType;

  const size = checkNumber(errors, 'size', input.size, LIMITS.sizeMin, LIMITS.sizeMax);
  if (size !== undefined) value.size = size;

  const age = checkNumber(errors, 'ageYears', input.ageYears,
    LIMITS.ageYearsMin, LIMITS.ageYearsMax);
  if (age !== undefined) value.ageYears = age;

  if (!Array.isArray(input.traits)) {
    errors.push(err('traits', 'not_array', 'traits 必須是陣列'));
  } else if (input.traits.length < LIMITS.traitsMin ||
             input.traits.length > LIMITS.traitsMax) {
    errors.push(err('traits', 'bad_length',
      `traits 必須有 ${LIMITS.traitsMin}–${LIMITS.traitsMax} 個`));
  } else {
    const seen = new Set();
    const traits = [];
    for (const t of input.traits) {
      if (typeof t !== 'string' || !PERSONALITY_TRAITS.includes(t)) {
        errors.push(err('traits', 'not_in_whitelist', `未知個性 ${String(t)}`));
      } else if (seen.has(t)) {
        errors.push(err('traits', 'duplicate', `個性 ${t} 重複`));
      } else {
        seen.add(t);
        traits.push(t);
      }
    }
    if (traits.length === input.traits.length) value.traits = traits;
  }

  const food = checkEnum(errors, 'favoriteFood', input.favoriteFood, FAVORITE_FOODS);
  if (food !== undefined) value.favoriteFood = food;

  const meow = checkNumber(errors, 'meowVolume', input.meowVolume,
    LIMITS.meowVolumeMin, LIMITS.meowVolumeMax);
  if (meow !== undefined) value.meowVolume = meow;

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value };
}

// ---------------------------------------------------------------------------
// Family 驗證（1–3 隻）
// ---------------------------------------------------------------------------

const FAMILY_FIELDS = Object.freeze(['familyName', 'cats']);

export function validateFamily(input) {
  const errors = [];
  if (!isPlainObject(input)) {
    return { ok: false, errors: [err('(root)', 'not_object', 'family 必須是物件')] };
  }
  for (const key of Object.keys(input)) {
    if (!FAMILY_FIELDS.includes(key)) {
      errors.push(err(key, 'unknown_field', `未知欄位 ${key}`));
    }
  }

  const value = {};

  if (input.familyName !== undefined) {
    const familyName = checkName(errors, 'familyName',
      input.familyName, LIMITS.familyNameMax);
    if (familyName !== undefined) value.familyName = familyName;
  }

  if (!Array.isArray(input.cats)) {
    errors.push(err('cats', 'not_array', 'cats 必須是陣列'));
  } else if (input.cats.length < LIMITS.familyMinCats ||
             input.cats.length > LIMITS.familyMaxCats) {
    errors.push(err('cats', 'bad_length',
      `一個家庭必須有 ${LIMITS.familyMinCats}–${LIMITS.familyMaxCats} 隻貓`));
  } else {
    const cats = [];
    const seenNames = new Set();
    const seenIds = new Set();
    input.cats.forEach((cat, i) => {
      const result = validateCatDNA(cat);
      if (!result.ok) {
        for (const e of result.errors) {
          errors.push(err(`cats[${i}].${e.field}`, e.code, e.message));
        }
        return;
      }
      if (seenNames.has(result.value.name)) {
        errors.push(err(`cats[${i}].name`, 'duplicate', '同一家庭貓名不可重複'));
      }
      seenNames.add(result.value.name);
      if (result.value.id !== undefined) {
        if (seenIds.has(result.value.id)) {
          errors.push(err(`cats[${i}].id`, 'duplicate', '同一家庭貓 id 不可重複'));
        }
        seenIds.add(result.value.id);
      }
      cats.push(result.value);
    });
    if (cats.length === input.cats.length && errors.length === 0) {
      value.cats = cats;
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value };
}

// ---------------------------------------------------------------------------
// 決定性 RNG（world seed）
// 同一 seed 在瀏覽器 / Workers / Node 必須產生完全相同序列——
// 城市生成、NPC 排班、每日事件都靠這個，不准用 Math.random 生成世界。
// 演算法：FNV-1a 雜湊 seed 字串 + mulberry32 產生器（純 32-bit 整數運算，
// 跨引擎結果一致）。改演算法 = 世界重生，必須升 CONTRACT_VERSION 並寫遷移。
// ---------------------------------------------------------------------------

export function hashSeed(seed) {
  const s = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let state = hashSeed(seed) || 0x9e3779b9; // 0 是退化狀態，換黃金比例常數
  const nextUint32 = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  const rng = {
    /** [0, 1) 浮點 */
    next() {
      return nextUint32() / 4294967296;
    },
    nextUint32,
    /** [min, max] 含端點整數 */
    int(min, max) {
      if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
        throw new RangeError('rng.int 需要整數且 max >= min');
      }
      return min + (nextUint32() % (max - min + 1));
    },
    pick(array) {
      if (!Array.isArray(array) || array.length === 0) {
        throw new RangeError('rng.pick 需要非空陣列');
      }
      return array[nextUint32() % array.length];
    },
    /**
     * 從主 seed 派生子串流（例如 fork('chunk:3,-2')、fork('npc:42')）。
     * 子串流與呼叫順序無關：同 label 永遠同序列，方便 chunk 串流
     * 與 NPC LOD 在不同載入順序下仍生成同一個世界。
     */
    fork(label) {
      return createRng(`${String(seed)}::${String(label)}`);
    },
  };
  return rng;
}

/** chunk 座標 → 該 chunk 專屬 seed 字串（串流載入時用）。 */
export function chunkSeed(worldSeed, chunkX, chunkZ) {
  if (!Number.isInteger(chunkX) || !Number.isInteger(chunkZ)) {
    throw new RangeError('chunk 座標必須是整數');
  }
  return `${String(worldSeed)}::chunk:${chunkX},${chunkZ}`;
}

// ---------------------------------------------------------------------------
// Share code 編解碼（base64url JSON）
// 格式：JMC<version>.<base64url(utf8(JSON))>
// 手寫 base64url，不依賴 Node buffer 或 atob/btoa，三邊行為一致。
// ---------------------------------------------------------------------------

const B64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_LOOKUP = (() => {
  const table = new Map();
  for (let i = 0; i < B64_ALPHABET.length; i++) table.set(B64_ALPHABET[i], i);
  return table;
})();

function bytesToBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64_ALPHABET[b2 & 0x3f];
  }
  return out;
}

function base64UrlToBytes(text) {
  // 長度 mod 4 == 1 是不可能的 base64，直接拒絕。
  if (text.length % 4 === 1) return null;
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of text) {
    const v = B64_LOOKUP.get(ch);
    if (v === undefined) return null;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

const SHARE_PREFIX = `JMC${CONTRACT_VERSION}.`;

/**
 * 把家庭編成 share code。先驗證再編碼：不合法的家庭不准產出 code，
 * 避免「能分享但匯入不了」的壞碼流出去。
 */
export function encodeShareCode(family) {
  const result = validateFamily(family);
  if (!result.ok) return { ok: false, errors: result.errors };
  const json = JSON.stringify({ v: CONTRACT_VERSION, family: result.value });
  const bytes = new TextEncoder().encode(json);
  if (bytes.length > LIMITS.sharePayloadMaxBytes) {
    return {
      ok: false,
      errors: [err('(share)', 'too_large', '家庭資料太大，無法編成 share code')],
    };
  }
  return { ok: true, value: SHARE_PREFIX + bytesToBase64Url(bytes) };
}

/**
 * 解 share code。輸入完全不可信：長度、字元集、UTF-8、JSON、
 * 版本、家庭 schema 逐層檢查，任何一層失敗都回錯誤、不 throw。
 */
export function decodeShareCode(code) {
  const fail = (codeName, message) => ({
    ok: false,
    errors: [err('(share)', codeName, message)],
  });
  if (typeof code !== 'string') return fail('not_string', 'share code 必須是字串');
  const trimmed = code.trim();
  if (trimmed.length === 0) return fail('empty', 'share code 不可為空');
  if (trimmed.length > LIMITS.shareCodeMaxChars) {
    return fail('too_large', `share code 最多 ${LIMITS.shareCodeMaxChars} 字`);
  }
  if (!trimmed.startsWith(SHARE_PREFIX)) {
    return fail('bad_prefix', 'share code 格式或版本不符');
  }
  const body = trimmed.slice(SHARE_PREFIX.length);
  if (body.length === 0) return fail('empty', 'share code 內容為空');
  const bytes = base64UrlToBytes(body);
  if (bytes === null) return fail('bad_encoding', 'share code 編碼損壞');
  if (bytes.length > LIMITS.sharePayloadMaxBytes) {
    return fail('too_large', 'share code 內容太大');
  }
  let parsed;
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = JSON.parse(json);
  } catch {
    return fail('bad_json', 'share code 內容不是合法 JSON');
  }
  if (!isPlainObject(parsed) || parsed.v !== CONTRACT_VERSION ||
      !('family' in parsed)) {
    return fail('bad_payload', 'share code 內容結構不符');
  }
  for (const key of Object.keys(parsed)) {
    if (key !== 'v' && key !== 'family') {
      return fail('unknown_field', `share code 含未知欄位 ${key}`);
    }
  }
  return validateFamily(parsed.family);
}

// ---------------------------------------------------------------------------
// Chaos score
// clamp 只是「不讓數字爆掉」的最後防線，不是防作弊——
// 防作弊靠後端重算/事件驗證，見 docs/RISKS.md R2。
// ---------------------------------------------------------------------------

export function clampChaosScore(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return 0;
  const floored = Math.floor(score);
  if (floored < 0) return 0;
  if (floored > LIMITS.chaosScoreMax) return LIMITS.chaosScoreMax;
  return floored;
}

// ---------------------------------------------------------------------------
// API 回應格式（functions/api/* 與前端共用）
// 成功：{ ok: true, data }；失敗：{ ok: false, error: { code, message, details? } }
// code 必須在白名單內，前端靠 code 分支、靠 message 顯示（message 可在地化）。
// ---------------------------------------------------------------------------

export const ERROR_CODES = Object.freeze([
  'bad_request', 'validation_failed', 'not_found', 'unauthorized',
  'rate_limited', 'payload_too_large', 'conflict', 'internal',
]);

export function apiOk(data) {
  return { ok: true, data };
}

export function apiError(code, message, details) {
  const safeCode = ERROR_CODES.includes(code) ? code : 'internal';
  const error = {
    code: safeCode,
    message: typeof message === 'string' && message.length > 0
      ? message
      : '發生錯誤',
  };
  if (details !== undefined) error.details = details;
  return { ok: false, error };
}

export function isApiError(payload) {
  return isPlainObject(payload) && payload.ok === false &&
    isPlainObject(payload.error) &&
    ERROR_CODES.includes(payload.error.code) &&
    typeof payload.error.message === 'string';
}
