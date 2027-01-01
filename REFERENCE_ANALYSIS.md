# Analisis Website Referensi — Kayle.Cloud (kayle-cloud.biz.id)

> Metode: hanya halaman publik yang dapat diakses secara sah (landing page).
> Tidak dilakukan bypass autentikasi, pengambilan kredensial, atau akses data pribadi.
> Halaman dashboard di balik login **tidak** dapat diamati; mekanisme internalnya
> tidak dikarang — ZbPay mengadopsinya dari pola publik yang terlihat + standar
> integrasi payment gateway yang berlaku umum.

## Yang teramati dari halaman publik Kayle.Cloud

- **Posisi produk**: "Gateway AI + Pembayaran QRIS" — satu platform berisi AI gateway kompatibel OpenAI (rotasi key Groq/Gemini/Cloudflare/OpenRouter/Mistral) **dan** Kayle Pay (payment gateway QRIS).
- **Kayle Pay** dipasarkan sebagai: API server-ke-server + halaman bayar, QRIS melalui **BuatQris**, webhook bertanda tangan HMAC, mode test & live terpisah, saldo dapat ditarik ke rekening terdaftar di dashboard, tarif **1,5% per transaksi lunas**, tanpa biaya bulanan.
- **Integritas webhook**: contoh kode publik menunjukkan format header
  `X-KaylePay-Signature: t=...,v1=...` dengan `hmacSHA256(secret, t + "." + rawBody)` dan penolakan signature yang tidak cocok / terlalu lama.
- **API key**: satu key `sk-kcd-...` dari dashboard dipakai sebagai Bearer token; key asli provider AI tidak pernah dipegang pengguna. Key disimpan sebagai hash (klaim FAQ), login memakai kode verifikasi email, dan endpoint memiliki rate limit berlapis (contoh kuota publik: 30 request/menit per key pada tier free).
- **Simulator fee** di landing mengambil tarif langsung dari pengaturan server agar hasil simulasi sama dengan yang tercatat di dashboard (pola yang baik — diadopsi ZbPay).
- **Alur publik**: buat akun gratis → aktifkan Kayle Pay di dashboard → buat tagihan lewat API/tautan pembayaran → pembeli membayar via QRIS → pemilik menerima webhook saat lunas.

## Yang tidak dapat diakses (tidak dikarang)

- Interior dashboard Kayle Pay (transaksi, saldo, penarikan, pengaturan webhook): berada di balik autentikasi → tidak diamati.
- Kontrak API BuatQris secara verbatim: tidak dipublikasikan di landing → ZbPay **tidak mengarang** integrasi vendor spesifik.

## Keputusan adopsi untuk ZbPay

| Pola referensi | Implementasi ZbPay |
|---|---|
| Webhook HMAC `t=…,v1=…` atas `t.rawBody` | Sama persis untuk webhook keluar merchant & masuk provider (`src/dispatch.js`, `src/providers.js`), toleransi replay 5 menit |
| Mode test/live terpisah | Environment `test`/`live` ketat di transaksi, API key, dan fee setting; tidak pernah bercampur |
| Fee QRIS 1,5% dari pengaturan server | Default fee setting 150 bps (dapat diubah admin, tercatat audit); simulator landing membaca tarif server yang sama |
| API key disimpan ter-hash, ditampilkan sekali | `zbpay_test_/zbpay_live_` + `zbsec_…`; secret disimpan scrypt-hash + terenkripsi at-rest untuk verifikasi signature, hanya tampil saat pembuatan |
| Rate limit per key | Default 60 req/menit/key, dapat diatur per key & global oleh admin |
| Saldo dapat ditarik | Ledger double-entry; payout hanya via provider yang mendukungnya, selain itu status `PENDING_PROVIDER` (dana tidak dipindahkan) |
| QRIS via provider pihak ketiga | Arsitektur adapter: `sandbox` (TEST, jelas dilabeli) + `http_signed` generik untuk provider berlisensi. Tanpa onboarding provider resmi, status live = `PENDING_PROVIDER_ACTIVATION` — **tidak ada QRIS palsu** |

## Perbedaan yang disengaja

- ZbPay adalah **payment gateway murni** (sesuai brief): tidak menyertakan AI gateway.
- Status `SUCCESS` hanya dari webhook/API server-to-server provider terverifikasi — tidak ada jalur konfirmasi dari frontend/screenshot, termasuk di panel admin (hanya rekonsiliasi ke provider).
