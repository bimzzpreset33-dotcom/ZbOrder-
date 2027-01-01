'use strict';
/**
 * Payment provider adapters.
 *
 * - `sandbox` adapter: clearly-labelled TEST simulation only. Never used for live money.
 * - `buatqris` adapter: official BuatQris Open API (the provider Kayle Pay uses).
 *   Base URL https://api.buatqris.site, POST application/x-www-form-urlencoded with
 *   action=api_create_qris / api_check_status / api_withdraw, auth account_id + secret_token.
 *   Two money modes:
 *     * platform — one operator BuatQris account; funds land in the operator balance,
 *       ZbPay ledger credits the merchant, payouts go out via api_withdraw.
 *     * own (per-merchant) — the merchant connects their OWN BuatQris account;
 *       QRIS is created with the merchant's credentials so funds land directly
 *       in the merchant's BuatQris balance. ZbPay records + mirrors the ledger.
 * - `http_signed` adapter: generic signed-HTTP integration for other licensed providers.
 *
 * Until credentials are configured, live providers stay NOT_CONFIGURED /
 * PENDING_PROVIDER_ACTIVATION and no live QR is issued.
 */
const { newId, nowISO, newTransactionId, err } = require('./util');
const { encryptText, decryptText, hmacHex, safeEqualHex } = require('./security');
const domain = require('./domain');
const qrisLib = require('./qris');

const BUATQRIS_DEFAULT_BASE = 'https://api.buatqris.site';

/* ---------- credentials helpers ---------- */
function providerCredentials(store, p) {
  return {
    apiKey: decryptText(p.apiKeyEnc, store.dir),
    secret: decryptText(p.secretEnc, store.dir),
    webhookSecret: decryptText(p.webhookSecretEnc, store.dir),
  };
}
/** BuatQris credential slots: apiKeyEnc=secret_token, secretEnc=account_id, webhookSecretEnc=signing_secret. */
function buatqrisCreds(store, p) {
  const c = providerCredentials(store, p);
  return { secretToken: c.apiKey, accountId: c.secret, signingSecret: c.webhookSecret, config: p.config || {} };
}
function merchantOwnConfigured(store, merchant) {
  if (!merchant || merchant.qrisMode !== 'own') return false;
  return !!(merchant.ownBqAccountIdEnc && merchant.ownBqSecretTokenEnc);
}
function merchantOwnCreds(store, merchant) {
  if (!merchantOwnConfigured(store, merchant)) return null;
  return {
    accountId: decryptText(merchant.ownBqAccountIdEnc, store.dir),
    secretToken: decryptText(merchant.ownBqSecretTokenEnc, store.dir),
    signingSecret: decryptText(merchant.ownBqSigningSecretEnc, store.dir),
    qrisMethod: merchant.ownBqQrisMethod || '',
    feeBy: merchant.ownBqFeeBy || 'user',
    umkmName: merchant.ownBqUmkmName || '',
  };
}
function isConfigured(p) {
  if (p.adapterType === 'sandbox') return true;
  if (p.adapterType === 'qris_static') return true; // pseudo-provider backed by the admin static-QRIS pool
  if (p.adapterType === 'buatqris') return !!(p.apiKeyEnc && p.secretEnc);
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
  const bq = p.adapterType === 'buatqris' ? buatqrisCreds(store, p) : null;
  return {
    id: p.id, code: p.code, name: p.name, adapterType: p.adapterType, env: p.env,
    status: displayStatus(p), enabled: !!p.enabled, isPrimary: !!p.isPrimary,
    isFallback: !!p.isFallback, supportsPayout: !!p.supportsPayout,
    baseUrl: p.baseUrl || (p.adapterType === 'buatqris' ? BUATQRIS_DEFAULT_BASE : ''),
    createPath: p.createPath || '', statusPath: p.statusPath || '', pingPath: p.pingPath || '',
    hasApiKey: !!creds.apiKey, hasSecret: !!creds.secret, hasWebhookSecret: !!creds.webhookSecret,
    // BuatQris specific (admin-only view; secret_token itself is never returned)
    bqAccountId: bq ? bq.accountId : undefined,
    bqHasSecretToken: bq ? !!bq.secretToken : undefined,
    bqQrisMethod: bq ? (bq.config.qrisMethod || '') : undefined,
    bqFeeBy: bq ? (bq.config.feeBy || 'user') : undefined,
    bqUmkmName: bq ? (bq.config.umkmName || '') : undefined,
    lastTestAt: p.lastTestAt || null, lastTestResult: p.lastTestResult || null,
    createdAt: p.createdAt,
  };
}

function resolveProvider(store, env, merchant = null) {
  if (env === 'test') {
    return store.findOne('payment_providers', (p) => p.code === 'sandbox') || null;
  }
  // Merchant's own BuatQris account: money lands directly in the merchant's BuatQris balance.
  if (merchant && merchantOwnConfigured(store, merchant)) {
    return { id: `own:${merchant.id}`, code: 'buatqris', name: 'BuatQris (akun merchant)', adapterType: 'buatqris', env: 'live', ownMode: true, merchantId: merchant.id, enabled: true, baseUrl: process.env.ZBpay_BUATQRIS_BASE_URL || BUATQRIS_DEFAULT_BASE };
  }
  const live = store.find('payment_providers', (p) => p.env === 'live' && p.adapterType !== 'sandbox');
  const usable = live.filter((p) => p.enabled && isConfigured(p));
  const configured = usable.find((p) => p.isPrimary) || usable[0] || null;
  if (configured) return configured;
  // Admin static-QRIS pool: dynamic QRIS generated from the admin's uploaded
  // static QRIS accounts. Money settles into the owning account; confirmation
  // is manual (admin verifies the mutation) because static QRIS has no webhook.
  const account = pickStaticAccount(store);
  if (account) {
    return { id: 'static-pool', code: 'qris_static', name: 'QRIS Dinamis dari QRIS Statis (ZbPay)', adapterType: 'qris_static', env: 'live', enabled: true, supportsPayout: false, baseUrl: '' };
  }
  return null;
}

/** Least-used active static QRIS account (round-robin across the admin's accounts). */
function pickStaticAccount(store) {
  const active = store.find('static_qris_accounts', (a) => a.isActive !== false);
  if (!active.length) return null;
  return active.slice().sort((a, b) => ((a.useCount || 0) - (b.useCount || 0)) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')))[0];
}

async function httpJson(url, { method = 'GET', headers = {}, body = null, timeoutMs = 15000 } = {}) {
  const isForm = body && body.__form;
  const payload = isForm ? new URLSearchParams(Object.fromEntries(Object.entries(body).filter(([k]) => k !== '__form'))).toString() : (body ? JSON.stringify(body) : undefined);
  const res = await fetch(url, { method, headers, body: payload, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text: text.slice(0, 1000) };
}
function signedHeaders(secret, bodyStr) {
  const ts = String(Math.floor(Date.now() / 1000));
  return { 'X-Zbpay-Timestamp': ts, 'X-Zbpay-Signature': `t=${ts},v1=${hmacHex(secret, `${ts}.${bodyStr}`)}` };
}

/* ---------- sandbox adapter (TEST only) ---------- */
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

/* ---------- BuatQris adapter (official Open API) ---------- */
const bqStatusCache = new Map(); // api_check_status dibatasi 1x/20detik per transaksi
async function bqPost(store, baseUrl, creds, params) {
  const url = (baseUrl || BUATQRIS_DEFAULT_BASE).replace(/\/$/, '');
  const form = { __form: true, account_id: creds.accountId, secret_token: creds.secretToken, ...params };
  for (const k of Object.keys(form)) if (form[k] === undefined || form[k] === null || form[k] === '') delete form[k];
  try {
    return await httpJson(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36' },
      body: form,
    });
  } catch (e) {
    return { status: 0, json: null, text: '', networkError: e.message || 'network error' };
  }
}
function bqData(json) { return json && (json.data || json); }

const buatqrisAdapter = {
  async createTransaction(store, provider, ctx) {
    const creds = ctx.ownCreds || buatqrisCreds(store, provider);
    const cfg = creds.config || {};
    const params = {
      action: 'api_create_qris',
      amount: String(ctx.amount),
      description: (ctx.description || 'Pembayaran ZbPay').slice(0, 100),
      callback_url: `${domain.baseUrl(store)}/api/v1/webhooks/provider/buatqris`,
    };
    const method = ctx.ownCreds ? creds.qrisMethod : cfg.qrisMethod;
    if (method) params.qris_method = method;
    const feeBy = ctx.ownCreds ? creds.feeBy : cfg.feeBy;
    if (feeBy) params.fee_by = feeBy;
    const umkm = ctx.ownCreds ? creds.umkmName : cfg.umkmName;
    if (umkm) params.umkm_name = String(umkm).slice(0, 15);
    if (provider.env === 'test') params.test = '1';
    const r = await bqPost(store, provider.baseUrl, creds, params);
    const d = bqData(r.json);
    if (r.status < 200 || r.status >= 300 || !r.json || r.json.success === false || !d || !d.transaction_id) {
      throw err(502, 'PROVIDER_ERROR', `BuatQris menolak pembuatan transaksi (HTTP ${r.status}): ${(r.json && r.json.message) || r.networkError || 'respons tidak valid'}`);
    }
    return {
      providerRef: String(d.transaction_id),
      qrPayload: d.qris_string || d.qr_string || null,
      qrImageUrl: d.qr_url || null,
      qrImageBase64: d.qris_image || null,
      checkoutUrl: d.payment_url || null,
      totalAmount: d.total_amount != null ? parseInt(d.total_amount, 10) : null,
      providerAmount: d.amount != null ? parseInt(d.amount, 10) : null,
      adminFee: d.admin_fee != null ? parseInt(d.admin_fee, 10) : null,
      creditAmount: d.credit_amount != null ? parseInt(d.credit_amount, 10) : null,
      // BuatQris sends WIB local time without an offset.
      expiresAt: Date.parse(String(d.expired_at || '').replace(' ', 'T') + '+07:00') || null,
    };
  },
  async getStatus(store, provider, txn, ctx = {}) {
    const ref = txn.providerRef || txn.id;
    const cached = bqStatusCache.get(ref);
    if (cached && Date.now() - cached.at < 19000) return { status: 'pending', providerRef: ref, cached: true };
    const creds = ctx.ownCreds || buatqrisCreds(store, provider);
    const r = await bqPost(store, provider.baseUrl, creds, { action: 'api_check_status', transaction_id: String(ref) });
    if (r.status === 429) { bqStatusCache.set(ref, { at: Date.now() }); return { status: 'pending', providerRef: ref, cached: true }; }
    const d = bqData(r.json);
    if (r.status < 200 || r.status >= 300 || !r.json || r.json.success === false || !d) {
      throw err(502, 'PROVIDER_ERROR', `Gagal memeriksa status BuatQris (HTTP ${r.status}): ${(r.json && r.json.message) || ''}`);
    }
    bqStatusCache.set(ref, { at: Date.now() });
    return { status: String(d.status || 'pending').toLowerCase(), providerRef: ref, amount: d.amount, paidAt: d.paid_at || null };
  },
  async testConnection(store, provider, ctx = {}) {
    const creds = ctx.ownCreds || buatqrisCreds(store, provider);
    // test=1: BuatQris sandbox transaction — validates credentials without real money / balance.
    const r = await bqPost(store, provider.baseUrl, creds, {
      action: 'api_create_qris', amount: '1000', description: 'ZbPay connection test', test: '1',
      callback_url: `${domain.baseUrl(store)}/api/v1/webhooks/provider/buatqris`,
    });
    const d = bqData(r.json);
    if (r.status >= 200 && r.status < 300 && r.json && r.json.success !== false && d && d.transaction_id) {
      return { ok: true, message: `Terhubung ke BuatQris (transaksi uji ${d.transaction_id} dibuat dengan test=1).` };
    }
    return { ok: false, message: `BuatQris menolak (HTTP ${r.status}): ${(r.json && r.json.message) || r.networkError || 'kredensial/account_id tidak valid?'}` };
  },
  async initiatePayout(store, provider, payout) {
    // Platform mode only: withdraw operator BuatQris balance to the merchant bank account.
    const creds = buatqrisCreds(store, provider);
    const params = {
      action: 'api_withdraw',
      amount: String(payout.amount),
      bank_name: payout.bankName,
      bank_account: decryptText(payout.accountNumberEnc, store.dir),
      bank_holder: payout.accountName,
    };
    const cfg = provider.config || {};
    if (cfg.wdAccountId) params.wd_account_id = cfg.wdAccountId;
    if (cfg.wdPinEnc) params.wd_pin = decryptText(cfg.wdPinEnc, store.dir);
    const r = await bqPost(store, provider.baseUrl, creds, params);
    const d = bqData(r.json);
    if (r.status < 200 || r.status >= 300 || !r.json || r.json.success === false || !d) {
      throw err(502, 'PROVIDER_ERROR', `BuatQris menolak penarikan (HTTP ${r.status}): ${(r.json && r.json.message) || r.networkError || 'respons tidak valid'}`);
    }
    return { reference: String(d.withdrawal_id || d.transaction_id || payout.id) };
  },
  async getPayoutStatus(store, provider, payout) {
    const creds = buatqrisCreds(store, provider);
    const r = await bqPost(store, provider.baseUrl, creds, { action: 'api_withdraw_status', withdrawal_id: String(payout.providerRef || payout.id) });
    const d = bqData(r.json);
    if (!r.json || r.json.success === false || !d) throw err(502, 'PROVIDER_ERROR', `Gagal cek status penarikan BuatQris: ${(r.json && r.json.message) || ''}`);
    return { status: String(d.status || '').toLowerCase(), reference: payout.providerRef };
  },
};

/* ---------- generic http_signed adapter ---------- */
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

/* ---------- qris_static adapter: admin static QRIS → dynamic QRIS ---------- */
const qrisStaticAdapter = {
  async createTransaction(store, provider, ctx) {
    const account = pickStaticAccount(store);
    if (!account) throw err(400, 'PROVIDER_NOT_CONFIGURED', 'PENDING PROVIDER ACTIVATION: belum ada akun QRIS statis aktif. Admin dapat mengupload QRIS statis di Admin → QRIS Statis.');
    const staticPayload = decryptText(account.payloadEnc, store.dir);
    const dynamicPayload = qrisLib.toDynamic(staticPayload, ctx.amount); // throws INVALID_QRIS / AMOUNT_TOO_LARGE
    let qrImageUrl = null;
    try {
      const QRCode = require('qrcode');
      const svg = await QRCode.toString(dynamicPayload, { type: 'svg', margin: 1, width: 512 });
      qrImageUrl = 'data:image/svg+xml;base64,' + Buffer.from(String(svg)).toString('base64');
    } catch (e) { /* qrPayload is still returned; checkout renders it client-side */ }
    store.update('static_qris_accounts', account.id, { useCount: (account.useCount || 0) + 1, lastUsedAt: nowISO() });
    return {
      providerRef: `static:${account.id}`, qrPayload: dynamicPayload, qrImageUrl, checkoutUrl: null,
      staticAccountId: account.id, staticAccountLabel: account.label,
    };
  },
  async getStatus(store, provider, txn) {
    // Static QRIS cannot be polled — status only changes via admin mutation confirmation.
    return { status: txn.status === 'SUCCESS' ? 'success' : 'pending', providerRef: txn.providerRef, amount: txn.amount };
  },
  async testConnection(store, provider) {
    const account = pickStaticAccount(store);
    if (!account) return { ok: false, message: 'Belum ada akun QRIS statis aktif.' };
    try {
      const parsed = qrisLib.parseStaticQris(decryptText(account.payloadEnc, store.dir));
      return { ok: true, message: `QRIS statis valid${parsed.merchantName ? ' — ' + parsed.merchantName : ''}` };
    } catch (e) {
      return { ok: false, message: e.message };
    }
  },
};

function getAdapter(p) {
  if (p.adapterType === 'sandbox') return sandboxAdapter;
  if (p.adapterType === 'buatqris') return buatqrisAdapter;
  if (p.adapterType === 'qris_static') return qrisStaticAdapter;
  return httpSignedAdapter;
}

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

  const provider = resolveProvider(store, env, merchant);
  const ownMode = !!(provider && provider.ownMode);
  if (env === 'live') {
    if (merchant.productionStatus !== 'APPROVED') throw err(403, 'PRODUCTION_NOT_APPROVED', 'Akses production merchant belum disetujui administrator.');
    if (!provider) throw err(400, 'PROVIDER_NOT_CONFIGURED', 'PENDING PROVIDER ACTIVATION: hubungkan akun BuatQris Anda (Dashboard → QRIS Account) atau minta administrator mengaktifkan provider BuatQris platform. ZbPay tidak menerbitkan QRIS palsu.');
  } else if (!provider) {
    throw err(400, 'PROVIDER_NOT_CONFIGURED', 'Sandbox provider tidak tersedia.');
  }

  // Own-account mode: funds go straight to the merchant's BuatQris balance and BuatQris
  // deducts its own admin fee there — ZbPay charges no platform fee on those transactions.
  const fees = ownMode
    ? { fee: 0, netAmount: amount, feeSetting: null }
    : domain.computeFee(store, { method, env, amount });
  const expiryMinutes = parseInt(domain.getSetting(store, 'txn_expiry_minutes', 15), 10) || 15;
  const txn = {
    id: newTransactionId(), merchantId: merchant.id, externalId: externalId || null,
    amount, fee: fees.fee, netAmount: fees.netAmount, method, env, status: 'PENDING',
    providerCode: provider.code,
    providerMode: ownMode ? 'own' : (provider.adapterType === 'qris_static' ? 'static_qris' : (env === 'live' ? 'platform' : 'sandbox')),
    providerRef: null, qrPayload: null, qrImageUrl: null,
    payableAmount: amount, providerFee: null, providerCreditAmount: null,
    description: description || '', idempotencyKey: idempotencyKey || null,
    createdAt: nowISO(), expiresAt: new Date(Date.now() + expiryMinutes * 60000).toISOString(),
    paidAt: null, updatedAt: nowISO(),
  };
  const adapter = getAdapter(provider);
  const created = await adapter.createTransaction(store, provider, {
    transactionId: txn.id, merchantId: merchant.id, externalId, amount, method, description, expiresAt: txn.expiresAt,
    ownCreds: ownMode ? merchantOwnCreds(store, merchant) : null,
  });
  txn.providerRef = created.providerRef;
  if (created.staticAccountId) {
    txn.staticQrisAccountId = created.staticAccountId;
    txn.staticQrisLabel = created.staticAccountLabel || null;
    txn.confirmationMode = 'manual_mutation';
  }
  txn.qrPayload = created.qrPayload || null;
  txn.qrImageUrl = created.qrImageUrl || (created.qrImageBase64 && created.qrImageBase64.startsWith('data:') ? created.qrImageBase64 : null);
  txn.providerPaymentUrl = created.checkoutUrl || null;
  if (Number.isInteger(created.adminFee)) txn.providerFee = created.adminFee;
  if (Number.isInteger(created.creditAmount)) txn.providerCreditAmount = created.creditAmount;
  if (created.expiresAt) txn.expiresAt = new Date(created.expiresAt).toISOString();
  if (created.totalAmount && Number.isInteger(created.totalAmount) && created.totalAmount > 0) txn.payableAmount = created.totalAmount;
  txn.checkoutPath = `/checkout/${txn.id}`;
  store.insert('transactions', txn);

  const dispatch = require('./dispatch');
  await dispatch.enqueueMerchantEvent(store, merchant.id, 'transaction.created', domain.txnPublic(txn));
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

async function processProviderEvent(store, { providerCode, eventId, statusRaw, transactionId, providerRef, amount, paidAt, adminFee = null, creditAmount = null, isTest = null, totalAmount = null }) {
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
  // A TEST (is_test) event must never settle a LIVE transaction, and vice versa.
  if (isTest === true && txn.env === 'live') {
    store.update('provider_events', record.id, { result: 'test_event_on_live' });
    throw err(400, 'TEST_EVENT_ON_LIVE', 'Event sandbox (is_test) ditolak untuk transaksi production.');
  }
  if (amount !== undefined && amount !== null && Number(amount) !== txn.amount) {
    store.update('provider_events', record.id, { result: 'amount_mismatch' });
    throw err(400, 'AMOUNT_MISMATCH', 'Nominal pada notifikasi provider tidak cocok dengan transaksi.');
  }
  const mapped = STATUS_MAP[String(statusRaw || '').toLowerCase()];
  if (!mapped) { store.update('provider_events', record.id, { result: 'unknown_status' }); return { unknownStatus: true, txn }; }
  if (txn.status !== 'PENDING' && mapped !== 'REFUNDED') {
    return { txn, alreadyFinal: true };
  }
  // Remember provider-side fee/credit (BuatQris admin_fee / credit_amount) for ledger posting.
  const patch = {};
  if (adminFee !== null && adminFee !== undefined && Number.isFinite(Number(adminFee))) patch.providerFee = parseInt(adminFee, 10);
  if (creditAmount !== null && creditAmount !== undefined && Number.isFinite(Number(creditAmount))) patch.providerCreditAmount = parseInt(creditAmount, 10);
  if (totalAmount !== null && totalAmount !== undefined && Number.isFinite(Number(totalAmount))) patch.payableAmount = parseInt(totalAmount, 10);
  const current = Object.keys(patch).length ? store.update('transactions', txn.id, patch) : txn;
  const updated = await domain.transitionTransaction(store, current, mapped, { paidAt: paidAt || null, providerRef: providerRef || current.providerRef });
  return { txn: updated };
}

/**
 * Ask BuatQris (authenticated with our secret token) about a pending live transaction, so a
 * payment still settles when the webhook is missing or cannot be verified.
 * Returns false when BuatQris could not be asked right now.
 */
async function reconcileBuatqris(store, txn) {
  if (txn.status !== 'PENDING' || txn.env !== 'live' || txn.providerCode !== 'buatqris') return true;
  const provider = store.findOne('payment_providers', (p) => p.code === 'buatqris');
  const merchant = txn.providerMode === 'own' ? store.byId('merchants', txn.merchantId) : null;
  const ownCreds = merchant ? merchantOwnCreds(store, merchant) : null;
  if (!provider || (txn.providerMode === 'own' && !ownCreds)) return false;
  try {
    const st = await buatqrisAdapter.getStatus(store, provider, txn, { ownCreds });
    if (st.cached) return false;
    if (STATUS_MAP[st.status]) {
      await processProviderEvent(store, {
        providerCode: 'buatqris', eventId: `poll-${txn.id}-${st.status}`, statusRaw: st.status,
        transactionId: txn.id, providerRef: txn.providerRef, amount: st.amount, paidAt: st.paidAt,
      });
    }
    return true;
  } catch (e) {
    console.error(`[zbpay] cek status BuatQris gagal untuk ${txn.id}: ${e.message}`);
    return false;
  }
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

/** BuatQris: X-BuatQris-Signature: sha256=<HMAC-SHA256(rawBody, signing_secret)> (bare hex also accepted). */
function verifyBuatqrisSignature(signingSecret, rawBody, signatureHeader) {
  if (!signingSecret || !signatureHeader) return false;
  const hex = String(signatureHeader).trim().replace(/^sha256=/i, '');
  return safeEqualHex(hmacHex(signingSecret, rawBody), hex);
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
  createTransaction, processProviderEvent, reconcileBuatqris, verifyProviderSignature, verifyBuatqrisSignature,
  encryptCredentials, providerCredentials, buatqrisCreds, merchantOwnCreds, merchantOwnConfigured,
  sandboxAdapter, httpSignedAdapter, buatqrisAdapter, qrisStaticAdapter, pickStaticAccount, BUATQRIS_DEFAULT_BASE,
};
