# ZbPay by Bimz Studio

**One Payment Platform. Unlimited Possibilities.**

Platform payment gateway produksi: QRIS (via adapter provider berlisensi), REST API merchant (sandbox + production), dashboard merchant, panel admin dengan MFA, webhook HMAC + retry, ledger double-entry, dan audit log.

> **Status integrasi jujur:** Sandbox (TEST) berjalan penuh. QRIS **production** mengalir melalui **BuatQris** (provider yang sama dengan Kayle Pay): merchant menghubungkan akun BuatQris miliknya sendiri (Dashboard → QRIS Account) sehingga dana nyata masuk langsung ke saldo BuatQris merchant, atau administrator mengaktifkan akun BuatQris platform. Sebelum kredensial terhubung, platform menampilkan `PENDING_PROVIDER_ACTIVATION` dan **tidak pernah menerbitkan QRIS palsu**. Lihat `REFERENCE_ANALYSIS.md`.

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
src/providers.js   adapter sandbox + BuatQris (api_create_qris/check_status/withdraw) + http_signed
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

## Integrasi BuatQris — uang nyata (provider yang sama dengan Kayle Pay)

ZbPay terintegrasi langsung dengan **Open API BuatQris** (`https://api.buatqris.site`) — adapter `buatqris` di `src/providers.js`, kontrak persis dokumentasi resmi (form-urlencoded `api_create_qris` / `api_check_status` / `api_withdraw`, webhook `X-BuatQris-Signature: sha256=…`). Ada dua mode uang nyata:

### Mode A — Akun BuatQris milik merchant sendiri (direkomendasikan)
1. Merchant daftar di [app.buatqris.site](https://app.buatqris.site) → **Open API** → salin `Account ID`, `Secret Token` (`sk_live_…`), `Signing Secret`.
2. Di dashboard ZbPay: **QRIS Account** → tempel kredensial → **Uji Koneksi** (membuat transaksi `test=1` di BuatQris) → **Pakai Akun Saya**.
3. Daftarkan callback di dashboard BuatQris: `POST [base-url-zbpay]/api/v1/webhooks/provider/buatqris`.
4. Transaksi live merchant dibuat **dengan kredensial merchant itu sendiri** → pembayaran QRIS nyata **langsung masuk saldo BuatQris merchant** (dipotong fee BuatQris di sana). ZbPay mencatat transaksi + ledger mirror dari `credit_amount`, lalu meneruskan event ke webhook merchant. Fee platform ZbPay = Rp0 pada mode ini. Penarikan dana dilakukan merchant dari dashboard BuatQris-nya.

### Mode B — Akun platform ZbPay (operator)
1. Admin isi kredensial BuatQris operator di **Admin → Payment Providers** (provider ter-seed `buatqris`), atau env `ZBpay_BUATQRIS_*` + `ZBpay_BUATQRIS_ENABLED=1`. Aktifkan + jadikan primary.
2. Dana masuk saldo BuatQris platform. Jurnal: gross → merchant net (setelah fee ZbPay, default 1,5%) + fee income; `admin_fee` BuatQris dari webhook dicatat sebagai biaya provider.
3. Payout merchant dijalankan ZbPay via `api_withdraw` BuatQris ke rekening merchant (butuh `supportsPayout` aktif); status final dari webhook `withdrawal.approved/rejected` (ditolak → jurnal reversal mengembalikan saldo ledger).

Pengaman yang berlaku di kedua mode: signature webhook diverifikasi dengan signing secret yang sesuai per transaksi, event `is_test` **ditolak** untuk transaksi live, nominal webhook wajib sama dengan tagihan, dan redelivery webhook idempotent. `api_check_status` dibatasi BuatQris 1×/20detik/transaksi — dipakai hanya untuk rekonsiliasi admin (dengan cache 19 detik).

## QRIS statis → dinamis (mode admin)

Selain BuatQris, administrator dapat mengupload **QRIS statis** miliknya (bank/e-wallet apa pun, satu akun per QRIS statis) di **Admin → QRIS Statis → Dinamis**. Sistem mengubah payload EMVCo statis menjadi QRIS dinamis (`01`="12", nominal sebagai tag 54, CRC16 dihitung ulang — modul `src/qris.js`) sehingga pelanggan membayar tepat sebesar tagihan. Ada juga halaman **test-convert** untuk mencoba konversi dengan nominal bebas sebelum disimpan.

- Prioritas provider live: akun BuatQris merchant sendiri → BuatQris platform / provider http_signed terkonfigurasi → pool QRIS statis admin.
- Pembayaran masuk ke akun bank/e-wallet **pemilik QRIS statis** yang dipakai (rotasi least-used antar-akun). Saldo setiap merchant tetap dicatat terpisah di ledger ZbPay.
- QRIS statis **tidak memiliki webhook**, jadi status lunas tidak dapat dideteksi otomatis: admin memeriksa mutasi pada akun pemilik QRIS lalu menekan **Konfirmasi Diterima** (detail transaksi) — pembayaran tidak pernah dapat dikonfirmasi oleh pembeli sendiri. Semua konfirmasi tercatat di audit log, lalu ledger diposting dan webhook merchant `transaction.success` dikirim.
- Payout pada mode ini bersifat manual: merchant mengajukan penarikan ke GoPay/Dana/ShopeePay/OVO/rekeningnya, admin mentransfer nyata lalu menandai selesai di **Admin → Payout** (referensi transfer tercatat).
- Batas nominal per QRIS mengikuti standar EMVCo tag 54 (maks. 13 digit, Rp9.999.999.999.999).
- API key merchant kini berformat `zbpay_id_test_<acak>` / `zbpay_id_live_<acak>` (format lama `zbpay_test_`/`zbpay_live_` tetap diterima parser).

## Menghubungkan provider QRIS resmi lain (http_signed)

Admin → **Payment Providers** → tambah provider:

- `baseUrl`, `createPath` (default `/transactions`), `statusPath` (`/transactions/{ref}`), `pingPath` (`/ping`)
- kredensial API key/secret + webhook secret (terenkripsi at-rest, tidak pernah tampil lagi)
- tandai primary + enabled → status `ACTIVE`

Kontrak adapter:

- **Buat transaksi:** `POST {baseUrl}{createPath}` body `{transaction_id, merchant_ref, external_id, amount, method, description, callback_url, expires_at}` header `Authorization: Bearer <apiKey>` + `X-Zbpay-Signature: t=…,v1=HMAC(secret, t.body)`. Respons JSON harus berisi `reference` dan salah satu `qr_string` / `qr_image_url` / `checkout_url` (di `data` atau root).
- **Status:** `GET {baseUrl}{statusPath}` dengan `{ref}` diganti provider reference → `{status, amount?, paid_at?}`.
- **Webhook masuk:** daftarkan di provider: `POST {ZBpay_BASE_URL}/api/v1/webhooks/provider/<kode>` body `{event_id, transaction_id, status, amount, paid_at}` header `X-Zbpay-Signature: t=…,v1=HMAC(webhookSecret, t.rawBody)` (toleransi 5 menit). Status diterima: `paid/success/settlement`, `failed/denied`, `expired`, `cancelled`, `refunded`.
- **Payout** (opsional): `POST {baseUrl}/payouts` body `{payout_id, amount, bank_name, account_number, account_name, callback_url}` bila provider mendukungnya (`supportsPayout`).

## Next.js v2 + PostgreSQL

Frontend kini **Next.js 15 App Router** (`app/`, `components/`) dengan desain **iOS frosted glass** — animasi hanya pada `transform`/`opacity` (GPU-composited, tanpa animasi layout/`backdrop-filter`) agar mulus di layar 120Hz. Backend engine lama tetap dipakai apa adanya di balik catch-all route `app/api/[...path]/route.js` yang me-bridge ke `src/app.js` (cookie, CSRF, raw-body signature tetap utuh). Legacy server tetap bisa dijalankan dengan `npm run start:legacy`.

Persistensi memakai **PostgreSQL via `DATABASE_URL`** (mis. Aiven): saat env terisi, `src/store.js` memuat dokumen dari tabel `zbpay_documents` (JSONB) dan menulis balik secara terjadwal (write-through 200ms debounce) pada setiap mutasi. DDL relasional lengkap tetap tersedia di `db/schema.postgres.sql` untuk migrasi query-level bertahap. Tanpa `DATABASE_URL`, store file lokal (`./data`) dipakai sebagai fallback development — termasuk fallback otomatis bila Postgres tidak terjangkau.

```bash
npm install
npm run build
DATABASE_URL='postgresql://user:pass@host:port/db?sslmode=require' npm start
```

Jangan pernah menaruh `DATABASE_URL` berisi password asli ke repo — isi hanya melalui env/secret manager, dan rotasikan kredensial bila pernah terekspos.

## Deployment

- **Long-running (direkomendasikan):** `npm start` / Docker (`docker compose up`) di VPS/VM apa pun — Next.js standalone (`output:'standalone'`, lihat `Dockerfile`) + Postgres via `DATABASE_URL`. Background sweep (expired + webhook retry) berjalan sebagai worker internal engine.
- **Vercel:** hubungkan repo dari dashboard Vercel (GitHub Login Connection) lalu deploy branch ini; set env `DATABASE_URL` (Postgres), `ZBpay_ENCRYPTION_KEY`, dan `ZBpay_BASE_URL`. Tanpa koneksi GitHub di Vercel, deploy hanya bisa manual via CLI/`vercel deploy`.
- Set `ZBpay_BASE_URL` ke domain publik HTTPS Anda dan `ZBpay_ENCRYPTION_KEY` dari secret manager. Jangan pernah menaruh kredensial provider/DB di repo.

## Keamanan ringkas

Scrypt password hashing · sesi server-side HttpOnly + CSRF token · rate-limit auth & API · security headers + CSP · MFA TOTP wajib admin · RBAC merchant/admin · API secret ter-hash & terenkripsi · webhook/provider signature HMAC + anti-replay · kredensial provider AES-256-GCM at-rest · audit log append-only untuk aksi sensitif · maintenance mode · `npm test` mencakup uji permission, signature, idempotency, CSRF, dan MFA.
