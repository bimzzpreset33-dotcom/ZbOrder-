/* ZbPay SPA core: router, API client, public views (landing/auth/docs/checkout) */
window.ZB = window.ZB || {};
ZB.state = { me: null, settings: null };
ZB.views = {};
ZB.timers = [];
ZB.act = {};

ZB.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
ZB.fmtRp = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');
ZB.fmtDate = (s) => s ? new Date(s).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
ZB.fmtD = (s) => s ? new Date(s).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

ZB.badge = (status) => {
  const map = { SUCCESS: 'b-ok', ACTIVE: 'b-ok', APPROVED: 'b-ok', ok: 'b-ok', PENDING: 'b-pending', UNDER_REVIEW: 'b-pending', NOT_REQUESTED: 'b-neutral', PROCESSING: 'b-pending', PENDING_PROVIDER: 'b-pending', PENDING_PROVIDER_ACTIVATION: 'b-pending', FAILED: 'b-fail', REJECTED: 'b-fail', SUSPENDED: 'b-fail', EXPIRED: 'b-expired', CANCELLED: 'b-neutral', REFUNDED: 'b-expired', DISABLED: 'b-fail', NOT_CONFIGURED: 'b-fail', active: 'b-ok', revoked: 'b-fail', disabled: 'b-fail', success: 'b-ok', failed: 'b-fail', pending: 'b-pending', OPEN: 'b-pending', CLOSED: 'b-ok' };
  return '<span class="badge ' + (map[status] || 'b-neutral') + '">' + ZB.esc(status) + '</span>';
};
ZB.envBadge = (env) => env === 'live'
  ? '<span class="badge b-ok">LIVE · PRODUCTION</span>'
  : '<span class="badge b-pending">TEST · SANDBOX</span>';

ZB.toast = (msg, type = 'ok') => {
  const t = document.createElement('div');
  t.className = 'toast ' + (type === 'err' ? 'err-t' : 'ok-t');
  t.innerHTML = ZB.esc(msg);
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), 4200);
};

ZB.api = async (path, opts = {}) => {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (ZB.state.me && ZB.state.me.csrfToken && !['GET'].includes(opts.method || 'GET')) headers['X-CSRF-Token'] = ZB.state.me.csrfToken;
  const res = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  let json = null;
  try { json = await res.json(); } catch {}
  if (!res.ok || (json && json.success === false)) {
    const e = new Error((json && json.error && json.error.message) || ('HTTP ' + res.status));
    e.code = (json && json.error && json.error.code) || 'HTTP_' + res.status;
    e.status = res.status;
    throw e;
  }
  const data = json ? json.data : null;
  if (data && data.csrfToken && data.user) ZB.state.me = data;
  return data;
};

ZB.loadMe = async () => {
  try { ZB.state.me = await ZB.api('/api/auth/me'); }
  catch { ZB.state.me = null; }
  return ZB.state.me;
};
ZB.loadSettings = async () => {
  if (ZB.state.settings) return ZB.state.settings;
  try { ZB.state.settings = await ZB.api('/api/public/settings'); } catch { ZB.state.settings = {}; }
  return ZB.state.settings;
};
ZB.logout = async () => {
  try { await ZB.api('/api/auth/logout', { method: 'POST', body: {} }); } catch {}
  ZB.state.me = null;
  ZB.navigate('/login');
};

ZB.clearTimers = () => { ZB.timers.forEach(clearInterval); ZB.timers = []; };
ZB.navigate = (path) => { history.pushState({}, '', path); ZB.router(); window.scrollTo(0, 0); };

ZB.matchView = (path) => {
  let best = null;
  for (const pattern of Object.keys(ZB.views)) {
    const pp = pattern.split('/').filter(Boolean), ap = path.split('/').filter(Boolean);
    if (pp.length !== ap.length) continue;
    const params = {}; let ok = true;
    for (let i = 0; i < pp.length; i++) {
      if (pp[i].startsWith(':')) params[pp[i].slice(1)] = decodeURIComponent(ap[i]);
      else if (pp[i] !== ap[i]) { ok = false; break; }
    }
    if (ok && (!best || pattern.length > best.pattern.length)) best = { pattern, params, fn: ZB.views[pattern] };
  }
  return best;
};

ZB.router = async () => {
  ZB.clearTimers();
  const path = window.location.pathname;
  const qs = new URLSearchParams(window.location.search);
  const app = document.getElementById('app');
  document.getElementById('toasts').innerHTML = '';
  // Guards
  if (path.startsWith('/dashboard') || path.startsWith('/admin')) {
    if (!ZB.state.me) await ZB.loadMe();
    if (!ZB.state.me) { ZB.navigate('/login?next=' + encodeURIComponent(path)); return; }
    if (path.startsWith('/admin')) {
      if (ZB.state.me.user.role !== 'admin') { ZB.navigate('/dashboard'); return; }
      if (!ZB.state.me.user.mfaEnabled) { ZB.mfaSetupPage(app); return; }
    }
  }
  const m = ZB.matchView(path);
  if (!m) { app.innerHTML = ZB.publicShell('', '<div class="container" style="padding:160px 24px 80px"><div class="card center"><div class="status-hero">404</div><p class="muted">Halaman tidak ditemukan.</p><button class="btn btn-primary mt16" onclick="ZB.navigate(\'/\')">Kembali ke beranda</button></div></div>'); return; }
  try { await m.fn(app, m.params, qs); }
  catch (e) { app.innerHTML = ZB.publicShell('', '<div class="container" style="padding:160px 24px 80px"><div class="alert alert-error">' + ZB.esc(e.message) + '</div></div>'); }
};
window.addEventListener('popstate', () => ZB.router());

ZB.copy = async (text) => {
  try { await navigator.clipboard.writeText(text); ZB.toast('Disalin ke clipboard.'); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove(); ZB.toast('Disalin ke clipboard.');
  }
};
ZB.modal = (html) => {
  const bg = document.createElement('div');
  bg.className = 'modal-bg'; bg.id = 'zb-modal';
  bg.innerHTML = '<div class="card modal-card glass">' + html + '</div>';
  bg.addEventListener('click', (e) => { if (e.target === bg) ZB.closeModal(); });
  document.body.appendChild(bg);
};
ZB.closeModal = () => { const m = document.getElementById('zb-modal'); if (m) m.remove(); };
ZB.formObj = (form) => Object.fromEntries(new FormData(form).entries());
ZB.val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };

ZB.logo = (sub) => '<a class="logo" href="/"><span class="logo-mark">Z</span><span>ZbPay<span class="logo-sub" style="display:block">' + ZB.esc(sub || 'by Bimz Studio') + '</span></span></a>';

ZB.publicShell = (active, inner) => {
  const me = ZB.state.me;
  return `
  <nav class="pubnav"><div class="pubnav-in">
    ${ZB.logo()}
    <div class="navlinks">
      <a href="/#fitur">Fitur</a><a href="/#cara-kerja">Cara Kerja</a><a href="/#biaya">Biaya</a><a href="/docs">Dokumentasi API</a>
    </div>
    <div class="nav-cta" style="margin-left:auto">
      ${me ? `<a class="btn btn-sm" href="${me.user.role === 'admin' ? '/admin' : '/dashboard'}">Dashboard</a><button class="btn btn-sm btn-primary" onclick="ZB.logout()">Keluar</button>`
        : `<a class="btn btn-sm" href="/login">Masuk</a><a class="btn btn-sm btn-primary" href="/register">Mulai Gratis</a>`}
    </div>
  </div></nav>
  <main>${inner}</main>
  <footer class="pubfoot"><div class="container">
    <div class="grid g3" style="margin-bottom:34px">
      <div>${ZB.logo()}<p class="mt16 small">One Payment Platform. Unlimited Possibilities.<br>Payment gateway oleh <b>Bimz Studio</b>.</p></div>
      <div><div class="stat-lbl mb16">Platform</div><p><a href="/docs">Dokumentasi API</a></p><p class="mt8"><a href="/login">Masuk Merchant</a></p><p class="mt8"><a href="/register">Daftar Merchant</a></p></div>
      <div><div class="stat-lbl mb16">Status</div><p class="small">Sandbox: <span style="color:var(--green)">● TEST aktif</span></p><p class="mt8 small">Production QRIS: <span id="foot-live-status" style="color:var(--amber)">memeriksa…</span></p></div>
    </div>
    <hr class="sep">
    <p class="tiny">© ${new Date().getFullYear()} ZbPay by Bimz Studio. Transaksi production hanya diproses melalui provider pembayaran berlisensi yang telah aktif. Mode sandbox diberi label TEST dan tidak melibatkan uang nyata.</p>
  </div></footer>`;
};

/* ================= LANDING ================= */
ZB.views['/'] = async (app) => {
  const s = await ZB.loadSettings();
  const liveActive = s.liveProviderStatus === 'ACTIVE';
  const feePct = s.qrisFeePercent || 0;
  app.innerHTML = ZB.publicShell('/', `
  <section class="hero"><div class="container">
    <div class="eyebrow">ZbPay by Bimz Studio · Payment Infrastructure</div>
    <h1>One Payment Platform.<br><span class="grad">Unlimited Possibilities.</span></h1>
    <p>Terima pembayaran QRIS melalui API production &amp; sandbox, halaman checkout dinamis, webhook HMAC bertanda tangan, ledger double-entry, dan dashboard merchant + admin yang lengkap.</p>
    <div class="hero-cta">
      <a class="btn btn-primary" href="/register">Buat Akun Merchant</a>
      <a class="btn" href="/docs">Baca Dokumentasi API</a>
    </div>
    <div class="mt32 center small muted">Sandbox <b style="color:var(--green)">● TEST aktif</b> &nbsp;·&nbsp; Production QRIS <b style="color:${liveActive ? 'var(--green)' : 'var(--amber)'}">● ${liveActive ? 'Provider aktif' : 'PENDING PROVIDER ACTIVATION'}</b></div>
  </div></section>

  <section class="section" style="padding-top:20px"><div class="container">
    <div class="grid g4">
      <div class="card center"><div class="stat-num">${feePct}%</div><div class="stat-lbl mt8">Biaya QRIS / transaksi</div></div>
      <div class="card center"><div class="stat-num">HMAC</div><div class="stat-lbl mt8">Webhook bertanda tangan SHA-256</div></div>
      <div class="card center"><div class="stat-num">2 Env</div><div class="stat-lbl mt8">Sandbox TEST &amp; Live terpisah ketat</div></div>
      <div class="card center"><div class="stat-num">24/7</div><div class="stat-lbl mt8">Polling status checkout real-time</div></div>
    </div>
  </div></section>

  <section class="section" id="fitur"><div class="container">
    <div class="eyebrow">Fitur Platform</div>
    <h2>Dibangun seperti payment gateway sungguhan</h2>
    <p class="sub">Setiap status pembayaran berasal dari verifikasi server-ke-server provider — bukan tombol konfirmasi pengguna.</p>
    <div class="grid g3 mt32">
      ${[
        ['⬢', 'QRIS Dinamis via Provider Resmi', 'Adapter provider (sandbox teruji + http-signed untuk provider berlisensi). Tanpa provider aktif, ZbPay menampilkan PENDING PROVIDER ACTIVATION — tidak pernah menerbitkan QRIS palsu.'],
        ['⇄', 'REST API Merchant v1', 'Buat transaksi, cek status, batalkan, saldo & akun lewat API key zbpay_test_/zbpay_live_, idempotency-key, rate limit, dan signature HMAC opsional.'],
        ['⌘', 'Webhook & Callback Aman', 'Event transaction.* ditandatangani HMAC-SHA256 (t=…,v1=…), timestamp anti-replay, retry exponential backoff, dan riwayat delivery lengkap.'],
        ['▦', 'Dashboard Merchant', 'Statistik transaksi harian/mingguan/bulanan dari database, API keys, webhook, saldo ledger, payout, dan pengajuan akses production.'],
        ['⚖', 'Ledger Double-Entry', 'Pisahkan gross, fee provider, fee ZbPay, dan net. Saldo hanya berasal dari transaksi SUCCESS terkonfirmasi — tidak pernah dari pending.'],
        ['♜', 'Panel Admin Terkontrol', 'Persetujuan merchant & production, manajemen provider/fee, rekonsiliasi ke provider, audit log, dan MFA TOTP wajib untuk administrator.'],
      ].map(([ic, t, d]) => `<div class="card card-hover"><div class="feat-icon">${ic}</div><h3 style="font-size:1.08rem;margin-bottom:8px">${t}</h3><p class="muted small">${d}</p></div>`).join('')}
    </div>
  </div></section>

  <section class="section" id="cara-kerja" style="background:var(--bg2)"><div class="container">
    <div class="eyebrow">Alur Pembayaran</div>
    <h2>Dari API sampai webhook lunas</h2>
    <div class="grid g3 mt32">
      ${[
        ['01', 'Merchant membuat transaksi', 'POST /api/v1/transactions dengan external_id & nominal integer rupiah. Backend memvalidasi merchant, limit, fee, dan idempotency.'],
        ['02', 'Provider menerbitkan QRIS', 'ZbPay meminta pembuatan transaksi ke provider aktif. QRIS dinamis + masa berlaku dikembalikan & disimpan.'],
        ['03', 'Pelanggan membayar', 'Pembeli memindai QRIS di halaman checkout ZbPay. Countdown & polling status berjalan real-time.'],
        ['04', 'Webhook provider terverifikasi', 'Provider mengirim notifikasi; ZbPay memverifikasi signature HMAC + timestamp dan mencocokkan nominal.'],
        ['05', 'Ledger & saldo tercatat', 'Hanya setelah terkonfirmasi: jurnal double-entry mencatat gross, fee, dan net ke saldo merchant.'],
        ['06', 'Callback ke merchant', 'Event transaction.success dikirim ke webhook merchant dengan signature — pelanggan tidak perlu menekan tombol apa pun.'],
      ].map(([n, t, d]) => `<div class="card"><div class="step-num">${n}</div><h3 style="margin:10px 0 8px;font-size:1.05rem">${t}</h3><p class="muted small">${d}</p></div>`).join('')}
    </div>
  </div></section>

  <section class="section" id="biaya"><div class="container">
    <div class="eyebrow">Biaya Transparan</div>
    <h2>Simulasi biaya QRIS</h2>
    <p class="sub">Tarif diambil dari pengaturan server (${feePct}% per transaksi berhasil). Geser untuk simulasi — angka sama dengan yang tercatat di dashboard.</p>
    <div class="card mt32" style="max-width:760px;margin-left:auto;margin-right:auto">
      <div class="grid g2">
        <div>
          <label class="label">Transaksi lunas per bulan: <b id="sim-count-lbl" style="color:#fff">300</b></label>
          <input id="sim-count" type="range" min="1" max="5000" value="300" class="sim-slider">
          <label class="label mt24">Nominal rata-rata per transaksi: <b id="sim-avg-lbl" style="color:#fff">${ZB.fmtRp(50000)}</b></label>
          <input id="sim-avg" type="range" min="1000" max="1000000" step="1000" value="50000" class="sim-slider">
        </div>
        <div>
          <div class="kv"><span class="k">Total penjualan (GMV)</span><b id="sim-gmv">—</b></div>
          <div class="kv"><span class="k">Biaya per transaksi</span><b id="sim-fee-tx">—</b></div>
          <div class="kv"><span class="k">Total biaya ZbPay</span><b id="sim-fee" style="color:var(--red)">—</b></div>
          <div class="kv"><span class="k">Bersih untuk merchant</span><b id="sim-net" style="color:var(--green)">—</b></div>
          <p class="tiny muted mt8">Simulasi perkiraan sebelum fee provider (jika ada). Pencairan hanya melalui provider yang mendukung payout.</p>
        </div>
      </div>
    </div>
  </div></section>

  <section class="section" style="padding-top:0"><div class="container">
    <div class="grid g2" style="align-items:start">
      <div class="card ${liveActive ? '' : 'alert-warn'}" style="border-width:1px">
        <div class="stat-lbl">Status Provider Production</div>
        <h3 style="margin:12px 0 8px">${liveActive ? 'Provider production aktif' : 'PENDING PROVIDER ACTIVATION'}</h3>
        <p class="muted small">${liveActive ? 'Provider QRIS production (BuatQris) terkonfigurasi & aktif. Transaksi live diproses langsung melalui BuatQris — merchant dapat menghubungkan akun BuatQris miliknya sendiri di dashboard agar dana masuk ke akunnya.' : 'Integrasi resmi BuatQris (provider yang sama dengan Kayle Pay) sudah tertanam: merchant menghubungkan akun BuatQris-nya sendiri di Dashboard → QRIS Account, lalu dana QRIS nyata langsung masuk ke saldo BuatQris merchant tersebut. Mode platform operator aktif setelah administrator mengisi kredensial BuatQris. Tanpa kredensial terhubung, tidak ada QRIS production yang diterbitkan.'}</p>
        <a class="btn btn-sm mt16" href="/docs">Panduan Integrasi</a>
      </div>
      <div class="faq">
        <div class="eyebrow" style="text-align:left">FAQ</div>
        ${[
          ['Bagaimana cara mulai menerima pembayaran?', 'Daftar sebagai merchant, tunggu verifikasi administrator, buat API key sandbox, lalu buat transaksi pertama Anda. Akses production aktif setelah pengajuan disetujui dan provider siap.'],
          ['Apakah pembayaran bisa ditandai lunas dari frontend?', 'Tidak. Status SUCCESS hanya berasal dari webhook/API server-to-server provider yang terverifikasi signature-nya. Screenshot atau tombol \'saya sudah bayar\' tidak pernah mengubah status.'],
          ['Apa beda sandbox dan production?', 'Sandbox berlabel TEST dengan provider simulasi yang jelas. Production menggunakan provider berlisensi resmi dan data transaksi tidak pernah bercampur antar-environment.'],
          ['Bagaimana webhook merchant diamankan?', 'Setiap delivery ditandatangani HMAC-SHA256 dengan secret webhook merchant (header t=…,v1=…) dan dapat diverifikasi ulang di server Anda.'],
        ].map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}
      </div>
    </div>
  </div></section>

  <section class="section" style="text-align:center;padding-top:0"><div class="container">
    <h2>Siap membangun dengan ZbPay?</h2>
    <p class="sub">Buat akun, verifikasi merchant, ambil API key sandbox, dan kirim transaksi pertamamu dalam hitungan menit.</p>
    <div class="hero-cta"><a class="btn btn-primary" href="/register">Buat Akun Gratis</a><a class="btn" href="/docs">Dokumentasi Developer</a></div>
  </div></section>`);

  const foot = document.getElementById('foot-live-status');
  if (foot) foot.textContent = liveActive ? 'ACTIVE' : 'PENDING PROVIDER ACTIVATION';

  const calc = () => {
    const count = parseInt(document.getElementById('sim-count').value, 10);
    const avg = parseInt(document.getElementById('sim-avg').value, 10);
    document.getElementById('sim-count-lbl').textContent = count.toLocaleString('id-ID');
    document.getElementById('sim-avg-lbl').textContent = ZB.fmtRp(avg);
    const gmv = count * avg;
    const feeTx = Math.round(avg * feePct / 100) + (s.qrisFixedFee || 0);
    document.getElementById('sim-gmv').textContent = ZB.fmtRp(gmv);
    document.getElementById('sim-fee-tx').textContent = ZB.fmtRp(feeTx);
    document.getElementById('sim-fee').textContent = '- ' + ZB.fmtRp(feeTx * count);
    document.getElementById('sim-net').textContent = ZB.fmtRp(gmv - feeTx * count);
  };
  document.getElementById('sim-count').addEventListener('input', calc);
  document.getElementById('sim-avg').addEventListener('input', calc);
  calc();
};

/* ================= AUTH VIEWS ================= */
function authShell(inner) {
  return `<div class="auth-wrap"><div class="card auth-card glass">
    <div class="center mb24">${ZB.logo()}</div>${inner}</div></div>`;
}
ZB.views['/login'] = async (app, params, qs) => {
  let mfaToken = null;
  app.innerHTML = authShell(`
    <h2 style="font-size:1.45rem;font-weight:800;text-align:center">Masuk ke ZbPay</h2>
    <p class="muted small center mt8 mb24">Dashboard merchant &amp; panel administrator</p>
    <form id="login-form">
      <div class="field"><label class="label">Email</label><input class="input" name="email" type="email" required placeholder="email@bisnis.id"></div>
      <div class="field"><label class="label">Password</label><input class="input" name="password" type="password" required placeholder="••••••••"></div>
      <div class="field hidden" id="mfa-wrap"><label class="label">Kode MFA (aplikasi authenticator)</label><input class="input" name="mfaCode" inputmode="numeric" placeholder="6 digit kode"></div>
      <div id="login-err"></div>
      <button class="btn btn-primary btn-block" type="submit">Masuk</button>
    </form>
    <div class="center mt16 small muted"><a href="/forgot-password">Lupa password?</a> · Belum punya akun? <a href="/register" style="color:#fff;font-weight:650">Daftar merchant</a></div>`);
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = ZB.formObj(e.target);
    const errEl = document.getElementById('login-err');
    try {
      const body = { email: f.email, password: f.password };
      if (mfaToken) { body.mfaToken = mfaToken; body.mfaCode = f.mfaCode; }
      const data = await ZB.api('/api/auth/login', { method: 'POST', body });
      if (data.mfaRequired) {
        mfaToken = data.mfaToken;
        document.getElementById('mfa-wrap').classList.remove('hidden');
        ZB.toast('Masukkan kode MFA dari aplikasi authenticator Anda.');
        return;
      }
      await ZB.loadMe();
      const next = qs.get('next');
      ZB.navigate(next && (next.startsWith('/dashboard') || next.startsWith('/admin')) ? next : (ZB.state.me.user.role === 'admin' ? '/admin' : '/dashboard'));
    } catch (err) { errEl.innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
  });
};

ZB.views['/register'] = async (app) => {
  app.innerHTML = authShell(`
    <h2 style="font-size:1.45rem;font-weight:800;text-align:center">Daftar Merchant</h2>
    <p class="muted small center mt8 mb24">Akun aktif setelah diverifikasi administrator</p>
    <form id="reg-form">
      <div class="field"><label class="label">Nama Bisnis / Merchant *</label><input class="input" name="businessName" required placeholder="cth. Toko Berkah Nusantara"></div>
      <div class="grid g2" style="gap:12px">
        <div class="field"><label class="label">Nama Lengkap *</label><input class="input" name="name" required placeholder="Nama penanggung jawab"></div>
        <div class="field"><label class="label">Telepon / WA</label><input class="input" name="phone" placeholder="08xxxxxxxxxx"></div>
      </div>
      <div class="field"><label class="label">Email Bisnis *</label><input class="input" name="email" type="email" required placeholder="email@bisnis.id"></div>
      <div class="grid g2" style="gap:12px">
        <div class="field"><label class="label">Password * (min. 8 karakter)</label><input class="input" name="password" type="password" required></div>
        <div class="field"><label class="label">Kategori Bisnis</label><input class="input" name="category" placeholder="F&B, retail, digital…"></div>
      </div>
      <div class="field"><label class="label">Website / URL Toko</label><input class="input" name="website" placeholder="https://tokosaya.id"></div>
      <div id="reg-err"></div>
      <button class="btn btn-primary btn-block" type="submit">Daftar &amp; Masuk ke Dashboard</button>
    </form>
    <div class="center mt16 small muted">Sudah punya akun? <a href="/login" style="color:#fff;font-weight:650">Masuk</a></div>`);
  document.getElementById('reg-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await ZB.api('/api/auth/register', { method: 'POST', body: ZB.formObj(e.target) }); await ZB.loadMe(); ZB.navigate('/dashboard'); }
    catch (err) { document.getElementById('reg-err').innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
  });
};

ZB.views['/forgot-password'] = async (app) => {
  app.innerHTML = authShell(`
    <h2 style="font-size:1.4rem;font-weight:800;text-align:center">Reset Password</h2>
    <p class="muted small center mt8 mb24">Kami buat tautan reset dan kirim melalui kanal email terkonfigurasi server.</p>
    <form id="fp-form"><div class="field"><label class="label">Email akun</label><input class="input" name="email" type="email" required></div>
    <div id="fp-msg"></div><button class="btn btn-primary btn-block">Kirim Tautan Reset</button></form>
    <div class="center mt16 small"><a href="/login">Kembali masuk</a></div>`);
  document.getElementById('fp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const d = await ZB.api('/api/auth/password-reset/request', { method: 'POST', body: ZB.formObj(e.target) });
      document.getElementById('fp-msg').innerHTML = '<div class="alert alert-ok">' + ZB.esc(d.message) + '</div>';
    } catch (err) { document.getElementById('fp-msg').innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
  });
};

ZB.views['/reset-password'] = async (app, params, qs) => {
  const token = qs.get('token') || '';
  app.innerHTML = authShell(`
    <h2 style="font-size:1.4rem;font-weight:800;text-align:center">Password Baru</h2>
    <p class="muted small center mt8 mb24">Tautan berlaku 1 jam dan hanya dapat dipakai satu kali.</p>
    <form id="rp-form"><div class="field"><label class="label">Password baru (min. 8 karakter)</label><input class="input" name="newPassword" type="password" required></div>
    <div id="rp-msg"></div><button class="btn btn-primary btn-block">Simpan Password</button></form>`);
  document.getElementById('rp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await ZB.api('/api/auth/password-reset/confirm', { method: 'POST', body: { token, newPassword: ZB.formObj(e.target).newPassword } });
      document.getElementById('rp-msg').innerHTML = '<div class="alert alert-ok">Password berhasil diubah. <a href="/login" style="text-decoration:underline">Masuk sekarang</a></div>';
    } catch (err) { document.getElementById('rp-msg').innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
  });
};

/* ================= CHECKOUT ================= */
function pseudoQR(payload, size = 230) {
  let h = 2166136261 >>> 0;
  for (const c of String(payload)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  let seed = h || 12345;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) | 0; return ((seed >>> 16) & 0x7fff) / 0x7fff; };
  const N = 29, cell = size / N;
  const finder = (x0, y0) => {
    let s = '';
    for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
      const edge = x === 0 || y === 0 || x === 6 || y === 6;
      const core = x >= 2 && x <= 4 && y >= 2 && y <= 4;
      if (edge || core) s += `<rect x="${((x0 + x) * cell).toFixed(1)}" y="${((y0 + y) * cell).toFixed(1)}" width="${cell}" height="${cell}" fill="#000"/>`;
    }
    return s;
  };
  let rects = '';
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const inFinder = (x < 8 && y < 8) || (x >= N - 8 && y < 8) || (x < 8 && y >= N - 8);
    if (inFinder) continue;
    if (rnd() < 0.44) rects += `<rect x="${(x * cell).toFixed(1)}" y="${(y * cell).toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" fill="#000"/>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" fill="#fff"/>${rects}${finder(0, 0)}${finder(N - 7, 0)}${finder(0, N - 7)}</svg>`;
}
ZB.pseudoQR = pseudoQR;

ZB.views['/checkout/:id'] = async (app, params) => {
  app.innerHTML = `<nav class="pubnav"><div class="pubnav-in">${ZB.logo()}<span style="margin-left:auto" class="small muted">Halaman Pembayaran Aman</span></div></nav>
  <div class="checkout-wrap"><div class="card checkout-card glass" id="co-card"><p class="muted">Memuat transaksi…</p></div></div>`;
  let done = false;
  const render = (t) => {
    const el = document.getElementById('co-card');
    if (!el) return;
    const sandbox = t.is_sandbox;
    const head = `<div class="mb16">${ZB.logo()}</div>
      <div class="muted small">Pembayaran kepada</div>
      <h2 style="font-size:1.35rem;font-weight:800;margin:2px 0 4px">${ZB.esc(t.merchant_name)}</h2>
      ${sandbox ? '<span class="badge b-pending">TEST · SANDBOX — bukan uang nyata</span>' : ZB.envBadge(t.env)}
      ${t.provider === 'buatqris' ? ' <span class="badge b-neutral">BuatQris</span>' : ''}
      <div style="font-size:2.1rem;font-weight:850;letter-spacing:-.02em;margin-top:14px">${ZB.fmtRp(t.payable_amount || t.amount)}</div>
      ${(t.payable_amount && t.payable_amount !== t.amount) ? `<div class="tiny muted">Nominal tagihan merchant ${ZB.fmtRp(t.amount)} — total di QR termasuk kode unik/fee provider.</div>` : ''}
      <div class="tiny muted mono mt8">ID: ${ZB.esc(t.transaction_id)}</div>`;
    const actions = `<div class="grid g2 mt24" style="gap:10px">
        <button class="btn btn-sm" onclick="ZB.copy('${ZB.esc(t.transaction_id)}')">Salin ID Transaksi</button>
        <button class="btn btn-sm" id="co-check">Periksa Status</button>
      </div>`;
    const instructions = `<div class="card mt24" style="text-align:left;padding:18px">
      <div class="stat-lbl mb16">Cara membayar</div>
      <p class="small muted">1. Buka aplikasi e-wallet / mobile banking yang mendukung QRIS.<br>2. Pindai kode QR di atas.<br>3. Periksa nama merchant &amp; nominal, lalu selesaikan pembayaran.<br>4. Halaman ini ter-update otomatis setelah terkonfirmasi.</p></div>`;

    if (t.status === 'SUCCESS') {
      done = true;
      el.innerHTML = head + `<div class="status-hero mt24" style="color:var(--green)">✓</div>
        <h3 style="font-size:1.4rem;font-weight:800">Pembayaran Berhasil</h3>
        <p class="muted small mt8">Pembayaran ${ZB.fmtRp(t.amount)} telah terkonfirmasi oleh ${sandbox ? 'provider sandbox (simulasi TEST)' : 'provider pembayaran resmi'}${t.paid_at ? ' pada ' + ZB.fmtDate(t.paid_at) : ''}. Merchant telah menerima notifikasi webhook.</p>${actions}`;
    } else if (t.status === 'EXPIRED') {
      done = true;
      el.innerHTML = head + `<div class="status-hero mt24" style="color:#c4b5fd">◷</div>
        <h3 style="font-size:1.4rem;font-weight:800">Pembayaran Kedaluwarsa</h3>
        <p class="muted small mt8">Batas waktu pembayaran transaksi ini telah habis. Silakan kembali ke merchant untuk membuat pembayaran baru — jangan transfer ke QR yang sudah tidak berlaku.</p>${actions}`;
    } else if (t.status === 'FAILED' || t.status === 'CANCELLED') {
      done = true;
      el.innerHTML = head + `<div class="status-hero mt24" style="color:var(--red)">✕</div>
        <h3 style="font-size:1.4rem;font-weight:800">Pembayaran ${t.status === 'FAILED' ? 'Gagal' : 'Dibatalkan'}</h3>
        <p class="muted small mt8">Transaksi ini tidak dapat diselesaikan. Silakan ulangi pembayaran dari awal di halaman merchant.</p>${actions}`;
    } else {
      const qrHtml = t.qr_image_url
        ? `<div class="qr-box"><img src="${ZB.esc(t.qr_image_url)}" alt="QRIS" style="width:230px;height:230px;object-fit:contain"></div>`
        : t.qr_payload
          ? `<div class="qr-box">${pseudoQR(t.qr_payload)}</div>${sandbox ? '<div class="tiny" style="color:var(--amber);font-weight:700">QR SIMULASI SANDBOX — pola visual dari payload sandbox, TIDAK dapat dipindai sebagai QRIS asli</div>' : ''}`
          : '<div class="alert alert-warn mt16">QRIS sedang diterbitkan provider…</div>';
      el.innerHTML = head + qrHtml + `
        <div class="mt16"><div class="tiny muted" style="letter-spacing:.12em;font-weight:700">SISA WAKTU PEMBAYARAN</div><div class="countdown" id="co-cd">--:--</div></div>
        ${instructions}
          ${t.provider_invoice_url ? `<a class="btn btn-sm btn-block mt16" href="${ZB.esc(t.provider_invoice_url)}" target="_blank" rel="noopener">Atau buka halaman bayar ${ZB.esc(t.provider === 'buatqris' ? 'BuatQris' : 'provider')}</a>` : ''}
          ${actions}
        <div class="tiny muted mt16">● Menunggu pembayaran — status terkonfirmasi otomatis dari provider.</div>
        ${sandbox ? `<div class="alert alert-warn mt16" style="text-align:left"><b>Mode Sandbox (TEST):</b> tidak ada uang nyata yang bergerak.
          <div class="grid g2 mt8" style="gap:8px"><button class="btn btn-sm btn-primary" id="co-sim-pay">Simulasikan Pembayaran Berhasil</button><button class="btn btn-sm btn-danger" id="co-sim-fail">Simulasikan Gagal</button></div></div>` : ''}`;
      const tickCd = () => {
        const el2 = document.getElementById('co-cd'); if (!el2) return;
        const left = Math.max(0, new Date(t.expires_at).getTime() - Date.now());
        const mm = String(Math.floor(left / 60000)).padStart(2, '0'), ss = String(Math.floor(left % 60000 / 1000)).padStart(2, '0');
        el2.textContent = mm + ':' + ss;
        el2.style.color = left < 60000 ? 'var(--red)' : '';
      };
      tickCd();
      ZB.timers.push(setInterval(tickCd, 1000));
    }
    const chk = document.getElementById('co-check');
    if (chk) chk.onclick = () => load(true);
    const simPay = document.getElementById('co-sim-pay');
    if (simPay) simPay.onclick = async () => { try { await ZB.api('/api/public/sandbox/' + t.transaction_id + '/pay', { method: 'POST', body: {} }); load(true); } catch (e) { ZB.toast(e.message, 'err'); } };
    const simFail = document.getElementById('co-sim-fail');
    if (simFail) simFail.onclick = async () => { try { await ZB.api('/api/public/sandbox/' + t.transaction_id + '/fail', { method: 'POST', body: {} }); load(true); } catch (e) { ZB.toast(e.message, 'err'); } };
  };
  const load = async (manual) => {
    try {
      const t = await ZB.api('/api/public/transactions/' + params.id);
      render(t);
      if (!['PENDING'].includes(t.status)) { done = true; }
    } catch (e) {
      const el = document.getElementById('co-card');
      if (el) el.innerHTML = '<div class="alert alert-error">' + ZB.esc(e.message) + '</div>';
    }
  };
  await load(false);
  ZB.timers.push(setInterval(() => { if (!done) load(false); }, 3000));
};

/* ================= DOCS ================= */
const DOC = {
  jsCreate: [
    "// POST https://DOMAIN_KAMU/api/v1/transactions",
    "const res = await fetch('https://DOMAIN_KAMU/api/v1/transactions', {",
    "  method: 'POST',",
    "  headers: {",
    "    'Content-Type': 'application/json',",
    "    'X-Zbpay-Key': process.env.ZBPAY_API_KEY,      // zbpay_test_... / zbpay_live_...",
    "    'X-Zbpay-Secret': process.env.ZBPAY_API_SECRET, // hanya di server!",
    "    'Idempotency-Key': 'ORDER-10001-attempt-1'",
    "  },",
    "  body: JSON.stringify({",
    "    external_id: 'ORDER-10001',",
    "    amount: 25000,           // integer rupiah",
    "    method: 'QRIS',",
    "    description: 'Pembayaran pesanan #10001'",
    "  })",
    "});",
    "const json = await res.json();",
    "// json.data.checkout_url -> arahkan pelanggan ke halaman checkout ZbPay",
  ].join('\n'),
  phpCreate: [
    "<?php",
    "$ch = curl_init('https://DOMAIN_KAMU/api/v1/transactions');",
    "curl_setopt_array($ch, [",
    "  CURLOPT_POST => true,",
    "  CURLOPT_RETURNTRANSFER => true,",
    "  CURLOPT_HTTPHEADER => [",
    "    'Content-Type: application/json',",
    "    'X-Zbpay-Key: ' . getenv('ZBPAY_API_KEY'),",
    "    'X-Zbpay-Secret: ' . getenv('ZBPAY_API_SECRET'),",
    "    'Idempotency-Key: ORDER-10001-attempt-1',",
    "  ],",
    "  CURLOPT_POSTFIELDS => json_encode([",
    "    'external_id' => 'ORDER-10001', 'amount' => 25000,",
    "    'method' => 'QRIS', 'description' => 'Pembayaran pesanan #10001'",
    "  ]),",
    "]);",
    "$response = curl_exec($ch);",
    "$data = json_decode($response, true)['data'];",
    "// $data['checkout_url'] -> redirect pelanggan",
  ].join('\n'),
  pyCreate: [
    "import os, requests",
    "",
    "resp = requests.post(",
    "    'https://DOMAIN_KAMU/api/v1/transactions',",
    "    headers={",
    "        'X-Zbpay-Key': os.environ['ZBPAY_API_KEY'],",
    "        'X-Zbpay-Secret': os.environ['ZBPAY_API_SECRET'],",
    "        'Idempotency-Key': 'ORDER-10001-attempt-1',",
    "    },",
    "    json={'external_id': 'ORDER-10001', 'amount': 25000,",
    "          'method': 'QRIS', 'description': 'Pembayaran pesanan #10001'},",
    ")",
    "checkout_url = resp.json()['data']['checkout_url']  # arahkan pelanggan ke sini",
  ].join('\n'),
  webhookVerify: [
    "// Verifikasi webhook merchant (Node.js) — WAJIB sebelum memproses event",
    "const crypto = require('crypto');",
    "",
    "function verifyZbpayWebhook(rawBody, signatureHeader, secret) {",
    "  const [tPart, v1Part] = signatureHeader.split(',');",
    "  const t = tPart.replace('t=', '');",
    "  const expected = v1Part.replace('v1=', '');",
    "  // anti-replay: tolak timestamp > 5 menit",
    "  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;",
    "  const mac = crypto.createHmac('sha256', secret).update(t + '.' + rawBody).digest('hex');",
    "  return crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected));",
    "}",
    "// Header dari ZbPay: X-Zbpay-Signature: t=1720000000,v1=abcdef... | X-Zbpay-Event: transaction.success",
  ].join('\n'),
};

ZB.views['/docs'] = async (app) => {
  const s = await ZB.loadSettings();
  const codeBlock = (code) => '<div class="copyable"><button class="btn btn-sm copy-btn" onclick="ZB.copy(this.nextElementSibling.innerText)">Salin</button><pre class="code">' + ZB.esc(code) + '</pre></div>';
  app.innerHTML = ZB.publicShell('/docs', `
  <div class="container" style="padding:120px 24px 80px">
    <div class="eyebrow">Dokumentasi API</div>
    <h1 style="font-size:2.2rem;font-weight:850;letter-spacing:-.02em;text-align:center">Integrasi ZbPay v1</h1>
    <p class="muted center mt8 mb32" style="max-width:620px;margin-left:auto;margin-right:auto">REST API ${''}untuk merchant: autentikasi API key, pembuatan transaksi QRIS, status, saldo, dan webhook bertanda tangan HMAC. Sandbox berlabel TEST; production hanya aktif setelah persetujuan administrator &amp; provider siap.</p>
    <div class="docs-layout">
      <nav class="docs-nav">
        <a href="#intro">Pengantar</a><a href="#auth">Autentikasi</a><a href="#create">Buat Transaksi</a>
        <a href="#get">Detail &amp; Daftar</a><a href="#cancel">Batalkan</a><a href="#balance">Saldo &amp; Akun</a>
        <a href="#webhook">Webhook</a><a href="#errors">Kode Error</a><a href="#limits">Rate Limit</a>
        <a href="#env">Sandbox vs Production</a><a href="#examples">Contoh Integrasi</a>
      </nav>
      <div class="docs-body">
        <h3 id="intro">Pengantar</h3>
        <p>Base URL API: <span class="kbd">/api/v1</span>. Semua respons berbentuk <span class="kbd">{ success, data }</span> atau <span class="kbd">{ success:false, error:{ code, message } }</span>. Nominal selalu <b>integer rupiah</b>.</p>

        <h3 id="auth">Autentikasi API Key</h3>
        <p>Merchant terverifikasi membuat key di <b>Dashboard → API Keys</b>. Format: <span class="kbd">zbpay_test_…</span> (sandbox) dan <span class="kbd">zbpay_live_…</span> (production). Secret hanya tampil sekali saat key dibuat — simpan di server Anda (environment variable), <b>jangan pernah</b> di frontend.</p>
        ${codeBlock('X-Zbpay-Key: zbpay_test_<keyId>_<random>\nX-Zbpay-Secret: zbsec_<secret>\n\n# Alternatif:\nAuthorization: Bearer zbpay_test_<keyId>_<random>:zbsec_<secret>\n\n# Direkomendasikan — signature HMAC atas "<timestamp>.<rawBody>":\nX-Zbpay-Timestamp: 1720000000\nX-Zbpay-Signature: t=1720000000,v1=<hex>')}
        <p class="mt16">API key production hanya dapat dibuat setelah pengajuan production <span class="kbd">APPROVED</span> oleh administrator. IP whitelist &amp; batas request per-menit dapat diatur per key.</p>

        <h3 id="create">Buat Transaksi</h3>
        <p><span class="kbd">POST /api/v1/transactions</span></p>
        ${codeBlock(JSON.stringify({ external_id: 'ORDER-10001', amount: 25000, method: 'QRIS', description: 'Pembayaran pesanan' }, null, 2))}
        <p class="mt16">Respons sukses (201):</p>
        ${codeBlock(JSON.stringify({ success: true, data: { transaction_id: 'ZBP-XXXXXX-XXXXXXXX', external_id: 'ORDER-10001', amount: 25000, fee: 375, net_amount: 24625, method: 'QRIS', env: 'test', status: 'PENDING', checkout_url: 'https://DOMAIN_KAMU/checkout/ZBP-XXXXXX-XXXXXXXX', expires_at: '2027-01-01T00:15:00.000Z', provider: 'sandbox' } }, null, 2))}
        <p class="mt16">Kirim header <span class="kbd">Idempotency-Key</span> (atau <span class="kbd">external_id</span> yang sama per merchant+environment) agar percobaan ulang tidak membuat transaksi ganda. Arahkan pelanggan ke <span class="kbd">checkout_url</span> untuk membayar via QRIS.</p>

        <h3 id="get">Detail &amp; Daftar Transaksi</h3>
        <p><span class="kbd">GET /api/v1/transactions/:id</span> — <span class="kbd">:id</span> boleh berupa Transaction ID ZbPay atau <span class="kbd">external_id</span> Anda.<br>
        <span class="kbd">GET /api/v1/transactions?status=PENDING&amp;page=1&amp;limit=50</span> — daftar (terbatas pada environment API key Anda).</p>

        <h3 id="cancel">Batalkan Transaksi</h3>
        <p><span class="kbd">POST /api/v1/transactions/:id/cancel</span> — hanya transaksi <span class="kbd">PENDING</span> yang dapat dibatalkan.</p>

        <h3 id="balance">Saldo &amp; Akun</h3>
        <p><span class="kbd">GET /api/v1/balance</span> mengembalikan saldo ledger: <span class="kbd">available</span> (hanya dari transaksi SUCCESS terkonfirmasi), <span class="kbd">pending</span> (informasional), <span class="kbd">paidout</span>.<br>
        <span class="kbd">GET /api/v1/account</span> mengembalikan profil &amp; status verifikasi merchant.</p>

        <h3 id="webhook">Webhook Merchant</h3>
        <p>Atur URL &amp; event di <b>Dashboard → Webhooks</b>. Setiap event dikirim dengan header:</p>
        ${codeBlock('X-Zbpay-Event: transaction.success\nX-Zbpay-Timestamp: 1720000000\nX-Zbpay-Signature: t=1720000000,v1=<hmac-sha256 hex>\nX-Zbpay-Delivery-Id: whd_...')}
        <p class="mt16">Event: <span class="kbd">transaction.created</span> <span class="kbd">transaction.success</span> <span class="kbd">transaction.failed</span> <span class="kbd">transaction.expired</span> <span class="kbd">transaction.cancelled</span> <span class="kbd">transaction.refunded</span>. Verifikasi signature dengan secret webhook Anda <b>sebelum</b> memproses event, dan proses secara idempotent berdasarkan <span class="kbd">event_id</span>.</p>
        <div class="mt16">${codeBlock(DOC.webhookVerify)}</div>
        <p class="mt16">Uji endpoint Anda kapan saja: <span class="kbd">POST /api/v1/webhooks/test</span> (API key) atau tombol <i>Kirim Test</i> di dashboard.</p>

        <h3 id="providers">Provider QRIS: BuatQris (uang nyata)</h3>
        <p>ZbPay terintegrasi langsung dengan <b>Open API BuatQris</b> (base URL <span class="kbd">https://api.buatqris.site</span>) — provider yang sama yang dipakai Kayle Pay. Dua cara menghubungkannya:</p>
        <p><b>1) Akun BuatQris merchant sendiri (direkomendasikan):</b> daftar di <span class="kbd">app.buatqris.site</span> → Open API → salin Account ID, Secret Token, Signing Secret → tempel di <b>Dashboard → QRIS Account</b>. QRIS live dibuat dengan kredensial merchant itu, sehingga <b>pembayaran nyata langsung masuk ke saldo BuatQris merchant</b>. ZbPay mencatat transaksi, ledger, dan meneruskan webhook event provider ke webhook merchant Anda.</p>
        <p><b>2) Akun platform ZbPay:</b> administrator mengisi kredensial BuatQris operator di <b>Admin → Payment Providers</b> (atau env <span class="kbd">ZBpay_BUATQRIS_*</span>). Dana masuk saldo BuatQris platform, fee ZbPay tercatat di ledger, dan payout dicairkan via <span class="kbd">api_withdraw</span> BuatQris ke rekening merchant.</p>
        <p>Callback yang didaftarkan di dashboard BuatQris: <span class="kbd">POST [base-url-zbpay]/api/v1/webhooks/provider/buatqris</span> dengan header <span class="kbd">X-BuatQris-Signature: sha256=&lt;HMAC&gt;</span>. Payload sukses berisi <span class="kbd">amount, total_amount, credit_amount, admin_fee, is_test, paid_at</span> — ZbPay menolak event berlabel <span class="kbd">is_test</span> untuk transaksi live.</p>

        <h3 id="errors">Kode Error</h3>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>HTTP</th><th>Makna</th></tr></thead><tbody>
        ${[
          ['API_KEY_REQUIRED / INVALID_API_KEY', '401', 'API key atau secret tidak valid / sudah dicabut.'],
          ['INVALID_SIGNATURE / SIGNATURE_EXPIRED', '401', 'Signature HMAC salah atau timestamp > 5 menit.'],
          ['MERCHANT_NOT_ACTIVE', '403', 'Merchant belum disetujui / ditangguhkan administrator.'],
          ['PRODUCTION_NOT_APPROVED', '403', 'Akses production belum disetujui.'],
          ['PROVIDER_NOT_CONFIGURED', '400', 'PENDING PROVIDER ACTIVATION — belum ada provider production aktif. QRIS palsu tidak diterbitkan.'],
          ['VALIDATION_ERROR', '400', 'Field tidak valid (nominal harus integer rupiah > 0, dst.).'],
          ['AMOUNT_TOO_SMALL / TOO_LARGE / DAILY_LIMIT_EXCEEDED', '400', 'Nominal di luar batas fee setting / limit merchant.'],
          ['INVALID_TRANSITION', '409', 'Transisi status tidak diizinkan (mis. membatalkan transaksi lunas).'],
          ['RATE_LIMITED', '429', 'Batas request per menit key Anda terlampaui.'],
          ['MAINTENANCE', '503', 'Platform dalam mode maintenance.'],
        ].map(([c, h, m]) => `<tr><td class="mono">${c}</td><td>${h}</td><td class="muted">${m}</td></tr>`).join('')}
        </tbody></table></div>

        <h3 id="limits">Rate Limit</h3>
        <p>Default <b>60 request/menit per API key</b> (dapat diatur administrator per key). Endpoint autentikasi dashboard dibatasi terpisah untuk mencegah brute-force.</p>

        <h3 id="env">Sandbox vs Production</h3>
        <p><b>Sandbox (TEST)</b> memakai provider simulasi yang jelas dilabeli TEST — tidak ada uang nyata, tetapi seluruh alur (webhook, ledger, expiry) bekerja persis seperti production.<br>
        <b>Production (LIVE)</b> hanya berjalan bila merchant <span class="kbd">APPROVED</span> <b>dan</b> provider pembayaran berlisensi sudah dikonfigurasi &amp; aktif oleh administrator. Transaksi sandbox dan production tidak pernah bercampur.</p>

        <h3 id="examples">Contoh Integrasi</h3>
        <p><b>JavaScript (Node.js)</b></p>${codeBlock(DOC.jsCreate)}
        <p class="mt24"><b>PHP</b></p>${codeBlock(DOC.phpCreate)}
        <p class="mt24"><b>Python</b></p>${codeBlock(DOC.pyCreate)}
      </div>
    </div>
  </div>`);
};
