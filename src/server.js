'use strict';
const http = require('http');
const { Store } = require('./store');
const { seed } = require('./seed');
const { createApp } = require('./app');
const domain = require('./domain');
const dispatch = require('./dispatch');

function buildServer() {
  const store = new Store();
  seed(store);
  const handler = createApp(store);
  const server = http.createServer((req, res) => { handler(req, res).catch((e) => { console.error('[zbpay]', e); if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal error' } })); }); });

  // Background workers (long-running server deployment)
  const sweepTimer = setInterval(() => {
    domain.sweepExpired(store).catch(() => {});
    dispatch.retryDueDeliveries(store).catch(() => {});
  }, 30000);
  sweepTimer.unref();
  server.on('close', () => clearInterval(sweepTimer));
  return { server, store, handler };
}

if (require.main === module) {
  const { server } = buildServer();
  const port = parseInt(process.env.PORT || '3000', 10);
  const host = process.env.HOST || '0.0.0.0';
  server.listen(port, host, () => console.log(`[zbpay] ZbPay listening on http://${host}:${port}`));
}

module.exports = { buildServer };
