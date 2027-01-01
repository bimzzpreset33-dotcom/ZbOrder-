'use strict';
const { err, nowISO } = require('../util');
const domain = require('../domain');
const providers = require('../providers');

module.exports = function register(route) {
  route('GET', '/api/health', { auth: 'none' }, async (ctx) => {
    const live = ctx.store.find('payment_providers', (p) => p.env === 'live');
    ctx.ok({
      status: 'ok', platform: domain.getSetting(ctx.store, 'platform_name', 'ZbPay'),
      maintenance: domain.isMaintenance(ctx.store),
      liveProvidersConfigured: live.filter((p) => p.enabled && providers.isConfigured(p)).length,
      liveProviderStatus: live.length ? 'configured' : 'PENDING_PROVIDER_ACTIVATION',
      time: nowISO(),
    });
  });

  route('GET', '/api/public/settings', { auth: 'none' }, async (ctx) => {
    const fee = domain.findFeeSetting(ctx.store, 'QRIS', 'live') || domain.findFeeSetting(ctx.store, 'QRIS', 'test');
    ctx.ok({
      platformName: domain.getSetting(ctx.store, 'platform_name', 'ZbPay'),
      tagline: domain.getSetting(ctx.store, 'platform_tagline', 'One Payment Platform. Unlimited Possibilities.'),
      supportEmail: domain.getSetting(ctx.store, 'support_email', 'support@zbpay.id'),
      maintenance: domain.isMaintenance(ctx.store),
      qrisFeePercent: fee ? fee.percentBps / 100 : 0,
      qrisFixedFee: fee ? fee.fixedFee : 0,
      liveProviderStatus: providers.resolveProvider(ctx.store, 'live') ? 'ACTIVE' : 'PENDING_PROVIDER_ACTIVATION',
    });
  });

  // Checkout data (public, by unguessable transaction id)
  route('GET', '/api/public/transactions/:id', { auth: 'none' }, async (ctx) => {
    const t = ctx.store.byId('transactions', ctx.params.id);
    if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    const merchant = ctx.store.byId('merchants', t.merchantId);
    ctx.ok({
      transaction_id: t.id, merchant_name: merchant ? merchant.businessName : 'Merchant',
      amount: t.amount, fee: t.fee, net_amount: t.netAmount, method: t.method, env: t.env,
      status: t.status, expires_at: t.expiresAt, paid_at: t.paidAt || null,
      qr_payload: t.qrPayload, qr_image_url: t.qrImageUrl, provider: t.providerCode,
      is_sandbox: t.env === 'test',
      created_at: t.createdAt,
    });
  });

  // SANDBOX ONLY: simulates a provider callback for test transactions.
  // Production transactions can NEVER be marked paid through this path.
  async function sandboxSimulate(ctx, outcome) {
    const t = ctx.store.byId('transactions', ctx.params.id);
    if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    if (t.env !== 'test') throw err(403, 'SANDBOX_ONLY', 'Simulasi hanya untuk transaksi sandbox (TEST). Transaksi production wajib melalui webhook provider resmi.');
    if (t.status === 'PENDING' && t.expiresAt && t.expiresAt < nowISO()) {
      await domain.transitionTransaction(ctx.store, t, 'EXPIRED');
      throw err(410, 'TRANSACTION_EXPIRED', 'Transaksi sudah kedaluwarsa.');
    }
    const result = await providers.processProviderEvent(ctx.store, {
      providerCode: 'sandbox',
      eventId: `sim-${t.id}-${outcome}-${Date.now()}`,
      statusRaw: outcome, transactionId: t.id, providerRef: t.providerRef, amount: t.amount,
    });
    ctx.ok(domain.txnPublic(result.txn || t));
  }
  route('POST', '/api/public/sandbox/:id/pay', { auth: 'none' }, async (ctx) => sandboxSimulate(ctx, 'paid'));
  route('POST', '/api/public/sandbox/:id/fail', { auth: 'none' }, async (ctx) => sandboxSimulate(ctx, 'failed'));

  // Provider inbound webhook (HMAC verified, idempotent)
  route('POST', '/api/v1/webhooks/provider/:code', { auth: 'none' }, async (ctx) => {
    const provider = ctx.store.findOne('payment_providers', (p) => p.code === ctx.params.code);
    if (!provider) throw err(404, 'PROVIDER_NOT_FOUND', 'Provider tidak ditemukan.');
    const okSig = providers.verifyProviderSignature(provider, ctx.rawBody, ctx.req.headers['x-zbpay-signature'] || ctx.req.headers['x-signature'] || '', ctx.req.headers['x-zbpay-timestamp'] || '', ctx.store);
    if (!okSig) throw err(401, 'INVALID_SIGNATURE', 'Signature webhook provider tidak valid atau kedaluwarsa.');
    const b = ctx.body;
    const result = await providers.processProviderEvent(ctx.store, {
      providerCode: provider.code,
      eventId: b.event_id || b.id || null,
      statusRaw: b.status || b.event || '',
      transactionId: b.transaction_id || null,
      providerRef: b.provider_ref || b.reference || null,
      amount: b.amount,
      paidAt: b.paid_at || null,
    });
    ctx.ok({ received: true, duplicate: !!result.duplicate, unknown: !!result.unknown });
  });
};
