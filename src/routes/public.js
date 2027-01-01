'use strict';
const { err, nowISO } = require('../util');
const { decryptText } = require('../security');
const domain = require('../domain');
const providers = require('../providers');

module.exports = function register(route) {
  route('GET', '/api/health', { auth: 'none' }, async (ctx) => {
    const live = ctx.store.find('payment_providers', (p) => p.env === 'live');
    const configuredCount = live.filter((p) => p.enabled && providers.isConfigured(p)).length;
    ctx.ok({
      status: 'ok', platform: domain.getSetting(ctx.store, 'platform_name', 'ZbPay'),
      maintenance: domain.isMaintenance(ctx.store),
      liveProvidersConfigured: configuredCount,
      liveProviderStatus: configuredCount > 0 ? 'configured' : 'PENDING_PROVIDER_ACTIVATION',
      time: nowISO(),
    });
  });

  route('GET', '/api/public/settings', { auth: 'none' }, async (ctx) => {
    const fee = domain.findFeeSetting(ctx.store, 'QRIS', 'live') || domain.findFeeSetting(ctx.store, 'QRIS', 'test');
    const bq = ctx.store.findOne('payment_providers', (p) => p.code === 'buatqris');
    ctx.ok({
      platformName: domain.getSetting(ctx.store, 'platform_name', 'ZbPay'),
      tagline: domain.getSetting(ctx.store, 'platform_tagline', 'One Payment Platform. Unlimited Possibilities.'),
      supportEmail: domain.getSetting(ctx.store, 'support_email', 'support@zbpay.id'),
      maintenance: domain.isMaintenance(ctx.store),
      qrisFeePercent: fee ? fee.percentBps / 100 : 0,
      qrisFixedFee: fee ? fee.fixedFee : 0,
      liveProviderStatus: providers.resolveProvider(ctx.store, 'live') ? 'ACTIVE' : 'PENDING_PROVIDER_ACTIVATION',
      buatqrisIntegrated: true,
      buatqrisPlatformConfigured: !!(bq && bq.enabled && providers.isConfigured(bq)),
    });
  });

  // Checkout data (public, by unguessable transaction id)
  route('GET', '/api/public/transactions/:id', { auth: 'none' }, async (ctx) => {
    const t = ctx.store.byId('transactions', ctx.params.id);
    if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    await providers.reconcileBuatqris(ctx.store, t);
    const merchant = ctx.store.byId('merchants', t.merchantId);
    ctx.ok({
      transaction_id: t.id, merchant_name: merchant ? merchant.businessName : 'Merchant',
      amount: t.amount, payable_amount: t.payableAmount || t.amount, fee: t.fee, net_amount: t.netAmount, method: t.method, env: t.env,
      status: t.status, expires_at: t.expiresAt, paid_at: t.paidAt || null,
      qr_payload: t.qrPayload, qr_image_url: t.qrImageUrl, provider: t.providerCode, provider_invoice_url: t.providerPaymentUrl || null,
      is_sandbox: t.providerCode === 'sandbox',
      created_at: t.createdAt,
    });
  });

  // SANDBOX ONLY: simulates a provider callback for internal-sandbox transactions.
  // ZbPay sandbox-provider transactions only — LIVE BuatQris transactions settle exclusively
  // via verified BuatQris webhooks. Never via this path.
  async function sandboxSimulate(ctx, outcome) {
    const t = ctx.store.byId('transactions', ctx.params.id);
    if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
    if (t.providerCode !== 'sandbox' || t.env !== 'test') throw err(403, 'SANDBOX_ONLY', 'Simulasi hanya untuk transaksi sandbox internal (TEST). Transaksi provider (termasuk BuatQris LIVE) wajib melalui webhook resmi provider.');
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
    const b = ctx.body || {};
    const isBuatqris = provider.adapterType === 'buatqris' || provider.code === 'buatqris';

    if (isBuatqris) {
      // BuatQris may target a merchant's OWN account transaction — the signing secret then
      // belongs to that merchant, so locate the transaction first, then verify.
      const txn = (b.transaction_id && ctx.store.findOne('transactions', (t) => t.providerRef === String(b.transaction_id)))
        || (b.transaction_id && ctx.store.byId('transactions', String(b.transaction_id))) || null;
      let signingSecret = providers.buatqrisCreds(ctx.store, provider).signingSecret;
      if (txn && txn.providerMode === 'own') {
        const merchant = ctx.store.byId('merchants', txn.merchantId);
        const own = merchant ? providers.merchantOwnCreds(ctx.store, merchant) : null;
        signingSecret = own ? own.signingSecret : '';
      }
      const sig = ctx.req.headers['x-buatqris-signature'] || '';
      if (!providers.verifyBuatqrisSignature(signingSecret, ctx.rawBody, sig)) {
        throw err(401, 'INVALID_SIGNATURE', 'Signature webhook BuatQris tidak valid.');
      }
      const event = b.event || '';
      const delivery = ctx.req.headers['x-buatqris-delivery'] || b.transaction_id || b.withdrawal_id || '';
      if (event.startsWith('withdrawal.')) {
        // Payout lifecycle from BuatQris (platform mode)
        const payout = ctx.store.findOne('payouts', (p) => p.providerRef === String(b.withdrawal_id || b.transaction_id || ''));
        if (!payout) { ctx.ok({ received: true, unknownPayout: true }); return; }
        const eventId = `bq-${delivery}:${event}`;
        const dup = ctx.store.findOne('provider_events', (e) => e.providerCode === 'buatqris' && e.eventId === eventId);
        if (dup) { ctx.ok({ received: true, duplicate: true }); return; }
        ctx.store.insert('provider_events', { id: 'pev_' + Math.random().toString(36).slice(2), providerCode: 'buatqris', eventId, transactionId: payout.id, statusRaw: String(b.status || event), result: `payout:${event}`, createdAt: nowISO() });
        if (event === 'withdrawal.approved') {
          ctx.store.update('payouts', payout.id, { status: 'SUCCESS', processedAt: b.processed_at || nowISO(), note: 'Disetujui BuatQris (webhook terverifikasi).' });
        } else if (event === 'withdrawal.rejected') {
          domain.postPayoutReversal(ctx.store, payout); // BuatQris refunds its side; mirror it in ZbPay ledger
          ctx.store.update('payouts', payout.id, { status: 'FAILED', note: 'Ditolak BuatQris — saldo merchant dikembalikan di ledger ZbPay.' });
        } else if (event === 'withdrawal.pending') {
          ctx.store.update('payouts', payout.id, { status: 'PROCESSING', providerRef: String(b.withdrawal_id || payout.providerRef || '') });
        }
        ctx.ok({ received: true, payout: payout.id });
        return;
      }
      const result = await providers.processProviderEvent(ctx.store, {
        providerCode: 'buatqris',
        eventId: delivery ? `bq-${delivery}:${event || b.status || ''}` : null,
        statusRaw: b.status || event || '',
        transactionId: b.transaction_id && ctx.store.byId('transactions', String(b.transaction_id)) ? String(b.transaction_id) : null,
        providerRef: b.transaction_id ? String(b.transaction_id) : null,
        amount: b.amount,
        paidAt: b.paid_at || null,
        adminFee: b.admin_fee,
        creditAmount: b.credit_amount,
        isTest: b.is_test === true || b.is_test === 'true',
        totalAmount: b.total_amount,
      });
      ctx.ok({ received: true, duplicate: !!result.duplicate, unknown: !!result.unknown });
      return;
    }

    const okSig = providers.verifyProviderSignature(provider, ctx.rawBody, ctx.req.headers['x-zbpay-signature'] || ctx.req.headers['x-signature'] || '', ctx.req.headers['x-zbpay-timestamp'] || '', ctx.store);
    if (!okSig) throw err(401, 'INVALID_SIGNATURE', 'Signature webhook provider tidak valid atau kedaluwarsa.');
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
