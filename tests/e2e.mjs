/**
 * ZbPay end-to-end tests. Spawns the real server + a fake licensed-provider
 * HTTP server (http_signed adapter) and exercises the full money path.
 * Run: npm test
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3517;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zbpay-test-'));
let passed = 0, failed = 0;
const ok = (cond, name, extra = '') => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
};
const eq = (a, b, name) => ok(a === b, name, `(got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

/* ---------- tiny cookie/CSRF client ---------- */
class Client {
  constructor() { this.cookie = ''; this.csrf = null; }
  async req(p, { method = 'GET', body = null, headers = {} } = {}) {
    const h = { 'Content-Type': 'application/json', ...headers };
    if (this.cookie) h.Cookie = this.cookie;
    if (this.csrf && method !== 'GET') h['X-CSRF-Token'] = this.csrf;
    const res = await fetch(BASE + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of setCookies) { const [pair] = c.split(';'); if (pair.startsWith('zbpay_session=')) this.cookie = pair; }
    let json = null; try { json = await res.json(); } catch {}
    if (json?.data?.csrfToken) this.csrf = json.data.csrfToken;
    return { status: res.status, json, data: json?.data, error: json?.error };
  }
}
async function apiKeyReq(p, { method = 'GET', body = null, key, secret, extraHeaders = {} } = {}) {
  const res = await fetch(BASE + p, {
    method, headers: { 'Content-Type': 'application/json', 'X-Zbpay-Key': key, 'X-Zbpay-Secret': secret, ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json, data: json?.data, error: json?.error };
}

/* ---------- TOTP (mirrors RFC6238 impl in src/security.js) ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret) {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, val = 0; const bytes = [];
  for (const ch of clean) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { bytes.push((val >>> (bits - 8)) & 0xff); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const h = crypto.createHmac('sha1', Buffer.from(bytes)).update(msg).digest();
  const o = h[h.length - 1] & 0x0f;
  const code = ((h[o] & 0x7f) << 24) | ((h[o + 1] & 0xff) << 16) | ((h[o + 2] & 0xff) << 8) | (h[o + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

/* ---------- pseudo merchant webhook receiver + fake provider ---------- */
const receivedHooks = [];
const hookServer = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => raw += c); req.on('end', () => {
    receivedHooks.push({ headers: req.headers, body: raw });
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}');
  });
});
const FAKE = { status: 'pending', lastCreate: null };
const fakeProvider = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => raw += c); req.on('end', () => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/ping') return send(200, { ok: true });
    if (req.method === 'POST' && req.url === '/transactions') {
      FAKE.lastCreate = JSON.parse(raw || '{}');
      return send(201, { data: { reference: 'FAKE-REF-001', qr_string: '000201010212FAKEQRISSTRING' } });
    }
    if (req.method === 'GET' && req.url.startsWith('/transactions/')) return send(200, { data: { status: FAKE.status, amount: FAKE.lastCreate?.amount } });
    return send(404, { error: 'not found' });
  });
});


/* Fake BuatQris Open API (form-urlencoded, action-based) mimicking the official contract. */
const BQ = { counter: 1000, testCounter: 0, lastCreate: null };
const bqProvider = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => raw += c); req.on('end', () => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const form = new URLSearchParams(raw);
    const action = form.get('action');
    if (req.method === 'POST' && action === 'api_create_qris') {
      if (!form.get('account_id') || !form.get('secret_token')) return send(200, { success: false, message: 'kredensial kurang' });
      BQ.lastCreate = Object.fromEntries(form.entries());
      const amount = parseInt(form.get('amount') || '0', 10);
      if (form.get('test') === '1') return send(200, { success: true, data: { transaction_id: 'BQTEST-' + (++BQ.testCounter), qr_url: 'https://fake.local/qr-test.png', payment_url: 'https://fake.local/trx/test', amount, total_amount: amount, status: 'pending' } });
      const tid = 'BQ' + (++BQ.counter);
      return send(200, { success: true, data: { transaction_id: tid, qr_url: `https://fake.local/qr/${tid}.png`, payment_url: `https://fake.local/trx/${tid}`, amount, total_amount: amount + 37, status: 'pending' } });
    }
    if (req.method === 'POST' && action === 'api_check_status') return send(200, { success: true, data: { status: 'pending', transaction_id: form.get('transaction_id') } });
    if (req.method === 'POST' && action === 'api_withdraw') {
      if (!form.get('bank_account')) return send(200, { success: false, message: 'bank_account wajib' });
      return send(200, { success: true, data: { withdrawal_id: 'WD-BQ-1', status: 'pending', amount: parseInt(form.get('amount') || '0', 10) } });
    }
    return send(404, { success: false, message: 'not found' });
  });
});
function bqWebhook(secret, payload) {
  const raw = JSON.stringify(payload);
  const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  return fetch(`${BASE}/api/v1/webhooks/provider/buatqris`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-BuatQris-Signature': `sha256=${sig}`, 'X-BuatQris-Event': payload.event || '', 'X-BuatQris-Delivery': String(payload.transaction_id || payload.withdrawal_id || '') },
    body: raw,
  });
}

function startApp() {
  const child = spawn('node', ['src/server.js'], {
    cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'),
    env: { ...process.env, PORT: String(PORT), ZBpay_DATA_DIR: dataDir, ZBpay_ADMIN_EMAIL: 'admin@zbpay.id', ZBpay_ADMIN_PASSWORD: 'AdminZbpay123!', ZBpay_BASE_URL: BASE, ZBpay_WEBHOOK_RETRY_BASE_MS: '1000', ZBpay_BUATQRIS_BASE_URL: 'http://127.0.0.1:3519' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (d) => process.stderr.write('[app] ' + d));
  return child;
}
async function waitHealth(proc) {
  for (let i = 0; i < 50; i++) {
    if (proc.exitCode !== null) throw new Error('app exited early');
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('app did not start');
}
function providerWebhook({ code, secret, payload, badSig = false }) {
  const raw = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const v1 = badSig ? 'deadbeef'.repeat(8) : crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
  return fetch(`${BASE}/api/v1/webhooks/provider/${code}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Zbpay-Timestamp': ts, 'X-Zbpay-Signature': `t=${ts},v1=${v1}` },
    body: raw,
  });
}

let app = startApp();
try {
  await new Promise((r) => hookServer.listen(0, '127.0.0.1', r));
  await new Promise((r) => fakeProvider.listen(0, '127.0.0.1', r));
  const hookPort = hookServer.address().port;
  const fakePort = fakeProvider.address().port;
  await new Promise((r) => bqProvider.listen(3519, '127.0.0.1', r));
  const bqPort = 3519;
  await waitHealth(app);
  console.log('ZbPay E2E — data dir:', dataDir);

  /* health + public */
  let r = await fetch(BASE + '/api/health').then((x) => x.json());
  eq(r.data.liveProviderStatus, 'PENDING_PROVIDER_ACTIVATION', 'health: live provider pending activation (honest, no fake QR)');
  r = await fetch(BASE + '/api/public/settings').then((x) => x.json());
  eq(r.data.qrisFeePercent, 1.5, 'public settings fee 1.5%');

  /* register merchant (PENDING) */
  const merchant = new Client();
  r = await merchant.req('/api/auth/register', { method: 'POST', body: { email: 'toko@test.id', password: 'password123', businessName: 'Toko Test', name: 'Pemilik Toko' } });
  eq(r.status, 201, 'register merchant 201');
  const merchantId = r.data.merchant.id;
  eq(r.data.merchant.status, 'PENDING', 'merchant starts PENDING');
  r = await merchant.req('/api/merchant/api-keys', { method: 'POST', body: { env: 'test', label: 'x' } });
  eq(r.error?.code, 'MERCHANT_NOT_APPROVED', 'API key blocked before admin approval');

  /* admin login + MFA gate + setup */
  const admin = new Client();
  r = await admin.req('/api/auth/login', { method: 'POST', body: { email: 'admin@zbpay.id', password: 'AdminZbpay123!' } });
  eq(r.data.user.role, 'admin', 'admin login');
  r = await admin.req('/api/admin/overview');
  eq(r.error?.code, 'MFA_REQUIRED', 'admin panel blocked until MFA enabled');
  r = await admin.req('/api/auth/mfa/setup', { method: 'POST', body: {} });
  const totpSecret = r.data.secret;
  ok(!!totpSecret, 'MFA setup returns secret');
  r = await admin.req('/api/auth/mfa/enable', { method: 'POST', body: { code: totp(totpSecret) } });
  eq(r.data.enabled, true, 'MFA enabled with TOTP code');
  r = await admin.req('/api/admin/overview');
  eq(r.data.merchants.total, 1, 'admin overview counts merchant');

  /* merchant cannot access admin */
  r = await merchant.req('/api/admin/overview');
  eq(r.status, 403, 'merchant forbidden from admin panel');

  /* approve merchant + production */
  r = await admin.req(`/api/admin/merchants/${merchantId}`, { method: 'PATCH', body: { status: 'ACTIVE' } });
  eq(r.data.status, 'ACTIVE', 'admin activates merchant');
  r = await merchant.req('/api/merchant/production-access/request', { method: 'POST', body: { notes: 'Toko online, volume harian stabil.' } });
  eq(r.data.productionStatus, 'PENDING', 'production access requested');
  r = await admin.req(`/api/admin/production-access/${merchantId}/decide`, { method: 'POST', body: { status: 'APPROVED', reason: 'Dokumen lengkap, disetujui untuk pengujian production.' } });
  eq(r.data.productionStatus, 'APPROVED', 'admin approves production access');

  /* API keys */
  r = await merchant.req('/api/merchant/api-keys', { method: 'POST', body: { env: 'test', label: 'Sandbox key' } });
  const testKey = r.data.apiKey, testSecret = r.data.secret;
  ok(testKey?.startsWith('zbpay_test_'), 'test api key prefix');
  r = await merchant.req('/api/merchant/api-keys', { method: 'POST', body: { env: 'live', label: 'Live key' } });
  const liveKey = r.data.apiKey, liveSecret = r.data.secret;
  ok(liveKey?.startsWith('zbpay_live_'), 'live api key after approval');

  /* live txn before provider configured -> honest refusal */
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: liveKey, secret: liveSecret, body: { external_id: 'LIVE-EARLY-1', amount: 50000, method: 'QRIS' } });
  eq(r.error?.code, 'PROVIDER_NOT_CONFIGURED', 'live txn refused: PENDING PROVIDER ACTIVATION');

  /* merchant webhook endpoint */
  r = await merchant.req('/api/merchant/webhooks', { method: 'POST', body: { url: `http://127.0.0.1:${hookPort}/hook`, events: ['*'], description: 'test receiver' } });
  const hookSecret = r.data.secret;
  ok(!!hookSecret, 'webhook secret issued once');

  /* sandbox transaction via REST API */
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: testKey, secret: testSecret, body: { external_id: 'ORDER-10001', amount: 25000, method: 'QRIS', description: 'Pembayaran pesanan' } });
  eq(r.status, 201, 'sandbox txn created 201');
  eq(r.data.status, 'PENDING', 'sandbox txn PENDING');
  eq(r.data.fee, 375, 'fee 1.5% of 25000 = 375');
  eq(r.data.net_amount, 24625, 'net amount');
  const sbxId = r.data.transaction_id;
  ok(r.data.checkout_url.includes('/checkout/'), 'checkout_url present');

  /* idempotency on external_id */
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: testKey, secret: testSecret, body: { external_id: 'ORDER-10001', amount: 25000, method: 'QRIS' } });
  eq(r.data.transaction_id, sbxId, 'idempotent replay returns same transaction');
  eq(r.data.idempotent_replay, true, 'idempotent_replay flag');

  /* unauthenticated API */
  r = await fetch(BASE + '/api/v1/transactions').then((x) => x.json());
  eq(r.error.code, 'API_KEY_REQUIRED', 'v1 requires API key');

  /* wrong secret */
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: testKey, secret: 'zbsec_wrong', body: { amount: 5000 } });
  eq(r.error?.code, 'INVALID_API_SECRET', 'wrong secret rejected');

  /* simulate sandbox payment -> SUCCESS + ledger + merchant webhook */
  r = await fetch(`${BASE}/api/public/sandbox/${sbxId}/pay`, { method: 'POST' }).then((x) => x.json());
  eq(r.data.status, 'SUCCESS', 'sandbox simulated payment -> SUCCESS (TEST)');
  await new Promise((res) => setTimeout(res, 300));
  r = await apiKeyReq('/api/v1/balance', { key: testKey, secret: testSecret });
  eq(r.data.available, 24625, 'ledger balance = net after SUCCESS');
  eq(r.data.pending, 0, 'no pending balance counted');
  ok(receivedHooks.length >= 2, `merchant webhooks delivered (${receivedHooks.length})`);
  const successHook = receivedHooks.find((h) => String(h.headers['x-zbpay-event']) === 'transaction.success');
  ok(!!successHook, 'transaction.success webhook received');
  if (successHook) {
    const ts = successHook.headers['x-zbpay-timestamp'];
    const v1 = (successHook.headers['x-zbpay-signature'] || '').match(/v1=([0-9a-f]+)/)?.[1];
    const mac = crypto.createHmac('sha256', hookSecret).update(`${ts}.${successHook.body}`).digest('hex');
    eq(mac, v1, 'merchant webhook HMAC signature valid');
  }

  /* duplicate simulate = idempotent, no double credit */
  await fetch(`${BASE}/api/public/sandbox/${sbxId}/pay`, { method: 'POST' });
  r = await apiKeyReq('/api/v1/balance', { key: testKey, secret: testSecret });
  eq(r.data.available, 24625, 'duplicate payment signal does not double-credit');

  /* cancel flow + invalid transition */
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: testKey, secret: testSecret, body: { external_id: 'ORDER-CXL', amount: 10000, method: 'QRIS' } });
  const cxlId = r.data.transaction_id;
  r = await apiKeyReq(`/api/v1/transactions/${cxlId}/cancel`, { method: 'POST', key: testKey, secret: testSecret, body: {} });
  eq(r.data.status, 'CANCELLED', 'pending txn cancelled via API');
  r = await apiKeyReq(`/api/v1/transactions/${cxlId}/cancel`, { method: 'POST', key: testKey, secret: testSecret, body: {} });
  eq(r.error?.code, 'INVALID_TRANSITION', 'second cancel rejected');

  /* configure fake licensed provider (http_signed) */
  r = await admin.req('/api/admin/providers', { method: 'POST', body: {
    code: 'fakeqris', name: 'FakeQRIS (uji lokal)', env: 'live', baseUrl: `http://127.0.0.1:${fakePort}`,
    apiKey: 'fake-api-key', secret: 'fake-api-secret', webhookSecret: 'fake-webhook-secret',
    createPath: '/transactions', statusPath: '/transactions/{ref}', pingPath: '/ping',
    isPrimary: true, enabled: true, supportsPayout: false,
  }});
  eq(r.status, 201, 'admin creates http_signed provider');
  const providerId = r.data.id;
  eq(r.data.status, 'ACTIVE', 'provider ACTIVE when configured+enabled');
  ok(!r.data.apiKey && !r.data.secret, 'provider secrets never returned by API');
  r = await admin.req(`/api/admin/providers/${providerId}/test`, { method: 'POST', body: {} });
  eq(r.data.ok, true, 'provider connection test OK');

  /* live transaction through fake provider */
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: liveKey, secret: liveSecret, body: { external_id: 'LIVE-1', amount: 50000, method: 'QRIS', description: 'Live order' } });
  eq(r.status, 201, 'live txn created via adapter');
  const liveId = r.data.transaction_id;
  eq(FAKE.lastCreate?.transaction_id, liveId, 'provider received our transaction_id');
  ok(!!FAKE.lastCreate?.callback_url?.includes('/api/v1/webhooks/provider/fakeqris'), 'callback_url points to ZbPay provider webhook');
  const liveTxn = await apiKeyReq(`/api/v1/transactions/${liveId}`, { key: liveKey, secret: liveSecret });
  eq(liveTxn.data.provider, 'fakeqris', 'live txn bound to provider');
  eq(liveTxn.data.status, 'PENDING', 'live txn PENDING until provider webhook (not from client)');

  /* sandbox simulate must NOT work on live txn */
  const simLive = await fetch(`${BASE}/api/public/sandbox/${liveId}/pay`, { method: 'POST' }).then((x) => x.json());
  eq(simLive.error?.code, 'SANDBOX_ONLY', 'live txn cannot be simulate-paid');

  /* bad signature webhook rejected */
  let wr = await providerWebhook({ code: 'fakeqris', secret: 'fake-webhook-secret', badSig: true, payload: { event_id: 'evt-bad', transaction_id: liveId, status: 'paid', amount: 50000 } }).then((x) => x.json());
  eq(wr.error?.code, 'INVALID_SIGNATURE', 'bad provider signature rejected');

  /* amount mismatch rejected */
  wr = await providerWebhook({ code: 'fakeqris', secret: 'fake-webhook-secret', payload: { event_id: 'evt-mismatch', transaction_id: liveId, status: 'paid', amount: 1 } }).then((x) => x.json());
  eq(wr.error?.code, 'AMOUNT_MISMATCH', 'amount mismatch rejected');

  /* valid signed paid webhook -> SUCCESS */
  wr = await providerWebhook({ code: 'fakeqris', secret: 'fake-webhook-secret', payload: { event_id: 'evt-paid-1', transaction_id: liveId, status: 'paid', amount: 50000 } }).then((x) => x.json());
  eq(wr.data.received, true, 'provider webhook accepted');
  r = await apiKeyReq(`/api/v1/transactions/${liveId}`, { key: liveKey, secret: liveSecret });
  eq(r.data.status, 'SUCCESS', 'live txn SUCCESS after verified webhook');
  r = await apiKeyReq('/api/v1/balance', { key: liveKey, secret: liveSecret });
  eq(r.data.available, 24625 + 49250, 'live net credited exactly once (fee 1.5%)');

  /* duplicate provider event idempotent */
  wr = await providerWebhook({ code: 'fakeqris', secret: 'fake-webhook-secret', payload: { event_id: 'evt-paid-1', transaction_id: liveId, status: 'paid', amount: 50000 } }).then((x) => x.json());
  eq(wr.data.duplicate, true, 'duplicate provider event flagged duplicate');
  r = await apiKeyReq('/api/v1/balance', { key: liveKey, secret: liveSecret });
  eq(r.data.available, 73875, 'duplicate webhook does not double-credit');

  /* admin reconcile on sandbox pending (no manual success) */
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: testKey, secret: testSecret, body: { external_id: 'ORDER-REC', amount: 15000, method: 'QRIS' } });
  const recId = r.data.transaction_id;
  r = await admin.req(`/api/admin/transactions/${recId}/reconcile`, { method: 'POST', body: {} });
  eq(r.data.transaction.status, 'PENDING', 'reconcile asks provider; sandbox still pending (no fake success)');
  r = await admin.req('/api/admin/transactions?limit=5');
  ok(r.data.items.length >= 4, 'admin transaction list');

  /* CSRF protection: session POST without token rejected */
  const raw = await fetch(BASE + '/api/merchant/api-keys', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: merchant.cookie }, body: JSON.stringify({ env: 'test' }) }).then((x) => x.json());
  eq(raw.error?.code, 'CSRF_TOKEN_INVALID', 'CSRF token required for session mutations');

  /* ===== BuatQris: merchant own-account mode (real money to merchant's BuatQris) ===== */
  r = await merchant.req('/api/merchant/qris-connection', { method: 'POST', body: { account_id: 'acc-merchant-1', secret_token: 'sk_live_merchant_secret', signing_secret: 'bq-merchant-signing', qris_method: 'qris_two', fee_by: 'user', umkm_name: 'Toko Test' } });
  eq(r.data.connected, true, 'merchant connects own BuatQris account');
  r = await merchant.req('/api/merchant/qris-connection/test', { method: 'POST', body: {} });
  eq(r.data.ok, true, 'BuatQris connection test (test=1) OK');
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: liveKey, secret: liveSecret, body: { external_id: 'BQ-OWN-1', amount: 50000, method: 'QRIS' } });
  eq(r.data.provider, 'buatqris', 'own-account txn provider buatqris');
  eq(r.data.fee, 0, 'own-account: ZbPay fee 0 (BuatQris fee lives in merchant account)');
  eq(BQ.lastCreate?.action, 'api_create_qris', 'BuatQris api_create_qris called');
  eq(BQ.lastCreate?.account_id, 'acc-merchant-1', 'merchant credentials used (money to their account)');
  const bqOwnId = r.data.transaction_id;
  let gt = await apiKeyReq(`/api/v1/transactions/${bqOwnId}`, { key: liveKey, secret: liveSecret });
  eq(gt.data.provider_mode, 'own', 'own-account mode recorded');
  eq(gt.data.payable_amount, 50037, 'payable includes provider unique code');
  const bqOwnRef = gt.data.provider_ref;
  ok(!!bqOwnRef, 'BuatQris transaction_id stored');
  let bw = await bqWebhook('WRONG-SECRET', { event: 'payment.success', transaction_id: bqOwnRef, status: 'success', amount: 50000, total_amount: 50037, credit_amount: 49800, admin_fee: 200, is_test: false });
  eq((await bw.json()).error?.code, 'INVALID_SIGNATURE', 'BuatQris bad signature rejected');
  const bqPayload = { event: 'payment.success', transaction_id: bqOwnRef, status: 'success', amount: 50000, total_amount: 50037, credit_amount: 49800, admin_fee: 200, is_test: false, paid_at: '2027-01-01T10:00:00+07:00' };
  bw = await bqWebhook('bq-merchant-signing', bqPayload);
  let bwj = await bw.json();
  eq(bwj.data.received, true, 'BuatQris webhook accepted');
  gt = await apiKeyReq(`/api/v1/transactions/${bqOwnId}`, { key: liveKey, secret: liveSecret });
  eq(gt.data.status, 'SUCCESS', 'own-account txn SUCCESS via BuatQris webhook');
  r = await apiKeyReq('/api/v1/balance', { key: liveKey, secret: liveSecret });
  eq(r.data.available, 73875 + 49800, 'own-account ledger mirrors BuatQris credit_amount');
  bw = await bqWebhook('bq-merchant-signing', bqPayload);
  bwj = await bw.json();
  eq(bwj.data.duplicate, true, 'BuatQris redelivery idempotent');
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: liveKey, secret: liveSecret, body: { external_id: 'BQ-OWN-TEST', amount: 20000, method: 'QRIS' } });
  const bqTestId = r.data.transaction_id;
  gt = await apiKeyReq(`/api/v1/transactions/${bqTestId}`, { key: liveKey, secret: liveSecret });
  bw = await bqWebhook('bq-merchant-signing', { event: 'payment.success', transaction_id: gt.data.provider_ref, status: 'success', amount: 20000, total_amount: 20037, credit_amount: 19800, admin_fee: 200, is_test: true });
  bwj = await bw.json();
  eq(bwj.error?.code, 'TEST_EVENT_ON_LIVE', 'is_test event rejected on live txn');
  gt = await apiKeyReq(`/api/v1/transactions/${bqTestId}`, { key: liveKey, secret: liveSecret });
  eq(gt.data.status, 'PENDING', 'live txn still pending after is_test attack');
  await apiKeyReq(`/api/v1/transactions/${bqTestId}/cancel`, { method: 'POST', key: liveKey, secret: liveSecret, body: {} });

  /* ===== BuatQris platform mode + payout via api_withdraw ===== */
  r = await admin.req('/api/admin/providers');
  const bqProv = r.data.find((x) => x.code === 'buatqris');
  ok(!!bqProv, 'seeded buatqris provider exists');
  await admin.req(`/api/admin/providers/${providerId}`, { method: 'PATCH', body: { isPrimary: false } });
  r = await admin.req(`/api/admin/providers/${bqProv.id}`, { method: 'PATCH', body: { bqAccountId: 'acc-platform', bqSecretToken: 'sk_live_platform_secret', bqSigningSecret: 'bq-platform-signing', bqQrisMethod: 'qris_two', bqFeeBy: 'user', enabled: true, isPrimary: true, supportsPayout: true, baseUrl: `http://127.0.0.1:${bqPort}` } });
  eq(r.data.status, 'ACTIVE', 'platform BuatQris provider ACTIVE');
  eq(r.data.bqAccountId, 'acc-platform', 'admin sees account_id (secret token never returned)');
  r = await merchant.req('/api/merchant/qris-connection/mode', { method: 'POST', body: { mode: 'platform' } });
  eq(r.data.mode, 'platform', 'merchant switched to platform mode');
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: liveKey, secret: liveSecret, body: { external_id: 'BQ-PLAT-1', amount: 20000, method: 'QRIS' } });
  eq(r.data.provider, 'buatqris', 'platform txn via BuatQris');
  eq(r.data.fee, 300, 'platform fee 1.5% of 20000');
  const bqPlatId = r.data.transaction_id;
  gt = await apiKeyReq(`/api/v1/transactions/${bqPlatId}`, { key: liveKey, secret: liveSecret });
  eq(gt.data.provider_mode, 'platform', 'platform mode recorded');
  bw = await bqWebhook('bq-platform-signing', { event: 'payment.success', transaction_id: gt.data.provider_ref, status: 'success', amount: 20000, total_amount: 20037, credit_amount: 19800, admin_fee: 200, is_test: false });
  bwj = await bw.json();
  eq(bwj.data.received, true, 'platform BuatQris webhook accepted');
  r = await apiKeyReq('/api/v1/balance', { key: liveKey, secret: liveSecret });
  eq(r.data.available, 73875 + 49800 + 19700, 'platform net credited (ZbPay fee 1.5%)');
  r = await merchant.req('/api/merchant/payouts', { method: 'POST', body: { amount: 10000, bankName: 'BCA', accountName: 'Toko Test', accountNumber: '1234567890' } });
  eq(r.data.status, 'PROCESSING', 'platform payout initiated via BuatQris api_withdraw');
  eq(r.data.providerRef, 'WD-BQ-1', 'withdrawal id from BuatQris');
  r = await apiKeyReq('/api/v1/balance', { key: liveKey, secret: liveSecret });
  eq(r.data.available, 73875 + 49800 + 19700 - 10000, 'payout journal moved available to paidout');
  bw = await bqWebhook('bq-platform-signing', { event: 'withdrawal.approved', withdrawal_id: 'WD-BQ-1', transaction_id: 'WD-BQ-1', status: 'approved', amount: 10000 });
  bwj = await bw.json();
  eq(bwj.data.received, true, 'withdrawal webhook accepted');
  r = await merchant.req('/api/merchant/payouts');
  eq(r.data[0].status, 'SUCCESS', 'payout SUCCESS after BuatQris withdrawal.approved');

  /* ===== manual withdrawal: admin transfers, then marks paid or rejects ===== */
  await admin.req(`/api/admin/providers/${bqProv.id}`, { method: 'PATCH', body: { supportsPayout: false } });
  const bal = async () => (await merchant.req('/api/merchant/balance')).data.balances;
  const withdraw = (amount) => merchant.req('/api/merchant/payouts', { method: 'POST', body: { amount, bankName: 'DANA', accountName: 'Toko Test', accountNumber: '081234567890' } });
  let b0 = await bal();
  ok(b0.withdrawable < b0.available, 'sandbox and own-account money is not withdrawable');
  r = await withdraw(b0.withdrawable + 1 > 10000 ? b0.withdrawable + 1 : 10000);
  eq(r.error?.code, 'INSUFFICIENT_BALANCE', 'cannot withdraw more than real money');
  r = await withdraw(9999);
  eq(r.error?.code, 'AMOUNT_TOO_SMALL', 'minimum withdrawal enforced');
  r = await apiKeyReq('/api/v1/transactions', { method: 'POST', key: liveKey, secret: liveSecret, body: { external_id: 'BQ-PLAT-WD', amount: 100000, method: 'QRIS' } });
  gt = await apiKeyReq(`/api/v1/transactions/${r.data.transaction_id}`, { key: liveKey, secret: liveSecret });
  await bqWebhook('bq-platform-signing', { event: 'payment.success', transaction_id: gt.data.provider_ref, status: 'success', amount: 100000, total_amount: 100037, credit_amount: 98000, admin_fee: 2000, is_test: false });
  const b1 = await bal();
  eq(b1.withdrawable, b0.withdrawable + 98000, 'merchant is credited no more than BuatQris credits the platform');
  r = await withdraw(20000);
  eq(r.data.status, 'PENDING_TRANSFER', 'manual withdrawal waits for admin');
  const paidId = r.data.id;
  eq((await bal()).withdrawable, b1.withdrawable - 20000, 'requested amount is reserved');
  r = await admin.req('/api/admin/payouts');
  eq(r.data.items.find((p) => p.id === paidId).accountNumber, '081234567890', 'admin sees the destination number');
  r = await admin.req(`/api/admin/payouts/${paidId}/paid`, { method: 'POST', body: {} });
  ok(!r.success, 'transfer reference is required');
  r = await admin.req(`/api/admin/payouts/${paidId}/paid`, { method: 'POST', body: { reference: 'DANA-REF-1' } });
  eq(r.data.status, 'SUCCESS', 'admin marks withdrawal paid');
  r = await admin.req(`/api/admin/payouts/${paidId}/reject`, { method: 'POST', body: { reason: 'x' } });
  eq(r.error?.code, 'INVALID_TRANSITION', 'a paid withdrawal cannot be rejected');
  r = await withdraw(15000);
  r = await admin.req(`/api/admin/payouts/${r.data.id}/reject`, { method: 'POST', body: { reason: 'Nomor salah' } });
  eq(r.data.status, 'FAILED', 'admin rejects withdrawal');
  eq((await bal()).withdrawable, b1.withdrawable - 20000, 'rejected amount is returned');

  /* persistence across restart */
  app.kill('SIGTERM');
  await new Promise((res) => setTimeout(res, 600));
  app = startApp();
  await waitHealth(app);
  const merchant2 = new Client();
  r = await merchant2.req('/api/auth/login', { method: 'POST', body: { email: 'toko@test.id', password: 'password123' } });
  eq(r.status, 200, 'login works after restart (persistent store)');
  r = await apiKeyReq(`/api/v1/transactions/${liveId}`, { key: liveKey, secret: liveSecret });
  eq(r.data.status, 'SUCCESS', 'live transaction persisted across restart');
  r = await apiKeyReq('/api/v1/balance', { key: testKey, secret: testSecret });
  eq(r.data.available, 133375 + 98000 - 20000, 'ledger persisted across restart');
  r = await apiKeyReq(`/api/v1/transactions/${bqOwnId}`, { key: liveKey, secret: liveSecret });
  eq(r.data.status, 'SUCCESS', 'BuatQris own-account transaction persisted across restart');

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
} finally {
  try { app.kill('SIGTERM'); } catch {}
  hookServer.close(); fakeProvider.close(); bqProvider.close();
  setTimeout(() => process.exit(process.exitCode || 0), 400);
}
