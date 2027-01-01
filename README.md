# ZbPay by Bimz Studio

**One Payment Platform. Unlimited Possibilities.**

Platform payment gateway produksi: QRIS (via adapter provider berlisensi), REST API merchant (sandbox + production), dashboard merchant, panel admin dengan MFA, webhook HMAC + retry, ledger double-entry, dan audit log.

> **Status integrasi jujur:** Sandbox (TEST) berjalan penuh. QRIS **production** hanya diterbitkan setelah administrator mengonfigurasi & mengaktifkan provider pembayaran berlisensi yang resmi (onboarding & persetanganan kontrak dilakukan di luar scope kode). Sebelum itu platform menampilkan `PENDING_PROVIDER_ACTIVATION` dan **tidak pernah menerbitkan QRIS palsu**. Lihat `REFERENCE_ANALYSIS.md`.

## Menjalankan

```bash
npm start            # http://localhost:3000
npm test             # E2E suite (59 assertions): auth, MFA, approval, API key,
                     # sandbox + live-adapter flow, webhook signature,
                     # idempotency, ledger, persistence across restart
```

Tanpa dependensi runtime — hanya Node.js ≥18 (≥22 disarankan). Konfigurasi lewat environment variable (lihat `.env.example`):

| Variable | Keterangan |
|---|---|
| `PORT` / `HOST` | Bind server (default `3000` / `0.0.0.0`) |
| `ZBpay_BASE_URL` | URL publik deployment (checkout link + callback provider) |
| `ZBpay_DATA_DIR` | Direktori store persisten (default `./data`) |
| `ZBpay_ADMIN_EMAIL` / `ZBpay_ADMIN_PASSWORD` | Admin awal (boot pertama). Tanpa password env, password default `AdminZbpay123!` dibuat dan **wajib diganti** saat login pertama |
| `ZBpay_ENCRYPTION_KEY` | Kunci 32-byte AES-256-GCM untuk kredensial provider at-rest (hex 64 / base64). Tanpa ini, keyfile dibuat di data dir (mode dev) |
| `ZBpay_DEFAULT_RATE_LIMIT` | Default request/menit per API key (60) |

**Login admin pertama:** `admin@zbpay.id` / `AdminZbpay123!` → ganti password → setup MFA TOTP (panel admin terkunci sampai MFA aktif).

## Arsitektur

```
public/            SPA (landing, auth, checkout, /docs, dashboard merchant, admin)
src/server.js      server long-running + background workers (expiry sweeper, webhook retry)
src/app.js         router, auth, CSRF, rate-limit, security headers, static serving
src/routes/        auth.js · merchant.js · v1.js (REST API) · admin.js · public.js
src/domain.js      settings, fee engine, ledger double-entry, lifecycle transaksi
src/providers.js   adapter sandbox + http_signed, inbound webhook processing
src/dispatch.js    outbound webhook merchant: HMAC + exponential backoff
src/security.js    scrypt password, AES-GCM credential encryption, TOTP MFA
src/store.js       store persisten (atomik) — koleksi mirror tabel db/schema.postgres.sql
api/index.js       entry Vercel serverless (worker jalan lazy per-request)
```

### Persistensi & database

Runtime saat ini memakai document store JSON atomik di `ZBpay_DATA_DIR` (terbukti persisten lintas restart lewat E2E) — cocok untuk single-instance. Skema relasional PostgreSQL lengkap (semua tabel brief: users, merchants, api_keys, transactions, payment_providers, ledger_* , webhooks, payouts, fee_settings, admin_audit_logs, sessions, dst. — dengan FK, unique idempotency index, dan index operasional) tersedia di **`db/schema.postgres.sql`** dan terpasang otomatis di `docker-compose.yml` untuk jalur deployment Postgres.

## Alur uang (production-safe)

1. Merchant membuat transaksi (dashboard / `POST /api/v1/transactions`, API-key auth + idempotency).
2. Backend memvalidasi merchant ACTIVE, environment, limit & fee; meminta QRIS ke provider aktif.
3. Pelanggan membayar di `/checkout/:id` (polling status + countdown).
4. Provider mengirim webhook → ZbPay memverifikasi **signature HMAC + timestamp** dan **nominal**, memproses **idempotent** per `event_id`.
5. Hanya lalu status menjadi `SUCCESS`: jurnal ledger double-entry (Dr provider-receivable gross / Cr merchant-available net / Cr fee-income), notifikasi, dan callback webhook merchant (`transaction.success`, HMAC, retry backoff).
6. **Tidak ada** jalur frontend/admin untuk menandai lunas. Admin hanya dapat **rekonsiliasi** (bertanya ke provider).

Sandbox memakai jalur yang sama persis, tetapi pembayaran disimulasikan lewat endpoint khusus sandbox yang **menolak transaksi live** (`SANDBOX_ONLY`) dan selalu dilabeli TEST.

## Menghubungkan provider QRIS resmi (http_signed)

Admin → **Payment Providers** → tambah provider:

- `baseUrl`, `createPath` (default `/transactions`), `statusPath` (`/transactions/{ref}`), `pingPath` (`/ping`)
- kredensial API key/secret + webhook secret (terenkripsi at-rest, tidak pernah tampil lagi)
- tandai primary + enabled → status `ACTIVE`

Kontrak adapter:

- **Buat transaksi:** `POST {baseUrl}{createPath}` body `{transaction_id, merchant_ref, external_id, amount, method, description, callback_url, expires_at}` header `Authorization: Bearer <apiKey>` + `X-Zbpay-Signature: t=…,v1=HMAC(secret, t.body)`. Respons JSON harus berisi `reference` dan salah satu `qr_string` / `qr_image_url` / `checkout_url` (di `data` atau root).
- **Status:** `GET {baseUrl}{statusPath}` dengan `{ref}` diganti provider reference → `{status, amount?, paid_at?}`.
- **Webhook masuk:** daftarkan di provider: `POST {ZBpay_BASE_URL}/api/v1/webhooks/provider/<kode>` body `{event_id, transaction_id, status, amount, paid_at}` header `X-Zbpay-Signature: t=…,v1=HMAC(webhookSecret, t.rawBody)` (toleransi 5 menit). Status diterima: `paid/success/settlement`, `failed/denied`, `expired`, `cancelled`, `refunded`.
- **Payout** (opsional): `POST {baseUrl}/payouts` body `{payout_id, amount, bank_name, account_number, account_name, callback_url}` bila provider mendukungnya (`supportsPayout`).

## Deployment

- **Long-running (direkomendasikan):** `npm start` / Docker (`docker compose up`) di VPS/VM apa pun — background sweep (expired + webhook retry) berjalan sebagai worker internal. Domain HTTPS terpisah untuk API adalah pola yang benar.
- **Vercel:** terhubung untuk preview/serverless via `vercel.json` + `api/index.js`. Catatan: filesystem serverless bersifat ephemeral — set `ZBpay_DATA_DIR=/tmp/zbpay-data` (default entry) dan sadari data dapat hilang antar-deploy; untuk produksi gunakan host long-running + Postgres (`db/schema.postgres.sql`).
- Set `ZBpay_BASE_URL` ke domain publik HTTPS Anda dan `ZBpay_ENCRYPTION_KEY` dari secret manager. Jangan pernah menaruh kredensial provider/DB di repo.

## Keamanan ringkas

Scrypt password hashing · sesi server-side HttpOnly + CSRF token · rate-limit auth & API · security headers + CSP · MFA TOTP wajib admin · RBAC merchant/admin · API secret ter-hash & terenkripsi · webhook/provider signature HMAC + anti-replay · kredensial provider AES-256-GCM at-rest · audit log append-only untuk aksi sensitif · maintenance mode · `npm test` mencakup uji permission, signature, idempotency, CSRF, dan MFA.
