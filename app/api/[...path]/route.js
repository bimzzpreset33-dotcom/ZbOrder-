import nextdb from '../../../src/nextdb';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Catch-all adapter: bridges Next.js route handlers to the existing
 * Node-style request handler in src/app.js (all REST/auth/admin logic),
 * preserving cookies, CSRF, raw-body signature verification, etc.
 */
async function handle(req) {
  const { getHandler } = nextdb;
  const handler = await getHandler();
  const url = new URL(req.url);
  const headers = {};
  req.headers.forEach((v, k) => { headers[k] = v; });
  const raw = req.method === 'GET' || req.method === 'HEAD' ? '' : await req.text();

  const mockReq = {
    method: req.method,
    url: url.pathname + url.search,
    headers,
    socket: { remoteAddress: headers['x-forwarded-for']?.split(',')[0]?.trim() || '' },
    [Symbol.asyncIterator]: async function* () {
      if (raw) yield Buffer.from(raw);
    },
  };

  const resHeaders = {};
  const chunks = [];
  let status = 200;
  const mockRes = {
    setHeader(k, v) { resHeaders[String(k).toLowerCase()] = v; },
    getHeader(k) { return resHeaders[String(k).toLowerCase()]; },
    writeHead(s, h) {
      status = s;
      if (h) for (const [k, v] of Object.entries(h)) resHeaders[String(k).toLowerCase()] = v;
      return mockRes;
    },
    end(data) {
      if (data !== undefined && data !== null) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
    },
    on() { return mockRes; },
    once() { return mockRes; },
  };

  await handler(mockReq, mockRes);
  const outHeaders = { ...resHeaders };
  if (!outHeaders['content-type']) outHeaders['content-type'] = 'application/json; charset=utf-8';
  return new Response(Buffer.concat(chunks), { status, headers: outHeaders });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
