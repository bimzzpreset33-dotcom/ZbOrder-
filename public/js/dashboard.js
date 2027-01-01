/* Merchant dashboard views */
(function () {
  const V = ZB.views;

  function shell(active, content) {
    const me = ZB.state.me, m = me.merchant || {};
    const unread = ZB.state.unread || 0;
    const item = (path, icon, label) => `<a class="side-link ${active === path ? 'active' : ''}" href="${path}"><span class="ic">${icon}</span>${label}</a>`;
    return `<div class="shell">
      <aside class="sidebar">
        <div style="padding:2px 10px 6px">${ZB.logo()}</div>
        <div class="side-sec">Menu</div>
        ${item('/dashboard', '▦', 'Overview')}
        ${item('/dashboard/transactions', '⇄', 'Transactions')}
        ${item('/dashboard/create', '＋', 'Create Payment')}
        ${item('/dashboard/api-keys', '⌘', 'API Keys')}
        ${item('/dashboard/qris-connection', '⬢', 'QRIS Account')}
        <a class="side-link" href="/docs"><span class="ic">⎘</span>API Documentation</a>
        ${item('/dashboard/webhooks', '⌁', 'Webhooks')}
        <div class="side-sec">Keuangan</div>
        ${item('/dashboard/balance', '⚖', 'Balance')}
        ${item('/dashboard/payouts', '↗', 'Payouts')}
        <div class="side-sec">Pengaturan</div>
        ${item('/dashboard/developer', '⚙', 'Developer Settings')}
        ${item('/dashboard/profile', '◉', 'Profile')}
        ${item('/dashboard/security', '♜', 'Security')}
        ${item('/dashboard/support', '✉', 'Support')}
        <div class="side-foot mt32" style="padding:0 10px">
          <div class="card" style="padding:16px">
            <div class="stat-lbl">Status Merchant</div>
            <div class="mt8">${ZB.badge(m.status === 'ACTIVE' ? 'ACTIVE' : m.status === 'SUSPENDED' ? 'SUSPENDED' : 'PENDING')}</div>
            <div class="tiny muted mt8">Production API: ${ZB.esc((m.productionStatus || '').replace('_', ' '))}</div>
          </div>
        </div>
      </aside>
      <div class="maincol">
        <div class="topbar">
          <div style="min-width:0">
            <div style="font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ZB.esc(m.businessName || 'Merchant')}</div>
            <div class="tiny muted">${ZB.esc(me.user.email)}</div>
          </div>
          <span style="margin-left:auto"></span>
          <span class="badge b-pending hidden sm-show" id="env-badge">SANDBOX</span>
          <button class="bell" onclick="ZB.navigate('/dashboard/notifications')" title="Notifikasi">🔔${unread ? `<span class="bell-dot">${unread}</span>` : ''}</button>
          <button class="btn btn-sm" onclick="ZB.logout()">Keluar</button>
        </div>
        <div class="content" id="dash-content">${content}</div>
      </div>
    </div>`;
  }
  ZB.dashShell = shell;

  function pendingBanner(m) {
    if (m.status === 'ACTIVE') return '';
    return `<div class="alert alert-warn"><b>Menunggu verifikasi administrator.</b> Akun merchant Anda sedang diperiksa. Pembuatan API key, transaksi, dan webhook aktif setelah administrator menyetujui merchant.</div>`;
  }
  function pageHead(title, sub) {
    return `<h1 class="page-title">${title}</h1>${sub ? `<p class="page-sub">${sub}</p>` : ''}`;
  }
  const txnTable = (items, detailBase) => items.length ? `
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Transaction ID</th><th>External ID</th><th>Nominal</th><th>Status</th><th>Env</th><th>Waktu</th><th></th></tr></thead><tbody>
    ${items.map((t) => `<tr class="rowlink" onclick="ZB.navigate('${detailBase}/${ZB.esc(t.transaction_id)}')">
      <td class="mono">${ZB.esc(t.transaction_id)}</td><td class="mono">${ZB.esc(t.external_id || '—')}</td>
      <td><b>${ZB.fmtRp(t.amount)}</b><div class="tiny muted">fee ${ZB.fmtRp(t.fee)}</div></td>
      <td>${ZB.badge(t.status)}</td><td>${t.env === 'live' ? '<span class="badge b-ok">LIVE</span>' : '<span class="badge b-pending">TEST</span>'}</td>
      <td class="small muted">${ZB.fmtDate(t.created_at)}</td><td class="muted">›</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">Belum ada transaksi.</div>';

  /* ---------- Overview ---------- */
  V['/dashboard'] = async (app) => {
    const me = ZB.state.me;
    app.innerHTML = shell('/dashboard', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/merchant/overview');
    ZB.state.unread = 0;
    try { const n = await ZB.api('/api/merchant/notifications'); ZB.state.unread = n.unread; } catch {}
    const s = d.stats, b = d.balance;
    const maxBar = Math.max(1, ...d.series.map((x) => x.count));
    app.innerHTML = shell('/dashboard', `
      ${pendingBanner(me.merchant)}
      ${pageHead('Overview', 'Ringkasan transaksi & keuangan ' + ZB.esc(me.merchant.businessName || ''))}
      <div class="grid g4 mt24">
        ${[['Total Transaksi', s.total], ['Berhasil', s.success], ['Pending', s.pending], ['Gagal / Kedaluwarsa', s.failed]].map(([l, v]) => `<div class="card"><div class="stat-num">${v}</div><div class="stat-lbl mt8">${l}</div></div>`).join('')}
      </div>
      <div class="grid g3 mt16">
        <div class="card"><div class="stat-lbl">Nilai Transaksi Berhasil</div><div class="stat-num mt8">${ZB.fmtRp(s.successAmount)}</div></div>
        <div class="card"><div class="stat-lbl">Saldo Tersedia (terkonfirmasi)</div><div class="stat-num mt8" style="color:var(--green)">${ZB.fmtRp(b.available)}</div></div>
        <div class="card"><div class="stat-lbl">Saldo Pending + Sudah Dicairkan</div><div class="stat-num mt8">${ZB.fmtRp(b.pending)} <span class="muted small">/ ${ZB.fmtRp(b.paidout)}</span></div></div>
      </div>
      <div class="grid" style="grid-template-columns:2fr 1fr" >
        <div class="card"><div class="stat-lbl">Transaksi 14 Hari Terakhir</div>
          <div class="bars">${d.series.map((x) => `<div class="bar-col"><div class="bar-track"><div class="bar" style="height:${Math.max(3, x.count / maxBar * 100)}%" title="${x.date}: ${x.count} transaksi"></div></div><div class="bar-lbl">${x.date.slice(8)}</div></div>`).join('')}</div>
        </div>
        <div class="card">
          <div class="stat-lbl">Status Kesiapan</div>
          <div class="kv mt8"><span class="k">Verifikasi merchant</span>${ZB.badge(d.merchant.verificationStatus === 'APPROVED' ? 'APPROVED' : d.merchant.verificationStatus)}</div>
          <div class="kv"><span class="k">Akses production API</span>${ZB.badge(d.merchant.productionStatus)}</div>
          <div class="kv"><span class="k">Provider QRIS live</span>${ZB.badge(d.providerActivation)}</div>
          <div class="kv"><span class="k">Provider sandbox</span><span class="badge b-ok">TEST AKTIF</span></div>
          ${d.merchant.status === 'ACTIVE' && d.merchant.productionStatus !== 'APPROVED' ? `<button class="btn btn-primary btn-block mt16" onclick="ZB.navigate('/dashboard/developer')">Ajukan Akses Production</button>` : ''}
        </div>
      </div>
      <h3 style="margin:28px 0 14px;font-size:1.1rem;font-weight:750">Aktivitas Terbaru</h3>
      ${txnTable(d.recent, '/dashboard/transactions')}
    `);
  };

  /* ---------- Transactions ---------- */
  async function txnListView(app, active) {
    app.innerHTML = shell(active, '<p class="muted">Memuat…</p>');
    const render = async (status, q) => {
      const qs = new URLSearchParams({ limit: 100 });
      if (status && status !== 'ALL') qs.set('status', status);
      if (q) qs.set('q', q);
      const d = await ZB.api('/api/merchant/transactions?' + qs);
      const el = document.getElementById('txn-area');
      if (el) el.innerHTML = txnTable(d.items, '/dashboard/transactions');
    };
    let cur = 'ALL';
    app.innerHTML = shell(active, `
      ${pageHead('Transactions', 'Semua transaksi dari dashboard & API. Status hanya berubah melalui konfirmasi provider.')}
      <div class="toolbar">
        <div class="pill-tabs" id="txn-tabs" style="margin:0">
          ${['ALL', 'PENDING', 'SUCCESS', 'FAILED', 'EXPIRED', 'CANCELLED', 'REFUNDED'].map((s) => `<button class="pill-tab ${s === 'ALL' ? 'active' : ''}" data-s="${s}">${s === 'ALL' ? 'Semua' : s}</button>`).join('')}
        </div>
        <span class="spacer"></span>
        <input class="input search-input" id="txn-q" placeholder="Cari Transaction ID / External ID…">
        <button class="btn btn-sm btn-primary" onclick="ZB.navigate('/dashboard/create')">＋ Buat Pembayaran</button>
      </div>
      <div id="txn-area"><p class="muted">Memuat…</p></div>`);
    document.querySelectorAll('#txn-tabs .pill-tab').forEach((b) => b.onclick = () => {
      document.querySelectorAll('#txn-tabs .pill-tab').forEach((x) => x.classList.remove('active'));
      b.classList.add('active'); cur = b.dataset.s; render(cur, ZB.val('txn-q'));
    });
    let deb;
    document.getElementById('txn-q').addEventListener('input', (e) => { clearTimeout(deb); deb = setTimeout(() => render(cur, e.target.value.trim()), 350); });
    await render('ALL', '');
  }
  V['/dashboard/transactions'] = (app) => txnListView(app, '/dashboard/transactions');

  V['/dashboard/transactions/:id'] = async (app, params) => {
    app.innerHTML = shell('/dashboard/transactions', '<p class="muted">Memuat…</p>');
    const t = await ZB.api('/api/merchant/transactions/' + params.id);
    const kv = (k, v) => `<div class="kv"><span class="k">${k}</span><span class="mono" style="text-align:right;word-break:break-all">${v}</span></div>`;
    app.innerHTML = shell('/dashboard/transactions', `
      <button class="btn btn-sm mb16" onclick="ZB.navigate('/dashboard/transactions')">← Semua Transaksi</button>
      ${pageHead('Detail Transaksi', '')}
      <div class="grid g2 mt24" style="align-items:start">
        <div class="card">
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">${ZB.badge(t.status)} ${t.env === 'live' ? '<span class="badge b-ok">LIVE</span>' : '<span class="badge b-pending">TEST</span>'}</div>
          <div class="mt16">
            ${kv('Transaction ID', ZB.esc(t.transaction_id))}
            ${kv('External ID', ZB.esc(t.external_id || '—'))}
            ${kv('Nominal', ZB.fmtRp(t.amount))}
            ${kv('Fee ZbPay', ZB.fmtRp(t.fee))}
            ${kv('Diterima merchant (net)', ZB.fmtRp(t.net_amount))}
            ${kv('Metode', ZB.esc(t.method))}
            ${kv('Provider', ZB.esc(t.provider))}
            ${kv('Provider Ref', ZB.esc(t.provider_ref || '—'))}
            ${kv('Dibuat', ZB.fmtDate(t.created_at))}
            ${kv('Kedaluwarsa', ZB.fmtDate(t.expires_at))}
            ${kv('Dibayar', t.paid_at ? ZB.fmtDate(t.paid_at) : '—')}
            ${kv('Deskripsi', ZB.esc(t.description || '—'))}
          </div>
          <div class="grid g2 mt16" style="gap:10px">
            <a class="btn btn-primary btn-sm center" href="/checkout/${ZB.esc(t.transaction_id)}" target="_blank" rel="noopener">Buka Checkout</a>
            <button class="btn btn-sm" onclick="ZB.copy('${ZB.esc(t.transaction_id)}')">Salin ID</button>
          </div>
          ${t.status === 'PENDING' ? `<button class="btn btn-danger btn-block mt8" id="txn-cancel">Batalkan Transaksi</button>` : ''}
        </div>
        <div>
          ${(t.qr_payload || t.qr_image_url) ? `<div class="card center"><div class="stat-lbl">${t.env === 'test' ? 'QR Sandbox (simulasi visual)' : 'QRIS Provider (' + ZB.esc(t.provider) + ')'}</div><div class="qr-box" style="margin:14px auto">${t.qr_image_url ? `<img src="${ZB.esc(t.qr_image_url)}" alt="QRIS" style="width:210px;height:210px;object-fit:contain">` : ZB.pseudoQR(t.qr_payload, 190)}</div>
          ${t.env === 'test' ? '<p class="tiny" style="color:var(--amber);font-weight:700">SIMULASI TEST — gunakan tombol pembayaran di halaman checkout untuk menyelesaikan simulasi.</p>' : '<p class="small muted">QRIS diterbitkan provider resmi. Pelanggan memindai dari halaman checkout.</p>'}
          <textarea class="input mono mt8" rows="3" readonly onclick="this.select()">${ZB.esc(t.qr_payload)}</textarea></div>` : ''}
          <div class="card mt16"><div class="stat-lbl mb8">Alur Status</div>
          <p class="small muted">Status transaksi hanya berubah melalui webhook/API terverifikasi dari provider. Halaman ini tidak memiliki tombol penanda lunas manual.</p></div>
        </div>
      </div>`);
    const cancel = document.getElementById('txn-cancel');
    if (cancel) cancel.onclick = async () => {
      if (!confirm('Batalkan transaksi pending ini?')) return;
      try { await ZB.api('/api/merchant/transactions/' + t.transaction_id + '/cancel', { method: 'POST', body: {} }); ZB.toast('Transaksi dibatalkan.'); ZB.router(); }
      catch (e) { ZB.toast(e.message, 'err'); }
    };
  };

  /* ---------- Create Payment ---------- */
  V['/dashboard/create'] = async (app) => {
    const me = ZB.state.me;
    app.innerHTML = shell('/dashboard/create', `
      ${pendingBanner(me.merchant)}
      ${pageHead('Create Payment', 'Buat transaksi QRIS baru melalui dashboard. Environment production memerlukan persetujuan & provider aktif.')}
      <div class="card mt24" style="max-width:640px">
        <form id="create-form">
          <div class="field"><label class="label">Environment</label>
            <select class="input" name="env" id="cf-env">
              <option value="test">Sandbox (TEST) — provider simulasi</option>
              <option value="live">Production (LIVE) — provider resmi</option>
            </select>
            <p class="tiny muted mt8" id="cf-env-note">Mode sandbox aktif untuk semua merchant terverifikasi.</p></div>
          <div class="field"><label class="label">Nominal (Rp, bilangan bulat) *</label><input class="input" name="amount" type="number" min="1000" step="1" required placeholder="25000"></div>
          <div class="field"><label class="label">External ID (opsional, idempotent)</label><input class="input" name="external_id" placeholder="ORDER-10001"></div>
          <div class="field"><label class="label">Deskripsi</label><input class="input" name="description" placeholder="Pembayaran pesanan"></div>
          <div id="create-err"></div>
          <button class="btn btn-primary btn-block" type="submit">Buat Transaksi</button>
        </form>
      </div>
      <div id="create-result" class="mt24"></div>`);
    document.getElementById('cf-env').addEventListener('change', (e) => {
      document.getElementById('cf-env-note').textContent = e.target.value === 'live'
        ? 'LIVE hanya jika akses production Anda APPROVED dan provider berlisensi aktif. Jika belum, server akan menolak dengan pesan PENDING PROVIDER ACTIVATION.'
        : 'Mode sandbox aktif untuk semua merchant terverifikasi.';
    });
    document.getElementById('create-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = ZB.formObj(e.target);
      try {
        const t = await ZB.api('/api/merchant/transactions', { method: 'POST', body: { amount: parseInt(f.amount, 10), external_id: f.external_id || undefined, description: f.description, env: f.env, method: 'QRIS' } });
        document.getElementById('create-result').innerHTML = `
          <div class="card alert-ok" style="border-width:1px">
            <div class="stat-lbl">Transaksi Dibuat ${ZB.badge(t.status)} ${t.env === 'live' ? '<span class="badge b-ok">LIVE</span>' : '<span class="badge b-pending">TEST</span>'}</div>
            <div class="kv mt8"><span class="k">Transaction ID</span><span class="mono">${ZB.esc(t.transaction_id)}</span></div>
            <div class="kv"><span class="k">Nominal</span><b>${ZB.fmtRp(t.amount)}</b></div>
            <div class="kv"><span class="k">Fee / Net</span><span>${ZB.fmtRp(t.fee)} / ${ZB.fmtRp(t.net_amount)}</span></div>
            <div class="kv"><span class="k">Batas pembayaran</span><span>${ZB.fmtDate(t.expires_at)}</span></div>
            <div class="grid g2 mt16" style="gap:10px">
              <a class="btn btn-primary btn-sm center" href="/checkout/${ZB.esc(t.transaction_id)}" target="_blank" rel="noopener">Buka Halaman Checkout</a>
              <button class="btn btn-sm" onclick="ZB.copy('${ZB.esc(t.transaction_id)}')">Salin Transaction ID</button>
            </div>
          </div>`;
        ZB.toast('Transaksi berhasil dibuat.');
      } catch (err) { document.getElementById('create-err').innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
    });
  };

  /* ---------- API Keys ---------- */
  V['/dashboard/api-keys'] = async (app) => {
    app.innerHTML = shell('/dashboard/api-keys', '<p class="muted">Memuat…</p>');
    const render = async () => {
      const keys = await ZB.api('/api/merchant/api-keys');
      const logs = await ZB.api('/api/merchant/api-logs?limit=15').catch(() => ({ items: [] }));
      const el = document.getElementById('keys-area');
      if (!el) return;
      el.innerHTML = `
        ${keys.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Label</th><th>Key</th><th>Env</th><th>Status</th><th>Terakhir Dipakai</th><th>Aksi</th></tr></thead><tbody>
        ${keys.map((k) => `<tr><td><b>${ZB.esc(k.label)}</b><div class="tiny muted">${k.rateLimitPerMin}/menit${k.ipWhitelist.length ? ' · IP: ' + ZB.esc(k.ipWhitelist.join(', ')) : ''}</div></td>
          <td class="mono">${ZB.esc(k.prefix)}</td><td>${k.env === 'live' ? '<span class="badge b-ok">LIVE</span>' : '<span class="badge b-pending">TEST</span>'}</td><td>${ZB.badge(k.status)}</td>
          <td class="small muted">${k.lastUsedAt ? ZB.fmtDate(k.lastUsedAt) : 'Belum pernah'}<div class="tiny">${ZB.esc(k.lastIp || '')}</div></td>
          <td style="white-space:nowrap">${k.status === 'active' ? `<button class="btn btn-sm" onclick="ZB.act.regenKey('${k.id}')">Regenerate</button> <button class="btn btn-sm btn-danger" onclick="ZB.act.revokeKey('${k.id}')">Revoke</button>` : '<span class="tiny muted">dicabut</span>'}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="card empty">Belum ada API key. Buat key sandbox pertama Anda di bawah.</div>'}
        <h3 style="margin:28px 0 12px;font-size:1.05rem;font-weight:750">Aktivitas API Terakhir</h3>
        ${logs.items && logs.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Waktu</th><th>Method</th><th>Path</th><th>IP</th></tr></thead><tbody>
          ${logs.items.map((l) => `<tr><td class="small muted">${ZB.fmtDate(l.createdAt)}</td><td class="mono">${ZB.esc(l.method)}</td><td class="mono">${ZB.esc(l.path)}</td><td class="small muted">${ZB.esc(l.ip || '')}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted small">Belum ada aktivitas API.</p>'}`;
    };
    app.innerHTML = shell('/dashboard/api-keys', `
      ${pendingBanner(ZB.state.me.merchant)}
      ${pageHead('API Keys', 'Kredensial server-to-server. Secret hanya tampil SATU kali saat dibuat — simpan di environment variable server Anda, jangan pernah di frontend.')}
      <div class="card mt24" style="max-width:640px">
        <form id="key-form">
          <div class="grid g2" style="gap:12px">
            <div class="field"><label class="label">Label</label><input class="input" name="label" placeholder="Server produksi utama"></div>
            <div class="field"><label class="label">Environment</label><select class="input" name="env"><option value="test">Test (sandbox)</option><option value="live">Live (production — perlu APPROVED)</option></select></div>
          </div>
          <div class="grid g2" style="gap:12px">
            <div class="field"><label class="label">Rate limit (req/menit, 0=default)</label><input class="input" name="rateLimitPerMin" type="number" min="0" value="0"></div>
            <div class="field"><label class="label">IP whitelist (pisahkan koma, opsional)</label><input class="input" name="ipWhitelist" placeholder="203.0.113.10"></div>
          </div>
          <div id="key-err"></div>
          <button class="btn btn-primary" type="submit">Generate API Key</button>
        </form>
      </div>
      <div id="keys-area" class="mt24"><p class="muted">Memuat…</p></div>`);
    ZB.act.showSecret = (d) => {
      ZB.modal(`
        <div class="center"><div class="status-hero">⚿</div><h3 style="font-size:1.25rem;font-weight:800">Simpan kredensial Anda sekarang</h3>
        <p class="muted small mt8">Secret hanya ditampilkan sekali dan disimpan ter-hash di server.</p></div>
        <div class="field mt24"><label class="label">API Key (${d.env})</label><input class="input mono" readonly value="${ZB.esc(d.apiKey)}" onclick="this.select()"></div>
        <div class="field"><label class="label">Secret Key</label><input class="input mono" readonly value="${ZB.esc(d.secret)}" onclick="this.select()"></div>
        <div class="grid g2" style="gap:10px"><button class="btn btn-primary" onclick="ZB.copy('${ZB.esc(d.apiKey)}:${ZB.esc(d.secret)}')">Salin Keduanya</button><button class="btn" onclick="ZB.closeModal()">Selesai</button></div>`);
    };
    ZB.act.revokeKey = async (id) => { if (!confirm('Cabut API key ini? Integrasi yang memakainya akan langsung berhenti.')) return; try { await ZB.api('/api/merchant/api-keys/' + id + '/revoke', { method: 'POST', body: {} }); ZB.toast('API key dicabut.'); render(); } catch (e) { ZB.toast(e.message, 'err'); } };
    ZB.act.regenKey = async (id) => { if (!confirm('Regenerate key? Key lama langsung dicabut dan Anda menerima secret baru (tampil sekali).')) return; try { const d = await ZB.api('/api/merchant/api-keys/' + id + '/regenerate', { method: 'POST', body: {} }); ZB.act.showSecret(d); render(); } catch (e) { ZB.toast(e.message, 'err'); } };
    document.getElementById('key-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const f = ZB.formObj(e.target);
        const d = await ZB.api('/api/merchant/api-keys', { method: 'POST', body: { label: f.label, env: f.env, rateLimitPerMin: parseInt(f.rateLimitPerMin, 10) || 0, ipWhitelist: f.ipWhitelist } });
        ZB.act.showSecret(d); e.target.reset(); render();
      } catch (err) { document.getElementById('key-err').innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
    });
    await render();
  };

  /* ---------- Webhooks ---------- */
  V['/dashboard/webhooks'] = async (app) => {
    app.innerHTML = shell('/dashboard/webhooks', '<p class="muted">Memuat…</p>');
    const EVENTS = ['transaction.created', 'transaction.success', 'transaction.failed', 'transaction.expired', 'transaction.cancelled', 'transaction.refunded'];
    const render = async () => {
      const hooks = await ZB.api('/api/merchant/webhooks');
      const dels = await ZB.api('/api/merchant/webhook-deliveries?limit=20');
      const el = document.getElementById('hooks-area'); if (!el) return;
      el.innerHTML = `
        ${hooks.length ? hooks.map((w) => `<div class="card mb16">
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b class="mono" style="word-break:break-all">${ZB.esc(w.url)}</b>${ZB.badge(w.status)}<span class="tiny muted">${ZB.esc((w.events || []).join(', '))}</span></div>
          <div class="mt16" style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-sm" onclick="ZB.act.testHook('${w.id}')">Kirim Test</button>
            <button class="btn btn-sm" onclick="ZB.act.toggleHook('${w.id}','${w.status}')">${w.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}</button>
            <button class="btn btn-sm btn-danger" onclick="ZB.act.delHook('${w.id}')">Hapus</button>
          </div></div>`).join('') : '<div class="card empty">Belum ada endpoint webhook.</div>'}
        <h3 style="margin:26px 0 12px;font-size:1.05rem;font-weight:750">Riwayat Pengiriman</h3>
        ${dels.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Waktu</th><th>Event</th><th>Status</th><th>HTTP</th><th>Attempts</th><th></th></tr></thead><tbody>
        ${dels.items.map((d) => `<tr><td class="small muted">${ZB.fmtDate(d.createdAt)}</td><td class="mono">${ZB.esc(d.event)}</td><td>${ZB.badge(d.status)}</td><td>${d.lastStatusCode ?? '—'}</td><td>${d.attempts}</td>
        <td>${d.status !== 'success' ? `<button class="btn btn-sm" onclick="ZB.act.retryDel('${d.id}')">Retry</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted small">Belum ada pengiriman.</p>'}`;
    };
    app.innerHTML = shell('/dashboard/webhooks', `
      ${pageHead('Webhooks', 'Notifikasi server-to-server bertanda tangan HMAC-SHA256 (header t=…,v1=…). Retry otomatis dengan exponential backoff hingga 5x percobaan.')}
      <div class="card mt24" style="max-width:680px">
        <form id="hook-form">
          <div class="field"><label class="label">Endpoint URL *</label><input class="input" name="url" type="url" required placeholder="https://server-anda.id/webhooks/zbpay"></div>
          <div class="field"><label class="label">Event yang diterima</label>
            ${EVENTS.map((e) => `<label class="checkrow"><input type="checkbox" name="ev" value="${e}"> ${e}</label>`).join('')}
            <label class="checkrow"><input type="checkbox" name="evAll" checked> Semua event (*)</label></div>
          <div class="field"><label class="label">Deskripsi (opsional)</label><input class="input" name="description" placeholder="Listener utama aplikasi"></div>
          <div id="hook-err"></div>
          <button class="btn btn-primary" type="submit">Tambah Webhook</button>
        </form>
      </div>
      <div id="hooks-area" class="mt24"><p class="muted">Memuat…</p></div>`);
    ZB.act.testHook = async (id) => { try { const d = await ZB.api('/api/merchant/webhooks/' + id + '/test', { method: 'POST', body: {} }); ZB.toast('Event test dikirim. Periksa riwayat pengiriman.'); render(); } catch (e) { ZB.toast(e.message, 'err'); } };
    ZB.act.toggleHook = async (id, cur) => { try { await ZB.api('/api/merchant/webhooks/' + id, { method: 'PUT', body: { status: cur === 'active' ? 'disabled' : 'active' } }); render(); } catch (e) { ZB.toast(e.message, 'err'); } };
    ZB.act.delHook = async (id) => { if (!confirm('Hapus endpoint webhook ini?')) return; try { await ZB.api('/api/merchant/webhooks/' + id, { method: 'DELETE' }); render(); } catch (e) { ZB.toast(e.message, 'err'); } };
    ZB.act.retryDel = async (id) => { try { await ZB.api('/api/merchant/webhook-deliveries/' + id + '/retry', { method: 'POST', body: {} }); ZB.toast('Percobaan ulang dilakukan.'); render(); } catch (e) { ZB.toast(e.message, 'err'); } };
    document.getElementById('hook-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const events = fd.get('evAll') ? ['*'] : fd.getAll('ev');
      try {
        const d = await ZB.api('/api/merchant/webhooks', { method: 'POST', body: { url: fd.get('url'), events, description: fd.get('description') } });
        ZB.modal(`<div class="center"><h3 style="font-weight:800;font-size:1.2rem">Webhook Secret Anda</h3><p class="muted small mt8">Simpan sekarang — hanya tampil sekali. Pakai untuk memverifikasi signature HMAC.</p></div>
          <div class="field mt16"><label class="label">Webhook Secret</label><input class="input mono" readonly value="${ZB.esc(d.secret)}" onclick="this.select()"></div>
          <button class="btn btn-primary btn-block" onclick="ZB.closeModal()">Selesai</button>`);
        e.target.reset(); render();
      } catch (err) { document.getElementById('hook-err').innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
    });
    await render();
  };

  /* ---------- Balance ---------- */
  V['/dashboard/balance'] = async (app) => {
    app.innerHTML = shell('/dashboard/balance', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/merchant/balance?limit=100');
    const b = d.balances;
    app.innerHTML = shell('/dashboard/balance', `
      ${pageHead('Balance', 'Saldo berasal dari ledger double-entry. Hanya transaksi SUCCESS terkonfirmasi provider yang masuk ke saldo tersedia.')}
      <div class="grid g3 mt24">
        <div class="card"><div class="stat-lbl">Saldo Tersedia</div><div class="stat-num mt8" style="color:var(--green)">${ZB.fmtRp(b.available)}</div></div>
        <div class="card"><div class="stat-lbl">Pending (belum terkonfirmasi)</div><div class="stat-num mt8">${ZB.fmtRp(b.pending)}</div><p class="tiny muted mt8">Transaksi pending TIDAK dapat dicairkan.</p></div>
        <div class="card"><div class="stat-lbl">Sudah Dicairkan</div><div class="stat-num mt8">${ZB.fmtRp(b.paidout)}</div></div>
      </div>
      <h3 style="margin:28px 0 12px;font-size:1.05rem;font-weight:750">Jurnal Ledger</h3>
      ${d.entries.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Waktu</th><th>Tipe</th><th>Akun</th><th>Debit</th><th>Kredit</th><th>Referensi</th></tr></thead><tbody>
        ${d.entries.items.map((e) => `<tr><td class="small muted">${ZB.fmtDate(e.createdAt)}</td><td class="mono">${ZB.esc(e.type)}</td><td class="mono small">${ZB.esc(e.accountCode)}</td>
        <td>${e.debit ? ZB.fmtRp(e.debit) : '—'}</td><td>${e.credit ? ZB.fmtRp(e.credit) : '—'}</td><td class="mono small">${ZB.esc(e.transactionId || '—')}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="card empty">Belum ada jurnal. Saldo muncul setelah transaksi pertama berhasil terkonfirmasi provider.</div>'}`);
  };

  /* ---------- Payouts ---------- */
  V['/dashboard/payouts'] = async (app) => {
    app.innerHTML = shell('/dashboard/payouts', '<p class="muted">Memuat…</p>');
    const dev = await ZB.api('/api/merchant/developer-settings');
    const supported = dev.liveProviderSupportsPayout;
    const render = async () => {
      const list = await ZB.api('/api/merchant/payouts');
      const el = document.getElementById('payout-area'); if (!el) return;
      el.innerHTML = list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Waktu</th><th>Nominal</th><th>Rekening</th><th>Status</th><th>Catatan</th></tr></thead><tbody>
        ${list.map((p) => `<tr><td class="small muted">${ZB.fmtDate(p.createdAt)}</td><td><b>${ZB.fmtRp(p.amount)}</b></td><td class="small">${ZB.esc(p.bankName)} ••••${ZB.esc(p.accountNumberLast4)}<div class="tiny muted">${ZB.esc(p.accountName)}</div></td><td>${ZB.badge(p.status)}</td><td class="small muted">${ZB.esc(p.note || '')}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="card empty">Belum ada permintaan pencairan.</div>';
    };
    app.innerHTML = shell('/dashboard/payouts', `
      ${pageHead('Payouts', 'Pengajuan pencairan dana ke rekening Anda.')}
      ${supported ? '' : `<div class="alert alert-warn mt16"><b>Pencairan belum aktif.</b> Provider pembayaran production saat ini belum mendukung payout, atau belum terkonfigurasi. Pengajuan tetap tercatat sebagai <b>PENDING_PROVIDER</b> dan dana TIDAK dipindahkan hingga provider mendukungnya — ZbPay tidak memindahkan angka saldo begitu saja.</div>`}
      <div class="card mt16" style="max-width:620px">
        <form id="po-form">
          <div class="field"><label class="label">Nominal (Rp) *</label><input class="input" name="amount" type="number" min="10000" step="1" required></div>
          <div class="grid g2" style="gap:12px">
            <div class="field"><label class="label">Bank *</label><input class="input" name="bankName" required placeholder="BCA / Mandiri / …"></div>
            <div class="field"><label class="label">Nomor Rekening *</label><input class="input" name="accountNumber" required inputmode="numeric"></div>
          </div>
          <div class="field"><label class="label">Nama Pemilik Rekening *</label><input class="input" name="accountName" required></div>
          <div id="po-err"></div>
          <button class="btn btn-primary" type="submit">Ajukan Pencairan</button>
        </form>
      </div>
      <div id="payout-area" class="mt24"><p class="muted">Memuat…</p></div>`);
    document.getElementById('po-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = ZB.formObj(e.target);
      try { await ZB.api('/api/merchant/payouts', { method: 'POST', body: { ...f, amount: parseInt(f.amount, 10) } }); ZB.toast('Pengajuan pencairan tercatat.'); e.target.reset(); render(); }
      catch (err) { document.getElementById('po-err').innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
    });
    await render();
  };

  /* ---------- Developer settings / production ---------- */
  V['/dashboard/developer'] = async (app) => {
    app.innerHTML = shell('/dashboard/developer', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/merchant/developer-settings');
    const m = ZB.state.me.merchant;
    app.innerHTML = shell('/dashboard/developer', `
      ${pageHead('Developer Settings', 'Kesiapan API sandbox & production untuk merchant Anda.')}
      <div class="grid g2 mt24" style="align-items:start">
        <div class="card">
          <div class="stat-lbl">Akses Production API</div>
          <div class="mt8">${ZB.badge(d.merchant.productionStatus)}</div>
          ${m.productionReason ? `<p class="small muted mt8">Catatan administrator: ${ZB.esc(m.productionReason)}</p>` : ''}
          ${d.merchant.status === 'ACTIVE' && d.merchant.productionStatus !== 'APPROVED' ? `
          <form id="prod-form" class="mt16">
            <div class="field"><label class="label">Catatan pengajuan (bisnis, volume, dokumen pendukung)</label><textarea class="input" name="notes" rows="3" placeholder="Ceritakan bisnis & kesiapan integrasi Anda"></textarea></div>
            <button class="btn btn-primary btn-block">${d.merchant.productionStatus === 'NOT_REQUESTED' ? 'Ajukan Akses Production' : 'Perbarui Pengajuan'}</button>
          </form>` : d.merchant.productionStatus === 'APPROVED' ? '<div class="alert alert-ok mt16">Akses production Anda telah disetujui. Buat API key LIVE di menu API Keys.</div>' : '<p class="small muted mt16">Pengajuan production tersedia setelah merchant terverifikasi ACTIVE.</p>'}
          <hr class="sep">
          <div class="kv"><span class="k">Limit per transaksi</span><span>${d.merchant.perTxnLimit ? ZB.fmtRp(d.merchant.perTxnLimit) : 'Mengikuti fee setting'}</span></div>
          <div class="kv"><span class="k">Limit harian</span><span>${d.merchant.dailyLimit ? ZB.fmtRp(d.merchant.dailyLimit) : 'Mengikuti fee setting'}</span></div>
          <div class="kv"><span class="k">Default rate limit</span><span>${d.defaultRateLimit} req/menit/key</span></div>
        </div>
        <div class="card">
          <div class="stat-lbl">Status Provider</div>
          <div class="kv mt8"><span class="k">Sandbox</span><span class="badge b-ok">TEST AKTIF</span></div>
          <div class="kv"><span class="k">Production QRIS</span>${ZB.badge(d.providerActivation)}</div>
          <div class="kv"><span class="k">Base URL deployment</span><span class="mono small">${ZB.esc(d.baseUrl || '(atur ZBpay_BASE_URL di server)')}</span></div>
          <p class="small muted mt16">Transaksi production hanya dapat dibuat bila: merchant terverifikasi ACTIVE, pengajuan production APPROVED, dan provider berlisensi terkonfigurasi aktif oleh administrator.</p>
          <a class="btn btn-sm mt16" href="/docs">Dokumentasi API</a>
        </div>
      </div>`);
    const form = document.getElementById('prod-form');
    if (form) form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await ZB.api('/api/merchant/production-access/request', { method: 'POST', body: ZB.formObj(e.target) }); ZB.toast('Pengajuan production terkirim ke administrator.'); ZB.loadMe().then(() => ZB.router()); }
      catch (err) { ZB.toast(err.message, 'err'); }
    });
  };

  /* ---------- Profile ---------- */
  V['/dashboard/profile'] = async (app) => {
    app.innerHTML = shell('/dashboard/profile', '<p class="muted">Memuat…</p>');
    const m = await ZB.api('/api/merchant/profile');
    app.innerHTML = shell('/dashboard/profile', `
      ${pageHead('Profile', 'Data bisnis merchant. Perubahan data memerlukan verifikasi ulang oleh administrator bila diperlukan.')}
      <div class="card mt24" style="max-width:680px">
        <form id="prof-form">
          <div class="field"><label class="label">Nama Bisnis</label><input class="input" name="businessName" value="${ZB.esc(m.businessName)}"></div>
          <div class="field"><label class="label">Nama Legal</label><input class="input" name="legalName" value="${ZB.esc(m.legalName)}"></div>
          <div class="grid g2" style="gap:12px">
            <div class="field"><label class="label">Email</label><input class="input" name="email" type="email" value="${ZB.esc(m.email)}"></div>
            <div class="field"><label class="label">Telepon / WA</label><input class="input" name="phone" value="${ZB.esc(m.phone || '')}"></div>
          </div>
          <div class="grid g2" style="gap:12px">
            <div class="field"><label class="label">Kategori</label><input class="input" name="category" value="${ZB.esc(m.category || '')}"></div>
            <div class="field"><label class="label">Website</label><input class="input" name="website" value="${ZB.esc(m.website || '')}"></div>
          </div>
          <div class="field"><label class="label">Alamat</label><textarea class="input" name="address" rows="2">${ZB.esc(m.address || '')}</textarea></div>
          <div class="kv"><span class="k">Status verifikasi</span>${ZB.badge(m.verificationStatus)}</div>
          <div class="kv"><span class="k">Merchant sejak</span><span>${ZB.fmtDate(m.createdAt)}</span></div>
          <button class="btn btn-primary mt16" type="submit">Simpan Profil</button>
        </form>
      </div>`);
    document.getElementById('prof-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await ZB.api('/api/merchant/profile', { method: 'PUT', body: ZB.formObj(e.target) }); ZB.toast('Profil disimpan.'); ZB.loadMe(); }
      catch (err) { ZB.toast(err.message, 'err'); }
    });
  };

  /* ---------- Security ---------- */
  V['/dashboard/security'] = async (app) => {
    const me = ZB.state.me;
    const sessions = await ZB.api('/api/auth/sessions').catch(() => []);
    app.innerHTML = shell('/dashboard/security', `
      ${pageHead('Security', 'Password, MFA TOTP, dan sesi aktif akun Anda.')}
      <div class="grid g2 mt24" style="align-items:start">
        <div class="card">
          <h3 style="font-weight:750;margin-bottom:16px">Ganti Password</h3>
          <form id="pw-form">
            <div class="field"><label class="label">Password saat ini</label><input class="input" name="currentPassword" type="password" required></div>
            <div class="field"><label class="label">Password baru</label><input class="input" name="newPassword" type="password" required></div>
            <button class="btn btn-primary">Ubah Password</button>
          </form>
          <hr class="sep">
          <h3 style="font-weight:750;margin-bottom:10px">Multi-Factor Authentication (TOTP)</h3>
          <p class="small muted">Status: ${me.user.mfaEnabled ? '<b style="color:var(--green)">Aktif</b>' : '<b style="color:var(--amber)">Nonaktif</b>'} — pindai secret setup dengan Google Authenticator / Authy, lalu verifikasi dengan kode 6 digit.</p>
          <div id="mfa-area" class="mt16">
            ${me.user.mfaEnabled
              ? `<form id="mfa-off"><div class="field"><label class="label">Kode MFA saat ini</label><input class="input" name="code" required placeholder="123456"></div><div class="field"><label class="label">Password akun</label><input class="input" name="password" type="password" required></div><button class="btn btn-danger">Nonaktifkan MFA</button></form>`
              : `<button class="btn" id="mfa-setup-btn">Mulai Setup MFA</button><div id="mfa-setup-result"></div>`}
          </div>
        </div>
        <div class="card">
          <h3 style="font-weight:750;margin-bottom:16px">Sesi Aktif</h3>
          ${sessions.map((s) => `<div class="kv"><span><span class="mono small">${ZB.esc(s.ip || '—')}</span><div class="tiny muted">${ZB.esc((s.userAgent || '').slice(0, 60))} · ${ZB.fmtDate(s.createdAt)}</div></span>
          ${s.current ? '<span class="badge b-neutral">Sesi ini</span>' : `<button class="btn btn-sm btn-danger" onclick="ZB.act.revokeSession('${s.id}')">Cabut</button>`}</div>`).join('') || '<p class="muted small">Tidak ada sesi.</p>'}
        </div>
      </div>`);
    ZB.act.revokeSession = async (id) => { try { await ZB.api('/api/auth/sessions/' + id, { method: 'DELETE' }); ZB.toast('Sesi dicabut.'); ZB.router(); } catch (e) { ZB.toast(e.message, 'err'); } };
    document.getElementById('pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await ZB.api('/api/auth/change-password', { method: 'POST', body: ZB.formObj(e.target) }); ZB.toast('Password berhasil diubah. Sesi lain telah dicabut.'); e.target.reset(); }
      catch (err) { ZB.toast(err.message, 'err'); }
    });
    const setupBtn = document.getElementById('mfa-setup-btn');
    if (setupBtn) setupBtn.onclick = async () => {
      try {
        const d = await ZB.api('/api/auth/mfa/setup', { method: 'POST', body: {} });
        document.getElementById('mfa-setup-result').innerHTML = `
          <div class="alert mt16"><div class="stat-lbl">Secret TOTP (masukkan manual ke authenticator)</div>
          <div class="mono" style="font-size:1.05rem;word-break:break-all;margin:8px 0">${ZB.esc(d.secret)}</div>
          <div class="tiny muted">atau URI: <span class="mono" style="word-break:break-all">${ZB.esc(d.otpauthUrl)}</span></div></div>
          <form id="mfa-on"><div class="field"><label class="label">Kode verifikasi dari authenticator</label><input class="input" name="code" required placeholder="123456"></div>
          <button class="btn btn-primary">Aktifkan MFA</button></form>`;
        document.getElementById('mfa-on').addEventListener('submit', async (e) => {
          e.preventDefault();
          try { await ZB.api('/api/auth/mfa/enable', { method: 'POST', body: ZB.formObj(e.target) }); ZB.toast('MFA berhasil diaktifkan.'); await ZB.loadMe(); ZB.router(); }
          catch (err) { ZB.toast(err.message, 'err'); }
        });
      } catch (err) { ZB.toast(err.message, 'err'); }
    };
    const mfaOff = document.getElementById('mfa-off');
    if (mfaOff) mfaOff.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await ZB.api('/api/auth/mfa/disable', { method: 'POST', body: ZB.formObj(e.target) }); ZB.toast('MFA dinonaktifkan.'); await ZB.loadMe(); ZB.router(); }
      catch (err) { ZB.toast(err.message, 'err'); }
    });
  };


  /* ---------- BuatQris own-account connection ---------- */
  V['/dashboard/qris-connection'] = async (app) => {
    app.innerHTML = shell('/dashboard/qris-connection', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/merchant/qris-connection');
    app.innerHTML = shell('/dashboard/qris-connection', `
      ${pageHead('QRIS Account — BuatQris', 'Hubungkan akun BuatQris MILIK ANDA SENDIRI agar pembayaran QRIS nyata langsung masuk ke saldo BuatQris Anda. Kredensial terenkripsi & tidak pernah ditampilkan lagi.')}
      <div class="alert mt16"><b>Cara mendapatkan kredensial:</b> daftar di <span class="mono">app.buatqris.site</span> → menu <b>Open API</b> → salin <b>Account ID</b>, <b>Secret Token</b>, dan <b>Signing Secret</b>. Lalu atur Callback URL di dashboard BuatQris ke alamat di bawah ini.</div>
      <div class="grid g2 mt16" style="align-items:start">
        <div class="card">
          <div class="kv"><span class="k">Mode aktif</span><b>${d.mode === 'own' ? 'Akun BuatQris saya sendiri' : 'Platform ZbPay'}</b></div>
          <div class="kv"><span class="k">Kredensial terhubung</span>${d.connected ? '<span class="badge b-ok">TERHUBUNG</span>' : '<span class="badge b-fail">BELUM</span>'}</div>
          <div class="kv"><span class="k">Account ID</span><span class="mono">${ZB.esc(d.accountIdMasked || '—')}</span></div>
          <div class="kv"><span class="k">Secret Token</span><span>${d.hasSecretToken ? 'tersimpan terenkripsi' : '—'}</span></div>
          <div class="kv"><span class="k">Penyelesaian terakhir</span><span class="small muted">${d.lastTestAt ? ZB.fmtDate(d.lastTestAt) + ' — ' + ZB.esc(d.lastTestResult || '') : 'Belum pernah'}</span></div>
          <div class="field mt16"><label class="label">Callback / Webhook URL (daftar di BuatQris)</label>
            <div style="display:flex;gap:8px"><input class="input mono" readonly value="${ZB.esc(d.callbackUrl)}" onclick="this.select()"><button class="btn btn-sm" type="button" onclick="ZB.copy('${ZB.esc(d.callbackUrl)}')">Salin</button></div></div>
          <div class="grid g2 mt8" style="gap:8px">
            <button class="btn btn-sm ${d.mode === 'own' ? 'btn-primary' : ''}" id="qc-mode-own" ${d.connected ? '' : 'disabled'}>Pakai Akun Saya</button>
            <button class="btn btn-sm ${d.mode === 'platform' ? 'btn-primary' : ''}" id="qc-mode-platform">Pakai Platform ZbPay</button>
          </div>
          <p class="tiny muted mt8">Mode akun sendiri: QRIS dibuat dengan kredensial Anda, uang masuk saldo BuatQris Anda (fee BuatQris dipotong di sana), fee platform ZbPay Rp0 untuk transaksi ini.</p>
        </div>
        <div class="card">
          <h3 style="font-weight:750;margin-bottom:16px">Hubungkan / Perbarui Kredensial</h3>
          <form id="qc-form">
            <div class="field"><label class="label">BuatQris Account ID *</label><input class="input mono" name="account_id" required placeholder="dari dashboard BuatQris → Open API"></div>
            <div class="field"><label class="label">BuatQris Secret Token *</label><input class="input mono" name="secret_token" type="password" autocomplete="off" required placeholder="sk_live_… (hanya tampil di sini)"></div>
            <div class="field"><label class="label">Signing Secret (webhook) *</label><input class="input mono" name="signing_secret" type="password" autocomplete="off" required placeholder="untuk verifikasi X-BuatQris-Signature"></div>
            <div class="grid g2" style="gap:12px">
              <div class="field"><label class="label">Metode QRIS</label><select class="input" name="qris_method">
                <option value="">Default akun BuatQris</option><option value="qris_one">QRIS 1 (qris_one)</option><option value="qris_two">QRIS 2 (qris_two)</option><option value="qris_three">QRIS 3 (qris_three)</option><option value="qris_four">QRIS 4 (qris_four)</option></select></div>
              <div class="field"><label class="label">Fee BuatQris ditanggung</label><select class="input" name="fee_by"><option value="user">Saya (potong saldo)</option><option value="buyer">Pembeli</option></select></div>
            </div>
            <div class="field"><label class="label">Nama UMKM di QR (maks 15 huruf, opsional)</label><input class="input" name="umkm_name" maxlength="15" placeholder="Nama toko Anda"></div>
            <div id="qc-err"></div>
            <div class="grid g2" style="gap:10px">
              <button class="btn btn-primary" type="submit">Simpan Kredensial</button>
              <button class="btn" type="button" id="qc-test">Uji Koneksi (test=1)</button>
            </div>
            <p class="tiny muted mt8">Uji koneksi membuat 1 transaksi sandbox (test=1) di BuatQris untuk memvalidasi kredensial — tanpa uang nyata dan tanpa menambah saldo.</p>
          </form>
        </div>
      </div>`);
    const setMode = async (mode) => { try { await ZB.api('/api/merchant/qris-connection/mode', { method: 'POST', body: { mode } }); ZB.toast(mode === 'own' ? 'Mode akun BuatQris sendiri aktif.' : 'Mode platform ZbPay aktif.'); ZB.router(); } catch (e) { ZB.toast(e.message, 'err'); } };
    document.getElementById('qc-mode-own').onclick = () => setMode('own');
    document.getElementById('qc-mode-platform').onclick = () => setMode('platform');
    document.getElementById('qc-test').onclick = async () => {
      const btn = document.getElementById('qc-test'); btn.disabled = true; btn.textContent = 'Menguji…';
      try { const r = await ZB.api('/api/merchant/qris-connection/test', { method: 'POST', body: {} }); ZB.toast(r.ok ? 'Terhubung: ' + r.message : 'Gagal: ' + r.message, r.ok ? 'ok' : 'err'); }
      catch (e) { ZB.toast(e.message, 'err'); }
      btn.disabled = false; btn.textContent = 'Uji Koneksi (test=1)';
    };
    document.getElementById('qc-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await ZB.api('/api/merchant/qris-connection', { method: 'POST', body: ZB.formObj(e.target) }); ZB.toast('Kredensial BuatQris tersimpan terenkripsi. Mode akun sendiri aktif.'); ZB.router(); }
      catch (err) { document.getElementById('qc-err').innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
    });
  };

  /* ---------- Notifications ---------- */
  V['/dashboard/notifications'] = async (app) => {
    app.innerHTML = shell('', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/merchant/notifications');
    app.innerHTML = shell('', `
      ${pageHead('Notifikasi', 'Pembaruan akun, transaksi, webhook, dan keamanan.')}
      <div class="mt24" style="max-width:760px">
        ${d.items.length ? d.items.map((n) => `<div class="card mb16" style="${n.readAt ? 'opacity:.65' : ''}">
          <div style="display:flex;gap:10px;align-items:center"><b>${ZB.esc(n.title)}</b>${n.readAt ? '' : '<span class="badge b-pending">Baru</span>'}</div>
          <p class="muted small mt8">${ZB.esc(n.message)}</p><p class="tiny muted mt8">${ZB.fmtDate(n.createdAt)} · ${ZB.esc(n.type)}</p></div>`).join('')
          : '<div class="card empty">Belum ada notifikasi.</div>'}
        ${d.unread ? '<button class="btn mt16" id="notif-read">Tandai semua dibaca</button>' : ''}
      </div>`);
    const b = document.getElementById('notif-read');
    if (b) b.onclick = async () => { await ZB.api('/api/merchant/notifications/read-all', { method: 'POST', body: {} }); ZB.router(); };
  };

  /* ---------- Support ---------- */
  V['/dashboard/support'] = async (app) => {
    app.innerHTML = shell('/dashboard/support', '<p class="muted">Memuat…</p>');
    const list = await ZB.api('/api/merchant/support-tickets');
    app.innerHTML = shell('/dashboard/support', `
      ${pageHead('Support', 'Hubungi tim ZbPay by Bimz Studio. Balasan akan masuk sebagai notifikasi.')}
      <div class="grid g2 mt24" style="align-items:start">
        <div class="card">
          <form id="ticket-form">
            <div class="field"><label class="label">Subjek *</label><input class="input" name="subject" required></div>
            <div class="field"><label class="label">Pesan *</label><textarea class="input" name="message" rows="5" required></textarea></div>
            <button class="btn btn-primary">Kirim Tiket</button>
          </form>
        </div>
        <div>
          ${list.length ? list.map((t) => `<div class="card mb16"><div style="display:flex;gap:10px;align-items:center"><b>${ZB.esc(t.subject)}</b>${ZB.badge(t.status)}</div>
          <p class="muted small mt8">${ZB.esc(t.message)}</p><p class="tiny muted mt8">${ZB.fmtDate(t.createdAt)}</p></div>`).join('') : '<div class="card empty">Belum ada tiket support.</div>'}
        </div>
      </div>`);
    document.getElementById('ticket-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await ZB.api('/api/merchant/support-tickets', { method: 'POST', body: ZB.formObj(e.target) }); ZB.toast('Tiket terkirim.'); ZB.router(); }
      catch (err) { ZB.toast(err.message, 'err'); }
    });
  };
})();
