'use strict';
/** Core domain logic: settings, fees, ledger (double-entry), transaction lifecycle, notifications, audit. */
const { newId, nowISO, err } = require('./util');
const dispatch = require('./dispatch');

/* ---------- system settings ---------- */
function getSetting(store, key, def) {
  const s = store.findOne('system_settings', (x) => x.key === key);
  return s ? s.value : def;
}
function setSetting(store, key, value) {
  const s = store.findOne('system_settings', (x) => x.key === key);
  if (s) store.update('system_settings', s.id, { value, updatedAt: nowISO() });
  else store.insert('system_settings', { id: newId('set_'), key, value, updatedAt: nowISO() });
}
const isMaintenance = (store) => getSetting(store, 'maintenance_mode', false) === true;
const baseUrl = (store) => (process.env.ZBpay_BASE_URL || getSetting(store, 'base_url', '') || '').replace(/\/$/, '');

/* ---------- audit + notifications ---------- */
function audit(store, { actorUserId = null, actorEmail = '', action, target = '', details = {}, ip = '' }) {
  try {
    store.insert('admin_audit_logs', { id: newId('aud_'), actorUserId, actorEmail, action, target, details, ip, createdAt: nowISO() });
  } catch {}
}
function notify(store, { userId, merchantId = null, type, title, message }) {
  if (!userId) return;
  store.insert('notifications', { id: newId('ntf_'), userId, merchantId, type, title, message, readAt: null, createdAt: nowISO() });
}
function notifyAdmins(store, data) {
  for (const u of store.find('users', (x) => x.role === 'admin' && x.status === 'active')) notify(store, { ...data, userId: u.id });
}

/* ---------- fees ---------- */
function findFeeSetting(store, method, env) {
  const fees = store.find('fee_settings', (f) => f.active !== false);
  return (
    fees.find((f) => f.method === method && f.env === env) ||
    fees.find((f) => f.method === method && f.env === 'any') ||
    fees.find((f) => f.method === 'any' && f.env === env) ||
    fees.find((f) => f.method === 'any') || null
  );
}
function computeFee(store, { method, env, amount }) {
  const fs_ = findFeeSetting(store, method, env);
  const percentBps = fs_ ? fs_.percentBps : 0;
  const fixedFee = fs_ ? fs_.fixedFee : 0;
  let fee = Math.round((amount * percentBps) / 10000) + fixedFee;
  if (fs_ && fs_.minFee > 0) fee = Math.max(fee, fs_.minFee);
  if (fs_ && fs_.maxFee > 0) fee = Math.min(fee, fs_.maxFee);
  fee = Math.min(fee, amount);
  return { fee, netAmount: amount - fee, feeSetting: fs_, percentBps, fixedFee };
}
function validateAmountLimits(store, merchant, method, env, amount) {
  const fs_ = findFeeSetting(store, method, env);
  if (fs_) {
    if (fs_.minTxn > 0 && amount < fs_.minTxn) throw err(400, 'AMOUNT_TOO_SMALL', `Nominal minimum transaksi adalah Rp${fs_.minTxn}.`);
    if (fs_.maxTxn > 0 && amount > fs_.maxTxn) throw err(400, 'AMOUNT_TOO_LARGE', `Nominal maksimum transaksi adalah Rp${fs_.maxTxn}.`);
  }
  if (merchant.perTxnLimit > 0 && amount > merchant.perTxnLimit) throw err(400, 'AMOUNT_TOO_LARGE', `Melebihi limit per transaksi merchant (Rp${merchant.perTxnLimit}).`);
  if (merchant.dailyLimit > 0) {
    const today = new Date().toISOString().slice(0, 10);
    const todays = store.find('transactions', (t) => t.merchantId === merchant.id && (t.createdAt || '').slice(0, 10) === today && t.status !== 'FAILED' && t.status !== 'CANCELLED')
      .reduce((s, t) => s + t.amount, 0);
    if (todays + amount > merchant.dailyLimit) throw err(400, 'DAILY_LIMIT_EXCEEDED', `Melebihi limit harian merchant (Rp${merchant.dailyLimit}).`);
  }
}

/* ---------- ledger (double-entry, integer rupiah) ---------- */
function ensureAccount(store, code, name, type, merchantId = null) {
  let acc = store.findOne('ledger_accounts', (a) => a.code === code);
  if (!acc) acc = store.insert('ledger_accounts', { id: newId('acc_'), code, name, type, merchantId, currency: 'IDR', createdAt: nowISO() });
  return acc;
}
function journal(store, { type, transactionId = null, merchantId = null, description = '', lines }) {
  // lines: [{account, debit} | {account, credit}] — must balance.
  const debitSum = lines.reduce((s, l) => s + (l.debit || 0), 0);
  const creditSum = lines.reduce((s, l) => s + (l.credit || 0), 0);
  if (debitSum !== creditSum) throw new Error(`Journal tidak balance: debit ${debitSum} != credit ${creditSum}`);
  const journalId = newId('jrn_');
  for (const l of lines) {
    if (l.account.startsWith('merchant:')) {
      const parts = l.account.split(':');
      ensureAccount(store, l.account, `Merchant ${parts[1]}`, 'merchant', parts[1]);
    }
    store.insert('ledger_entries', {
      id: newId('le_'), journalId, type, transactionId, merchantId,
      accountCode: l.account, debit: l.debit || 0, credit: l.credit || 0,
      currency: 'IDR', description, createdAt: nowISO(),
    });
  }
  return journalId;
}
function postPaymentSuccess(store, txn) {
  const exists = store.findOne('ledger_entries', (e) => e.transactionId === txn.id && e.type === 'PAYMENT_SUCCESS');
  if (exists) return false; // idempotent
  ensureAccount(store, `provider:${txn.providerCode}:receivable`, `Provider ${txn.providerCode} receivable`, 'provider');
  ensureAccount(store, 'zbpay:fee_income', 'ZbPay fee income', 'income');
  ensureAccount(store, 'zbpay:provider_fee_expense', 'Provider fee expense', 'expense');
  const bqFee = txn.providerFee != null ? txn.providerFee : null;
  if (txn.providerMode === 'own') {
    // Funds sit in the merchant's OWN BuatQris account: real credit there is
    // credit_amount (= amount - BuatQris admin_fee). ZbPay charges no platform
    // fee in this mode, so the mirror ledger credits exactly what BuatQris credited.
    const merchantCredit = txn.providerCreditAmount != null ? txn.providerCreditAmount : (bqFee != null ? txn.amount - bqFee : txn.amount);
    const providerFeePart = txn.amount - merchantCredit - (txn.fee || 0);
    const lines = [
      { account: `provider:${txn.providerCode}:receivable`, debit: txn.amount },
      { account: `merchant:${txn.merchantId}:available`, credit: merchantCredit },
    ];
    if (txn.fee > 0) lines.push({ account: 'zbpay:fee_income', credit: txn.fee });
    if (providerFeePart > 0) lines.push({ account: 'zbpay:provider_fee_expense', credit: providerFeePart });
    else if (providerFeePart < 0) lines.push({ account: `provider:${txn.providerCode}:receivable`, credit: -providerFeePart });
    journal(store, { type: 'PAYMENT_SUCCESS', transactionId: txn.id, merchantId: txn.merchantId, description: `Payment success (own-account) ${txn.id}`, lines });
    return true;
  }
  const lines = [
    { account: `provider:${txn.providerCode}:receivable`, debit: txn.amount },
    { account: `merchant:${txn.merchantId}:available`, credit: txn.netAmount },
  ];
  if (txn.fee > 0) lines.push({ account: 'zbpay:fee_income', credit: txn.fee });
  journal(store, { type: 'PAYMENT_SUCCESS', transactionId: txn.id, merchantId: txn.merchantId, description: `Payment success ${txn.id}`, lines });
  if (bqFee != null && bqFee > 0) {
    // Platform mode: the provider's own fee (e.g. BuatQris admin_fee) is a cost
    // carved out of the receivable — ZbPay margin = fee_income - provider fee.
    journal(store, {
      type: 'PROVIDER_FEE', transactionId: txn.id, merchantId: txn.merchantId,
      description: `Provider fee ${txn.id}`,
      lines: [
        { account: 'zbpay:provider_fee_expense', debit: bqFee },
        { account: `provider:${txn.providerCode}:receivable`, credit: bqFee },
      ],
    });
  }
  return true;
}
function postPayoutReversal(store, payout) {
  const exists = store.findOne('ledger_entries', (e) => e.transactionId === payout.id && e.type === 'PAYOUT_REVERSAL');
  if (exists) return false;
  journal(store, {
    type: 'PAYOUT_REVERSAL', transactionId: payout.id, merchantId: payout.merchantId,
    description: `Payout reversed ${payout.id} (provider rejected)`,
    lines: [
      { account: `merchant:${payout.merchantId}:paidout`, debit: payout.amount },
      { account: `merchant:${payout.merchantId}:available`, credit: payout.amount },
    ],
  });
  return true;
}
function postRefund(store, txn) {
  const exists = store.findOne('ledger_entries', (e) => e.transactionId === txn.id && e.type === 'REFUND');
  if (exists) return false;
  const lines = [
    { account: `merchant:${txn.merchantId}:available`, debit: txn.netAmount },
    { account: `provider:${txn.providerCode}:receivable`, credit: txn.amount },
  ];
  if (txn.fee > 0) lines.splice(1, 0, { account: 'zbpay:fee_income', debit: txn.fee });
  journal(store, { type: 'REFUND', transactionId: txn.id, merchantId: txn.merchantId, description: `Refund ${txn.id}`, lines });
  return true;
}
function postPayout(store, payout) {
  const exists = store.findOne('ledger_entries', (e) => e.transactionId === payout.id && e.type === 'PAYOUT');
  if (exists) return false;
  journal(store, {
    type: 'PAYOUT', transactionId: payout.id, merchantId: payout.merchantId,
    description: `Payout ${payout.id}`,
    lines: [
      { account: `merchant:${payout.merchantId}:available`, debit: payout.amount },
      { account: `merchant:${payout.merchantId}:paidout`, credit: payout.amount },
    ],
  });
  return true;
}
function merchantBalances(store, merchantId) {
  let available = 0, paidout = 0;
  for (const e of store.find('ledger_entries', (x) => x.merchantId === merchantId)) {
    if (e.accountCode === `merchant:${merchantId}:available`) available += e.credit - e.debit;
    if (e.accountCode === `merchant:${merchantId}:paidout`) paidout += e.credit - e.debit;
  }
  const pending = store.find('transactions', (t) => t.merchantId === merchantId && t.status === 'PENDING')
    .reduce((s, t) => s + t.netAmount, 0);
  // Only money ZbPay really holds can be withdrawn: never sandbox (TEST) payments, and never
  // own-account payments, which already sit in the merchant's own BuatQris balance.
  let real = 0;
  for (const e of store.find('ledger_entries', (x) => x.accountCode === `merchant:${merchantId}:available`)) {
    const t = e.transactionId && store.byId('transactions', e.transactionId);
    if (t && (t.env !== 'live' || t.providerMode === 'own')) continue;
    real += e.credit - e.debit;
  }
  return { available, withdrawable: Math.max(0, Math.min(real, available)), pending, paidout, currency: 'IDR' };
}

/* ---------- transaction lifecycle ---------- */
const EVENT_BY_STATUS = {
  SUCCESS: 'transaction.success', FAILED: 'transaction.failed', EXPIRED: 'transaction.expired',
  CANCELLED: 'transaction.cancelled', REFUNDED: 'transaction.refunded',
};

/**
 * The ONLY place (besides creation) where transaction status changes.
 * SUCCESS is reachable exclusively from provider verification/webhook processing — never from client input.
 */
async function transitionTransaction(store, txn, toStatus, { paidAt = null, providerRef = null } = {}) {
  if (txn.status === toStatus) throw err(409, 'INVALID_TRANSITION', `Transaksi sudah berstatus ${toStatus}.`);
  const allowed = {
    PENDING: ['SUCCESS', 'FAILED', 'EXPIRED', 'CANCELLED'],
    SUCCESS: ['REFUNDED'],
    FAILED: [], EXPIRED: [], CANCELLED: [], REFUNDED: [],
  };
  if (!(allowed[txn.status] || []).includes(toStatus)) {
    throw err(409, 'INVALID_TRANSITION', `Transisi ${txn.status} → ${toStatus} tidak diizinkan.`);
  }
  const patch = { status: toStatus, updatedAt: nowISO() };
  if (toStatus === 'SUCCESS') patch.paidAt = paidAt || nowISO();
  if (providerRef) patch.providerRef = providerRef;
  const updated = store.update('transactions', txn.id, patch);

  if (toStatus === 'SUCCESS') postPaymentSuccess(store, updated);
  if (toStatus === 'REFUNDED') postRefund(store, updated);

  const merchant = store.byId('merchants', txn.merchantId);
  if (merchant) {
    if (toStatus === 'SUCCESS') notify(store, { userId: merchant.userId, merchantId: merchant.id, type: 'transaction.success', title: 'Pembayaran berhasil', message: `Transaksi ${txn.id} sebesar Rp${txn.amount} telah lunas terkonfirmasi provider.` });
    await dispatch.enqueueMerchantEvent(store, merchant.id, EVENT_BY_STATUS[toStatus], txnPublic(updated));
  }
  return updated;
}

function txnPublic(t) {
  if (!t) return null;
  return {
    transaction_id: t.id, external_id: t.externalId, merchant_id: t.merchantId,
    amount: t.amount, payable_amount: t.payableAmount || t.amount, fee: t.fee, net_amount: t.netAmount, method: t.method, env: t.env,
    status: t.status, provider: t.providerCode, provider_mode: t.providerMode || null, provider_fee: t.providerFee ?? null,
    provider_ref: t.providerRef || null,
    description: t.description || '', checkout_url: t.checkoutPath || null,
    created_at: t.createdAt, expires_at: t.expiresAt, paid_at: t.paidAt || null,
  };
}

/** Expire overdue PENDING transactions (sweeper). */
async function sweepExpired(store) {
  const now = new Date().toISOString();
  const due = store.find('transactions', (t) => t.status === 'PENDING' && t.expiresAt && t.expiresAt <= now);
  for (const t of due) {
    try {
      // Never expire a QR the buyer may have paid: ask the provider first (give up after 24h).
      const confirmed = await require('./providers').reconcileBuatqris(store, t);
      if (t.status !== 'PENDING') continue;
      if (!confirmed && Date.now() - Date.parse(t.expiresAt) < 86400000) continue;
      await transitionTransaction(store, t, 'EXPIRED');
    } catch {}
  }
  return due.length;
}

module.exports = {
  getSetting, setSetting, isMaintenance, baseUrl, audit, notify, notifyAdmins,
  findFeeSetting, computeFee, validateAmountLimits, ensureAccount, journal,
  postPaymentSuccess, postRefund, postPayout, postPayoutReversal, merchantBalances,
  transitionTransaction, txnPublic, sweepExpired, EVENT_BY_STATUS,
};
