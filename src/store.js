'use strict';
/**
 * Persistent document store (atomic JSON file, single-instance).
 * Collections mirror the relational schema in db/schema.postgres.sql.
 * Money amounts are always integer rupiah.
 */
const fs = require('fs');
const path = require('path');

const COLLECTIONS = [
  'users', 'merchants', 'api_keys', 'api_logs', 'transactions',
  'payment_providers', 'provider_events', 'webhooks', 'webhook_deliveries',
  'ledger_accounts', 'ledger_entries', 'payouts', 'fee_settings',
  'admin_audit_logs', 'notifications', 'system_settings', 'sessions',
  'support_tickets', 'password_resets',
];

class Store {
  constructor(dataDir) {
    this.dir = dataDir || process.env.ZBpay_DATA_DIR || './data';
    fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(this.dir, 'db.json');
    this.data = {};
    for (const c of COLLECTIONS) this.data[c] = [];
    if (fs.existsSync(this.file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        for (const c of COLLECTIONS) if (Array.isArray(parsed[c])) this.data[c] = parsed[c];
      } catch (e) {
        const bak = this.file + '.corrupt-' + Date.now();
        fs.renameSync(this.file, bak);
        console.error(`[zbpay] DB corrupt, backed up to ${bak}: ${e.message}`);
      }
    } else {
      this.save();
    }
  }
  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
  all(c) { return this.data[c]; }
  find(c, pred) { return pred ? this.data[c].filter(pred) : [...this.data[c]]; }
  findOne(c, pred) { return this.data[c].find(pred) || null; }
  byId(c, id) { return this.data[c].find((x) => x.id === id) || null; }
  insert(c, obj) { this.data[c].push(obj); this.save(); return obj; }
  update(c, id, patch) {
    const item = this.byId(c, id);
    if (!item) return null;
    Object.assign(item, patch);
    this.save();
    return item;
  }
  remove(c, id) {
    const i = this.data[c].findIndex((x) => x.id === id);
    if (i >= 0) { this.data[c].splice(i, 1); this.save(); }
  }
}

module.exports = { Store, COLLECTIONS };
