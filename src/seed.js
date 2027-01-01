'use strict';
const { newId, nowISO } = require('./util');
const { hashPassword } = require('./security');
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
