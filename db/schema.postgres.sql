-- ZbPay by Bimz Studio — PostgreSQL production schema
-- Monetary amounts: BIGINT integer rupiah (never floating point).
-- The runnable app currently persists via the document store in src/store.js
-- (collections mirror these tables 1:1). Use this DDL for the PostgreSQL
-- deployment path (see docker-compose.yml): each collection maps to the
-- table below with the same ids/timestamps.

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('merchant','admin')),
  status        TEXT NOT NULL DEFAULT 'active',
  mfa_enabled   BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret_enc TEXT NOT NULL DEFAULT '',
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS merchants (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES users(id),
  business_name      TEXT NOT NULL,
  legal_name         TEXT NOT NULL DEFAULT '',
  email              TEXT NOT NULL,
  phone              TEXT NOT NULL DEFAULT '',
  category           TEXT NOT NULL DEFAULT '',
  website            TEXT NOT NULL DEFAULT '',
  address            TEXT NOT NULL DEFAULT '',
  status             TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','SUSPENDED')),
  verification_status TEXT NOT NULL DEFAULT 'PENDING',
  production_status  TEXT NOT NULL DEFAULT 'NOT_REQUESTED' CHECK (production_status IN ('NOT_REQUESTED','PENDING','UNDER_REVIEW','APPROVED','REJECTED','SUSPENDED')),
  production_reason  TEXT NOT NULL DEFAULT '',
  production_decided_by TEXT,
  production_requested_at TIMESTAMPTZ,
  per_txn_limit      BIGINT NOT NULL DEFAULT 0,
  daily_limit        BIGINT NOT NULL DEFAULT 0,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_merchants_status ON merchants(status);
CREATE INDEX IF NOT EXISTS idx_merchants_production ON merchants(production_status);

CREATE TABLE IF NOT EXISTS api_keys (
  id               TEXT PRIMARY KEY,
  merchant_id      TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  user_id          TEXT REFERENCES users(id),
  label            TEXT NOT NULL DEFAULT '',
  env              TEXT NOT NULL CHECK (env IN ('test','live')),
  key_id           TEXT NOT NULL,
  api_key_hash     TEXT NOT NULL,
  secret_hash      TEXT NOT NULL,
  secret_enc       TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'active',
  ip_whitelist     TEXT[] NOT NULL DEFAULT '{}',
  permissions      TEXT[] NOT NULL DEFAULT '{}',
  rate_limit_per_min INT NOT NULL DEFAULT 60,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at     TIMESTAMPTZ,
  last_ip          TEXT NOT NULL DEFAULT '',
  UNIQUE (env, key_id)
);

CREATE TABLE IF NOT EXISTS payment_providers (
  id                TEXT PRIMARY KEY,
  code              TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  adapter_type      TEXT NOT NULL CHECK (adapter_type IN ('sandbox','http_signed')),
  env               TEXT NOT NULL CHECK (env IN ('test','live')),
  enabled           BOOLEAN NOT NULL DEFAULT FALSE,
  is_primary        BOOLEAN NOT NULL DEFAULT FALSE,
  is_fallback        BOOLEAN NOT NULL DEFAULT FALSE,
  supports_payout   BOOLEAN NOT NULL DEFAULT FALSE,
  base_url          TEXT NOT NULL DEFAULT '',
  api_key_enc       TEXT NOT NULL DEFAULT '',
  secret_enc        TEXT NOT NULL DEFAULT '',
  webhook_secret_enc TEXT NOT NULL DEFAULT '',
  create_path       TEXT NOT NULL DEFAULT '',
  status_path       TEXT NOT NULL DEFAULT '',
  ping_path         TEXT NOT NULL DEFAULT '',
  last_test_at      TIMESTAMPTZ,
  last_test_result  TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS transactions (
  id             TEXT PRIMARY KEY,
  merchant_id    TEXT NOT NULL REFERENCES merchants(id),
  external_id    TEXT,
  idempotency_key TEXT,
  amount         BIGINT NOT NULL CHECK (amount > 0),
  fee            BIGINT NOT NULL DEFAULT 0,
  net_amount     BIGINT NOT NULL,
  method         TEXT NOT NULL DEFAULT 'QRIS',
  env            TEXT NOT NULL CHECK (env IN ('test','live')),
  status         TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SUCCESS','FAILED','EXPIRED','CANCELLED','REFUNDED')),
  provider_code  TEXT NOT NULL REFERENCES payment_providers(code),
  provider_ref   TEXT,
  qr_payload     TEXT,
  qr_image_url   TEXT,
  description    TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL,
  paid_at        TIMESTAMPTZ,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, external_id, env),
  UNIQUE (merchant_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_tx_merchant_status ON transactions(merchant_id, status);
CREATE INDEX IF NOT EXISTS idx_tx_status_expires ON transactions(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_tx_provider_ref ON transactions(provider_code, provider_ref);

CREATE TABLE IF NOT EXISTS provider_events (
  id             TEXT PRIMARY KEY,
  provider_code  TEXT NOT NULL,
  event_id       TEXT NOT NULL,
  transaction_id TEXT REFERENCES transactions(id),
  status_raw     TEXT NOT NULL DEFAULT '',
  result         TEXT NOT NULL DEFAULT 'processed',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider_code, event_id)
);

CREATE TABLE IF NOT EXISTS webhooks (
  id          TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  secret_enc  TEXT NOT NULL,
  events      TEXT[] NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL DEFAULT 'active',
  description TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id              TEXT PRIMARY KEY,
  webhook_id      TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  merchant_id     TEXT NOT NULL REFERENCES merchants(id),
  event           TEXT NOT NULL,
  payload         JSONB NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending',
  attempts        INT NOT NULL DEFAULT 0,
  last_status_code INT,
  last_response   TEXT NOT NULL DEFAULT '',
  next_retry_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_whd_due ON webhook_deliveries(status, next_retry_at);

CREATE TABLE IF NOT EXISTS ledger_accounts (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL,
  merchant_id TEXT REFERENCES merchants(id),
  currency    TEXT NOT NULL DEFAULT 'IDR',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id            TEXT PRIMARY KEY,
  journal_id    TEXT NOT NULL,
  type          TEXT NOT NULL,
  transaction_id TEXT,
  merchant_id   TEXT REFERENCES merchants(id),
  account_code  TEXT NOT NULL REFERENCES ledger_accounts(code),
  debit         BIGINT NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit        BIGINT NOT NULL DEFAULT 0 CHECK (credit >= 0),
  currency      TEXT NOT NULL DEFAULT 'IDR',
  description   TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ledger_journal ON ledger_entries(journal_id);
CREATE INDEX IF NOT EXISTS idx_ledger_merchant ON ledger_entries(merchant_id, created_at);
-- Idempotency guard: at most one success journal per transaction.
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_success ON ledger_entries(transaction_id) WHERE type = 'PAYMENT_SUCCESS';

CREATE TABLE IF NOT EXISTS payouts (
  id                  TEXT PRIMARY KEY,
  merchant_id         TEXT NOT NULL REFERENCES merchants(id),
  amount              BIGINT NOT NULL CHECK (amount > 0),
  bank_name           TEXT NOT NULL,
  account_name        TEXT NOT NULL,
  account_number_enc  TEXT NOT NULL,
  account_number_last4 TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'PENDING_PROVIDER',
  provider_code       TEXT,
  provider_ref        TEXT,
  note                TEXT NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at        TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS fee_settings (
  id          TEXT PRIMARY KEY,
  method      TEXT NOT NULL,
  env         TEXT NOT NULL,
  percent_bps INT NOT NULL DEFAULT 0,
  fixed_fee   BIGINT NOT NULL DEFAULT 0,
  min_fee     BIGINT NOT NULL DEFAULT 0,
  max_fee     BIGINT NOT NULL DEFAULT 0,
  min_txn     BIGINT NOT NULL DEFAULT 0,
  max_txn     BIGINT NOT NULL DEFAULT 0,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS api_logs (
  id          TEXT PRIMARY KEY,
  merchant_id TEXT REFERENCES merchants(id),
  api_key_id  TEXT REFERENCES api_keys(id),
  method      TEXT NOT NULL,
  path        TEXT NOT NULL,
  status      INT NOT NULL DEFAULT 200,
  ip          TEXT NOT NULL DEFAULT '',
  duration_ms INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_apilogs_merchant ON api_logs(merchant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id            TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_email   TEXT NOT NULL DEFAULT '',
  action        TEXT NOT NULL,
  target        TEXT NOT NULL DEFAULT '',
  details       JSONB NOT NULL DEFAULT '{}',
  ip            TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  merchant_id TEXT REFERENCES merchants(id),
  type        TEXT NOT NULL,
  title       TEXT NOT NULL,
  message     TEXT NOT NULL DEFAULT '',
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS system_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL DEFAULT 'session',
  csrf_token  TEXT NOT NULL DEFAULT '',
  ip          TEXT NOT NULL DEFAULT '',
  user_agent  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id),
  merchant_id TEXT REFERENCES merchants(id),
  subject     TEXT NOT NULL,
  message     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'OPEN',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS password_resets (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
