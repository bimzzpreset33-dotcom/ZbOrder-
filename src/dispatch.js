'use strict';
/** Outbound merchant webhook delivery: HMAC-SHA256 signed, exponential-backoff retry. */
const { newId, nowISO } = require('./util');
const { hmacHex, decryptText } = require('./security');

const MAX_ATTEMPTS = 5;
const retryBaseMs = () => parseInt(process.env.ZBpay_WEBHOOK_RETRY_BASE_MS || '60000', 10);

function sign(secret, timestamp, bodyStr) {
  return hmacHex(secret, `${timestamp}.${bodyStr}`);
}

async function attemptDelivery(store, delivery) {
  const hook = store.byId('webhooks', delivery.webhookId);
  if (!hook || hook.status !== 'active') return null;
  const bodyStr = JSON.stringify(delivery.payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const secret = decryptText(hook.secretEnc, store.dir);
  delivery.attempts = (delivery.attempts || 0) + 1;
  delivery.lastAttemptAt = nowISO();
  try {
    const res = await fetch(hook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Zbpay-Event': delivery.event,
        'X-Zbpay-Delivery-Id': delivery.id,
        'X-Zbpay-Timestamp': ts,
        'X-Zbpay-Signature': `t=${ts},v1=${sign(secret, ts, bodyStr)}`,
        'User-Agent': 'ZbPay-Webhook/1.0',
      },
      body: bodyStr,
      signal: AbortSignal.timeout(10000),
    });
    const text = await res.text().catch(() => '');
    delivery.lastStatusCode = res.status;
    delivery.lastResponse = text.slice(0, 500);
    if (res.ok) {
      delivery.status = 'success';
      delivery.deliveredAt = nowISO();
      delivery.nextRetryAt = null;
    } else {
      delivery.status = delivery.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
      delivery.nextRetryAt = delivery.status === 'pending'
        ? new Date(Date.now() + retryBaseMs() * Math.pow(2, delivery.attempts - 1)).toISOString() : null;
    }
  } catch (e) {
    delivery.lastStatusCode = 0;
    delivery.lastResponse = String(e.message || e).slice(0, 500);
    delivery.status = delivery.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
    delivery.nextRetryAt = delivery.status === 'pending'
      ? new Date(Date.now() + retryBaseMs() * Math.pow(2, delivery.attempts - 1)).toISOString() : null;
  }
  store.update('webhook_deliveries', delivery.id, {
    attempts: delivery.attempts, lastStatusCode: delivery.lastStatusCode,
    lastResponse: delivery.lastResponse, status: delivery.status,
    deliveredAt: delivery.deliveredAt || null, nextRetryAt: delivery.nextRetryAt,
    lastAttemptAt: delivery.lastAttemptAt,
  });
  return delivery;
}

/** Create + immediately attempt deliveries to all active merchant webhooks subscribed to `event`. */
async function enqueueMerchantEvent(store, merchantId, event, data) {
  const hooks = store.find('webhooks', (w) => w.merchantId === merchantId && w.status === 'active'
    && (w.events.includes(event) || w.events.includes('*')));
  const created = [];
  for (const hook of hooks) {
    const delivery = {
      id: newId('whd_'), webhookId: hook.id, merchantId, event,
      payload: { event_id: newId('evt_'), event, timestamp: nowISO(), data },
      status: 'pending', attempts: 0, lastStatusCode: null, lastResponse: '',
      nextRetryAt: null, createdAt: nowISO(), deliveredAt: null,
    };
    store.insert('webhook_deliveries', delivery);
    await attemptDelivery(store, delivery);
    created.push(delivery);
  }
  return created;
}

/** Background retry sweep (called periodically by server / request path). */
async function retryDueDeliveries(store) {
  const now = new Date().toISOString();
  const due = store.find('webhook_deliveries', (d) => d.status === 'pending' && d.nextRetryAt && d.nextRetryAt <= now);
  for (const d of due.slice(0, 20)) await attemptDelivery(store, d);
}

module.exports = { sign, attemptDelivery, enqueueMerchantEvent, retryDueDeliveries, MAX_ATTEMPTS };
