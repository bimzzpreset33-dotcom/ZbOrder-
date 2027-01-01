'use strict';
const { newId, nowISO, err, requireFields, toIntAmount, paginate, parseList } = require('../util');
const sec = require('../security');
const domain = require('../domain');
const providers = require('../providers');
const qrisLib = require('../qris');

const aud = (ctx, action, target, details = {}) =>
  domain.audit(ctx.store, { actorUserId: ctx.user.id, actorEmail: ctx.user.email, action, target, details, ip: ctx.ip });

const merchantPublic = (m) => m && ({
  id: m.id, userId: m.userId, businessName: m.businessName, legalName: m.legalName, email: m.email,
  phone: m.phone, category: m.category, website: m.website, address: m.address,
  status: m.status, verificationStatus: m.verificationStatus, productionStatus: m.productionStatus,
  productionReason: m.productionReason, productionRequestedAt: m.productionRequestedAt,
  perTxnLimit: m.perTxnLimit, dailyLimit: m.dailyLimit, createdAt: m.createdAt,
});

module.exports = function register(route) {
  /* ----- overview ----- */
  route('GET', '/api/admin/overview', { auth: 'admin' }, async (ctx) => {
    const s = ctx.store;
    const merchants = s.all('merchants');
    const txns = s.all('transactions');
    const today = nowISO().slice(0, 10);
    ctx.ok({
      merchants: {
        total: merchants.length,
        active: merchants.filter((m) => m.status === 'ACTIVE').length,
        pending: merchants.filter((m) => m.status === 'PENDING').length,
        suspended: merchants.filter((m) => m.status === 'SUSPENDED').length,
        productionApproved: merchants.filter((m) => m.productionStatus === 'APPROVED').length,
        productionPending: merchants.filter((m) => ['PENDING', 'UNDER_REVIEW'].includes(m.productionStatus)).length,
      },
      transactions: {
        total: txns.length,
        success: txns.filter((t) => t.status === 'SUCCESS').length,
        pending: txns.filter((t) => t.status === 'PENDING').length,
        failed: txns.filter((t) => ['FAILED', 'EXPIRED'].includes(t.status)).length,
        grossSuccessAmount: txns.filter((t) => t.status === 'SUCCESS').reduce((a, t) => a + t.amount, 0),
        feeIncome: txns.filter((t) => t.status === 'SUCCESS').reduce((a, t) => a + t.fee, 0),
      },
      providers: s.find('payment_providers', (p) => p.env === 'live').map((p) => providers.providerPublic(s, p)),
      liveProviderStatus: providers.resolveProvider(s, 'live') ? 'ACTIVE' : 'PENDING_PROVIDER_ACTIVATION',
      apiRequestsToday: s.find('api_logs', (l) => (l.createdAt || '').slice(0, 10) === today).length,
      maintenance: domain.isMaintenance(s),
    });
  });

  /* ----- merchants ----- */
  route('GET', '/api/admin/merchants', { auth: 'admin' }, async (ctx) => {
    let list = [...ctx.store.all('merchants')].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    if (ctx.query.status) list = list.filter((m) => m.status === ctx.query.status || m.productionStatus === ctx.query.status);
    if (ctx.query.q) {
      const q = ctx.query.q.toLowerCase();
      list = list.filter((m) => m.businessName.toLowerCase().includes(q) || m.email.toLowerCase().includes(q) || m.id.includes(q));
    }
    ctx.ok(paginate(list.map(merchantPublic), ctx.query));
  });

  route('GET', '/api/admin/merchants/:id', { auth: 'admin' }, async (ctx) => {
    const m = ctx.store.byId('merchants', ctx.params.id);
    if (!m) throw err(404, 'NOT_FOUND', 'Merchant tidak ditemukan.');
    const user = ctx.store.byId('users', m.userId);
    ctx.ok({
      merchant: merchantPublic(m),
      user: user ? { id: user.id, email: user.email, name: user.name, status: user.status, mfaEnabled: !!user.mfaEnabled, createdAt: user.createdAt, lastLoginAt: user.lastLoginAt } : null,
      balances: domain.merchantBalances(ctx.store, m.id),
      apiKeys: ctx.store.find('api_keys', (k) => k.merchantId === m.id).map((k) => ({ id: k.id, env: k.env, label: k.label, status: k.status, prefix: `zbpay_${k.env}_${k.keyId}_…`, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt })),
      recentTransactions: ctx.store.find('transactions', (t) => t.merchantId === m.id).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 10).map(domain.txnPublic),
      apiLogCount: ctx.store.find('api_logs', (l) => l.merchantId === m.id).length,
    });
  });

  route('PATCH', '/api/admin/merchants/:id', { auth: 'admin' }, async (ctx) => {
    const m = ctx.store.byId('merchants', ctx.params.id);
    if (!m) throw err(404, 'NOT_FOUND', 'Merchant tidak ditemukan.');
    const b = ctx.body;
    const patch = {};
    if (b.status) {
      if (!['PENDING', 'ACTIVE', 'SUSPENDED'].includes(b.status)) throw err(400, 'VALIDATION_ERROR', 'Status tidak valid.');
      patch.status = b.status;
      if (b.status === 'ACTIVE') patch.verificationStatus = 'APPROVED';
    }
    if (b.verificationStatus) patch.verificationStatus = b.verificationStatus;
    if (b.perTxnLimit !== undefined) patch.perTxnLimit = parseInt(b.perTxnLimit, 10) || 0;
    if (b.dailyLimit !== undefined) patch.dailyLimit = parseInt(b.dailyLimit, 10) || 0;
    const updated = ctx.store.update('merchants', m.id, patch);
    aud(ctx, 'merchant.updated', m.id, patch);
    const user = ctx.store.byId('users', m.userId);
    if (user) {
      if (patch.status === 'ACTIVE') domain.notify(ctx.store, { userId: user.id, merchantId: m.id, type: 'merchant.approved', title: 'Merchant disetujui', message: 'Akun merchant Anda telah diverifikasi dan aktif. Anda dapat membuat API key sandbox.' });
      if (patch.status === 'SUSPENDED') domain.notify(ctx.store, { userId: user.id, merchantId: m.id, type: 'merchant.suspended', title: 'Merchant ditangguhkan', message: 'Akun merchant Anda ditangguhkan oleh administrator. Hubungi support.' });
    }
    ctx.ok(merchantPublic(updated));
  });

  /* ----- production access approvals ----- */
  route('GET', '/api/admin/production-access', { auth: 'admin' }, async (ctx) => {
    let list = ctx.store.find('merchants', (m) => m.productionStatus !== 'NOT_REQUESTED');
    if (ctx.query.status) list = list.filter((m) => m.productionStatus === ctx.query.status);
    ctx.ok(paginate(list.sort((a, b) => (b.productionRequestedAt || '').localeCompare(a.productionRequestedAt || '')).map(merchantPublic), ctx.query));
  });

  route('POST', '/api/admin/production-access/:id/decide', { auth: 'admin' }, async (ctx) => {
    const m = ctx.store.byId('merchants', ctx.params.id);
    if (!m) throw err(404, 'NOT_FOUND', 'Merchant tidak ditemukan.');
    requireFields(ctx.body, ['status']);
    const status = String(ctx.body.status).toUpperCase();
    if (!['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'].includes(status)) throw err(400, 'VALIDATION_ERROR', 'Status keputusan tidak valid.');
    if (status === 'APPROVED' && m.status !== 'ACTIVE') throw err(400, 'MERCHANT_NOT_ACTIVE', 'Merchant harus ACTIVE (terverifikasi) sebelum production disetujui.');
    const updated = ctx.store.update('merchants', m.id, {
      productionStatus: status, productionReason: String(ctx.body.reason || '').slice(0, 500),
      productionDecidedBy: ctx.user.id, productionDecidedAt: nowISO(),
    });
    aud(ctx, 'production_access.' + status.toLowerCase(), m.id, { reason: updated.productionReason });
    const user = ctx.store.byId('users', m.userId);
    if (user) domain.notify(ctx.store, {
      userId: user.id, merchantId: m.id, type: 'production.' + status.toLowerCase(),
      title: status === 'APPROVED' ? 'Akses production disetujui' : 'Pembaruan pengajuan production',
      message: status === 'APPROVED'
        ? 'Selamat! Administrator menyetujui akses API production Anda. Anda kini dapat membuat API key live.'
        : `Pengajuan production Anda berstatus ${status}. Alasan: ${updated.productionReason || '-'}`,
    });
    ctx.ok(merchantPublic(updated));
  });

  /* ----- providers ----- */
  route('GET', '/api/admin/providers', { auth: 'admin' }, async (ctx) => {
    ctx.ok(ctx.store.all('payment_providers').map((p) => providers.providerPublic(ctx.store, p)));
  });

  route('POST', '/api/admin/providers', { auth: 'admin' }, async (ctx) => {
    const b = ctx.body;
    requireFields(b, ['code', 'name']);
    const code = String(b.code).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!code || code === 'sandbox') throw err(400, 'VALIDATION_ERROR', 'Kode provider tidak valid / terlarang.');
    if (ctx.store.findOne('payment_providers', (p) => p.code === code)) throw err(409, 'CODE_TAKEN', 'Kode provider sudah dipakai.');
    const isBq = b.adapterType === 'buatqris';
    const creds = providers.encryptCredentials(ctx.store, b, {});
    if (isBq) {
      // BuatQris Open API slots: apiKeyEnc=secret_token, secretEnc=account_id, webhookSecretEnc=signing_secret
      if (b.bqSecretToken) creds.apiKeyEnc = sec.encryptText(String(b.bqSecretToken).trim(), ctx.store.dir);
      if (b.bqAccountId) creds.secretEnc = sec.encryptText(String(b.bqAccountId).trim(), ctx.store.dir);
      if (b.bqSigningSecret) creds.webhookSecretEnc = sec.encryptText(String(b.bqSigningSecret).trim(), ctx.store.dir);
      if (!creds.baseUrl) creds.baseUrl = providers.BUATQRIS_DEFAULT_BASE;
    }
    const config = isBq ? {
      qrisMethod: String(b.bqQrisMethod || ''),
      feeBy: b.bqFeeBy === 'buyer' ? 'buyer' : 'user',
      umkmName: String(b.bqUmkmName || '').slice(0, 15),
    } : {};
    const p = ctx.store.insert('payment_providers', {
      id: newId('prv_'), code, name: String(b.name).slice(0, 120),
      adapterType: isBq ? 'buatqris' : (b.adapterType === 'sandbox' ? 'sandbox' : 'http_signed'),
      env: b.env === 'test' ? 'test' : 'live',
      enabled: !!b.enabled, isPrimary: !!b.isPrimary, isFallback: !!b.isFallback,
      supportsPayout: !!b.supportsPayout,
      baseUrl: creds.baseUrl || '', apiKeyEnc: creds.apiKeyEnc || '', secretEnc: creds.secretEnc || '', webhookSecretEnc: creds.webhookSecretEnc || '',
      config,
      createPath: String(b.createPath || ''), statusPath: String(b.statusPath || ''), pingPath: String(b.pingPath || ''),
      lastTestAt: null, lastTestResult: null, createdAt: nowISO(),
    });
    aud(ctx, 'provider.created', p.id, { code, env: p.env });
    ctx.ok(providers.providerPublic(ctx.store, p), 201);
  });

  route('PATCH', '/api/admin/providers/:id', { auth: 'admin' }, async (ctx) => {
    const p = ctx.store.byId('payment_providers', ctx.params.id);
    if (!p) throw err(404, 'NOT_FOUND', 'Provider tidak ditemukan.');
    if (p.code === 'sandbox') throw err(400, 'SANDBOX_IMMUTABLE', 'Provider sandbox bawaan tidak dapat diubah konfigurasinya.');
    const b = ctx.body;
    const creds = providers.encryptCredentials(ctx.store, b, p);
    const patch = { ...creds };
    if (p.adapterType === 'buatqris') {
      if (b.bqSecretToken) patch.apiKeyEnc = sec.encryptText(String(b.bqSecretToken).trim(), ctx.store.dir);
      if (b.bqAccountId) patch.secretEnc = sec.encryptText(String(b.bqAccountId).trim(), ctx.store.dir);
      if (b.bqSigningSecret) patch.webhookSecretEnc = sec.encryptText(String(b.bqSigningSecret).trim(), ctx.store.dir);
      const cfg = { ...(p.config || {}) };
      if (b.bqQrisMethod !== undefined) cfg.qrisMethod = String(b.bqQrisMethod || '');
      if (b.bqFeeBy !== undefined) cfg.feeBy = b.bqFeeBy === 'buyer' ? 'buyer' : 'user';
      if (b.bqUmkmName !== undefined) cfg.umkmName = String(b.bqUmkmName || '').slice(0, 15);
      patch.config = cfg;
      if (!patch.baseUrl) patch.baseUrl = providers.BUATQRIS_DEFAULT_BASE;
    }
    if (b.name !== undefined) patch.name = String(b.name).slice(0, 120);
    if (b.enabled !== undefined) patch.enabled = !!b.enabled;
    if (b.isPrimary !== undefined) patch.isPrimary = !!b.isPrimary;
    if (b.isFallback !== undefined) patch.isFallback = !!b.isFallback;
    if (b.supportsPayout !== undefined) patch.supportsPayout = !!b.supportsPayout;
    if (b.createPath !== undefined) patch.createPath = String(b.createPath);
    if (b.statusPath !== undefined) patch.statusPath = String(b.statusPath);
    if (b.pingPath !== undefined) patch.pingPath = String(b.pingPath);
    const updated = ctx.store.update('payment_providers', p.id, patch);
    aud(ctx, 'provider.updated', p.id, { changed: Object.keys(patch).filter((k) => !k.includes('Enc')) });
    ctx.ok(providers.providerPublic(ctx.store, updated));
  });

  route('POST', '/api/admin/providers/:id/test', { auth: 'admin' }, async (ctx) => {
    const p = ctx.store.byId('payment_providers', ctx.params.id);
    if (!p) throw err(404, 'NOT_FOUND', 'Provider tidak ditemukan.');
    let result;
    try { result = await providers.getAdapter(p).testConnection(ctx.store, p); }
    catch (e) { result = { ok: false, message: e.message }; }
    ctx.store.update('payment_providers', p.id, { lastTestAt: nowISO(), lastTestResult: result.ok ? 'OK: ' + result.message : 'FAIL: ' + result.message });
    aud(ctx, 'provider.test_connection', p.id, { ok: result.ok });
    ctx.ok({ ...result, provider: providers.providerPublic(ctx.store, ctx.store.byId('payment_providers', p.id)) });
  });

  route('GET', '/api/admin/providers/:id/events', { auth: 'admin' }, async (ctx) => {
    const p = ctx.store.byId('payment_providers', ctx.params.id);
    if (!p) throw err(404, 'NOT_FOUND', 'Provider tidak ditemukan.');
    const events = ctx.store.find('provider_events', (e) => e.providerCode === p.code)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ctx.ok(paginate(events, ctx.query));
  });

  /* ----- transactions ----- */
  route('GET', '/api/admin/transactions', { auth: 'admin' }, async (ctx) => {
    let list = [...ctx.store.all('transactions')].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    if (ctx.query.status) list = list.filter((t) => t.status === ctx.query.status.toUpperCase());
    if (ctx.query.env) list = list.filter((t) => t.env === ctx.query.env);
    if (ctx.query.q) {
      const q = ctx.query.q.toLowerCase();
      list = list.filter((t) => t.id.toLowerCase().includes(q) || (t.externalId || '').toLowerCase().includes(q) || t.merchantId.includes(q));
    }
    ctx.ok(paginate(list.map((t) => ({ ...domain.txnPublic(t), merchantId: t.merchantId })), ctx.query));
  });

  route('GET', '/api/admin/transactions/:id', { auth: 'admin' }, async (ctx) => {
    const t = ctx.store.byId('transactions', ctx.params.id);
    if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    const merchant = ctx.store.byId('merchants', t.merchantId);
    ctx.ok({
      transaction: { ...domain.txnPublic(t), qr_payload: t.qrPayload, qr_image_url: t.qrImageUrl, idempotencyKey: t.idempotencyKey },
      merchant: merchant ? merchantPublic(merchant) : null,
      providerEvents: ctx.store.find('provider_events', (e) => e.transactionId === t.id),
      merchantWebhookDeliveries: ctx.store.find('webhook_deliveries', (d) => d.merchantId === t.merchantId && (d.payload?.data?.transaction_id === t.id)),
      ledgerEntries: ctx.store.find('ledger_entries', (e) => e.transactionId === t.id),
    });
  });

  // Reconciliation: ask the provider for authoritative status. NEVER a manual "mark success" button.
  route('POST', '/api/admin/transactions/:id/reconcile', { auth: 'admin' }, async (ctx) => {
    const t = ctx.store.byId('transactions', ctx.params.id);
    if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    const provider = ctx.store.findOne('payment_providers', (p) => p.code === t.providerCode);
    if (!provider) throw err(400, 'PROVIDER_NOT_FOUND', 'Provider transaksi tidak ditemukan.');
    const ownMerchant = t.providerMode === 'own' ? ctx.store.byId('merchants', t.merchantId) : null;
    const st = await providers.getAdapter(provider).getStatus(ctx.store, provider, t, { ownCreds: ownMerchant ? providers.merchantOwnCreds(ctx.store, ownMerchant) : null });
    let applied = null;
    if (t.env === 'live' && st.status && st.status !== 'pending') {
      const r = await providers.processProviderEvent(ctx.store, {
        providerCode: provider.code, eventId: `reconcile-${t.id}-${Date.now()}`,
        statusRaw: st.status, transactionId: t.id, providerRef: t.providerRef, amount: st.amount, paidAt: st.paidAt,
      });
      applied = r.txn ? domain.txnPublic(r.txn) : null;
    }
    aud(ctx, 'transaction.reconciled', t.id, { providerStatus: st.status });
    ctx.ok({ providerStatus: st.status, transaction: applied || domain.txnPublic(ctx.store.byId('transactions', t.id)) });
  });

  /* ----- fees ----- */
  route('GET', '/api/admin/fees', { auth: 'admin' }, async (ctx) => ctx.ok(ctx.store.all('fee_settings')));

  route('POST', '/api/admin/fees', { auth: 'admin' }, async (ctx) => {
    const b = ctx.body;
    requireFields(b, ['method', 'env']);
    const fee = ctx.store.insert('fee_settings', {
      id: newId('fee_'), method: String(b.method).toUpperCase(), env: String(b.env),
      percentBps: parseInt(b.percentBps, 10) || 0, fixedFee: parseInt(b.fixedFee, 10) || 0,
      minFee: parseInt(b.minFee, 10) || 0, maxFee: parseInt(b.maxFee, 10) || 0,
      minTxn: parseInt(b.minTxn, 10) || 0, maxTxn: parseInt(b.maxTxn, 10) || 0,
      active: b.active !== false, createdAt: nowISO(), updatedAt: nowISO(),
    });
    aud(ctx, 'fee.created', fee.id, fee);
    ctx.ok(fee, 201);
  });

  route('PATCH', '/api/admin/fees/:id', { auth: 'admin' }, async (ctx) => {
    const f = ctx.store.byId('fee_settings', ctx.params.id);
    if (!f) throw err(404, 'NOT_FOUND', 'Fee setting tidak ditemukan.');
    const b = ctx.body;
    const patch = { updatedAt: nowISO() };
    for (const k of ['percentBps', 'fixedFee', 'minFee', 'maxFee', 'minTxn', 'maxTxn']) {
      if (b[k] !== undefined) patch[k] = toIntAmount(b[k], k);
    }
    if (b.active !== undefined) patch.active = !!b.active;
    const updated = ctx.store.update('fee_settings', f.id, patch);
    aud(ctx, 'fee.updated', f.id, patch); // every fee change is audit-logged
    ctx.ok(updated);
  });

  /* ----- static QRIS pool (admin-owned accounts → dynamic generation) ----- */
  const staticPublic = (a) => a && ({
    id: a.id, label: a.label, merchantName: a.merchantName || '', merchantCity: a.merchantCity || '',
    payloadMasked: a.payloadMasked || '', isActive: a.isActive !== false,
    useCount: a.useCount || 0, lastUsedAt: a.lastUsedAt || null, createdAt: a.createdAt,
  });

  route('GET', '/api/admin/static-qris', { auth: 'admin' }, async (ctx) => {
    const list = ctx.store.all('static_qris_accounts').sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    ctx.ok(list.map(staticPublic));
  });

  route('POST', '/api/admin/static-qris', { auth: 'admin' }, async (ctx) => {
    requireFields(ctx.body, ['label', 'payload']);
    const parsed = qrisLib.parseStaticQris(ctx.body.payload); // 400 INVALID_QRIS bila payload tidak valid
    const acc = ctx.store.insert('static_qris_accounts', {
      id: newId('sqr_'), label: String(ctx.body.label).slice(0, 60),
      merchantName: parsed.merchantName, merchantCity: parsed.merchantCity,
      payloadEnc: sec.encryptText(parsed.payload, ctx.store.dir),
      payloadMasked: qrisLib.maskPayload(parsed.payload),
      isActive: ctx.body.isActive !== false, useCount: 0, lastUsedAt: null,
      createdAt: nowISO(),
    });
    aud(ctx, 'static_qris.created', acc.id, { label: acc.label, merchantName: acc.merchantName });
    ctx.ok(staticPublic(acc), 201);
  });

  route('PATCH', '/api/admin/static-qris/:id', { auth: 'admin' }, async (ctx) => {
    const a = ctx.store.byId('static_qris_accounts', ctx.params.id);
    if (!a) throw err(404, 'NOT_FOUND', 'Akun QRIS statis tidak ditemukan.');
    const patch = {};
    if (ctx.body.label !== undefined) patch.label = String(ctx.body.label).slice(0, 60);
    if (ctx.body.isActive !== undefined) patch.isActive = !!ctx.body.isActive;
    if (ctx.body.payload) {
      const parsed = qrisLib.parseStaticQris(ctx.body.payload);
      patch.payloadEnc = sec.encryptText(parsed.payload, ctx.store.dir);
      patch.payloadMasked = qrisLib.maskPayload(parsed.payload);
      patch.merchantName = parsed.merchantName; patch.merchantCity = parsed.merchantCity;
    }
    const updated = ctx.store.update('static_qris_accounts', a.id, patch);
    aud(ctx, 'static_qris.updated', a.id, { keys: Object.keys(patch) });
    ctx.ok(staticPublic(updated));
  });

  route('DELETE', '/api/admin/static-qris/:id', { auth: 'admin' }, async (ctx) => {
    const a = ctx.store.byId('static_qris_accounts', ctx.params.id);
    if (!a) throw err(404, 'NOT_FOUND', 'Akun QRIS statis tidak ditemukan.');
    ctx.store.remove('static_qris_accounts', a.id);
    aud(ctx, 'static_qris.deleted', a.id, { label: a.label });
    ctx.ok({ deleted: true });
  });

  // Test-convert: preview a dynamic QRIS from a static payload without charging/saving anything.
  route('POST', '/api/admin/static-qris/test-convert', { auth: 'admin' }, async (ctx) => {
    requireFields(ctx.body, ['amount']);
    let raw;
    if (ctx.body.payload) raw = ctx.body.payload;
    else if (ctx.body.accountId) {
      const a = ctx.store.byId('static_qris_accounts', ctx.body.accountId);
      if (!a) throw err(404, 'NOT_FOUND', 'Akun QRIS statis tidak ditemukan.');
      raw = sec.decryptText(a.payloadEnc, ctx.store.dir);
    } else throw err(400, 'VALIDATION_ERROR', 'Kirim payload QRIS statis atau accountId.');
    const parsed = qrisLib.parseStaticQris(raw);
    const amountStr = String(ctx.body.amount);
    const dynamicPayload = qrisLib.toDynamic(parsed.payload, amountStr);
    let qrSvgDataUrl = null;
    try {
      const QRCode = require('qrcode');
      const svg = await QRCode.toString(dynamicPayload, { type: 'svg', margin: 1, width: 512 });
      qrSvgDataUrl = 'data:image/svg+xml;base64,' + Buffer.from(String(svg)).toString('base64');
    } catch {}
    ctx.ok({ amount: Number(amountStr), merchantName: parsed.merchantName, merchantCity: parsed.merchantCity, dynamicPayload, qrSvgDataUrl });
  });

  // Manual confirmation for static-QRIS transactions: the admin (account owner)
  // verifies the incoming mutation on the owning bank/e-wallet account first.
  // The payer can never self-confirm. Fully audit-logged.
  route('POST', '/api/admin/transactions/:id/confirm-manual', { auth: 'admin' }, async (ctx) => {
    const t = ctx.store.byId('transactions', ctx.params.id);
    if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    if (t.providerMode !== 'static_qris') throw err(400, 'NOT_STATIC_QRIS', 'Konfirmasi manual hanya untuk transaksi QRIS dinamis dari QRIS statis.');
    if (t.status !== 'PENDING') throw err(409, 'INVALID_TRANSITION', `Transaksi berstatus ${t.status} — tidak dapat dikonfirmasi.`);
    const note = String(ctx.body.proofNote || '').slice(0, 300);
    ctx.store.insert('provider_events', {
      id: newId('pev_'), providerCode: 'qris_static', eventId: `manual-${t.id}-${Date.now()}`,
      transactionId: t.id, statusRaw: 'success_manual_mutation', result: 'admin_verified_mutation',
      createdAt: nowISO(), details: { note, confirmedBy: ctx.user.id, staticQrisAccountId: t.staticQrisAccountId || null },
    });
    const updated = await domain.transitionTransaction(ctx.store, t, 'SUCCESS', { paidAt: nowISO() });
    aud(ctx, 'transaction.manual_confirmed', t.id, { note, amount: t.amount, staticQrisAccountId: t.staticQrisAccountId || null });
    ctx.ok(domain.txnPublic(updated));
  });

  /* ----- payouts (provider-executed, or admin-completed manual transfers) ----- */
  route('GET', '/api/admin/payouts', { auth: 'admin' }, async (ctx) => {
    ctx.ok(paginate(ctx.store.all('payouts').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')), ctx.query));
  });

  // Admin completed a manual bank/e-wallet transfer for this payout
  // (static-QRIS mode has no payout API) — record reference and post the ledger journal.
  route('POST', '/api/admin/payouts/:id/complete', { auth: 'admin' }, async (ctx) => {
    const p = ctx.store.byId('payouts', ctx.params.id);
    if (!p) throw err(404, 'NOT_FOUND', 'Payout tidak ditemukan.');
    if (p.status === 'SUCCESS') throw err(409, 'INVALID_TRANSITION', 'Payout sudah SUCCESS.');
    const ref = String(ctx.body.reference || '').slice(0, 120);
    const updated = ctx.store.update('payouts', p.id, {
      status: 'SUCCESS', providerRef: ref || p.providerRef || null, processedAt: nowISO(),
      note: ((p.note ? p.note + ' ' : '') + 'Ditransfer manual oleh admin' + (ref ? ` (ref: ${ref})` : '')).slice(0, 500),
    });
    domain.postPayout(ctx.store, updated);
    aud(ctx, 'payout.completed_manual', p.id, { reference: ref, amount: p.amount, merchantId: p.merchantId });
    const m = ctx.store.byId('merchants', p.merchantId);
    if (m) {
      const u = ctx.store.byId('users', m.userId);
      if (u) domain.notify(ctx.store, { userId: u.id, merchantId: m.id, type: 'payout.success', title: 'Payout berhasil ditransfer', message: `Payout ${p.id} sebesar Rp${p.amount} telah ditransfer ke ${p.bankName} ••••${p.accountNumberLast4}.` });
    }
    ctx.ok(updated);
  });

  /* ----- settings ----- */
  route('GET', '/api/admin/settings', { auth: 'admin', allowWithoutMfa: true }, async (ctx) => {
    const keys = ['platform_name', 'platform_tagline', 'support_email', 'maintenance_mode', 'txn_expiry_minutes', 'default_api_rate_limit', 'base_url'];
    const out = {};
    for (const k of keys) out[k] = domain.getSetting(ctx.store, k, null);
    out.adminMfaEnabled = !!ctx.user.mfaEnabled;
    ctx.ok(out);
  });

  route('PUT', '/api/admin/settings', { auth: 'admin' }, async (ctx) => {
    const allowed = {
      platform_name: (v) => String(v).slice(0, 60),
      platform_tagline: (v) => String(v).slice(0, 160),
      support_email: (v) => String(v).slice(0, 120),
      maintenance_mode: (v) => !!v,
      txn_expiry_minutes: (v) => Math.max(1, parseInt(v, 10) || 15),
      default_api_rate_limit: (v) => Math.max(1, parseInt(v, 10) || 60),
      base_url: (v) => String(v).replace(/\/$/, '').slice(0, 200),
    };
    for (const [k, fn] of Object.entries(allowed)) {
      if (ctx.body[k] !== undefined) domain.setSetting(ctx.store, k, fn(ctx.body[k]));
    }
    aud(ctx, 'settings.updated', 'system', { keys: Object.keys(ctx.body) });
    ctx.ok({ saved: true });
  });

  /* ----- audit logs & api logs ----- */
  route('GET', '/api/admin/audit-logs', { auth: 'admin' }, async (ctx) => {
    const list = ctx.store.all('admin_audit_logs').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ctx.ok(paginate(list, ctx.query));
  });
  route('GET', '/api/admin/api-logs', { auth: 'admin' }, async (ctx) => {
    const list = ctx.store.all('api_logs').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ctx.ok(paginate(list, ctx.query));
  });
  route('GET', '/api/admin/support-tickets', { auth: 'admin' }, async (ctx) => {
    ctx.ok(paginate(ctx.store.all('support_tickets').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')), ctx.query));
  });
  route('PATCH', '/api/admin/support-tickets/:id', { auth: 'admin' }, async (ctx) => {
    const t = ctx.store.byId('support_tickets', ctx.params.id);
    if (!t) throw err(404, 'NOT_FOUND', 'Tiket tidak ditemukan.');
    ctx.ok(ctx.store.update('support_tickets', t.id, { status: String(ctx.body.status || 'OPEN').toUpperCase() }));
  });
};
