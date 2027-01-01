import Link from 'next/link';
import PublicShell from '../components/PublicShell';
import Simulator from '../components/Simulator';
import { getSettingsDirect } from '../src/nextsettings';

export const dynamic = 'force-dynamic';

const FEATURES = [
  ['⬢', 'QRIS Dinamis via BuatQris Resmi', 'Terintegrasi langsung dengan Open API BuatQris (provider yang sama dengan Kayle Pay). Merchant dapat menghubungkan akun BuatQris miliknya sendiri — dana masuk langsung ke saldo BuatQris merchant. Tanpa kredensial terhubung, tidak ada QRIS production yang diterbitkan.'],
  ['⇄', 'Statis → Dinamis Otomatis', 'Admin mengupload QRIS statis (bank/e-wallet). Sistem membuat QRIS dinamis ber-nominal apa pun dari payload EMVCo aslinya — nominal terisi otomatis, pelanggan tinggal scan & bayar.'],
  ['⇄', 'REST API Merchant v1', 'Buat transaksi, cek status, batalkan, saldo & akun lewat API key zbpay_id_test_/zbpay_id_live_, idempotency-key, rate limit, dan signature HMAC opsional.'],
  ['⌘', 'Webhook & Callback Aman', 'Event transaction.* ditandatangani HMAC-SHA256 (t=…,v1=…), timestamp anti-replay, retry exponential backoff, dan riwayat delivery lengkap. Webhook BuatQris diverifikasi dengan signing secret yang benar per transaksi.'],
  ['▦', 'Dashboard Merchant', 'Statistik transaksi harian/mingguan/bulanan dari database PostgreSQL, API keys, webhook, saldo ledger, payout, dan pengajuan akses production.'],
  ['⚖', 'Ledger Double-Entry', 'Pisahkan gross, fee provider, fee ZbPay, dan net. Saldo hanya berasal dari transaksi SUCCESS terkonfirmasi — tidak pernah dari pending.'],
  ['♜', 'Panel Admin Terkontrol', 'Persetujuan merchant & production, manajemen provider/fee, rekonsiliasi ke provider, audit log, dan MFA TOTP wajib untuk administrator.'],
];
const STEPS = [
  ['01', 'Merchant membuat transaksi', 'POST /api/v1/transactions dengan external_id & nominal integer rupiah. Backend memvalidasi merchant, limit, fee, dan idempotency.'],
  ['02', 'BuatQris menerbitkan QRIS', 'ZbPay meminta pembuatan QRIS dinamis ke BuatQris (akun merchant sendiri atau platform). Gambar QR + masa berlaku dikembalikan & disimpan.'],
  ['03', 'Pelanggan membayar', 'Pembeli memindai QRIS di halaman checkout ZbPay. Countdown & polling status berjalan real-time.'],
  ['04', 'Webhook BuatQris terverifikasi', 'BuatQris mengirim notifikasi payment.success; ZbPay memverifikasi signature sha256= HMAC, mencocokkan nominal, dan menolak event is_test pada transaksi live.'],
  ['05', 'Ledger & saldo tercatat', 'Hanya setelah terkonfirmasi: jurnal double-entry mencatat gross, fee provider, fee ZbPay, dan credit ke saldo merchant.'],
  ['06', 'Callback ke merchant', 'Event transaction.success dikirim ke webhook merchant dengan signature — pelanggan tidak perlu menekan tombol apa pun.'],
];
const FAQ = [
  ['Bagaimana cara mulai menerima pembayaran?', 'Daftar sebagai merchant, tunggu verifikasi administrator, hubungkan akun BuatQris Anda di Dashboard → QRIS Account (atau pakai mode platform), lalu buat transaksi pertama. Akses production aktif setelah pengajuan disetujui administrator.'],
  ['Apakah pembayaran bisa ditandai lunas dari frontend?', 'Tidak. Status SUCCESS hanya berasal dari webhook/API server-to-server BuatQris yang terverifikasi signature-nya. Screenshot atau tombol \'saya sudah bayar\' tidak pernah mengubah status.'],
  ['Apa beda sandbox dan production?', 'Sandbox berlabel TEST dengan provider simulasi yang jelas. Production menggunakan BuatQris dengan kredensial asli (mode akun merchant sendiri atau platform) dan data transaksi tidak pernah bercampur antar-environment.'],
  ['Bagaimana webhook merchant diamankan?', 'Setiap delivery ditandatangani HMAC-SHA256 dengan secret webhook merchant (header t=…,v1=…) dan dapat diverifikasi ulang di server Anda.'],
];

export default async function HomePage() {
  const s = await getSettingsDirect();
  const liveActive = s.liveProviderStatus === 'ACTIVE';
  const feePct = s.qrisFeePercent || 0;
  return (
    <PublicShell>
      <section className="hero">
        <div className="container">
          <div className="eyebrow rise">ZbPay by Bimz Studio · Payment Infrastructure</div>
          <h1 className="rise rise-1">One Payment Platform.<br /><span className="grad">Unlimited Possibilities.</span></h1>
          <p className="rise rise-2">Terima pembayaran QRIS nyata melalui BuatQris — API production &amp; sandbox, halaman checkout dinamis, webhook HMAC bertanda tangan, ledger double-entry PostgreSQL, dan dashboard merchant + admin yang lengkap.</p>
          <div className="hero-cta rise rise-3">
            <Link className="btn btn-primary" href="/register">Buat Akun Merchant</Link>
            <Link className="btn" href="/docs">Baca Dokumentasi API</Link>
          </div>
          <div className="mt32 center small muted rise rise-4">
            Sandbox <b style={{ color: 'var(--green)' }}>● TEST aktif</b> &nbsp;·&nbsp; Production QRIS <b style={{ color: liveActive ? 'var(--green)' : 'var(--amber)' }}>● {liveActive ? 'BuatQris aktif' : 'PENDING PROVIDER ACTIVATION'}</b>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 20 }}>
        <div className="container">
          <div className="grid g4">
            <div className="card card-hover center"><div className="stat-num">{feePct}%</div><div className="stat-lbl mt8">Biaya QRIS / transaksi</div></div>
            <div className="card card-hover center"><div className="stat-num">HMAC</div><div className="stat-lbl mt8">Webhook bertanda tangan SHA-256</div></div>
            <div className="card card-hover center"><div className="stat-num">2 Env</div><div className="stat-lbl mt8">Sandbox TEST &amp; Live terpisah ketat</div></div>
            <div className="card card-hover center"><div className="stat-num">PostgreSQL</div><div className="stat-lbl mt8">Database persisten production</div></div>
          </div>
        </div>
      </section>

      <section className="section" id="fitur">
        <div className="container">
          <div className="eyebrow">Fitur Platform</div>
          <h2>Dibangun seperti payment gateway sungguhan</h2>
          <p className="sub">Setiap status pembayaran berasal dari verifikasi server-ke-server BuatQris — bukan tombol konfirmasi pengguna.</p>
          <div className="tile-grid mt32">
            {FEATURES.map(([ic, t, d], i) => (
              <div className="app-tile" key={t}>
                <div className={'tile-ic ' + ['t-yellow', 't-mint', 't-pink', 't-blue'][i % 4]}>{ic}</div>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="cara-kerja" style={{ background: 'rgba(255,255,255,.02)' }}>
        <div className="container">
          <div className="eyebrow">Alur Pembayaran</div>
          <h2>Dari API sampai webhook lunas</h2>
          <div className="grid g3 mt32">
            {STEPS.map(([n, t, d]) => (
              <div className="card card-hover" key={n}>
                <div className="step-num">{n}</div>
                <h3 style={{ margin: '10px 0 8px', fontSize: '1.05rem' }}>{t}</h3>
                <p className="muted small">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="biaya">
        <div className="container">
          <div className="eyebrow">Biaya Transparan</div>
          <h2>Simulasi biaya QRIS</h2>
          <p className="sub">Tarif diambil dari pengaturan server ({feePct}% per transaksi berhasil). Geser untuk simulasi — angka sama dengan yang tercatat di dashboard.</p>
          <Simulator feePct={feePct} fixedFee={s.qrisFixedFee || 0} />
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <div className={`card ${liveActive ? '' : 'alert-warn'}`} style={{ borderWidth: 1 }}>
              <div className="stat-lbl">Status Provider Production</div>
              <h3 style={{ margin: '12px 0 8px' }}>{liveActive ? 'BuatQris production aktif' : 'PENDING PROVIDER ACTIVATION'}</h3>
              <p className="muted small">
                {liveActive
                  ? 'BuatQris terkonfigurasi & aktif. Transaksi live diproses langsung melalui BuatQris — merchant juga dapat menghubungkan akun BuatQris miliknya sendiri di dashboard.'
                  : 'Integrasi resmi BuatQris (provider yang sama dengan Kayle Pay) sudah tertanam: merchant menghubungkan akun BuatQris-nya sendiri di Dashboard → QRIS Account, lalu dana QRIS nyata langsung masuk ke saldo BuatQris merchant tersebut. Mode platform operator aktif setelah administrator mengisi kredensial BuatQris. Tanpa kredensial terhubung, tidak ada QRIS production yang diterbitkan.'}
              </p>
              <Link className="btn btn-sm mt16" href="/docs">Panduan Integrasi</Link>
            </div>
            <div className="faq">
              <div className="eyebrow" style={{ textAlign: 'left' }}>FAQ</div>
              {FAQ.map(([q, a]) => (
                <details key={q}><summary>{q}</summary><p>{a}</p></details>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="section" style={{ textAlign: 'center', paddingTop: 0 }}>
        <div className="container">
          <h2>Siap membangun dengan ZbPay?</h2>
          <p className="sub">Buat akun, verifikasi merchant, hubungkan BuatQris, dan kirim transaksi pertamamu dalam hitungan menit.</p>
          <div className="hero-cta">
            <Link className="btn btn-primary" href="/register">Buat Akun Gratis</Link>
            <Link className="btn" href="/docs">Dokumentasi Developer</Link>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
