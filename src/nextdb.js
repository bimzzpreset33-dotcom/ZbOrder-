'use strict';
/**
 * Singleton bootstrap for the Next.js runtime: creates the store (PostgreSQL via
 * DATABASE_URL when set, file fallback otherwise), seeds defaults, and builds
 * the shared request handler from src/app.js. Cached across hot reloads.
 */
const { Store } = require('./store');
const { seed } = require('./seed');
const { createApp } = require('./app');

let promise = null;
let _store = null;

function getHandler() {
  if (!promise) {
    promise = (async () => {
      const hasPg = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
      const serverless = hasPg || !!process.env.VERCEL;
      const dataDir = process.env.ZBpay_DATA_DIR || (serverless ? '/tmp/zbpay-data' : './data');
      _store = new Store(dataDir);
      await _store.readyPromise;
      seed(_store);
      if (_store.flushPersist) await _store.flushPersist().catch(() => {});
      return createApp(_store);
    })();
  }
  return promise;
}

/** Mirrors GET /api/public/settings for Next.js server components (no self-HTTP call). */
async function getPublicSettings() {
  await getHandler();
  const domain = require('./domain');
  const providers = require('./providers');
  const fee = domain.findFeeSetting(_store, 'QRIS', 'live') || domain.findFeeSetting(_store, 'QRIS', 'test');
  const bq = _store.findOne('payment_providers', (p) => p.code === 'buatqris');
  return {
    platformName: domain.getSetting(_store, 'platform_name', 'ZbPay'),
    tagline: domain.getSetting(_store, 'platform_tagline', 'One Payment Platform. Unlimited Possibilities.'),
    supportEmail: domain.getSetting(_store, 'support_email', 'support@zbpay.id'),
    maintenance: domain.isMaintenance(_store),
    qrisFeePercent: fee ? fee.percentBps / 100 : 0,
    qrisFixedFee: fee ? fee.fixedFee : 0,
    liveProviderStatus: providers.resolveProvider(_store, 'live') ? 'ACTIVE' : 'PENDING_PROVIDER_ACTIVATION',
    buatqrisIntegrated: true,
    buatqrisPlatformConfigured: !!(bq && bq.enabled && providers.isConfigured(bq)),
  };
}

module.exports = { getHandler, getPublicSettings, getStore: () => _store };
