'use client';
import { useEffect, useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox } from '../../../components/common';
import { api, toast, useMe, copyText, fmtDate, Badge } from '../../../components/ui';

export default function ProfilePage() {
  const me = useMe();
  const prof = useApi('/api/merchant/profile');
  const dev = useApi('/api/merchant/developer-settings');
  const tickets = useApi('/api/merchant/support-tickets');
  const sessions = useApi('/api/auth/sessions');
  const [form, setForm] = useState({ businessName: '', legalName: '', phone: '', category: '', website: '', address: '' });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [notes, setNotes] = useState('');
  const [ticket, setTicket] = useState({ subject: '', message: '' });
  const [mfa, setMfa] = useState({ secret: '', code: '' });
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (prof.data) setForm({ businessName: prof.data.businessName || '', legalName: prof.data.legalName || '', phone: prof.data.phone || '', category: prof.data.category || '', website: prof.data.website || '', address: prof.data.address || '' });
  }, [prof.data]);

  async function saveProfile(e) {
    e.preventDefault();
    try { await api('/api/merchant/profile', { method: 'PUT', body: form }); toast('Profil tersimpan.'); prof.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function changePw(e) {
    e.preventDefault();
    try { await api('/api/auth/change-password', { method: 'POST', body: pw }); toast('Password diubah. Sesi lain telah dicabut.'); setPw({ currentPassword: '', newPassword: '' }); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function requestProduction(e) {
    e.preventDefault(); setErrMsg('');
    try { await api('/api/merchant/production-access/request', { method: 'POST', body: { notes } }); toast('Pengajuan production dikirim ke administrator.'); prof.reload(); dev.reload(); }
    catch (e) { setErrMsg(e.message); }
  }
  async function sendTicket(e) {
    e.preventDefault();
    try { await api('/api/merchant/support-tickets', { method: 'POST', body: ticket }); toast('Tiket terkirim.'); setTicket({ subject: '', message: '' }); tickets.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function mfaSetup() {
    try { const d = await api('/api/auth/mfa/setup', { method: 'POST', body: {} }); setMfa({ secret: d.secret, code: '' }); toast('Secret MFA dibuat — tambahkan ke authenticator lalu verifikasi.'); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function mfaEnable() {
    try { await api('/api/auth/mfa/enable', { method: 'POST', body: { code: mfa.code } }); toast('MFA aktif!'); setMfa({ secret: '', code: '' }); window.location.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function revokeSession(id) {
    try { await api('/api/auth/sessions/' + id, { method: 'DELETE' }); sessions.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }

  const m = prof.data || {};
  return (
    <AppShell kind="merchant" title="Profil & Keamanan">
      <PageHead title="Profil & Keamanan" sub="Data bisnis, pengajuan production, password, MFA, sesi aktif, dan dukungan." />
      <ErrBox msg={prof.error} />
      <div className="grid g2 mt24" style={{ alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <h3 style={{ marginBottom: 14 }}>Profil Bisnis</h3>
            <div className="kv"><span className="k">Status merchant</span><Badge status={m.status || 'PENDING'} /></div>
            <div className="kv"><span className="k">Production</span><span>{m.productionStatus || '—'}</span></div>
            <div className="kv"><span className="k">Provider live</span><span>{dev.data?.providerActivation || '…'}</span></div>
            <div className="kv"><span className="k">Mode QRIS</span><span>{dev.data?.qrisMode === 'own' ? 'BuatQris akun sendiri' : 'Platform'}</span></div>
            <div className="kv"><span className="k">Limit / tx · harian</span><span>{m.perTxnLimit ? 'Rp' + Number(m.perTxnLimit).toLocaleString('id-ID') : 'Mengikuti platform'} · {m.dailyLimit ? 'Rp' + Number(m.dailyLimit).toLocaleString('id-ID') : '—'}</span></div>
            <form onSubmit={saveProfile} className="mt16">
              <div className="field"><label className="label">Nama bisnis</label><input className="input" value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} /></div>
              <div className="field"><label className="label">Nama legal</label><input className="input" value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} /></div>
              <div className="grid g2">
                <div className="field"><label className="label">Telepon / WA</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
                <div className="field"><label className="label">Kategori</label><input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></div>
              </div>
              <div className="field"><label className="label">Website</label><input className="input" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} /></div>
              <div className="field"><label className="label">Alamat</label><textarea className="input" rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
              <button className="btn btn-primary btn-block" type="submit">Simpan Profil</button>
            </form>
          </div>

          <div className="card">
            <h3 style={{ marginBottom: 6 }}>Akses Production</h3>
            <p className="muted small mb16">Diperlukan untuk membuat API key live. Keputusan oleh administrator.</p>
            {errMsg && <div className="alert alert-error">{errMsg}</div>}
            {m.productionStatus === 'APPROVED' ? (
              <div className="alert alert-ok">Akses production Anda <b>DISETUJUI</b>. Buat API key live di menu API Keys.</div>
            ) : (
              <form onSubmit={requestProduction}>
                <div className="field"><label className="label">Catatan pengajuan</label><textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ceritakan bisnis & volume transaksi perkiraan…" /></div>
                <button className="btn btn-primary btn-block" type="submit">{m.productionStatus && m.productionStatus !== 'NOT_REQUESTED' ? 'Perbarui Pengajuan (' + m.productionStatus + ')' : 'Ajukan Akses Production'}</button>
              </form>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <h3 style={{ marginBottom: 14 }}>Keamanan Akun</h3>
            <form onSubmit={changePw}>
              <div className="field"><label className="label">Password saat ini</label><input className="input" type="password" required value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} autoComplete="current-password" /></div>
              <div className="field"><label className="label">Password baru (min. 8)</label><input className="input" type="password" required minLength={8} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} autoComplete="new-password" /></div>
              <button className="btn btn-block" type="submit">Ubah Password</button>
            </form>
            <hr className="sep" />
            <div className="kv"><span className="k">MFA (TOTP)</span><b>{me?.user?.mfaEnabled ? 'Aktif' : 'Nonaktif'}</b></div>
            {!me?.user?.mfaEnabled && (
              <>
                {mfa.secret ? (
                  <>
                    <p className="small muted mt8">Tambahkan secret ini ke aplikasi authenticator (Google Authenticator/Authy), lalu masukkan kode 6 digit:</p>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                      <input className="input mono" readOnly value={mfa.secret} />
                      <button className="btn" onClick={() => copyText(mfa.secret)}>Salin</button>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                      <input className="input mono" inputMode="numeric" placeholder="Kode 6 digit" value={mfa.code} onChange={(e) => setMfa({ ...mfa, code: e.target.value })} />
                      <button className="btn btn-primary" onClick={mfaEnable}>Aktifkan MFA</button>
                    </div>
                  </>
                ) : (
                  <button className="btn btn-block mt16" onClick={mfaSetup}>Setup MFA</button>
                )}
              </>
            )}
            <hr className="sep" />
            <h4 style={{ marginBottom: 8 }}>Sesi Aktif</h4>
            {!(sessions.data || []).length && <p className="muted small">Tidak ada sesi.</p>}
            {(sessions.data || []).map((s) => (
              <div className="kv" key={s.id}>
                <span className="small">{s.ip || '—'} · {fmtDate(s.createdAt)}{s.current ? ' · sesi ini' : ''}<div className="tiny muted" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.userAgent}</div></span>
                {!s.current && <button className="btn btn-sm btn-danger" onClick={() => revokeSession(s.id)}>Cabut</button>}
              </div>
            ))}
          </div>

          <div className="card">
            <h3 style={{ marginBottom: 14 }}>Dukungan</h3>
            <form onSubmit={sendTicket}>
              <div className="field"><label className="label">Subjek</label><input className="input" required value={ticket.subject} onChange={(e) => setTicket({ ...ticket, subject: e.target.value })} /></div>
              <div className="field"><label className="label">Pesan</label><textarea className="input" rows={3} required value={ticket.message} onChange={(e) => setTicket({ ...ticket, message: e.target.value })} /></div>
              <button className="btn btn-primary btn-block" type="submit">Kirim Tiket</button>
            </form>
            <div className="mt16">
              {(tickets.data || []).map((t) => (
                <div className="kv" key={t.id}><span className="small"><b>{t.subject}</b><div className="tiny muted">{fmtDate(t.createdAt)}</div></span><Badge status={t.status} /></div>
              ))}
              {!(tickets.data || []).length && <p className="muted small">Belum ada tiket.</p>}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
