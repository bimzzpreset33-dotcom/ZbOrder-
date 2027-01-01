'use strict';
const { newId, nowISO, randomToken, shortRandom, err, isEmail, requireFields, toIntAmount, paginate, parseList } = require('../util');
const sec = require('../security');
const domain = require('../domain');
const providers = require('../providers');
const dispatch = require('../dispatch');

function assertMerchantApproved(ctx) {
  if (!ctx.merchant || ctx.merchant.status !== 'ACTIVE') {
    throw err(403, 'MERCHANT_NOT_APPROVED', 'Akun merchant menunggu persetujuan administrator. Fitur ini aktif setelah verifikasi disetujui.');
  }
}
function generateKeyPair(store, merchant, userId, env, label, opts = {}) {
  const keyId = shortRandom(5);
  const apiKey = `zbpay_id_${env}_${keyId}_${randomToken(16)}`;
  const secret = `zbsec_${randomToken(24)}`;
  const rec = {
    id: newId('key_'), merchantId: merchant.id, userId, label: label || 'Default',
    env, keyId, apiKeyHash: sec.sha256(apiKey), secretHash: sec.hashPassword(secret),
    secretEnc: sec.encryptText(secret, store.dir),
    status: 'active', ipWhitelist: opts.ipWhitelist || [],
    permissions: opts.permissions && opts.permissions.length ? opts.permissions : ['transactions:*', 'balance:read', 'account:read'],
    rateLimitPerMin: opts.rateLimitPerMin || parseInt(domain.getSetting(store, 'default_api_rate_limit', 60), 10),
    createdAt: nowISO(), lastUsedAt: null, lastIp: '',
  };
  store.insert('api_keys', rec);
  return { rec, apiKey, secret };
}
const keyPublic = (k) => ({
  id: k.id, label: k.label, env: k.env, status: k.status, keyId: k.keyId,
  prefix: `zbpay_id_${k.env}_${k.keyId}_…`, ipWhitelist: k.ipWhitelist || [],
  permissions: k.permissions || [], rateLimitPerMin: k.rateLimitPerMin,
  createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, lastIp: k.lastIp,
});

function filterTxns(ctx, list) {
  const q = ctx.query;
  let out = list;
  if (q.status) out = out.filter((t) => t.status === q.status.toUpperCase());
  if (q.env) out = out.filter((t) => t.env === q.env);
  if (q.q) {
    const s = q.q.toLowerCase();
    out = out.filter((t) => t.id.toLowerCase().includes(s) || (t.externalId || '').toLowerCase().includes(s));
  }
  return out.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

module.exports = function register(route) {
  route('GET', '/api/merchant/overview', { auth: 'merchant' }, async (ctx) => {
    const m = ctx.merchant;
    const txns = ctx.store.find('transactions', (t) => t.merchantId === m.id);
    const by = (s) => txns.filter((t) => t.status === s).length;
    const successAmt = txns.filter((t) => t.status === 'SUCCESS').reduce((s, t) => s + t.amount, 0);
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      const dt = txns.filter((t) => (t.createdAt || '').slice(0, 10) === d);
      days.push({ date: d, count: dt.length, success: dt.filter((t) => t.status === 'SUCCESS').length, amount: dt.filter((t) => t.status === 'SUCCESS').reduce((s, t) => s + t.amount, 0) });
    }
    const provider = providers.resolveProvider(ctx.store, 'live', m);
    ctx.ok({
      merchant: { id: m.id, businessName: m.businessName, status: m.status, verificationStatus: m.verificationStatus, productionStatus: m.productionStatus },
      qrisMode: providers.merchantOwnConfigured(ctx.store, m) ? 'own' : 'platform',
      stats: {
        total: txns.length, success: by('SUCCESS'), pending: by('PENDING'), failed: by('FAILED') + by('EXPIRED'),
        successAmount: successAmt, totalAmount: txns.reduce((s, t) => s + t.amount, 0),
      },
      balance: domain.merchantBalances(ctx.store, m.id),
      series: days,
      recent: txns.slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 8).map(domain.txnPublic),
      liveProvider: provider ? providers.providerPublic(ctx.store, provider) : null,
      providerActivation: provider ? 'ACTIVE' : 'PENDING_PROVIDER_ACTIVATION',
    });
  });

  route('GET', '/api/merchant/profile', { auth: 'merchant' }, async (ctx) => ctx.ok(ctx.merchant));

  route('PUT', '/api/merchant/profile', { auth: 'merchant' }, async (ctx) => {
    const b = ctx.body;
    const patch = {};
    for (const f of ['businessName', 'legalName', 'phone', 'category', 'website', 'address']) {
      if (b[f] !== undefined) patch[f] = String(b[f]).slice(0, 300);
    }
    if (b.email !== undefined) {
      if (!isEmail(b.email)) throw err(400, 'VALIDATION_ERROR', 'Format email tidak valid.');
      patch.email = String(b.email).toLowerCase();
    }
    ctx.ok(ctx.store.update('merchants', ctx.merchant.id, patch));
  });

  route('POST', '/api/merchant/production-access/request', { auth: 'merchant' }, async (ctx) => {
    assertMerchantApproved(ctx);
    const m = ctx.merchant;
    if (m.productionStatus === 'APPROVED') throw err(409, 'ALREADY_APPROVED', 'Akses production sudah disetujui.');
    const patch = {
      productionStatus: 'PENDING', productionRequestedAt: nowISO(),
      productionReason: String(ctx.body.notes || '').slice(0, 500),
    };
    if (ctx.body.businessDocRef) patch.businessDocRef = String(ctx.body.businessDocRef).slice(0, 300);
    const updated = ctx.store.update('merchants', m.id, patch);
    domain.notifyAdmins(ctx.store, { type: 'production.requested', title: 'Pengajuan akses production', message: `${m.businessName} mengajukan akses API production.` });
    ctx.ok(updated);
  });

  /* ----- transactions (dashboard session) ----- */
  route('GET', '/api/merchant/transactions', { auth: 'merchant' }, async (ctx) => {
    const list = ctx.store.find('transactions', (t) => t.merchantId === ctx.merchant.id);
    ctx.ok(paginate(filterTxns(ctx, list).map((t) => ({ ...domain.txnPublic(t), qr_payload: t.qrPayload, qr_image_url: t.qrImageUrl })), ctx.query));
  });

  route('POST', '/api/merchant/transactions', { auth: 'merchant', blockInMaintenance: true }, async (ctx) => {
    assertMerchantApproved(ctx);
    const b = ctx.body;
    requireFields(b, ['amount']);
    const amount = toIntAmount(b.amount);
    if (amount <= 0) throw err(400, 'VALIDATION_ERROR', 'Nominal harus lebih dari 0.');
    const env = b.env === 'live' ? 'live' : 'test';
    const { txn } = await providers.createTransaction(ctx.store, {
      merchant: ctx.merchant, externalId: b.external_id || b.externalId || null,
      amount, method: b.method || 'QRIS', description: b.description || '',
      env, idempotencyKey: b.idempotency_key || ctx.req.headers['idempotency-key'] || null,
    });
    ctx.ok({ ...domain.txnPublic(txn), qr_payload: txn.qrPayload, qr_image_url: txn.qrImageUrl }, 201);
  });

  route('GET', '/api/merchant/transactions/:id', { auth: 'merchant' }, async (ctx) => {
    const t = ctx.store.findOne('transactions', (x) => x.merchantId === ctx.merchant.id && (x.id === ctx.params.id || x.externalId === ctx.params.id));
    if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    ctx.ok({ ...domain.txnPublic(t), qr_payload: t.qrPayload, qr_image_url: t.qrImageUrl });
  });

  route('POST', '/api/merchant/transactions/:id/cancel', { auth: 'merchant' }, async (ctx) => {
    const t = ctx.store.findOne('transactions', (x) => x.merchantId === ctx.merchant.id && (x.id === ctx.params.id || x.externalId === ctx.params.id));
    if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    const updated = await domain.transitionTransaction(ctx.store, t, 'CANCELLED');
    ctx.ok(domain.txnPublic(updated));
  });

  /* ----- API keys ----- */
  route('GET', '/api/merchant/api-keys', { auth: 'merchant' }, async (ctx) => {
    ctx.ok(ctx.store.find('api_keys', (k) => k.merchantId === ctx.merchant.id).map(keyPublic));
  });

  route('POST', '/api/merchant/api-keys', { auth: 'merchant' }, async (ctx) => {
    assertMerchantApproved(ctx);
    const env = ctx.body.env === 'live' ? 'live' : 'test';
    if (env === 'live' && ctx.merchant.productionStatus !== 'APPROVED') {
      throw err(403, 'PRODUCTION_NOT_APPROVED', 'API key production hanya dapat dibuat setelah pengajuan production disetujui administrator.');
    }
    const rl = parseInt(ctx.body.rateLimitPerMin || '0', 10) || undefined;
    const { rec, apiKey, secret } = generateKeyPair(ctx.store, ctx.merchant, ctx.user.id, env, ctx.body.label, {
      ipWhitelist: parseList(ctx.body.ipWhitelist), rateLimitPerMin: rl,
      permissions: parseList(ctx.body.permissions),
    });
    domain.audit(ctx.store, { actorUserId: ctx.user.id, actorEmail: ctx.user.email, action: 'api_key.created', target: rec.id, details: { env }, ip: ctx.ip });
    // Secret is shown ONCE here and never again.
    ctx.ok({ ...keyPublic(rec), apiKey, secret, warning: 'Simpan secret ini sekarang — tidak akan ditampilkan lagi.' }, 201);
  });

  route('POST', '/api/merchant/api-keys/:id/revoke', { auth: 'merchant' }, async (ctx) => {
    const k = ctx.store.findOne('api_keys', (x) => x.id === ctx.params.id && x.merchantId === ctx.merchant.id);
    if (!k) throw err(404, 'NOT_FOUND', 'API key tidak ditemukan.');
    ctx.store.update('api_keys', k.id, { status: 'revoked' });
    domain.audit(ctx.store, { actorUserId: ctx.user.id, actorEmail: ctx.user.email, action: 'api_key.revoked', target: k.id, ip: ctx.ip });
    ctx.ok(keyPublic(ctx.store.byId('api_keys', k.id)));
  });

  route('POST', '/api/merchant/api-keys/:id/regenerate', { auth: 'merchant' }, async (ctx) => {
    assertMerchantApproved(ctx);
    const k = ctx.store.findOne('api_keys', (x) => x.id === ctx.params.id && x.merchantId === ctx.merchant.id);
    if (!k) throw err(404, 'NOT_FOUND', 'API key tidak ditemukan.');
    if (k.env === 'live' && ctx.merchant.productionStatus !== 'APPROVED') throw err(403, 'PRODUCTION_NOT_APPROVED', 'Akses production belum disetujui.');
    ctx.store.update('api_keys', k.id, { status: 'revoked' });
    const { rec, apiKey, secret } = generateKeyPair(ctx.store, ctx.merchant, ctx.user.id, k.env, k.label, {
      ipWhitelist: k.ipWhitelist, permissions: k.permissions, rateLimitPerMin: k.rateLimitPerMin,
    });
    domain.audit(ctx.store, { actorUserId: ctx.user.id, actorEmail: ctx.user.email, action: 'api_key.regenerated', target: rec.id, details: { env: k.env }, ip: ctx.ip });
    ctx.ok({ ...keyPublic(rec), apiKey, secret, warning: 'Secret baru hanya ditampilkan sekali. Simpan dengan aman.' }, 201);
  });

  route('GET', '/api/merchant/api-logs', { auth: 'merchant' }, async (ctx) => {
    const logs = ctx.store.find('api_logs', (l) => l.merchantId === ctx.merchant.id)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ctx.ok(paginate(logs, ctx.query));
  });

  /* ----- merchant webhooks ----- */
  route('GET', '/api/merchant/webhooks', { auth: 'merchant' }, async (ctx) => {
    ctx.ok(ctx.store.find('webhooks', (w) => w.merchantId === ctx.merchant.id).map((w) => ({ ...w, secretEnc: undefined })));
  });

  route('POST', '/api/merchant/webhooks', { auth: 'merchant' }, async (ctx) => {
    assertMerchantApproved(ctx);
    requireFields(ctx.body, ['url']);
    let u;
    try { u = new URL(ctx.body.url); } catch { throw err(400, 'VALIDATION_ERROR', 'URL webhook tidak valid.'); }
    if (!['http:', 'https:'].includes(u.protocol)) throw err(400, 'VALIDATION_ERROR', 'URL webhook harus http/https.');
    const secret = ctx.body.secret ? String(ctx.body.secret) : 'whsec_' + randomToken(24);
    const hook = ctx.store.insert('webhooks', {
      id: newId('whk_'), merchantId: ctx.merchant.id, url: u.toString(),
      secretEnc: sec.encryptText(secret, ctx.store.dir),
      events: parseList(ctx.body.events).length ? parseList(ctx.body.events) : ['*'],
      status: 'active', description: String(ctx.body.description || '').slice(0, 200), createdAt: nowISO(),
    });
    ctx.ok({ id: hook.id, url: hook.url, events: hook.events, status: hook.status, secret, warning: 'Secret webhook hanya ditampilkan sekali. Simpan dengan aman.' }, 201);
  });

  route('PUT', '/api/merchant/webhooks/:id', { auth: 'merchant' }, async (ctx) => {
    const w = ctx.store.findOne('webhooks', (x) => x.id === ctx.params.id && x.merchantId === ctx.merchant.id);
    if (!w) throw err(404, 'NOT_FOUND', 'Webhook tidak ditemukan.');
    const patch = {};
    if (ctx.body.url) patch.url = String(ctx.body.url);
    if (ctx.body.status) patch.status = ctx.body.status === 'disabled' ? 'disabled' : 'active';
    if (ctx.body.events) patch.events = parseList(ctx.body.events);
    if (ctx.body.secret) patch.secretEnc = sec.encryptText(String(ctx.body.secret), ctx.store.dir);
    ctx.ok({ ...ctx.store.update('webhooks', w.id, patch), secretEnc: undefined });
  });

  route('DELETE', '/api/merchant/webhooks/:id', { auth: 'merchant' }, async (ctx) => {
    const w = ctx.store.findOne('webhooks', (x) => x.id === ctx.params.id && x.merchantId === ctx.merchant.id);
    if (!w) throw err(404, 'NOT_FOUND', 'Webhook tidak ditemukan.');
    ctx.store.remove('webhooks', w.id);
    ctx.ok({ deleted: true });
  });

  route('POST', '/api/merchant/webhooks/:id/test', { auth: 'merchant' }, async (ctx) => {
    const deliveries = await dispatch.enqueueMerchantEvent(ctx.store, ctx.merchant.id, 'transaction.success', {
      transaction_id: 'ZBP-TEST-EVENT', external_id: 'TEST-EVENT', amount: 0, status: 'TEST', note: 'Ini adalah event pengujian ZbPay.'
    });
    const mine = deliveries.filter((d) => d.webhookId === ctx.params.id);
    ctx.ok(mine.length ? mine : { info: 'Tidak ada webhook aktif yang berlangganan event ini.' });
  });

  route('GET', '/api/merchant/webhook-deliveries', { auth: 'merchant' }, async (ctx) => {
    const list = ctx.store.find('webhook_deliveries', (d) => d.merchantId === ctx.merchant.id)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ctx.ok(paginate(list, ctx.query));
  });

  route('POST', '/api/merchant/webhook-deliveries/:id/retry', { auth: 'merchant' }, async (ctx) => {
    const d = ctx.store.findOne('webhook_deliveries', (x) => x.id === ctx.params.id && x.merchantId === ctx.merchant.id);
    if (!d) throw err(404, 'NOT_FOUND', 'Delivery tidak ditemukan.');
    if (d.status === 'success') throw err(409, 'ALREADY_DELIVERED', 'Delivery ini sudah berhasil.');
    d.status = 'pending'; d.nextRetryAt = null;
    ctx.ok(await dispatch.attemptDelivery(ctx.store, d));
  });

  /* ----- balance & payouts ----- */
  route('GET', '/api/merchant/balance', { auth: 'merchant' }, async (ctx) => {
    const entries = ctx.store.find('ledger_entries', (e) => e.merchantId === ctx.merchant.id)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ctx.ok({ balances: domain.merchantBalances(ctx.store, ctx.merchant.id), entries: paginate(entries, ctx.query) });
  });

  route('GET', '/api/merchant/payouts', { auth: 'merchant' }, async (ctx) => {
    ctx.ok(ctx.store.find('payouts', (p) => p.merchantId === ctx.merchant.id).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
  });

  route('POST', '/api/merchant/payouts', { auth: 'merchant' }, async (ctx) => {
    assertMerchantApproved(ctx);
    requireFields(ctx.body, ['amount', 'bankName', 'accountName', 'accountNumber']);
    const amount = toIntAmount(ctx.body.amount);
    const bal = domain.merchantBalances(ctx.store, ctx.merchant.id);
    if (amount <= 0 || amount > bal.available) throw err(400, 'INSUFFICIENT_BALANCE', `Saldo tersedia tidak mencukupi. Saldo tersedia: Rp${bal.available}.`);
    const ownMode = providers.merchantOwnConfigured(ctx.store, ctx.merchant);
    const provider = providers.resolveProvider(ctx.store, 'live');
    const payoutSupported = !ownMode && !!(provider && provider.supportsPayout);
    const payout = ctx.store.insert('payouts', {
      id: newId('po_'), merchantId: ctx.merchant.id, amount,
      bankName: String(ctx.body.bankName).slice(0, 60), accountName: String(ctx.body.accountName).slice(0, 80),
      accountNumberEnc: sec.encryptText(String(ctx.body.accountNumber), ctx.store.dir),
      accountNumberLast4: String(ctx.body.accountNumber).slice(-4),
      status: payoutSupported ? 'PROCESSING' : 'PENDING_PROVIDER',
      providerCode: provider ? provider.code : null,
      note: payoutSupported ? '' : (ownMode
        ? 'Mode akun BuatQris sendiri: saldo nyata Anda berada di akun BuatQris Anda — tarik dana langsung dari dashboard BuatQris. Pencatatan ZbPay ini hanya referensi, dana tidak dipindahkan ZbPay.'
        : (provider && provider.adapterType === 'qris_static')
          ? 'Mode QRIS statis→dinamis: pengajuan payout Anda masuk antrean. Admin ZbPay akan mentransfer manual ke rekening/e-wallet tujuan Anda lalu menandainya selesai di panel admin.'
          : 'Fitur pencairan belum aktif: provider pembayaran production belum mendukung payout. Dana TIDAK dipindahkan.'),
      createdAt: nowISO(), processedAt: null,
    });
    if (payoutSupported) {
      try {
        const adapter = providers.getAdapter(provider);
        const r = await adapter.initiatePayout(ctx.store, provider, payout);
        ctx.store.update('payouts', payout.id, { providerRef: r.reference, status: 'PROCESSING' });
        domain.postPayout(ctx.store, payout);
      } catch (e) {
        ctx.store.update('payouts', payout.id, { status: 'FAILED', note: e.message });
        throw err(502, 'PAYOUT_FAILED', e.message);
      }
    }
    ctx.ok(payout, 201);
  });

  /* ----- notifications & support ----- */
  route('GET', '/api/merchant/notifications', { auth: 'merchant' }, async (ctx) => {
    const list = ctx.store.find('notifications', (n) => n.userId === ctx.user.id)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ctx.ok({ items: list.slice(0, 50), unread: list.filter((n) => !n.readAt).length });
  });
  route('POST', '/api/merchant/notifications/read-all', { auth: 'merchant' }, async (ctx) => {
    for (const n of ctx.store.find('notifications', (x) => x.userId === ctx.user.id && !x.readAt)) {
      ctx.store.update('notifications', n.id, { readAt: nowISO() });
    }
    ctx.ok({ read: true });
  });

  route('GET', '/api/merchant/support-tickets', { auth: 'merchant' }, async (ctx) => {
    ctx.ok(ctx.store.find('support_tickets', (t) => t.merchantId === ctx.merchant.id).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
  });
  route('POST', '/api/merchant/support-tickets', { auth: 'merchant' }, async (ctx) => {
    requireFields(ctx.body, ['subject', 'message']);
    const ticket = ctx.store.insert('support_tickets', {
      id: newId('tkt_'), userId: ctx.user.id, merchantId: ctx.merchant.id,
      subject: String(ctx.body.subject).slice(0, 150), message: String(ctx.body.message).slice(0, 3000),
      status: 'OPEN', createdAt: nowISO(),
    });
    domain.notifyAdmins(ctx.store, { type: 'support.ticket', title: 'Tiket support baru', message: `${ctx.merchant.businessName}: ${ticket.subject}` });
    ctx.ok(ticket, 201);
  });

  route('GET', '/api/merchant/developer-settings', { auth: 'merchant' }, async (ctx) => {
    const m = ctx.merchant;
    const resolved = providers.resolveProvider(ctx.store, 'live', m);
    ctx.ok({
      merchant: { id: m.id, status: m.status, productionStatus: m.productionStatus, perTxnLimit: m.perTxnLimit, dailyLimit: m.dailyLimit },
      baseUrl: domain.baseUrl(ctx.store),
      providerActivation: resolved ? 'ACTIVE' : 'PENDING_PROVIDER_ACTIVATION',
      qrisMode: providers.merchantOwnConfigured(ctx.store, m) ? 'own' : 'platform',
      liveProviderSupportsPayout: (() => { const p = providers.resolveProvider(ctx.store, 'live'); return !!(p && p.supportsPayout); })(),
      sandboxProvider: 'sandbox (TEST)',
      defaultRateLimit: parseInt(domain.getSetting(ctx.store, 'default_api_rate_limit', 60), 10),
    });
  });

  /* ----- BuatQris own-account connection (real money lands in merchant's own BuatQris balance) ----- */
  route('GET', '/api/merchant/qris-connection', { auth: 'merchant' }, async (ctx) => {
    const m = ctx.merchant;
    const creds = providers.merchantOwnCreds(ctx.store, m);
    ctx.ok({
      mode: m.qrisMode === 'own' ? 'own' : 'platform',
      connected: !!creds,
      accountIdMasked: creds ? '••••' + String(creds.accountId).slice(-4) : null,
      hasSecretToken: !!(creds && creds.secretToken),
      hasSigningSecret: !!(creds && creds.signingSecret),
      qrisMethod: creds ? creds.qrisMethod : (m.ownBqQrisMethod || ''),
      feeBy: creds ? creds.feeBy : (m.ownBqFeeBy || 'user'),
      umkmName: m.ownBqUmkmName || '',
      lastTestAt: m.ownBqLastTestAt || null,
      lastTestResult: m.ownBqLastTestResult || null,
      callbackUrl: `${domain.baseUrl(ctx.store)}/api/v1/webhooks/provider/buatqris`,
      platformProviderActive: !!providers.resolveProvider(ctx.store, 'live'),
    });
  });

  route('POST', '/api/merchant/qris-connection', { auth: 'merchant' }, async (ctx) => {
    assertMerchantApproved(ctx);
    const b = ctx.body;
    const m = ctx.merchant;
    const patch = { qrisMode: 'own' };
    if (b.account_id) patch.ownBqAccountIdEnc = sec.encryptText(String(b.account_id).trim(), ctx.store.dir);
    if (b.secret_token) patch.ownBqSecretTokenEnc = sec.encryptText(String(b.secret_token).trim(), ctx.store.dir);
    if (b.signing_secret) patch.ownBqSigningSecretEnc = sec.encryptText(String(b.signing_secret).trim(), ctx.store.dir);
    if (b.qris_method !== undefined) patch.ownBqQrisMethod = String(b.qris_method || '');
    if (b.fee_by !== undefined) patch.ownBqFeeBy = b.fee_by === 'buyer' ? 'buyer' : 'user';
    if (b.umkm_name !== undefined) patch.ownBqUmkmName = String(b.umkm_name || '').slice(0, 15);
    const updated = ctx.store.update('merchants', m.id, patch);
    ctx.merchant = updated;
    domain.audit(ctx.store, { actorUserId: ctx.user.id, actorEmail: ctx.user.email, action: 'qris.own_account.connected', target: m.id, ip: ctx.ip });
    const creds = providers.merchantOwnCreds(ctx.store, updated);
    ctx.ok({ connected: !!creds, mode: 'own', callbackUrl: `${domain.baseUrl(ctx.store)}/api/v1/webhooks/provider/buatqris` });
  });

  route('POST', '/api/merchant/qris-connection/test', { auth: 'merchant' }, async (ctx) => {
    const m = ctx.store.byId('merchants', ctx.merchant.id);
    const creds = providers.merchantOwnCreds(ctx.store, m);
    if (!creds) throw err(400, 'NOT_CONNECTED', 'Simpan kredensial BuatQris Anda terlebih dahulu.');
    const synth = { code: 'buatqris', adapterType: 'buatqris', env: 'test', baseUrl: process.env.ZBpay_BUATQRIS_BASE_URL || providers.BUATQRIS_DEFAULT_BASE };
    const result = await providers.buatqrisAdapter.testConnection(ctx.store, synth, { ownCreds: creds });
    ctx.store.update('merchants', m.id, { ownBqLastTestAt: nowISO(), ownBqLastTestResult: (result.ok ? 'OK: ' : 'FAIL: ') + result.message });
    domain.audit(ctx.store, { actorUserId: ctx.user.id, actorEmail: ctx.user.email, action: 'qris.own_account.tested', target: m.id, details: { ok: result.ok }, ip: ctx.ip });
    ctx.ok(result);
  });

  route('POST', '/api/merchant/qris-connection/mode', { auth: 'merchant' }, async (ctx) => {
    const mode = ctx.body.mode === 'own' ? 'own' : 'platform';
    if (mode === 'own' && !providers.merchantOwnConfigured(ctx.store, ctx.merchant)) {
      throw err(400, 'NOT_CONNECTED', 'Hubungkan akun BuatQris Anda terlebih dahulu sebelum memakai mode akun sendiri.');
    }
    const updated = ctx.store.update('merchants', ctx.merchant.id, { qrisMode: mode });
    domain.audit(ctx.store, { actorUserId: ctx.user.id, actorEmail: ctx.user.email, action: 'qris.mode_changed', target: updated.id, details: { mode }, ip: ctx.ip });
    ctx.ok({ mode: updated.qrisMode });
  });
};
