'use strict';
/**
 * HTTP application: tiny router, auth resolution, CSRF, rate limiting,
 * security headers, SPA static serving. Handlers return via ctx.ok()/ctx.fail().
 */
const fs = require('fs');
const path = require('path');
const { newId, nowISO, err, ApiError } = require('./util');
const { sha256, verifyPassword, decryptText, hmacHex, safeEqualHex, rateLimitCheck } = require('./security');
const domain = require('./domain');
const dispatch = require('./dispatch');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const STATIC_TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const CSRF_EXEMPT = new Set(['/api/auth/login', '/api/auth/register', '/api/auth/logout', '/api/auth/password-reset/request', '/api/auth/mfa/verify-login']);

function matchPattern(pattern, pathname) {
  const pp = pattern.split('/').filter(Boolean);
  const ap = pathname.split('/').filter(Boolean);
  if (pp.length !== ap.length) return null;
  const params = {};
  for (let i = 0; i < pp.length; i++) {
    if (pp[i].startsWith(':')) params[pp[i].slice(1)] = decodeURIComponent(ap[i]);
    else if (pp[i] !== ap[i]) return null;
  }
  return params;
}

function createApp(store) {
  const routes = [];
  const route = (method, pattern, opts, handler) => routes.push({ method, pattern, opts: opts || {}, handler });

  // register route modules
  require('./routes/auth')(route);
  require('./routes/merchant')(route);
  require('./routes/v1')(route);
  require('./routes/admin')(route);
  require('./routes/public')(route);

  let lastSweep = 0;

  function sendJson(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
  }

  function resolveSession(req) {
    const cookie = req.headers.cookie || '';
    const m = cookie.match(/zbpay_session=([^;]+)/);
    if (!m) return null;
    const tokenHash = sha256(m[1]);
    const session = store.findOne('sessions', (s) => s.tokenHash === tokenHash && s.type === 'session');
    if (!session) return null;
    if (session.expiresAt && session.expiresAt < nowISO()) { store.remove('sessions', session.id); return null; }
    const user = store.byId('users', session.userId);
    if (!user || user.status !== 'active') return null;
    return { session, user };
  }

  function resolveApiKey(req, rawBody) {
    const keyHeader = req.headers['x-zbpay-key'] || '';
    const secretHeader = req.headers['x-zbpay-secret'] || '';
    let apiKey = keyHeader, secret = secretHeader;
    const authz = req.headers.authorization || '';
    if (authz.startsWith('Bearer ')) {
      const token = authz.slice(7).trim();
      if (token.includes(':')) { const [k, s] = token.split(':', 2); apiKey = apiKey || k; secret = secret || s; }
      else if (token.startsWith('zbpay_')) apiKey = apiKey || token;
    }
    if (!apiKey || !secret) throw err(401, 'API_KEY_REQUIRED', 'Kirim API key & secret lewat header X-Zbpay-Key dan X-Zbpay-Secret (atau Authorization: Bearer <key>:<secret>).');
    const m = String(apiKey).match(/^zbpay_(?:id_)?(live|test)_([A-Za-z0-9_-]+)_[A-Za-z0-9_-]+$/);
    if (!m) throw err(401, 'INVALID_API_KEY', 'Format API key tidak valid.');
    const keyRec = store.findOne('api_keys', (k) => k.keyId === m[2] && k.env === m[1] && k.status === 'active');
    if (!keyRec) throw err(401, 'INVALID_API_KEY', 'API key tidak ditemukan atau sudah dicabut.');
    if (keyRec.apiKeyHash !== sha256(String(apiKey))) throw err(401, 'INVALID_API_KEY', 'API key tidak cocok.');
    if (!verifyPassword(String(secret), keyRec.secretHash)) throw err(401, 'INVALID_API_SECRET', 'Secret key salah.');
    const merchant = store.byId('merchants', keyRec.merchantId);
    if (!merchant || merchant.status !== 'ACTIVE') throw err(403, 'MERCHANT_NOT_ACTIVE', 'Merchant belum aktif / disetujui administrator.');
    if (keyRec.env === 'live' && merchant.productionStatus !== 'APPROVED') throw err(403, 'PRODUCTION_NOT_APPROVED', 'API production belum disetujui untuk merchant ini.');
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '';
    if (keyRec.ipWhitelist && keyRec.ipWhitelist.length && !keyRec.ipWhitelist.includes(ip)) {
      throw err(403, 'IP_NOT_WHITELISTED', 'IP address tidak ada di whitelist API key ini.');
    }
    // Optional HMAC signature (recommended): X-Zbpay-Signature: t=...,v1=... over "<timestamp>.<rawBody>"
    const sig = req.headers['x-zbpay-signature'] || '';
    if (sig) {
      const ts = req.headers['x-zbpay-timestamp'] || (String(sig).match(/t=(\d+)/) || [])[1] || '';
      const v1 = (String(sig).match(/v1=([0-9a-fA-F]+)/) || [])[1] || sig;
      const tsNum = parseInt(ts, 10);
      if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) throw err(401, 'SIGNATURE_EXPIRED', 'Timestamp signature kedaluwarsa (>5 menit).');
      const plainSecret = decryptText(keyRec.secretEnc, store.dir);
      if (!safeEqualHex(hmacHex(plainSecret, `${ts}.${rawBody}`), String(v1))) throw err(401, 'INVALID_SIGNATURE', 'Signature tidak valid.');
    }
    const limit = keyRec.rateLimitPerMin || parseInt(domain.getSetting(store, 'default_api_rate_limit', 60), 10);
    const rl = rateLimitCheck('apikey:' + keyRec.id, limit, 60000);
    if (!rl.ok) throw err(429, 'RATE_LIMITED', `Batas ${limit} request/menit terlampaui. Coba lagi nanti.`);
    keyRec.lastUsedAt = nowISO(); keyRec.lastIp = ip;
    store.update('api_keys', keyRec.id, { lastUsedAt: keyRec.lastUsedAt, lastIp: ip });
    return { apiKeyRec: keyRec, merchant, env: keyRec.env };
  }

  async function handler(req, res) {
    if (store.readyPromise) { try { await store.readyPromise; } catch {} }
    const started = Date.now();
    // Security headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'");
    if (req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const query = Object.fromEntries(url.searchParams.entries());
    const method = req.method.toUpperCase();

    // Periodic background work (also runs on serverless: cheap throttle check per request)
    if (Date.now() - lastSweep > 30000) {
      lastSweep = Date.now();
      domain.sweepExpired(store).catch(() => {});
      dispatch.retryDueDeliveries(store).catch(() => {});
    }

    // Static + SPA fallback
    if (method === 'GET' && !pathname.startsWith('/api/')) {
      let file = null;
      if (pathname === '/' || pathname === '/index.html') file = path.join(PUBLIC_DIR, 'index.html');
      else if (pathname === '/styles.css') file = path.join(PUBLIC_DIR, 'styles.css');
      else if (pathname.startsWith('/js/') && /\/js\/[\w.-]+\.js$/.test(pathname)) file = path.join(PUBLIC_DIR, pathname);
      else file = path.join(PUBLIC_DIR, 'index.html'); // SPA route
      try {
        const data = fs.readFileSync(file);
        res.writeHead(200, { 'Content-Type': STATIC_TYPES[path.extname(file)] || 'application/octet-stream' });
        res.end(data);
      } catch { sendJson(res, 404, { success: false, error: { code: 'NOT_FOUND', message: 'File tidak ditemukan.' } }); }
      return;
    }

    // Read body (keep raw for signature verification)
    let rawBody = '';
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1024 * 1024) { sendJson(res, 413, { success: false, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Body terlalu besar.' } }); return; }
        chunks.push(chunk);
      }
      rawBody = Buffer.concat(chunks).toString('utf8');
    }
    let body = {};
    if (rawBody) {
      try { body = JSON.parse(rawBody); } catch { sendJson(res, 400, { success: false, error: { code: 'INVALID_JSON', message: 'Body bukan JSON valid.' } }); return; }
    }

    // Find route
    let matched = null, params = null;
    for (const r of routes) {
      if (r.method !== method) continue;
      const p = matchPattern(r.pattern, pathname);
      if (p) { matched = r; params = p; break; }
    }
    if (!matched) { sendJson(res, 404, { success: false, error: { code: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.' } }); return; }

    const ctx = {
      store, req, res, params, query, body, rawBody, method, path: pathname,
      ok(data, status = 200) { sendJson(res, status, { success: true, data }); },
      fail(e) {
        if (e instanceof ApiError) sendJson(res, e.status, { success: false, error: { code: e.code, message: e.message } });
        else { console.error('[zbpay]', e); sendJson(res, 500, { success: false, error: { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan internal.' } }); }
      },
      ip: req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '',
      user: null, merchant: null, session: null, apiKeyRec: null,
    };

    try {
      const authMode = matched.opts.auth || 'none';
      if (authMode === 'apikey') {
        const a = resolveApiKey(req, rawBody);
        ctx.apiKeyRec = a.apiKeyRec; ctx.merchant = a.merchant; ctx.env = a.env;
        // API request logging
        try {
          store.insert('api_logs', { id: newId('log_'), merchantId: a.merchant.id, apiKeyId: a.apiKeyRec.id, method, path: pathname, status: 200, ip: ctx.ip, createdAt: nowISO(), durationMs: Date.now() - started });
        } catch {}
      } else if (authMode !== 'none') {
        const s = resolveSession(req);
        if (!s) throw err(401, 'UNAUTHENTICATED', 'Sesi tidak valid atau sudah berakhir. Silakan login kembali.');
        ctx.session = s.session; ctx.user = s.user;
        ctx.merchant = store.findOne('merchants', (m) => m.userId === s.user.id);
        if (authMode === 'admin' && s.user.role !== 'admin') throw err(403, 'FORBIDDEN', 'Akses khusus administrator.');
        if (authMode === 'admin' && !matched.opts.allowWithoutMfa && !s.user.mfaEnabled) {
          throw err(403, 'MFA_REQUIRED', 'Administrator wajib mengaktifkan MFA (TOTP) sebelum mengakses panel admin.');
        }
        if (authMode === 'merchant' && s.user.role !== 'admin' && !ctx.merchant) throw err(403, 'NOT_A_MERCHANT', 'Akun ini tidak memiliki profil merchant.');
        // CSRF for cookie-authenticated mutations
        if (method !== 'GET' && !CSRF_EXEMPT.has(pathname)) {
          const token = req.headers['x-csrf-token'] || '';
          if (!token || token !== s.session.csrfToken) throw err(403, 'CSRF_TOKEN_INVALID', 'Token CSRF tidak valid. Muat ulang halaman lalu coba lagi.');
        }
      }
      // Maintenance mode blocks live money movement endpoints
      if (isMaintenanceSafe(store) && matched.opts.blockInMaintenance) {
        throw err(503, 'MAINTENANCE', 'ZbPay sedang dalam mode maintenance. Coba lagi nanti.');
      }
      await matched.handler(ctx);
    } catch (e) {
      ctx.fail(e);
    }
  }
  function isMaintenanceSafe(s) { try { return domain.isMaintenance(s); } catch { return false; } }
  return handler;
}

module.exports = { createApp };
