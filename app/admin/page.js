'use client';
import { useState } from 'react';
import Link from 'next/link';
import AppShell from '../../components/AppShell';
import { useApi, PageHead, ErrBox, StatCard } from '../../components/common';
import { api, toast, useMe, copyText, Badge } from '../../components/ui';

export default function AdminHome() {
  const me = useMe();
  const settings = useApi('/api/admin/settings');
  const ov = useApi('/api/admin/overview');
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaCode, setMfaCode] = useState('');

  const mfaOn = settings.data?.adminMfaEnabled ?? me?.user?.mfaEnabled;
  const mustChange = me?.user?.mustChangePassword;

  async function changePw(e) {
    e.preventDefault();
    try { await api('/api/auth/change-password', { method: 'POST', body: pw }); toast('Password diubah.'); window.location.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function mfaSetup() {
    try { const d = await api('/api/auth/mfa/setup', { method: 'POST', body: {} }); setMfaSecret(d.secret); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function mfaEnable() {
    try { await api('/api/auth/mfa/enable', { method: 'POST', body: { code: mfaCode } }); toast('MFA aktif — panel admin terbuka penuh.'); window.location.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }

  const tx = ov.data?.transactions || {};
  const mc = ov.data?.merchants || {};
  return (
    <AppShell kind="admin" title="Panel Admin">
      <PageHead title="Ringkasan Platform" sub="Mode kontrol operator ZbPay by Bimz Studio. Semua aksi tercatat di audit log." />
      {mustChange && (
        <div className="card mt24" style={{ borderColor: 'rgba(251,191,36,.5)' }}>
          <h3 style={{ marginBottom: 8 }}>⚠ Wajib ganti password</h3>
          <p className="muted small mb16">Password awal admin harus diganti sebelum panel dapat digunakan.</p>
          <form onSubmit={changePw} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input className="input" style={{ maxWidth: 260 }} type="password" required placeholder="Password saat ini" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
            <input className="input" style={{ maxWidth: 260 }} type="password" required minLength={8} placeholder="Password baru (min. 8)" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
            <button className="btn btn-primary" type="submit">Ganti Password</button>
          </form>
        </div>
      )}
      {!mfaOn && (
        <div className="card mt24" style={{ borderColor: 'rgba(251,113,133,.5)' }}>
          <h3 style={{ marginBottom: 8 }}>♜ MFA wajib untuk administrator</h3>
          <p className="muted small mb16">Panel admin terkunci sampai TOTP aktif. Siapkan aplikasi authenticator (Google Authenticator/Authy), buat secret, lalu verifikasi kode.</p>
          {!mfaSecret ? (
            <button className="btn btn-primary" onClick={mfaSetup}>Buat Secret MFA</button>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 8, maxWidth: 520 }}>
                <input className="input mono" readOnly value={mfaSecret} />
                <button className="btn" onClick={() => copyText(mfaSecret)}>Salin</button>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10, maxWidth: 520 }}>
                <input className="input mono" inputMode="numeric" placeholder="Kode 6 digit" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} />
                <button className="btn btn-primary" onClick={mfaEnable}>Aktifkan & Buka Panel</button>
              </div>
            </>
          )}
        </div>
      )}
      <ErrBox msg={ov.error} />
      {ov.loading && <p className="muted mt24">Memuat…</p>}
      {ov.data && (
        <>
          <div className="grid g4 mt24">
            <StatCard label="Merchant" value={mc.total ?? 0} sub={`${mc.active ?? 0} aktif · ${mc.pending ?? 0} pending · ${mc.suspended ?? 0} suspended`} />
            <StatCard label="Transaksi Sukses" value={tx.success ?? 0} sub={`${tx.total ?? 0} total · ${tx.pending ?? 0} pending`} />
            <StatCard label="Gross Sukses" value={'Rp' + Number(tx.grossSuccessAmount || 0).toLocaleString('id-ID')} sub="hanya SUCCESS terkonfirmasi provider" />
            <StatCard label="Pendapatan Fee ZbPay" value={'Rp' + Number(tx.feeIncome || 0).toLocaleString('id-ID')} sub={'API requests hari ini: ' + (ov.data.apiRequestsToday ?? 0)} />
          </div>
          <div className="grid g2 mt24" style={{ alignItems: 'start' }}>
            <div className="card">
              <div className="stat-lbl mb16">Provider Live</div>
              <div className="kv"><span className="k">Status keseluruhan</span><b>{ov.data.liveProviderStatus === 'ACTIVE' ? '✅ ACTIVE' : 'PENDING_PROVIDER_ACTIVATION'}</b></div>
              <div className="kv"><span className="k">Maintenance</span><span>{ov.data.maintenance ? 'Aktif' : 'Nonaktif'}</span></div>
              {(ov.data.providers || []).map((p) => (
                <div className="kv" key={p.id}><span>{p.name} <span className="tiny muted">({p.code})</span></span><Badge status={p.enabled ? 'ACTIVE' : 'DISABLED'} /></div>
              ))}
              <Link className="btn btn-sm mt16" href="/admin/providers">Kelola Provider →</Link>
            </div>
            <div className="card">
              <div className="stat-lbl mb16">Antrean Tindakan</div>
              <div className="kv"><span className="k">Merchant menunggu verifikasi</span><b>{mc.pending ?? 0}</b></div>
              <div className="kv"><span className="k">Pengajuan production pending</span><b>{mc.productionPending ?? 0}</b></div>
              <div className="kv"><span className="k">Production disetujui</span><b>{mc.productionApproved ?? 0}</b></div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
                <Link className="btn btn-sm btn-primary" href="/admin/merchants">Verifikasi Merchant</Link>
                <Link className="btn btn-sm" href="/admin/production">Persetujuan Production</Link>
                <Link className="btn btn-sm" href="/admin/transactions">Rekonsiliasi Transaksi</Link>
              </div>
            </div>
          </div>
        </>
      )}
    </AppShell>
  );
}
