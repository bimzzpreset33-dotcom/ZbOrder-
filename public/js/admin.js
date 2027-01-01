/* Administrator panel views (MFA-gated in router) */
(function () {
  const V = ZB.views;

  ZB.mfaSetupPage = async (app) => {
    app.innerHTML = `<div class="auth-wrap"><div class="card auth-card glass">
      <div class="center mb16"><span class="logo-mark" style="margin:0 auto">Z</span></div>
      <h2 style="font-size:1.4rem;font-weight:800;text-align:center">Setup MFA Administrator</h2>
      <p class="muted small center mt8 mb24">Panel admin ZbPay wajib dilindungi MFA TOTP. Selesaikan setup berikut untuk melanjutkan.</p>
      <div id="mfa-admin-area"><button class="btn btn-primary btn-block" id="adm-mfa-start">Mulai Setup MFA</button></div>
      <div class="center mt16"><button class="btn btn-sm" onclick="ZB.logout()">Keluar</button></div>
    </div></div>`;
    document.getElementById('adm-mfa-start').onclick = async () => {
      try {
        const d = await ZB.api('/api/auth/mfa/setup', { method: 'POST', body: {} });
        document.getElementById('mfa-admin-area').innerHTML = `
          <div class="alert"><div class="stat-lbl">Secret TOTP</div><div class="mono" style="word-break:break-all;margin:8px 0;font-size:1.02rem">${ZB.esc(d.secret)}</div>
          <div class="tiny muted">URI: <span class="mono" style="word-break:break-all">${ZB.esc(d.otpauthUrl)}</span></div>
          <p class="tiny muted mt8">Masukkan secret/URI di atas ke Google Authenticator atau Authy.</p></div>
          <form id="adm-mfa-on"><div class="field"><label class="label">Kode verifikasi 6 digit</label><input class="input" name="code" required placeholder="123456"></div>
          <button class="btn btn-primary btn-block">Aktifkan & Masuk Panel Admin</button></form>`;
        document.getElementById('adm-mfa-on').addEventListener('submit', async (e) => {
          e.preventDefault();
          try { await ZB.api('/api/auth/mfa/enable', { method: 'POST', body: ZB.formObj(e.target) }); await ZB.loadMe(); ZB.toast('MFA aktif. Selamat datang di panel admin.'); ZB.navigate('/admin'); }
          catch (err) { ZB.toast(err.message, 'err'); }
        });
      } catch (err) { ZB.toast(err.message, 'err'); }
    };
  };

  function shell(active, content) {
    const item = (path, icon, label) => `<a class="side-link ${active === path ? 'active' : ''}" href="${path}"><span class="ic">${icon}</span>${label}</a>`;
    return `<div class="shell">
      <aside class="sidebar">
        <div style="padding:2px 10px 6px">${ZB.logo('Admin Panel')}</div>
        <div class="side-sec">Kontrol</div>
        ${item('/admin', '▦', 'Overview')}
        ${item('/admin/merchants', '◉', 'Merchants')}
        ${item('/admin/production-access', '⌘', 'Production Access')}
        ${item('/admin/providers', '⬢', 'Payment Providers')}
        ${item('/admin/transactions', '⇄', 'Transactions')}
        <div class="side-sec">Operasional</div>
        ${item('/admin/fees', '⚖', 'Fee Management')}
        ${item('/admin/payouts', '↗', 'Payouts')}
        ${item('/admin/api-logs', '⎘', 'API Logs')}
        ${item('/admin/support', '✉', 'Support Tickets')}
        ${item('/admin/audit-logs', '♜', 'Audit Logs')}
        ${item('/admin/settings', '⚙', 'System Settings')}
        <div class="side-foot mt32" style="padding:0 10px"><div class="card" style="padding:16px">
          <div class="stat-lbl">Keamanan Admin</div><p class="tiny muted mt8">MFA TOTP aktif · sesi ter-hash · semua aksi sensitif tercatat di Audit Logs.</p>
        </div></div>
      </aside>
      <div class="maincol">
        <div class="topbar">
          <div><div style="font-weight:750">Admin Panel</div><div class="tiny muted">${ZB.esc(ZB.state.me.user.email)}</div></div>
          <span style="margin-left:auto"></span>
          <span class="badge b-ok">MFA AKTIF</span>
          <button class="btn btn-sm" onclick="ZB.logout()">Keluar</button>
        </div>
        <div class="content">${content}</div>
      </div>
    </div>`;
  }
  const head = (t, s) => `<h1 class="page-title">${t}</h1>${s ? `<p class="page-sub">${s}</p>` : ''}`;

  /* ---------- Overview ---------- */
  V['/admin'] = async (app) => {
    app.innerHTML = shell('/admin', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/admin/overview');
    const m = d.merchants, t = d.transactions;
    app.innerHTML = shell('/admin', `
      ${head('Admin Overview', 'Pusat kendali ZbPay by Bimz Studio — semua angka dari database produksi.')}
      ${d.maintenance ? '<div class="alert alert-warn mt16"><b>Mode maintenance AKTIF.</b> Pembuatan transaksi merchant diblokir server.</div>' : ''}
      <div class="grid g4 mt24">
        ${[['Total Merchant', m.total], ['Merchant Aktif', m.active], ['Menunggu Verifikasi', m.pending], ['API Request Hari Ini', d.apiRequestsToday]].map(([l, v]) => `<div class="card"><div class="stat-num">${v}</div><div class="stat-lbl mt8">${l}</div></div>`).join('')}
      </div>
      <div class="grid g4 mt16">
        ${[['Total Transaksi', t.total], ['Transaksi Berhasil', t.success], ['Pending', t.pending], ['Gagal / Kedaluwarsa', t.failed]].map(([l, v]) => `<div class="card"><div class="stat-num">${v}</div><div class="stat-lbl mt8">${l}</div></div>`).join('')}
      </div>
      <div class="grid g3 mt16">
        <div class="card"><div class="stat-lbl">Nilai Pembayaran Berhasil (GMV)</div><div class="stat-num mt8">${ZB.fmtRp(t.grossSuccessAmount)}</div></div>
        <div class="card"><div class="stat-lbl">Pendapatan Fee ZbPay</div><div class="stat-num mt8" style="color:var(--green)">${ZB.fmtRp(t.feeIncome)}</div></div>
        <div class="card"><div class="stat-lbl">Merchant Production APPROVED</div><div class="stat-num mt8">${m.productionApproved} <span class="muted small">/ pending ${m.productionPending}</span></div></div>
      </div>
      <div class="card mt16">
        <div class="stat-lbl mb16">Status Provider Production</div>
        ${d.providers.length ? d.providers.map((p) => `<div class="kv"><span><b>${ZB.esc(p.name)}</b> <span class="mono tiny muted">${ZB.esc(p.code)}</span></span>${ZB.badge(p.status)}</div>`).join('') : '<p class="muted small">Belum ada provider production terdaftar. Tambahkan di menu Payment Providers — hingga aktif, status tetap <b>PENDING PROVIDER ACTIVATION</b> dan tidak ada QRIS production yang diterbitkan.</p>'}
        <div class="kv"><span class="k">Provider live terpilih</span>${ZB.badge(d.liveProviderStatus)}</div>
      </div>`);
  };

  /* ---------- Merchants ---------- */
  V['/admin/merchants'] = async (app) => {
    app.innerHTML = shell('/admin/merchants', '<p class="muted">Memuat…</p>');
    const render = async (q, status) => {
      const qs = new URLSearchParams({ limit: 100 });
      if (q) qs.set('q', q); if (status) qs.set('status', status);
      const d = await ZB.api('/api/admin/merchants?' + qs);
      const el = document.getElementById('merch-area'); if (!el) return;
      el.innerHTML = d.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Merchant</th><th>Kontak</th><th>Status</th><th>Verifikasi</th><th>Production</th><th>Terdaftar</th></tr></thead><tbody>
        ${d.items.map((x) => `<tr class="rowlink" onclick="ZB.navigate('/admin/merchants/${x.id}')">
          <td><b>${ZB.esc(x.businessName)}</b><div class="tiny muted mono">${ZB.esc(x.id)}</div></td>
          <td class="small">${ZB.esc(x.email)}<div class="tiny muted">${ZB.esc(x.phone || '')}</div></td>
          <td>${ZB.badge(x.status)}</td><td>${ZB.badge(x.verificationStatus)}</td><td>${ZB.badge(x.productionStatus)}</td>
          <td class="small muted">${ZB.fmtDate(x.createdAt)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="card empty">Tidak ada merchant yang cocok.</div>';
    };
    app.innerHTML = shell('/admin/merchants', `
      ${head('Merchant Management', 'Verifikasi, persetujuan, penangguhan, dan limit merchant.')}
      <div class="toolbar">
        <input class="input search-input" id="merch-q" placeholder="Cari nama / email / ID…">
        <select class="input" id="merch-status" style="max-width:210px"><option value="">Semua status</option><option>PENDING</option><option>ACTIVE</option><option>SUSPENDED</option><option>APPROVED</option><option>UNDER_REVIEW</option><option>REJECTED</option></select>
      </div>
      <div id="merch-area"><p class="muted">Memuat…</p></div>`);
    let deb;
    document.getElementById('merch-q').addEventListener('input', (e) => { clearTimeout(deb); deb = setTimeout(() => render(e.target.value.trim(), ZB.val('merch-status')), 350); });
    document.getElementById('merch-status').addEventListener('change', () => render(ZB.val('merch-q'), ZB.val('merch-status')));
    await render('', '');
  };

  V['/admin/merchants/:id'] = async (app, params) => {
    app.innerHTML = shell('/admin/merchants', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/admin/merchants/' + params.id);
    const m = d.merchant;
    const kv = (k, v) => `<div class="kv"><span class="k">${k}</span><span style="text-align:right">${v}</span></div>`;
    app.innerHTML = shell('/admin/merchants', `
      <button class="btn btn-sm mb16" onclick="ZB.navigate('/admin/merchants')">← Semua Merchant</button>
      ${head(ZB.esc(m.businessName), 'Detail merchant, saldo ledger, API key, dan aktivitas.')}
      <div class="grid g2 mt24" style="align-items:start">
        <div class="card">
          ${kv('Status', ZB.badge(m.status))}
          ${kv('Verifikasi', ZB.badge(m.verificationStatus))}
          ${kv('Production API', ZB.badge(m.productionStatus))}
          ${kv('Email', ZB.esc(m.email))}
          ${kv('Telepon', ZB.esc(m.phone || '—'))}
          ${kv('Kategori', ZB.esc(m.category || '—'))}
          ${kv('Website', ZB.esc(m.website || '—'))}
          ${kv('Alamat', ZB.esc(m.address || '—'))}
          ${kv('Saldo tersedia', '<b>' + ZB.fmtRp(d.balances.available) + '</b>')}
          ${kv('Pending / Paid out', ZB.fmtRp(d.balances.pending) + ' / ' + ZB.fmtRp(d.balances.paidout))}
          ${kv('Jumlah request API', d.apiLogCount)}
          <form id="merch-limits" class="mt16">
            <div class="grid g2" style="gap:12px">
              <div class="field"><label class="label">Limit per transaksi (Rp, 0=fee setting)</label><input class="input" name="perTxnLimit" type="number" value="${m.perTxnLimit}"></div>
              <div class="field"><label class="label">Limit harian (Rp, 0=tanpa batas khusus)</label><input class="input" name="dailyLimit" type="number" value="${m.dailyLimit}"></div>
            </div>
            <button class="btn btn-sm">Simpan Limit</button>
          </form>
          <div class="grid g3 mt16" style="gap:8px">
            ${m.status !== 'ACTIVE' ? '<button class="btn btn-sm btn-primary" id="m-approve">Setujui & Aktifkan</button>' : ''}
            ${m.status === 'ACTIVE' ? '<button class="btn btn-sm btn-danger" id="m-suspend">Tangguhkan</button>' : ''}
            ${m.status === 'SUSPENDED' ? '<button class="btn btn-sm btn-primary" id="m-activate">Aktifkan Kembali</button>' : ''}
          </div>
        </div>
        <div>
          <div class="card"><div class="stat-lbl mb8">API Keys</div>
            ${d.apiKeys.length ? d.apiKeys.map((k) => `<div class="kv"><span class="mono small">${ZB.esc(k.prefix)}</span><span>${k.env === 'live' ? '<span class="badge b-ok">LIVE</span>' : '<span class="badge b-pending">TEST</span>'} ${ZB.badge(k.status)}</span></div>`).join('') : '<p class="muted small">Tidak ada API key.</p>'}
          </div>
          <div class="card mt16"><div class="stat-lbl mb8">Transaksi Terakhir</div>
            ${d.recentTransactions.length ? d.recentTransactions.map((t) => `<div class="kv"><span class="mono small">${ZB.esc(t.transaction_id)}</span><span>${ZB.fmtRp(t.amount)} ${ZB.badge(t.status)}</span></div>`).join('') : '<p class="muted small">Tidak ada transaksi.</p>'}
          </div>
        </div>
      </div>`);
    const patch = async (body) => { try { await ZB.api('/api/admin/merchants/' + m.id, { method: 'PATCH', body }); ZB.toast('Merchant diperbarui.'); ZB.router(); } catch (e) { ZB.toast(e.message, 'err'); } };
    const ap = document.getElementById('m-approve'); if (ap) ap.onclick = () => patch({ status: 'ACTIVE' });
    const su = document.getElementById('m-suspend'); if (su) su.onclick = () => { if (confirm('Tangguhkan merchant ini? Akses API-nya langsung berhenti.')) patch({ status: 'SUSPENDED' }); };
    const ac = document.getElementById('m-activate'); if (ac) ac.onclick = () => patch({ status: 'ACTIVE' });
    document.getElementById('merch-limits').addEventListener('submit', (e) => { e.preventDefault(); const f = ZB.formObj(e.target); patch({ perTxnLimit: parseInt(f.perTxnLimit, 10) || 0, dailyLimit: parseInt(f.dailyLimit, 10) || 0 }); });
  };

  /* ---------- Production access ---------- */
  V['/admin/production-access'] = async (app) => {
    app.innerHTML = shell('/admin/production-access', '<p class="muted">Memuat…</p>');
    const render = async (status) => {
      const qs = new URLSearchParams({ limit: 100 }); if (status) qs.set('status', status);
      const d = await ZB.api('/api/admin/production-access?' + qs);
      const el = document.getElementById('prod-area'); if (!el) return;
      el.innerHTML = d.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Merchant</th><th>Status</th><th>Diajukan</th><th>Catatan Merchant</th><th>Keputusan Terakhir</th><th>Aksi</th></tr></thead><tbody>
        ${d.items.map((x) => `<tr><td><b>${ZB.esc(x.businessName)}</b><div class="tiny muted">${ZB.esc(x.email)}</div></td><td>${ZB.badge(x.productionStatus)}</td>
        <td class="small muted">${ZB.fmtDate(x.productionRequestedAt)}</td><td class="small muted" style="max-width:320px">${ZB.esc(x.productionReason || '—')}</td>
        <td class="small muted">${ZB.esc(x.productionReason || '—')}</td>
        <td style="white-space:nowrap"><button class="btn btn-sm" onclick="ZB.act.decideProd('${x.id}','UNDER_REVIEW')">Review</button> <button class="btn btn-sm btn-primary" onclick="ZB.act.decideProd('${x.id}','APPROVED')">Setujui</button> <button class="btn btn-sm btn-danger" onclick="ZB.act.decideProd('${x.id}','REJECTED')">Tolak</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="card empty">Tidak ada pengajuan production.</div>';
    };
    app.innerHTML = shell('/admin/production-access', `
      ${head('Persetujuan API Production', 'Periksa verifikasi bisnis & kesiapan provider sebelum menyetujui. Merchant hanya dapat membuat API key LIVE setelah APPROVED.')}
      <div class="toolbar"><select class="input" id="prod-status" style="max-width:230px"><option value="">Semua status</option><option>PENDING</option><option>UNDER_REVIEW</option><option>APPROVED</option><option>REJECTED</option><option>SUSPENDED</option></select></div>
      <div id="prod-area"><p class="muted">Memuat…</p></div>`);
    ZB.act.decideProd = (id, status) => {
      ZB.modal(`<h3 style="font-weight:800;font-size:1.2rem">Keputusan Production Access</h3>
        <form id="decide-form"><div class="field mt16"><label class="label">Status</label><select class="input" name="status"><option ${status === 'UNDER_REVIEW' ? 'selected' : ''}>UNDER_REVIEW</option><option ${status === 'APPROVED' ? 'selected' : ''}>APPROVED</option><option ${status === 'REJECTED' ? 'selected' : ''}>REJECTED</option><option>SUSPENDED</option></select></div>
        <div class="field"><label class="label">Alasan (tercatat audit & terkirim ke merchant)</label><textarea class="input" name="reason" rows="3" required placeholder="Alasan persetujuan / penolakan"></textarea></div>
        <div class="grid g2" style="gap:10px"><button class="btn btn-primary" type="submit">Simpan Keputusan</button><button type="button" class="btn" onclick="ZB.closeModal()">Batal</button></div></form>`);
      document.getElementById('decide-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try { await ZB.api('/api/admin/production-access/' + id + '/decide', { method: 'POST', body: ZB.formObj(e.target) }); ZB.closeModal(); ZB.toast('Keputusan disimpan & merchant dinotifikasi.'); render(ZB.val('prod-status')); }
        catch (err) { ZB.toast(err.message, 'err'); }
      });
    };
    document.getElementById('prod-status').addEventListener('change', (e) => render(e.target.value));
    await render('');
  };

  /* ---------- Providers ---------- */
  V['/admin/providers'] = async (app) => {
    app.innerHTML = shell('/admin/providers', '<p class="muted">Memuat…</p>');
    const render = async () => {
      const list = await ZB.api('/api/admin/providers');
      const el = document.getElementById('prov-area'); if (!el) return;
      el.innerHTML = list.map((p) => `<div class="card mb16">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <b>${ZB.esc(p.name)}</b><span class="mono tiny muted">${ZB.esc(p.code)}</span>${ZB.badge(p.status)}
          ${p.isPrimary ? '<span class="badge b-neutral">PRIMARY</span>' : ''}${p.supportsPayout ? '<span class="badge b-neutral">PAYOUT</span>' : ''}
          <span style="margin-left:auto" class="tiny muted">${p.env.toUpperCase()} · ${ZB.esc(p.adapterType)}</span>
        </div>
        ${p.adapterType === 'buatqris' ? `<div class="tiny muted mt8">BuatQris account_id: <span class="mono">${ZB.esc(p.bqAccountId || '—')}</span> · metode: ${ZB.esc(p.bqQrisMethod || 'default akun')} · fee oleh: ${ZB.esc(p.bqFeeBy || 'user')} · secret_token: ${p.bqHasSecretToken ? 'tersimpan' : 'BELUM DIISI'} · callback: <span class="mono">/api/v1/webhooks/provider/buatqris</span></div>` : ''}
        <div class="grid g3 mt16 small muted">
          <div>Base URL<br><span class="mono" style="color:var(--text)">${ZB.esc(p.baseUrl || '—')}</span></div>
          <div>Kredensial<br>API key: ${p.hasApiKey ? 'tersimpan (terenkripsi)' : '—'} · Secret: ${p.hasSecret ? 'tersimpan' : '—'} · Webhook: ${p.hasWebhookSecret ? 'tersimpan' : '—'}</div>
          <div>Terakhir dites<br>${p.lastTestAt ? ZB.fmtDate(p.lastTestAt) + ' — ' + ZB.esc(p.lastTestResult || '') : 'Belum pernah'}</div>
        </div>
        <div class="mt16" style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-sm" onclick="ZB.act.testProv('${p.id}')">Uji Koneksi</button>
          ${p.code !== 'sandbox' ? `<button class="btn btn-sm" onclick="ZB.act.editProv('${p.id}')">Edit Konfigurasi</button>` : ''}
          <button class="btn btn-sm" onclick="ZB.act.provEvents('${p.id}')">Riwayat Webhook Provider</button>
        </div></div>`).join('');
      ZB._providers = list;
    };
    app.innerHTML = shell('/admin/providers', `
      ${head('Payment Providers', 'Kelola integrasi provider pembayaran. Tanpa provider production yang AKTIF & terkonfigurasi, ZbPay berstatus PENDING PROVIDER ACTIVATION dan tidak menerbitkan QRIS live.')}
      <div class="card mt24" style="max-width:760px">
        <h3 style="font-weight:750;margin-bottom:16px">Tambah Provider</h3>
        <form id="prov-form">
          <div class="field"><label class="label">Tipe Provider</label>
            <select class="input" id="prov-adapter-type" name="adapterType">
              <option value="buatqris">BuatQris — Open API resmi (direkomendasikan)</option>
              <option value="http_signed">HTTP Signed — generik (provider lain)</option>
            </select></div>
          <div id="bq-fields">
            <div class="grid g3" style="gap:12px">
              <div class="field"><label class="label">BuatQris Account ID</label><input class="input mono" name="bqAccountId" placeholder="dari app.buatqris.site - Open API"></div>
              <div class="field"><label class="label">BuatQris Secret Token</label><input class="input mono" name="bqSecretToken" type="password" autocomplete="off" placeholder="sk_live_..."></div>
              <div class="field"><label class="label">Signing Secret (webhook)</label><input class="input mono" name="bqSigningSecret" type="password" autocomplete="off"></div>
            </div>
            <div class="grid g3" style="gap:12px">
              <div class="field"><label class="label">Metode QRIS</label><select class="input" name="bqQrisMethod"><option value="">Default akun</option><option value="qris_one">qris_one</option><option value="qris_two">qris_two</option><option value="qris_three">qris_three</option><option value="qris_four">qris_four</option></select></div>
              <div class="field"><label class="label">Fee oleh</label><select class="input" name="bqFeeBy"><option value="user">User (platform)</option><option value="buyer">Buyer (pembeli)</option></select></div>
              <div class="field"><label class="label">UMKM Name (maks 15)</label><input class="input" name="bqUmkmName" maxlength="15"></div>
            </div>
            <p class="tiny muted">Base URL default <span class="mono">https://api.buatqris.site</span>. Daftar Callback URL ini di dashboard BuatQris (Open API): <span class="mono">[base-url-zbpay]/api/v1/webhooks/provider/buatqris</span></p>
          </div>
          <div id="generic-fields" class="hidden">
          <div class="grid g2" style="gap:12px">
            <div class="field"><label class="label">Kode *</label><input class="input" name="code" required placeholder="acquirer-utama"></div>
            <div class="field"><label class="label">Nama *</label><input class="input" name="name" required placeholder="Nama resmi provider"></div>
          </div>
          <div class="grid g2" style="gap:12px">
            <div class="field"><label class="label">Environment</label><select class="input" name="env"><option value="live">live (production)</option><option value="test">test</option></select></div>
            <div class="field"><label class="label">Base URL provider</label><input class="input" name="baseUrl" placeholder="https://api.provider.id"></div>
          </div>
          <div class="grid g3" style="gap:12px">
            <div class="field"><label class="label">Path buat transaksi</label><input class="input mono" name="createPath" value="/transactions"></div>
            <div class="field"><label class="label">Path status ({ref})</label><input class="input mono" name="statusPath" value="/transactions/{ref}"></div>
            <div class="field"><label class="label">Path ping/uji</label><input class="input mono" name="pingPath" value="/ping"></div>
          </div>
          <div class="grid g3" style="gap:12px">
            <div class="field"><label class="label">API Key provider</label><input class="input" name="apiKey" type="password" autocomplete="off"></div>
            <div class="field"><label class="label">API Secret provider</label><input class="input" name="secret" type="password" autocomplete="off"></div>
            <div class="field"><label class="label">Webhook Secret</label><input class="input" name="webhookSecret" type="password" autocomplete="off"></div>
          </div>
          <label class="checkrow"><input type="checkbox" name="isPrimary"> Jadikan provider utama environment ini</label>
          <label class="checkrow"><input type="checkbox" name="supportsPayout"> Provider mendukung pencairan dana (payout)</label>
          <label class="checkrow"><input type="checkbox" name="enabled"> Aktifkan sekarang</label>
          <p class="tiny muted mt8">Adapter http_signed mengirim POST tertanda tangan HMAC ke path di atas dan mengharapkan respons berisi reference + qr_string/qr_image_url/checkout_url. Lihat README untuk kontrak lengkap. Daftarkan URL callback berikut di panel provider: <span class="mono">POST [base-url-zbpay]/api/v1/webhooks/provider/&lt;kode-provider&gt;</span></p>
          </div>
          <div id="prov-err"></div>
          <button class="btn btn-primary mt16" type="submit">Tambah Provider</button>
        </form>
      </div>
      <div id="prov-area" class="mt24"><p class="muted">Memuat…</p></div>`);
    ZB.act.testProv = async (id) => { try { const d = await ZB.api('/api/admin/providers/' + id + '/test', { method: 'POST', body: {} }); ZB.toast(d.ok ? 'Koneksi provider OK: ' + d.message : 'Koneksi gagal: ' + d.message, d.ok ? 'ok' : 'err'); render(); } catch (e) { ZB.toast(e.message, 'err'); } };
    ZB.act.provEvents = async (id) => {
      const d = await ZB.api('/api/admin/providers/' + id + '/events?limit=20');
      ZB.modal(`<h3 style="font-weight:800;font-size:1.15rem">Riwayat Webhook Provider</h3><div class="mt16">
        ${d.items.length ? d.items.map((e) => `<div class="kv"><span class="mono small">${ZB.esc(e.eventId)}<div class="tiny muted">${ZB.fmtDate(e.createdAt)} · ${ZB.esc(e.result)}</div></span><span class="badge b-neutral">${ZB.esc(e.statusRaw || '—')}</span></div>`).join('') : '<p class="muted small">Belum ada event masuk.</p>'}
        </div><button class="btn btn-block mt16" onclick="ZB.closeModal()">Tutup</button>`);
    };
    ZB.act.editProv = (id) => {
      const p = (ZB._providers || []).find((x) => x.id === id); if (!p) return;
      ZB.modal(`<h3 style="font-weight:800;font-size:1.2rem">Edit Provider — ${ZB.esc(p.name)}</h3>
      <form id="prov-edit" class="mt16">
        <div class="field"><label class="label">Nama</label><input class="input" name="name" value="${ZB.esc(p.name)}"></div>
        <div class="field"><label class="label">Base URL</label><input class="input" name="baseUrl" value="${ZB.esc(p.baseUrl)}"></div>
        <div id="bq-edit-fields" style="display:${p.adapterType === 'buatqris' ? 'block' : 'none'}">
          <div class="grid g3" style="gap:12px">
            <div class="field"><label class="label">BuatQris Account ID</label><input class="input mono" name="bqAccountId" value="${ZB.esc(p.bqAccountId || '')}"></div>
            <div class="field"><label class="label">Secret Token baru (kosong = tetap)</label><input class="input mono" name="bqSecretToken" type="password" autocomplete="off"></div>
            <div class="field"><label class="label">Signing Secret baru (kosong = tetap)</label><input class="input mono" name="bqSigningSecret" type="password" autocomplete="off"></div>
          </div>
          <div class="grid g2" style="gap:12px">
            <div class="field"><label class="label">Metode QRIS (pilih hanya bila berubah)</label><select class="input" name="bqQrisMethod"><option value="">Default akun</option><option value="qris_one">qris_one</option><option value="qris_two">qris_two</option><option value="qris_three">qris_three</option><option value="qris_four">qris_four</option></select></div>
            <div class="field"><label class="label">Fee oleh</label><select class="input" name="bqFeeBy"><option value="user">User (platform)</option><option value="buyer">Buyer (pembeli)</option></select></div>
          </div>
        </div>
        <div class="grid g3" style="gap:12px">
          <div class="field"><label class="label">Path buat transaksi</label><input class="input mono" name="createPath" value="${ZB.esc(p.createPath)}"></div>
          <div class="field"><label class="label">Path status</label><input class="input mono" name="statusPath" value="${ZB.esc(p.statusPath)}"></div>
          <div class="field"><label class="label">Path ping</label><input class="input mono" name="pingPath" value="${ZB.esc(p.pingPath)}"></div>
        </div>
        <div class="grid g3" style="gap:12px">
          <div class="field"><label class="label">API Key baru (kosongkan = tetap)</label><input class="input" name="apiKey" type="password" autocomplete="off"></div>
          <div class="field"><label class="label">Secret baru</label><input class="input" name="secret" type="password" autocomplete="off"></div>
          <div class="field"><label class="label">Webhook secret baru</label><input class="input" name="webhookSecret" type="password" autocomplete="off"></div>
        </div>
        <label class="checkrow"><input type="checkbox" name="enabled" ${p.enabled ? 'checked' : ''}> Provider aktif</label>
        <label class="checkrow"><input type="checkbox" name="isPrimary" ${p.isPrimary ? 'checked' : ''}> Provider utama</label>
        <label class="checkrow"><input type="checkbox" name="supportsPayout" ${p.supportsPayout ? 'checked' : ''}> Mendukung payout</label>
        <div class="grid g2 mt16" style="gap:10px"><button class="btn btn-primary" type="submit">Simpan</button><button type="button" class="btn" onclick="ZB.closeModal()">Batal</button></div>
      </form>`);
      document.getElementById('prov-edit').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const body = { name: fd.get('name'), baseUrl: fd.get('baseUrl'), createPath: fd.get('createPath'), statusPath: fd.get('statusPath'), pingPath: fd.get('pingPath'), enabled: !!fd.get('enabled'), isPrimary: !!fd.get('isPrimary'), supportsPayout: !!fd.get('supportsPayout') };
        if (fd.get('apiKey')) body.apiKey = fd.get('apiKey');
        if (fd.get('secret')) body.secret = fd.get('secret');
        if (fd.get('webhookSecret')) body.webhookSecret = fd.get('webhookSecret');
        if (fd.get('bqAccountId')) body.bqAccountId = fd.get('bqAccountId');
        if (fd.get('bqSecretToken')) body.bqSecretToken = fd.get('bqSecretToken');
        if (fd.get('bqSigningSecret')) body.bqSigningSecret = fd.get('bqSigningSecret');
        if (fd.get('bqQrisMethod')) body.bqQrisMethod = fd.get('bqQrisMethod');
        if (fd.get('bqFeeBy')) body.bqFeeBy = fd.get('bqFeeBy');
        try { await ZB.api('/api/admin/providers/' + id, { method: 'PATCH', body }); ZB.closeModal(); ZB.toast('Provider diperbarui.'); render(); }
        catch (err) { ZB.toast(err.message, 'err'); }
      });
    };
    const provTypeSel = document.getElementById('prov-adapter-type');
    const toggleProvFields = () => {
      const isBq = provTypeSel.value === 'buatqris';
      document.getElementById('bq-fields').classList.toggle('hidden', !isBq);
      document.getElementById('generic-fields').classList.toggle('hidden', isBq);
    };
    provTypeSel.addEventListener('change', toggleProvFields);
    toggleProvFields();
    document.getElementById('prov-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd.entries());
      body.isPrimary = !!fd.get('isPrimary'); body.supportsPayout = !!fd.get('supportsPayout'); body.enabled = !!fd.get('enabled');
      try { await ZB.api('/api/admin/providers', { method: 'POST', body }); ZB.toast('Provider ditambahkan. Uji koneksi untuk memverifikasi.'); e.target.reset(); render(); }
      catch (err) { document.getElementById('prov-err').innerHTML = '<div class="alert alert-error">' + ZB.esc(err.message) + '</div>'; }
    });
    await render();
  };

  /* ---------- Transactions ---------- */
  V['/admin/transactions'] = async (app) => {
    app.innerHTML = shell('/admin/transactions', '<p class="muted">Memuat…</p>');
    const render = async (q, status, env) => {
      const qs = new URLSearchParams({ limit: 100 });
      if (q) qs.set('q', q); if (status) qs.set('status', status); if (env) qs.set('env', env);
      const d = await ZB.api('/api/admin/transactions?' + qs);
      const el = document.getElementById('atx-area'); if (!el) return;
      el.innerHTML = d.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Transaction ID</th><th>External ID</th><th>Merchant ID</th><th>Nominal</th><th>Status</th><th>Env</th><th>Provider</th><th>Waktu</th></tr></thead><tbody>
        ${d.items.map((t) => `<tr class="rowlink" onclick="ZB.navigate('/admin/transactions/${ZB.esc(t.transaction_id)}')"><td class="mono">${ZB.esc(t.transaction_id)}</td><td class="mono">${ZB.esc(t.external_id || '—')}</td><td class="mono small">${ZB.esc(t.merchant_id)}</td><td><b>${ZB.fmtRp(t.amount)}</b></td><td>${ZB.badge(t.status)}</td><td>${t.env === 'live' ? '<span class="badge b-ok">LIVE</span>' : '<span class="badge b-pending">TEST</span>'}</td><td class="small">${ZB.esc(t.provider)}</td><td class="small muted">${ZB.fmtDate(t.created_at)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="card empty">Tidak ada transaksi.</div>';
    };
    app.innerHTML = shell('/admin/transactions', `
      ${head('Transaction Management', 'Seluruh transaksi lintas merchant. Rekonsiliasi menanyakan status otoritatif ke provider — tidak ada tombol penanda lunas manual.')}
      <div class="toolbar">
        <input class="input search-input" id="atx-q" placeholder="Cari ID / external / merchant…">
        <select class="input" id="atx-status" style="max-width:190px"><option value="">Semua status</option>${['PENDING', 'SUCCESS', 'FAILED', 'EXPIRED', 'CANCELLED', 'REFUNDED'].map((s) => `<option>${s}</option>`).join('')}</select>
        <select class="input" id="atx-env" style="max-width:170px"><option value="">Semua env</option><option value="test">Sandbox TEST</option><option value="live">Production LIVE</option></select>
      </div>
      <div id="atx-area"><p class="muted">Memuat…</p></div>`);
    const go = () => render(ZB.val('atx-q'), ZB.val('atx-status'), ZB.val('atx-env'));
    let deb; document.getElementById('atx-q').addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(go, 350); });
    document.getElementById('atx-status').addEventListener('change', go);
    document.getElementById('atx-env').addEventListener('change', go);
    await render('', '', '');
  };

  V['/admin/transactions/:id'] = async (app, params) => {
    app.innerHTML = shell('/admin/transactions', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/admin/transactions/' + params.id);
    const t = d.transaction;
    const kv = (k, v) => `<div class="kv"><span class="k">${k}</span><span class="mono" style="text-align:right;word-break:break-all">${v}</span></div>`;
    app.innerHTML = shell('/admin/transactions', `
      <button class="btn btn-sm mb16" onclick="ZB.navigate('/admin/transactions')">← Semua Transaksi</button>
      ${head('Detail Transaksi', '')}
      <div class="grid g2 mt24" style="align-items:start">
        <div class="card">
          <div style="display:flex;gap:10px;flex-wrap:wrap">${ZB.badge(t.status)} ${t.env === 'live' ? '<span class="badge b-ok">LIVE</span>' : '<span class="badge b-pending">TEST</span>'}</div>
          <div class="mt16">
            ${kv('Transaction ID', ZB.esc(t.transaction_id))}
            ${kv('External ID', ZB.esc(t.external_id || '—'))}
            ${kv('Merchant', d.merchant ? ZB.esc(d.merchant.businessName) + ' (' + ZB.esc(d.merchant.id) + ')' : '—')}
            ${kv('Nominal / Fee / Net', ZB.fmtRp(t.amount) + ' / ' + ZB.fmtRp(t.fee) + ' / ' + ZB.fmtRp(t.net_amount))}
            ${kv('Provider', ZB.esc(t.provider) + ' · ref ' + ZB.esc(t.provider_ref || '—'))}
            ${kv('Dibuat / Kedaluwarsa / Dibayar', ZB.fmtDate(t.created_at) + ' / ' + ZB.fmtDate(t.expires_at) + ' / ' + (t.paid_at ? ZB.fmtDate(t.paid_at) : '—'))}
            ${kv('Idempotency Key', ZB.esc(t.idempotencyKey || '—'))}
          </div>
          ${t.status === 'PENDING' ? `<button class="btn btn-primary btn-block mt16" id="rec-btn">Rekonsiliasi — Tanya Status ke Provider</button>
          <p class="tiny muted mt8">Hanya respons provider yang dapat mengubah status. Tombol ini tidak menandai lunas secara manual.</p>` : ''}
        </div>
        <div>
          <div class="card"><div class="stat-lbl mb8">Event Webhook Provider</div>
          ${d.providerEvents.length ? d.providerEvents.map((e) => `<div class="kv"><span class="mono small">${ZB.esc(e.eventId)}<div class="tiny muted">${ZB.fmtDate(e.createdAt)}</div></span><span class="badge b-neutral">${ZB.esc(e.statusRaw || '—')} · ${ZB.esc(e.result)}</span></div>`).join('') : '<p class="muted small">Belum ada event dari provider.</p>'}</div>
          <div class="card mt16"><div class="stat-lbl mb8">Jurnal Ledger</div>
          ${d.ledgerEntries.length ? `<div class="tbl-wrap" style="border:none"><table class="tbl" style="min-width:0"><thead><tr><th>Tipe</th><th>Debit</th><th>Kredit</th><th>Akun</th></tr></thead><tbody>
            ${d.ledgerEntries.map((e) => `<tr><td class="mono small">${ZB.esc(e.type)}</td><td>${e.debit ? ZB.fmtRp(e.debit) : '—'}</td><td>${e.credit ? ZB.fmtRp(e.credit) : '—'}</td><td class="mono small">${ZB.esc(e.accountCode)}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="muted small">Belum ada jurnal (transaksi belum SUCCESS).</p>'}</div>
          <div class="card mt16"><div class="stat-lbl mb8">Pengiriman Webhook ke Merchant</div>
          ${d.merchantWebhookDeliveries.length ? d.merchantWebhookDeliveries.map((x) => `<div class="kv"><span class="mono small">${ZB.esc(x.event)}</span><span>${ZB.badge(x.status)} <span class="tiny muted">HTTP ${x.lastStatusCode ?? '—'} · ${x.attempts}x</span></span></div>`).join('') : '<p class="muted small">Tidak ada delivery tercatat untuk transaksi ini.</p>'}</div>
        </div>
      </div>`);
    const rec = document.getElementById('rec-btn');
    if (rec) rec.onclick = async () => {
      rec.disabled = true; rec.textContent = 'Memeriksa ke provider…';
      try { const r = await ZB.api('/api/admin/transactions/' + t.transaction_id + '/reconcile', { method: 'POST', body: {} }); ZB.toast('Status provider: ' + r.providerStatus + ' → transaksi kini ' + r.transaction.status); ZB.router(); }
      catch (e) { ZB.toast(e.message, 'err'); rec.disabled = false; rec.textContent = 'Rekonsiliasi — Tanya Status ke Provider'; }
    };
  };

  /* ---------- Fees ---------- */
  V['/admin/fees'] = async (app) => {
    app.innerHTML = shell('/admin/fees', '<p class="muted">Memuat…</p>');
    const render = async () => {
      const list = await ZB.api('/api/admin/fees');
      const el = document.getElementById('fees-area'); if (!el) return;
      el.innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Metode</th><th>Env</th><th>Persentase</th><th>Fix</th><th>Min/Max Fee</th><th>Min/Max Tx</th><th>Aktif</th><th></th></tr></thead><tbody>
        ${list.map((f) => `<tr><td><b>${ZB.esc(f.method)}</b></td><td>${ZB.esc(f.env)}</td><td>${(f.percentBps / 100)}%</td><td>${ZB.fmtRp(f.fixedFee)}</td>
        <td class="small">${ZB.fmtRp(f.minFee)} / ${f.maxFee ? ZB.fmtRp(f.maxFee) : '∞'}</td><td class="small">${ZB.fmtRp(f.minTxn)} / ${f.maxTxn ? ZB.fmtRp(f.maxTxn) : '∞'}</td>
        <td>${f.active ? '<span class="badge b-ok">AKTIF</span>' : '<span class="badge b-fail">NONAKTIF</span>'}</td>
        <td><button class="btn btn-sm" onclick="ZB.act.editFee('${f.id}')">Edit</button></td></tr>`).join('')}
      </tbody></table></div><p class="tiny muted mt8">Setiap perubahan fee tercatat permanen di Audit Logs.</p>`;
      ZB._fees = list;
    };
    app.innerHTML = shell('/admin/fees', `
      ${head('Fee Management', 'Biaya per metode & environment. Satuan persentase disimpan sebagai basis poin (bps) — 150 bps = 1,5%.')}
      <div class="card mt24" style="max-width:760px">
        <h3 style="font-weight:750;margin-bottom:16px">Tambah Aturan Fee</h3>
        <form id="fee-form">
          <div class="grid g3" style="gap:12px">
            <div class="field"><label class="label">Metode</label><input class="input" name="method" value="QRIS" required></div>
            <div class="field"><label class="label">Env</label><select class="input" name="env"><option>test</option><option>live</option><option>any</option></select></div>
            <div class="field"><label class="label">Persentase (bps)</label><input class="input" name="percentBps" type="number" value="150" required></div>
          </div>
          <div class="grid g3" style="gap:12px">
            <div class="field"><label class="label">Fee tetap (Rp)</label><input class="input" name="fixedFee" type="number" value="0"></div>
            <div class="field"><label class="label">Fee minimum (Rp)</label><input class="input" name="minFee" type="number" value="0"></div>
            <div class="field"><label class="label">Fee maksimum (Rp, 0=∞)</label><input class="input" name="maxFee" type="number" value="0"></div>
          </div>
          <div class="grid g2" style="gap:12px">
            <div class="field"><label class="label">Nominal min transaksi (Rp)</label><input class="input" name="minTxn" type="number" value="1000"></div>
            <div class="field"><label class="label">Nominal maks transaksi (Rp, 0=∞)</label><input class="input" name="maxTxn" type="number" value="0"></div>
          </div>
          <button class="btn btn-primary" type="submit">Tambah Aturan</button>
        </form>
      </div>
      <div id="fees-area" class="mt24"><p class="muted">Memuat…</p></div>`);
    ZB.act.editFee = (id) => {
      const f = (ZB._fees || []).find((x) => x.id === id); if (!f) return;
      ZB.modal(`<h3 style="font-weight:800;font-size:1.2rem">Edit Fee — ${ZB.esc(f.method)} (${ZB.esc(f.env)})</h3>
      <form id="fee-edit" class="mt16">
        <div class="grid g2" style="gap:12px">
          <div class="field"><label class="label">Persentase (bps)</label><input class="input" name="percentBps" type="number" value="${f.percentBps}"></div>
          <div class="field"><label class="label">Fee tetap (Rp)</label><input class="input" name="fixedFee" type="number" value="${f.fixedFee}"></div>
          <div class="field"><label class="label">Fee min (Rp)</label><input class="input" name="minFee" type="number" value="${f.minFee}"></div>
          <div class="field"><label class="label">Fee max (Rp)</label><input class="input" name="maxFee" type="number" value="${f.maxFee}"></div>
          <div class="field"><label class="label">Min transaksi (Rp)</label><input class="input" name="minTxn" type="number" value="${f.minTxn}"></div>
          <div class="field"><label class="label">Max transaksi (Rp)</label><input class="input" name="maxTxn" type="number" value="${f.maxTxn}"></div>
        </div>
        <label class="checkrow"><input type="checkbox" name="active" ${f.active ? 'checked' : ''}> Aturan aktif</label>
        <div class="grid g2 mt16" style="gap:10px"><button class="btn btn-primary" type="submit">Simpan (tercatat audit)</button><button type="button" class="btn" onclick="ZB.closeModal()">Batal</button></div>
      </form>`);
      document.getElementById('fee-edit').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const body = {}; for (const k of ['percentBps', 'fixedFee', 'minFee', 'maxFee', 'minTxn', 'maxTxn']) body[k] = parseInt(fd.get(k), 10) || 0;
        body.active = !!fd.get('active');
        try { await ZB.api('/api/admin/fees/' + id, { method: 'PATCH', body }); ZB.closeModal(); ZB.toast('Fee diperbarui & tercatat di audit log.'); render(); }
        catch (err) { ZB.toast(err.message, 'err'); }
      });
    };
    document.getElementById('fee-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = ZB.formObj(e.target);
      for (const k of ['percentBps', 'fixedFee', 'minFee', 'maxFee', 'minTxn', 'maxTxn']) f[k] = parseInt(f[k], 10) || 0;
      try { await ZB.api('/api/admin/fees', { method: 'POST', body: f }); ZB.toast('Aturan fee ditambahkan.'); render(); }
      catch (err) { ZB.toast(err.message, 'err'); }
    });
    await render();
  };

  /* ---------- Payouts / logs / support / audit ---------- */
  V['/admin/payouts'] = async (app) => {
    app.innerHTML = shell('/admin/payouts', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/admin/payouts?limit=100');
    app.innerHTML = shell('/admin/payouts', `
      ${head('Payouts', 'Pengajuan pencairan merchant. Eksekusi hanya melalui provider yang mendukung payout — administrator tidak dapat menandai lunas secara manual.')}
      <div class="mt24">${d.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Waktu</th><th>Merchant ID</th><th>Nominal</th><th>Rekening</th><th>Status</th><th>Catatan</th></tr></thead><tbody>
        ${d.items.map((p) => `<tr><td class="small muted">${ZB.fmtDate(p.createdAt)}</td><td class="mono small">${ZB.esc(p.merchantId)}</td><td><b>${ZB.fmtRp(p.amount)}</b></td><td class="small">${ZB.esc(p.bankName)} ••••${ZB.esc(p.accountNumberLast4)}<div class="tiny muted">${ZB.esc(p.accountName)}</div></td><td>${ZB.badge(p.status)}</td><td class="small muted">${ZB.esc(p.note || '')}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="card empty">Belum ada pengajuan pencairan.</div>'}</div>`);
  };

  V['/admin/audit-logs'] = async (app) => {
    app.innerHTML = shell('/admin/audit-logs', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/admin/audit-logs?limit=100');
    app.innerHTML = shell('/admin/audit-logs', `
      ${head('Admin Audit Logs', 'Catatan aktivitas sensitif. Log bersifat append-only untuk administrator biasa.')}
      <div class="mt24">${d.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Waktu</th><th>Aktor</th><th>Aksi</th><th>Target</th><th>IP</th></tr></thead><tbody>
        ${d.items.map((a) => `<tr><td class="small muted">${ZB.fmtDate(a.createdAt)}</td><td class="small">${ZB.esc(a.actorEmail)}</td><td class="mono small">${ZB.esc(a.action)}</td><td class="mono small">${ZB.esc(a.target)}</td><td class="small muted">${ZB.esc(a.ip || '—')}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="card empty">Belum ada aktivitas tercatat.</div>'}</div>`);
  };

  V['/admin/api-logs'] = async (app) => {
    app.innerHTML = shell('/admin/api-logs', '<p class="muted">Memuat…</p>');
    const d = await ZB.api('/api/admin/api-logs?limit=100');
    app.innerHTML = shell('/admin/api-logs', `
      ${head('API Logs', 'Aktivitas REST API merchant (API-key authenticated).')}
      <div class="mt24">${d.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Waktu</th><th>Merchant</th><th>Method</th><th>Path</th><th>IP</th></tr></thead><tbody>
        ${d.items.map((l) => `<tr><td class="small muted">${ZB.fmtDate(l.createdAt)}</td><td class="mono small">${ZB.esc(l.merchantId)}</td><td class="mono">${ZB.esc(l.method)}</td><td class="mono small">${ZB.esc(l.path)}</td><td class="small muted">${ZB.esc(l.ip || '—')}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="card empty">Belum ada aktivitas API.</div>'}</div>`);
  };

  V['/admin/support'] = async (app) => {
    app.innerHTML = shell('/admin/support', '<p class="muted">Memuat…</p>');
    const render = async () => {
      const d = await ZB.api('/api/admin/support-tickets?limit=100');
      const el = document.getElementById('tickets-area'); if (!el) return;
      el.innerHTML = d.items.length ? d.items.map((t) => `<div class="card mb16">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>${ZB.esc(t.subject)}</b>${ZB.badge(t.status)}<span class="tiny muted">${ZB.fmtDate(t.createdAt)} · merchant ${ZB.esc(t.merchantId || '')}</span></div>
        <p class="muted small mt8">${ZB.esc(t.message)}</p>
        <div class="mt8"><select class="input" style="max-width:200px" onchange="ZB.act.setTicket('${t.id}', this.value)"><option ${t.status === 'OPEN' ? 'selected' : ''}>OPEN</option><option ${t.status === 'IN_PROGRESS' ? 'selected' : ''}>IN_PROGRESS</option><option ${t.status === 'CLOSED' ? 'selected' : ''}>CLOSED</option></select></div></div>`).join('')
        : '<div class="card empty">Belum ada tiket support.</div>';
    };
    app.innerHTML = shell('/admin/support', `${head('Support Tickets', 'Tiket dari merchant. Ubah status untuk menindaklanjuti.')}
      <div id="tickets-area" class="mt24"><p class="muted">Memuat…</p></div>`);
    ZB.act.setTicket = async (id, status) => { try { await ZB.api('/api/admin/support-tickets/' + id, { method: 'PATCH', body: { status } }); ZB.toast('Status tiket diperbarui.'); render(); } catch (e) { ZB.toast(e.message, 'err'); } };
    await render();
  };

  /* ---------- Settings ---------- */
  V['/admin/settings'] = async (app) => {
    app.innerHTML = shell('/admin/settings', '<p class="muted">Memuat…</p>');
    const s = await ZB.api('/api/admin/settings');
    app.innerHTML = shell('/admin/settings', `
      ${head('System Settings', 'Konfigurasi platform. Perubahan sensitif tercatat di Audit Logs.')}
      <div class="grid g2 mt24" style="align-items:start">
        <div class="card">
          <form id="set-form">
            <div class="field"><label class="label">Nama Platform</label><input class="input" name="platform_name" value="${ZB.esc(s.platform_name || '')}"></div>
            <div class="field"><label class="label">Tagline</label><input class="input" name="platform_tagline" value="${ZB.esc(s.platform_tagline || '')}"></div>
            <div class="field"><label class="label">Email Support</label><input class="input" name="support_email" value="${ZB.esc(s.support_email || '')}"></div>
            <div class="field"><label class="label">Base URL publik deployment</label><input class="input mono" name="base_url" value="${ZB.esc(s.base_url || '')}" placeholder="https://domain-zbpay.id"></div>
            <div class="grid g2" style="gap:12px">
              <div class="field"><label class="label">Kedaluwarsa transaksi (menit)</label><input class="input" name="txn_expiry_minutes" type="number" value="${s.txn_expiry_minutes || 15}"></div>
              <div class="field"><label class="label">Default rate limit API (/menit)</label><input class="input" name="default_api_rate_limit" type="number" value="${s.default_api_rate_limit || 60}"></div>
            </div>
            <label class="checkrow"><input type="checkbox" name="maintenance_mode" ${s.maintenance_mode ? 'checked' : ''}> <span><b>Maintenance mode</b> — blokir pembuatan transaksi merchant</span></label>
            <button class="btn btn-primary mt16" type="submit">Simpan Pengaturan</button>
          </form>
        </div>
        <div class="card">
          <div class="stat-lbl">Keamanan Administrator</div>
          <div class="kv mt8"><span class="k">MFA TOTP Anda</span>${s.adminMfaEnabled ? '<span class="badge b-ok">AKTIF</span>' : '<span class="badge b-fail">NONAKTIF</span>'}</div>
          <div class="kv"><span class="k">Password</span><span class="small muted">Ganti berkala via menu Security (dashboard merchant → Security berlaku untuk semua akun).</span></div>
          <p class="small muted mt16">Administrator tanpa MFA diblokir dari seluruh panel hingga setup TOTP selesai. Kredensial provider dienkripsi AES-256-GCM at-rest dan tidak pernah ditampilkan kembali.</p>
          <a class="btn btn-sm mt16" href="/dashboard/security">Kelola Keamanan Akun</a>
        </div>
      </div>`);
    document.getElementById('set-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd.entries());
      body.maintenance_mode = !!fd.get('maintenance_mode');
      body.txn_expiry_minutes = parseInt(body.txn_expiry_minutes, 10) || 15;
      body.default_api_rate_limit = parseInt(body.default_api_rate_limit, 10) || 60;
      try { await ZB.api('/api/admin/settings', { method: 'PUT', body }); ZB.toast('Pengaturan disimpan (tercatat di audit log).'); }
      catch (err) { ZB.toast(err.message, 'err'); }
    });
  };
})();
