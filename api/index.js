'use strict';
/**
 * Vercel serverless entry. NOTE: ZbPay's background workers (expiry sweeper,
 * webhook retries) get a lazy per-request sweep in serverless environments,
 * but for true production use a long-running host (see README: deployment).
 */
const { buildServer } = require('../src/server');
let cached = null;
module.exports = (req, res) => {
  if (!cached) {
    if (!process.env.ZBpay_DATA_DIR) process.env.ZBpay_DATA_DIR = '/tmp/zbpay-data';
    cached = buildServer();
  }
  cached.handler(req, res).catch((e) => {
    console.error('[zbpay]', e);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal error' } }));
  });
};
