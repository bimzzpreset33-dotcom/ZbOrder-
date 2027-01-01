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
  'payment_providers', 'provider_events', 'webhooks', 'webhook_deliveries', 'static_qris_accounts',
  'ledger_accounts', 'ledger_entries', 'payouts', 'fee_settings',
  'admin_audit_logs', 'notifications', 'system_settings', 'sessions',
  'support_tickets', 'password_resets',
];

class Store {
  constructor(dataDir) {
    this.dir = dataDir || process.env.ZBpay_DATA_DIR || './data';
    this.pgUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
    this.pgMode = !!this.pgUrl;
    this.pool = null;
    this._persistTimer = null;
    this.readyPromise = this.pgMode ? this.initPostgres() : Promise.resolve();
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
    if (this.pgMode) { this.schedulePersist(); return; }
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
  /* ---------- PostgreSQL persistence (DATABASE_URL) ----------
   * The domain layer works on synchronous in-memory collections; this adapter
   * loads the full document from Postgres on boot and writes it back
   * (debounced write-through) on every mutation. The relational DDL for a
   * query-level migration lives in db/schema.postgres.sql. */
  async initPostgres() {
    let Pool;
    try { ({ Pool } = require('pg')); }
    catch (e) { console.error('[zbpay] DATABASE_URL diset tetapi driver pg tidak tersedia, fallback ke file store:', e.message); this.pgMode = false; return; }
    try {
      const needsSsl = /sslmode=require/i.test(this.pgUrl) || /aivencloud\.com/i.test(this.pgUrl);
      let connStr = this.pgUrl;
      if (needsSsl) {
        try { const u = new URL(this.pgUrl); u.searchParams.delete('sslmode'); connStr = u.toString(); } catch {}
      }
      this.pool = new Pool({ connectionString: connStr, ssl: needsSsl ? { rejectUnauthorized: false } : undefined, max: 5 });
      await this.pool.query(`CREATE TABLE IF NOT EXISTS zbpay_documents (id INTEGER PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
      const res = await this.pool.query('SELECT data FROM zbpay_documents WHERE id = 1');
      if (res.rows.length && res.rows[0].data) {
        const parsed = typeof res.rows[0].data === 'string' ? JSON.parse(res.rows[0].data) : res.rows[0].data;
        for (const c of COLLECTIONS) if (Array.isArray(parsed[c])) this.data[c] = parsed[c];
        console.log('[zbpay] PostgreSQL connected — document store dimuat dari DATABASE_URL.');
      } else {
        await this.persistNow();
        console.log('[zbpay] PostgreSQL connected — store awal ditulis ke DATABASE_URL.');
      }
    } catch (e) {
      console.error('[zbpay] Gagal terhubung ke PostgreSQL, fallback ke file store:', e.message);
      this.pgMode = false;
      if (this.pool) { this.pool.end().catch(() => {}); this.pool = null; }
    }
  }
  schedulePersist() {
    if (!this.pool) return; // initPostgres persists once ready
    if (this._persistTimer) return;
    this._persistTimer = setTimeout(() => {
      this._persistTimer = null;
      this.persistNow().catch((e) => console.error('[zbpay] persist ke PostgreSQL gagal:', e.message));
    }, 200);
    if (this._persistTimer.unref) this._persistTimer.unref();
  }
  async persistNow() {
    if (!this.pool) return;
    await this.pool.query(
      'INSERT INTO zbpay_documents (id, data, updated_at) VALUES (1, $1::jsonb, now()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()',
      [JSON.stringify(this.data)]
    );
  }
  async flushPersist() {
    if (this._persistTimer) { clearTimeout(this._persistTimer); this._persistTimer = null; }
    if (this.pgMode && this.pool) await this.persistNow();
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
