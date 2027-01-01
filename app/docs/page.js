import Link from 'next/link';
import PublicShell from '../../components/PublicShell';
import CodeBlock from '../../components/CodeBlock';

const CREATE = `curl -X POST https://DOMAINANDA/api/v1/transactions \\
  -H "Authorization: Bearer zbpay_id_live_..." \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: order-1742-001" \\
  -d '{
    "external_id": "order-1742",
    "amount": 50000,
    "method": "QRIS",
    "description": "Pembayaran order #1742",
    "callback_url": "https://merchant.example/webhook"
  }'`;

const RESPONSE = `{
  "success": true,
  "data": {
    "transaction_id": "txn_...",
    "external_id": "order-1742",
    "amount": 50000,
    "payable_amount": 50000,
    "method": "QRIS",
    "status": "PENDING",
    "env": "live",
    "provider_mode": "own_account | platform_account",
    "qr_url": "https://api.buatqris.site/...",
    "checkout_url": "/checkout/txn_...",
    "expires_at": "2026-01-01T10:15:00.000Z"
  }
}`;

const WEBHOOK_VERIFY = `// Verifikasi signature webhook ZbPay (Node.js)
const crypto = require('crypto');
function verify(rawBody, signatureHeader, secret) {
  const parts = Object.fromEntries(signatureHeader.split(',').map(s => s.split('=')));
  const expected = crypto.createHmac('sha256', secret)
    .update(parts.t + '.' + rawBody).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
}
// header: X-ZbPay-Signature: t=<unix>,v1=<hmac-sha256 hex>
// payload: { event: "transaction.success", data: { transaction_id, external_id, amount, status } }`;

export default function DocsPage() {
  return (
    <PublicShell>
      <div className="container" style={{ paddingTop: 150, paddingBottom: 80 }}>
        <div className="docs-layout">
          <aside className="docs-nav">
            <Link href="#mulai">Mulai</Link>
            <Link href="#auth">Autentikasi</Link>
            <Link href="#buat-transaksi">Buat Transaksi</Link>
            <Link href="#status">Status &amp; Batal</Link>
            <Link href="#webhook">Webhook</Link>
            <Link href="#buatqris">Mode BuatQris</Link>
            <Link href="#error">Error</Link>
          </aside>
          <div className="docs-body">
            <h1 style={{ fontSize: '2rem', fontWeight: 800, letterSpacing: '-.02em' }}>Dokumentasi API</h1>
            <p className="muted mt8">ZbPay by Bimz Studio — base URL mengikuti domain deployment Anda. Semua nominal dalam <b>integer rupiah</b>. Lingkungan <span className="mono">test</span> (sandbox) dan <span className="mono">live</span> (production) terpisah ketat.</p>

            <h3 id="mulai">Mulai</h3>
            <p>1) Daftar merchant &amp; tunggu verifikasi administrator. 2) Hubungkan akun BuatQris Anda di Dashboard → QRIS Account (mode own-account) atau minta administrator mengaktifkan mode platform. 3) Buat API key di Dashboard → API Keys. 4) Uji di sandbox (<span className="mono">zbpay_id_test_…</span>) sebelum live (<span className="mono">zbpay_id_live_…</span>).</p>

            <h3 id="auth">Autentikasi</h3>
            <p>Gunakan header <span className="kbd">Authorization: Bearer zbpay_id_test_…</span> atau <span className="kbd">zbpay_id_live_…</span>. Secret hanya ditampilkan sekali saat pembuatan — simpan di server Anda, jangan pernah di frontend publik. Tambahkan header <span className="kbd">Idempotency-Key</span> pada pembuatan transaksi agar retry aman.</p>

            <h3 id="buat-transaksi">Buat transaksi QRIS</h3>
            <p><span className="kbd">POST /api/v1/transactions</span> — body: <span className="mono">external_id</span> (unik di merchant Anda), <span className="mono">amount</span> integer rupiah, <span className="mono">method</span> = <span className="mono">"QRIS"</span>, <span className="mono">description</span> opsional, <span className="mono">callback_url</span> opsional.</p>
            <CodeBlock code={CREATE} />
            <p className="mt16">Respons (potongan):</p>
            <CodeBlock code={RESPONSE} />
            <p className="mt8">Tampilkan <span className="mono">qr_url</span> sebagai QRIS dinamis, atau arahkan pelanggan ke <span className="mono">checkout_url</span>. Status akhir <b>tidak pernah</b> ditentukan browser — hanya webhook terverifikasi.</p>

            <h3 id="status">Cek status &amp; batalkan</h3>
            <p><span className="kbd">GET /api/v1/transactions/:id</span> — status saat ini (<span className="mono">PENDING, SUCCESS, FAILED, EXPIRED, CANCELLED</span>). <span className="kbd">POST /api/v1/transactions/:id/cancel</span> — batalkan transaksi pending. <span className="kbd">GET /api/v1/balance</span> — saldo ledger merchant (available, pending, paid-out).</p>

            <h3 id="webhook">Webhook merchant</h3>
            <p>Event: <span className="mono">transaction.pending, transaction.success, transaction.failed, transaction.expired</span>. Setiap delivery membawa header <span className="kbd">X-ZbPay-Signature: t=…,v1=…</span> (HMAC-SHA256 atas <span className="mono">t + "." + rawBody</span> dengan webhook secret Anda) dan di-retry hingga 5× dengan exponential backoff. Balas HTTP 200 hanya setelah memproses.</p>
            <CodeBlock code={WEBHOOK_VERIFY} />

            <h3 id="buatqris">Mode BuatQris — akun sendiri vs platform</h3>
            <p><b>Own-account:</b> Anda menghubungkan <span className="mono">account_id</span> + <span className="mono">secret_token</span> BuatQris Anda sendiri (tersimpan terenkripsi AES-256-GCM di server ZbPay). QRIS dibuat dengan kredensial Anda → dana langsung masuk saldo BuatQris Anda; fee ZbPay = 0. <b>Platform account:</b> QRIS dibuat memakai akun BuatQris operator ZbPay; dana masuk saldo operator, fee ZbPay dicatat di ledger, dan payout dilakukan melalui <span className="mono">api_withdraw</span> BuatQris. Keduanya memakai webhook BuatQris terverifikasi (signature <span className="mono">sha256=…</span>, penolakan event <span className="mono">is_test</span> pada transaksi live, pencocokan nominal).</p>

            <h3 id="statis">QRIS statis → dinamis (mode admin)</h3>
            <p>Selain BuatQris, administrator dapat mengupload <b>QRIS statis</b> miliknya (bank/e-wallet apa pun) di Admin → QRIS Statis. ZbPay mengubah payload EMVCo statis menjadi QRIS dinamis dengan nominal transaksi Anda — pelanggan tinggal memindai dan membayar persis sebesar tagihan. Dana pembayaran masuk ke akun pemilik QRIS statis tersebut; saldo setiap merchant tetap dicatat terpisah di ledger ZbPay dan dapat ditarik (payout) ke GoPay/Dana/ShopeePay/OVO/rekening merchant. Karena QRIS statis tidak memiliki webhook, status lunas untuk mode ini <b>dikonfirmasi manual oleh admin setelah memverifikasi mutasi masuk</b> pada akun pemilik QRIS — tidak pernah dari pengakuan pembeli.</p>

            <h3 id="error">Format error</h3>
            <p>Semua error berbentuk <span className="mono">{`{ success:false, error:{ code, message } }`}</span> dengan kode seperti <span className="mono">VALIDATION_ERROR, UNAUTHORIZED, NOT_FOUND, RATE_LIMITED, INSUFFICIENT_BALANCE, INVALID_TRANSITION, PROVIDER_NOT_CONFIGURED</span>. HTTP status mengikuti jenis error (400/401/404/409/429/5xx).</p>
            <div className="card mt24">
              <p className="mb8"><b>Siap mengintegrasikan?</b></p>
              <Link className="btn btn-primary btn-sm" href="/register">Buat akun merchant</Link>{' '}
              <Link className="btn btn-sm" href="/login">Masuk dashboard</Link>
            </div>
          </div>
        </div>
      </div>
    </PublicShell>
  );
}
