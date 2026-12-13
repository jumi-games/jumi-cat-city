// GET /api/health -> { ok, service, version, ts }
import { json, SERVICE, VERSION } from './_lib.js';

export async function onRequestGet() {
  return json({ ok: true, service: SERVICE, version: VERSION, ts: new Date().toISOString() });
}
