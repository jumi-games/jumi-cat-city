// Root middleware: applies cross-cutting rules to /api/* only, so static
// assets keep their normal caching. Non-API requests pass straight through.
// - CORS (open: this is a public free game API, no cookies/credentials)
// - JSON body size cap (16 KiB) before handlers parse anything
// - unified error shape { ok:false, error:{ code, message } }
//   (codes from shared/contracts ERROR_CODES whitelist)
// - no-store on every API response

const MAX_BODY_BYTES = 16 * 1024;

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
};

function errorResponse(code, message, status) {
  return new Response(JSON.stringify({ ok: false, error: { code, message } }), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (!url.pathname.startsWith('/api/')) {
    return context.next();
  }

  if (context.request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...CORS_HEADERS, 'cache-control': 'no-store' } });
  }

  if (context.request.method === 'POST' || context.request.method === 'PUT' || context.request.method === 'PATCH') {
    const declared = Number(context.request.headers.get('content-length') || 0);
    if (declared > MAX_BODY_BYTES) {
      return errorResponse('payload_too_large', `body exceeds ${MAX_BODY_BYTES} bytes`, 413);
    }
    // content-length can lie or be absent; measure a clone so the handler
    // still gets an unread body.
    const text = await context.request.clone().text();
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
      return errorResponse('payload_too_large', `body exceeds ${MAX_BODY_BYTES} bytes`, 413);
    }
  }

  let response;
  try {
    response = await context.next();
  } catch (err) {
    console.error('api handler threw:', err?.message || err);
    return errorResponse('internal', 'unexpected server error', 500);
  }

  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  headers.set('cache-control', 'no-store');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
