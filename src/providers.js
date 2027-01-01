'use strict';
/**
 * Payment provider adapters.
 *
 * - `sandbox` adapter: clearly-labelled TEST simulation only. Never used for live money.
 * - `http_signed` adapter: generic signed-HTTP integration. Admin configures base URL +
 *   credentials + endpoint paths; ZbPay POSTs a signed create-transaction request and
 *   expects the provider to return a reference + QR payload / QR image URL / checkout URL.
 *   Until a licensed provider is onboarded and configured, live providers stay
 *   NOT_CONFIGURED / PENDING_PROVIDER_ACTIVATION and no live QR is issued.
 */
const { newId, nowISO, newTransactionId, err } = require('./util');
const { encryptText, decryptText, hmacHex, safeEqualHex } = require('./security');
const domain = require('./domain');

function providerCredentials(store, p) {
  return {
    apiKey: decryptText(p.apiKeyEnc, store.dir),
    secret: decryptText(p.secretEnc, store.dir),
    webhookSecret: decryptText(p.webhookSecretEnc, store.dir),
  };
}
function isConfigured(p) {
  if (p.adapterType === 'sandbox') return true;
  return !!(p.baseUrl && p.apiKeyEnc && p.secretEnc);
}
function displayStatus(p) {
  if (p.enabled === false) return 'DISABLED';
  if (!isConfigured(p)) return 'NOT_CONFIGURED';
  if (p.adapterType !== 'sandbox' && !p.enabled) return 'PENDING_PROVIDER_ACTIVATION';
  return 'ACTIVE';
}
function providerPublic(store, p) {
  const creds = providerCredentials(store, p);
  return {
    id: p.id, code: p.code, name: p.name, adapterType: p.adapterType, env: p.env,
    status: displayStatus(p), enabled: !!p.enabled, isPrimary: !!p.isPrimary,
    isFallback: !!p.isFallback, supportsPayout: !!p.supportsPayout,
    baseUrl: p.baseUrl || '', createPath: p.createPath || '', statusPath: p.statusPath || '', pingPath: p.pingPath || '',
    hasApiKey: !!creds.apiKey, hasSecret: !!creds.secret, hasWebhookSecret: !!creds.webhookSecret,
    lastTestAt: p.lastTestAt || null, lastTestResult: p.lastTestResult || null,
    createdAt: p.createdAt,
  };
}

function resolveProvider(store, env) {
  if (env === 'test') {
    return store.findOne('payment_providers', (p) => p.code === 'sandbox') || null;
  }
  const live = store.find('payment_providers', (p) => p.env === 'live' && p.adapterType !== 'sandbox');
  const usable = live.filter((p) => p.enabled && isConfigured(p));
  return usable.find((p) => p.isPrimary) || usable[0] || null;
}

async function httpJson(url, { method = 'GET', headers = {}, body = null, timeoutMs = 10000 } = {}) {
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text: text.slice(0, 1000) };
}
function signedHeaders(secret, bodyStr) {
  const ts = String(Math.floor(Date.now() / 1000));
  return { 'X-Zbpay-Timestamp': ts, 'X-Zbpay-Signature': `t=${ts},v1=${hmacHex(secret, `${ts}.${bodyStr}`)}` };
}

/* ---------- adapters ---------- */
const sandboxAdapter = {
  async createTransaction(store, provider, ctx) {
    const ref = 'SBX-' + newId('').slice(0, 8).toUpperCase();
    return {
      providerRef: ref,
      qrPayload: `ZBpaySANDBOX|TEST_ONLY|${ctx.transactionId}|${ctx.amount}|${ref}`,
      qrImageUrl: null,
      checkoutUrl: null,
    };
  },
  async getStatus(store, provider, txn) {
    return { status: txn.status, providerRef: txn.providerRef };
  },
  async testConnection() { return { ok: true, message: 'Sandbox adapter aktif (mode TEST).' }; },
  async initiatePayout() { throw err(400, 'PAYOUT_NOT_SUPPORTED', 'Sandbox provider tidak mendukung payout uang nyata.'); },
};

const httpSignedAdapter = {
  async createTransaction(store, provider, ctx) {
    const creds = providerCredentials(store, provider);
    const path = provider.createPath || '/transactions';
    const payload = {
      transaction_id: ctx.transactionId,
      merchant_ref: ctx.merchantId,
      external_id: ctx.externalId,
      amount: ctx.amount,
      method: ctx.method,
      description: ctx.description || '',
      callback_url: `${domain.baseUrl(store)}/api/v1/webhooks/provider/${provider.code}`,
      expires_at: ctx.expiresAt,
    };
    const bodyStr = JSON.stringify(payload);
    const r = await httpJson(provider.baseUrl.replace(/\/$/, '') + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creds.apiKey}`, ...signedHeaders(creds.secret, bodyStr) },
      body: payload,
    });
    if (r.status < 200 || r.status >= 300 || !r.json) {
      throw err(502, 'PROVIDER_ERROR', `Provider ${provider.code} menolak pembuatan transaksi (HTTP ${r.status}).`);
    }
    const d = r.json.data || r.json;
    const ref = d.reference || d.transaction_id || d.id || d.provider_ref;
    const qrPayload = d.qr_string || d.qr_payload || d.qris || d.qr || null;
    const qrImageUrl = d.qr_image_url || d.qr_url || null;
    const checkoutUrl = d.checkout_url || d.url || null;
    if (!ref || (!qrPayload && !qrImageUrl && !checkoutUrl)) {
      throw err(502, 'PROVIDER_ERROR', `Respons provider ${provider.code} tidak berisi referensi/QR yang valid.`);
    }
    return { providerRef: String(ref), qrPayload, qrImageUrl, checkoutUrl };
  },
  async getStatus(store, provider, txn) {
    const creds = providerCredentials(store, provider);
    const path = (provider.statusPath || '/transactions/{ref}').replace(/\{ref\}/g, encodeURIComponent(txn.providerRef || txn.id));
    const r = await httpJson(provider.baseUrl.replace(/\/$/, '') + path, {
      headers: { Authorization: `Bearer ${creds.apiKey}`, ...signedHeaders(creds.secret, '') },
    });
    if (r.status < 200 || r.status >= 300 || !r.json) throw err(502, 'PROVIDER_ERROR', `Gagal memeriksa status ke provider (HTTP ${r.status}).`);
    const d = r.json.data || r.json;
    return { status: String(d.status || '').toLowerCase(), providerRef: txn.providerRef, amount: d.amount, paidAt: d.paid_at || null };
  },
  async testConnection(store, provider) {
    const creds = providerCredentials(store, provider);
    const path = provider.pingPath || '/ping';
    const r = await httpJson(provider.baseUrl.replace(/\/$/, '') + path, {
      headers: { Authorization: `Bearer ${creds.apiKey}`, ...signedHeaders(creds.secret, '') },
      timeoutMs: 8000,
    });
    return { ok: r.status >= 200 && r.status < 300, message: `HTTP ${r.status}`, raw: r.text.slice(0, 300) };
  },
  async initiatePayout(store, provider, payout) {
    const creds = providerCredentials(store, provider);
    const payload = {
      payout_id: payout.id, amount: payout.amount,
      bank_name: payout.bankName, account_number: decryptText(payout.accountNumberEnc, store.dir),
      account_name: payout.accountName,
      callback_url: `${domain.baseUrl(store)}/api/v1/webhooks/provider/${provider.code}`,
    };
    const bodyStr = JSON.stringify(payload);
    const r = await httpJson(provider.baseUrl.replace(/\/$/, '') + '/payouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creds.apiKey}`, ...signedHeaders(creds.secret, bodyStr) },
      body: payload,
    });
    if (r.status < 200 || r.status >= 300) throw err(502, 'PROVIDER_ERROR', `Provider menolak payout (HTTP ${r.status}).`);
    const d = r.json.data || r.json;
    return { reference: d.reference || d.id || payout.id };
  },
};

function getAdapter(p) { return p.adapterType === 'sandbox' ? sandboxAdapter : httpSignedAdapter; }

/* ---------- transaction creation (shared by dashboard + REST API) ---------- */
async function createTransaction(store, { merchant, externalId, amount, method = 'QRIS', description = '', env = 'test', idempotencyKey = null }) {
  method = String(method).toUpperCase();
  if (!['QRIS'].includes(method)) throw err(400, 'UNSUPPORTED_METHOD', `Metode ${method} belum didukung. Saat ini hanya QRIS.`);
  domain.validateAmountLimits(store, merchant, method, env, amount);

  if (idempotencyKey) {
    const existing = store.findOne('transactions', (t) => t.merchantId === merchant.id && t.idempotencyKey === idempotencyKey);
    if (existing) return { txn: existing, reused: true };
  }
  if (externalId) {
    const byExternal = store.findOne('transactions', (t) => t.merchantId === merchant.id && t.externalId === externalId && t.env === env);
    if (byExternal) return { txn: byExternal, reused: true }; // idempotent on external_id per merchant+env
  }

  const provider = resolveProvider(store, env);
  if (env === 'live') {
    if (merchant.productionStatus !== 'APPROVED') throw err(403, 'PRODUCTION_NOT_APPROVED', 'Akses production merchant belum disetujui administrator.');
    if (!provider) throw err(400, 'PROVIDER_NOT_CONFIGURED', 'PENDING PROVIDER ACTIVATION: belum ada provider pembayaran production yang aktif & terkonfigurasi. ZbPay tidak menerbitkan QRIS palsu.');
  } else if (!provider) {
    throw err(400, 'PROVIDER_NOT_CONFIGURED', 'Sandbox provider tidak tersedia.');
  }

  const { fee, netAmount } = domain.computeFee(store, { method, env, amount });
  const expiryMinutes = parseInt(domain.getSetting(store, 'txn_expiry_minutes', 15), 10) || 15;
  const txn = {
    id: newTransactionId(), merchantId: merchant.id, externalId: externalId || null,
    amount, fee, netAmount, method, env, status: 'PENDING',
    providerCode: provider.code, providerRef: null, qrPayload: null, qrImageUrl: null,
    description: description || '', idempotencyKey: idempotencyKey || null,
    createdAt: nowISO(), expiresAt: new Date(Date.now() + expiryMinutes * 60000).toISOString(),
    paidAt: null, updatedAt: nowISO(),
  };
  // Ask provider FIRST for live; only persist after provider accepts (no orphan PENDING without QR for live).
  const adapter = getAdapter(provider);
  const created = await adapter.createTransaction(store, provider, {
    transactionId: txn.id, merchantId: merchant.id, externalId, amount, method, description, expiresAt: txn.expiresAt,
  });
  txn.providerRef = created.providerRef;
  txn.qrPayload = created.qrPayload || null;
  txn.qrImageUrl = created.qrImageUrl || null;
  txn.checkoutPath = `/checkout/${txn.id}`;
  store.insert('transactions', txn);

  if (merchant.userId) {
    const dispatch = require('./dispatch');
    await dispatch.enqueueMerchantEvent(store, merchant.id, 'transaction.created', domain.txnPublic(txn));
  }
  return { txn, reused: false };
}

/* ---------- inbound provider webhook processing (idempotent) ---------- */
const STATUS_MAP = {
  paid: 'SUCCESS', success: 'SUCCESS', settlement: 'SUCCESS', settled: 'SUCCESS', completed: 'SUCCESS',
  failed: 'FAILED', denied: 'FAILED', failure: 'FAILED', rejected: 'FAILED',
  expired: 'EXPIRED', timeout: 'EXPIRED',
  cancelled: 'CANCELLED', canceled: 'CANCELLED',
  refunded: 'REFUNDED', refund: 'REFUNDED',
};

async function processProviderEvent(store, { providerCode, eventId, statusRaw, transactionId, providerRef, amount, paidAt }) {
  if (eventId) {
    const dup = store.findOne('provider_events', (e) => e.providerCode === providerCode && e.eventId === eventId);
    if (dup) return { duplicate: true, txn: dup.transactionId ? store.byId('transactions', dup.transactionId) : null };
  }
  const txn = (transactionId && store.findOne('transactions', (t) => t.id === transactionId))
    || (providerRef && store.findOne('transactions', (t) => t.providerRef === providerRef && t.providerCode === providerCode))
    || null;
  const record = { id: newId('pev_'), providerCode, eventId: eventId || newId('evt_'), transactionId: txn ? txn.id : null, statusRaw: statusRaw || '', createdAt: nowISO(), result: 'processed' };
  store.insert('provider_events', record);
  if (!txn) { store.update('provider_events', record.id, { result: 'unknown_transaction' }); return { unknown: true }; }
  if (amount !== undefined && amount !== null && Number(amount) !== txn.amount) {
    store.update('provider_events', record.id, { result: 'amount_mismatch' });
    throw err(400, 'AMOUNT_MISMATCH', 'Nominal pada notifikasi provider tidak cocok dengan transaksi.');
  }
  const mapped = STATUS_MAP[String(statusRaw || '').toLowerCase()];
  if (!mapped) { store.update('provider_events', record.id, { result: 'unknown_status' }); return { unknownStatus: true, txn }; }
  if (txn.status !== 'PENDING' && mapped !== 'REFUNDED') {
    // Already final (or SUCCESS) — acknowledge without mutating. Idempotent redelivery safe.
    return { txn, alreadyFinal: true };
  }
  const updated = await domain.transitionTransaction(store, txn, mapped, { paidAt: paidAt || null, providerRef: providerRef || txn.providerRef });
  return { txn: updated };
}

function verifyProviderSignature(provider, rawBody, signatureHeader, timestampHeader, store) {
  const secret = decryptText(provider.webhookSecretEnc, store.dir) || decryptText(provider.secretEnc, store.dir);
  if (!secret) return false;
  const ts = timestampHeader || (signatureHeader && String(signatureHeader).match(/t=(\d+)/)?.[1]) || '';
  const v1 = (signatureHeader && String(signatureHeader).match(/v1=([0-9a-fA-F]+)/)?.[1]) || signatureHeader || '';
  if (!ts || !v1) return false;
  const tsNum = parseInt(ts, 10);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) return false;
  return safeEqualHex(hmacHex(secret, `${ts}.${rawBody}`), String(v1));
}

function encryptCredentials(store, body, existing = null) {
  const out = existing ? { ...existing } : {};
  if (body.baseUrl !== undefined) out.baseUrl = String(body.baseUrl || '').trim();
  if (body.apiKey) out.apiKeyEnc = encryptText(body.apiKey, store.dir);
  if (body.secret) out.secretEnc = encryptText(body.secret, store.dir);
  if (body.webhookSecret) out.webhookSecretEnc = encryptText(body.webhookSecret, store.dir);
  return out;
}

module.exports = {
  providerPublic, isConfigured, displayStatus, resolveProvider, getAdapter,
  createTransaction, processProviderEvent, verifyProviderSignature, encryptCredentials,
  providerCredentials, sandboxAdapter, httpSignedAdapter,
};
