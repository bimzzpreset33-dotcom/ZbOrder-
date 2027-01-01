'use strict';
const { newId, nowISO } = require('./util');
const { hashPassword, encryptText, decryptText } = require('./security');
const domain = require('./domain');

function seed(store) {
  const defaults = {
    platform_name: 'ZbPay',
    platform_tagline: 'One Payment Platform. Unlimited Possibilities.',
    support_email: 'support@zbpay.id',
    maintenance_mode: false,
    txn_expiry_minutes: 15,
    default_api_rate_limit: parseInt(process.env.ZBpay_DEFAULT_RATE_LIMIT || '60', 10),
    base_url: process.env.ZBpay_BASE_URL || '',
  };
  for (const [k, v] of Object.entries(defaults)) {
    if (!store.findOne('system_settings', (s) => s.key === k)) {
      store.insert('system_settings', { id: newId('set_'), key: k, value: v, updatedAt: nowISO() });
    }
  }
  // Initial admin (first boot only)
  const adminEmail = (process.env.ZBpay_ADMIN_EMAIL || 'admin@zbpay.id').toLowerCase();
  if (!store.findOne('users', (u) => u.role === 'admin')) {
    const envPw = process.env.ZBpay_ADMIN_PASSWORD;
    const pw = envPw || 'AdminZbpay123!';
    store.insert('users', {
      id: newId('usr_'), email: adminEmail, name: 'Administrator ZbPay',
      passwordHash: hashPassword(pw), role: 'admin', status: 'active',
      mfaEnabled: false, mfaSecretEnc: '', mustChangePassword: !envPw,
      createdAt: nowISO(), lastLoginAt: null,
    });
    console.log(`[zbpay] Admin awal dibuat: ${adminEmail}${envPw ? '' : ' (password default — WAJIB diganti saat login pertama)'}`);
  }
  // Sandbox provider (TEST only)
  if (!store.findOne('payment_providers', (p) => p.code === 'sandbox')) {
    store.insert('payment_providers', {
      id: newId('prv_'), code: 'sandbox', name: 'ZbPay Sandbox (TEST)', adapterType: 'sandbox',
      env: 'test', enabled: true, isPrimary: false, isFallback: false, supportsPayout: false,
      baseUrl: '', apiKeyEnc: '', secretEnc: '', webhookSecretEnc: '',
      createPath: '', statusPath: '', pingPath: '', createdAt: nowISO(),
    });
  }
  // BuatQris provider (the QRIS provider Kayle Pay uses) — platform mode.
  // Credentials come from env (ZBpay_BUATQRIS_*) and/or the admin panel.
  // Until account_id + secret_token are present it stays NOT_CONFIGURED.
  let bq = store.findOne('payment_providers', (p) => p.code === 'buatqris');
  if (!bq) {
    bq = store.insert('payment_providers', {
      id: newId('prv_'), code: 'buatqris', name: 'BuatQris (QRIS)', adapterType: 'buatqris',
      env: 'live', enabled: false, isPrimary: true, isFallback: false, supportsPayout: false,
      baseUrl: 'https://api.buatqris.site', apiKeyEnc: '', secretEnc: '', webhookSecretEnc: '',
      config: { qrisMethod: '', feeBy: 'user', umkmName: '' },
      createPath: '', statusPath: '', pingPath: '', createdAt: nowISO(),
    });
  }
  const envBqAccount = process.env.ZBpay_BUATQRIS_ACCOUNT_ID || '';
  const envBqToken = process.env.ZBpay_BUATQRIS_SECRET_TOKEN || '';
  const envBqSigning = process.env.ZBpay_BUATQRIS_SIGNING_SECRET || '';
  if ((envBqAccount || envBqToken) && !(bq.secretEnc && decryptText(bq.secretEnc, store.dir))) {
    const patch = {};
    if (envBqAccount) patch.secretEnc = encryptText(envBqAccount.trim(), store.dir);
    if (envBqToken) patch.apiKeyEnc = encryptText(envBqToken.trim(), store.dir);
    if (envBqSigning) patch.webhookSecretEnc = encryptText(envBqSigning.trim(), store.dir);
    if (process.env.ZBpay_BUATQRIS_ENABLED === '1') patch.enabled = true;
    if (process.env.ZBpay_BUATQRIS_SUPPORTS_PAYOUT === '1') patch.supportsPayout = true;
    store.update('payment_providers', bq.id, patch);
    console.log('[zbpay] Kredensial BuatQris platform dimuat dari environment.');
  }
  // Default QRIS fees (admin-editable at /admin/fees)
  for (const env of ['test', 'live']) {
    if (!store.findOne('fee_settings', (f) => f.method === 'QRIS' && f.env === env)) {
      store.insert('fee_settings', {
        id: newId('fee_'), method: 'QRIS', env, percentBps: 150, fixedFee: 0,
        minFee: 0, maxFee: 0, minTxn: 1000, maxTxn: 0, active: true, createdAt: nowISO(), updatedAt: nowISO(),
      });
    }
  }
  domain.ensureAccount(store, 'zbpay:fee_income', 'ZbPay fee income', 'income');
  domain.ensureAccount(store, 'provider:sandbox:receivable', 'Provider sandbox receivable', 'provider');
}

module.exports = { seed };
