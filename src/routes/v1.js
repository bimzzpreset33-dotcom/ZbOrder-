'use strict';
/** Merchant REST API v1 (API-key authenticated). See /docs for the full contract. */
const { err, requireFields, toIntAmount, paginate } = require('../util');
const domain = require('../domain');
const providers = require('../providers');
const dispatch = require('../dispatch');

function findMerchantTxn(ctx) {
  const t = ctx.store.findOne('transactions', (x) => x.merchantId === ctx.merchant.id && (x.id === ctx.params.id || x.externalId === ctx.params.id));
  if (!t) throw err(404, 'NOT_FOUND', 'Transaksi tidak ditemukan untuk merchant ini.');
  return t;
}

module.exports = function register(route) {
  route('POST', '/api/v1/transactions', { auth: 'apikey', blockInMaintenance: true }, async (ctx) => {
    const b = ctx.body;
    requireFields(b, ['amount']);
    const amount = toIntAmount(b.amount);
    if (amount <= 0) throw err(400, 'VALIDATION_ERROR', 'amount harus lebih dari 0.');
    const { txn, reused } = await providers.createTransaction(ctx.store, {
      merchant: ctx.merchant,
      externalId: b.external_id || null,
      amount, method: b.method || 'QRIS', description: b.description || '',
      env: ctx.env,
      idempotencyKey: b.idempotency_key || ctx.req.headers['idempotency-key'] || null,
    });
    ctx.ok({
      transaction_id: txn.id, external_id: txn.externalId, amount: txn.amount, fee: txn.fee,
      net_amount: txn.netAmount, method: txn.method, env: txn.env, status: txn.status,
      checkout_url: txn.checkoutPath ? `${domain.baseUrl(ctx.store)}${txn.checkoutPath}` : null,
      expires_at: txn.expiresAt, provider: txn.providerCode, ...(reused ? { idempotent_replay: true } : {}),
    }, reused ? 200 : 201);
  });

  route('GET', '/api/v1/transactions/:id', { auth: 'apikey' }, async (ctx) => {
    const t = findMerchantTxn(ctx);
    await providers.reconcileBuatqris(ctx.store, t);
    ctx.ok(domain.txnPublic(t));
  });

  route('GET', '/api/v1/transactions', { auth: 'apikey' }, async (ctx) => {
    let list = ctx.store.find('transactions', (t) => t.merchantId === ctx.merchant.id && t.env === ctx.env);
    if (ctx.query.status) list = list.filter((t) => t.status === ctx.query.status.toUpperCase());
    list = list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const p = paginate(list.map(domain.txnPublic), ctx.query);
    ctx.ok(p);
  });

  route('POST', '/api/v1/transactions/:id/cancel', { auth: 'apikey' }, async (ctx) => {
    const updated = await domain.transitionTransaction(ctx.store, findMerchantTxn(ctx), 'CANCELLED');
    ctx.ok(domain.txnPublic(updated));
  });

  route('GET', '/api/v1/balance', { auth: 'apikey' }, async (ctx) => {
    ctx.ok(domain.merchantBalances(ctx.store, ctx.merchant.id));
  });

  route('GET', '/api/v1/account', { auth: 'apikey' }, async (ctx) => {
    const m = ctx.merchant;
    ctx.ok({
      merchant_id: m.id, business_name: m.businessName, status: m.status,
      verification_status: m.verificationStatus, production_status: m.productionStatus,
      env: ctx.env, created_at: m.createdAt,
    });
  });

  route('POST', '/api/v1/webhooks/test', { auth: 'apikey' }, async (ctx) => {
    const deliveries = await dispatch.enqueueMerchantEvent(ctx.store, ctx.merchant.id, 'transaction.success', {
      transaction_id: 'ZBP-TEST-EVENT', external_id: 'TEST-EVENT', amount: 0, status: 'TEST', note: 'Event pengujian dari API ZbPay.'
    });
    ctx.ok({ deliveries: deliveries.map((d) => ({ id: d.id, webhook_id: d.webhookId, status: d.status, http_status: d.lastStatusCode, attempts: d.attempts })) });
  });
};
