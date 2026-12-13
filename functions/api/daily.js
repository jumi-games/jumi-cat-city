// GET /api/daily -> today's deterministic city seed.
// Same Taipei date => same seed/weather/event for every player, computed
// purely from the date string (no storage, no randomness). The frontend
// feeds `seed` (and the sub-seeds) into its own PRNG so the whole city
// layout matches across clients that day.
// Optional ?date=YYYY-MM-DD overrides "today" (the seed is public and
// deterministic anyway; this just makes testing/preview easy).
import { json, apiErrorResponse } from './_lib.js';

const WEATHERS = [
  { code: 'sunny', label: '大晴天' },
  { code: 'cloudy', label: '多雲' },
  { code: 'drizzle', label: '毛毛雨' },
  { code: 'rain', label: '下大雨' },
  { code: 'foggy', label: '起霧' },
  { code: 'windy', label: '刮大風' },
  { code: 'humid', label: '悶熱' },
  { code: 'cool', label: '涼爽' },
];

const EVENTS = [
  { code: 'night-market', label: '夜市開張' },
  { code: 'market-sale', label: '市場大促銷' },
  { code: 'park-picnic', label: '公園野餐日' },
  { code: 'riverside-fair', label: '河堤市集' },
  { code: 'flea-market', label: '停車場跳蚤市場' },
  { code: 'road-work', label: '巷口修路' },
  { code: 'school-off', label: '學校放假' },
  { code: 'garbage-truck', label: '垃圾車加班' },
  { code: 'fish-truck', label: '魚貨車進城' },
  { code: 'quiet-day', label: '平靜的一天' },
];

function hashString(str) {
  // FNV-1a 32-bit, then a final avalanche so adjacent dates diverge.
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function taipeiToday() {
  // en-CA gives YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 2020 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function dailyForDate(date) {
  const seed = hashString(`jumi-cat-city:${date}`);
  const rand = mulberry32(seed);
  const weather = WEATHERS[Math.floor(rand() * WEATHERS.length)];
  const tempC = 12 + Math.floor(rand() * 22); // 12-33
  const event = EVENTS[Math.floor(rand() * EVENTS.length)];
  return {
    ok: true,
    date,
    timezone: 'Asia/Taipei',
    seed,
    weather: { ...weather, tempC },
    event,
    seeds: {
      weather: hashString(`weather:${date}`),
      event: hashString(`event:${date}`),
      npc: hashString(`npc:${date}`),
      traffic: hashString(`traffic:${date}`),
    },
  };
}

export async function onRequestGet(context) {
  const param = new URL(context.request.url).searchParams.get('date');
  const date = param ?? taipeiToday();
  if (!isRealDate(date)) {
    return apiErrorResponse('invalid_date', 'date must be a real YYYY-MM-DD date', 400);
  }
  return json(dailyForDate(date));
}
