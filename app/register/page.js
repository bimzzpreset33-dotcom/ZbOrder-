'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import PublicShell from '../../components/PublicShell';
import { api, toast, Logo } from '../../components/ui';

export default function RegisterPage() {
  const router = useRouter();
  const [f, setF] = useState({ businessName: '', legalName: '', email: '', password: '', phone: '', category: '', website: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErrMsg('');
    try {
      await api('/api/auth/register', { method: 'POST', body: f });
      toast('Registrasi berhasil! Akun Anda menunggu verifikasi administrator.');
      router.replace('/dashboard');
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }

  return (
    <PublicShell>
      <div className="auth-wrap">
        <div className="card auth-card glass" style={{ maxWidth: 540 }}>
          <div className="center mb24">
            <div style={{ display: 'inline-flex' }}><Logo /></div>
            <h1 style={{ fontSize: '1.5rem', marginTop: 16 }}>Daftar Merchant</h1>
            <p className="muted small mt8">Gratis. Verifikasi administrator diperlukan sebelum production aktif.</p>
          </div>
          {errMsg && <div className="alert alert-error">{errMsg}</div>}
          <form onSubmit={submit}>
            <div className="field"><label className="label">Nama bisnis *</label><input className="input" required value={f.businessName} onChange={set('businessName')} placeholder="PT / toko Anda" /></div>
            <div className="field"><label className="label">Nama legal (opsional)</label><input className="input" value={f.legalName} onChange={set('legalName')} placeholder="Sesuai dokumen resmi" /></div>
            <div className="grid g2">
              <div className="field"><label className="label">Email *</label><input className="input" type="email" required value={f.email} onChange={set('email')} placeholder="email@bisnis.id" autoComplete="email" /></div>
              <div className="field"><label className="label">Password * (min. 8 karakter)</label><input className="input" type="password" required minLength={8} value={f.password} onChange={set('password')} autoComplete="new-password" /></div>
            </div>
            <div className="grid g2">
              <div className="field"><label className="label">Telepon / WhatsApp</label><input className="input" value={f.phone} onChange={set('phone')} placeholder="08xxxxxxxxxx" /></div>
              <div className="field"><label className="label">Kategori bisnis</label>
                <select className="input" value={f.category} onChange={set('category')}>
                  <option value="">Pilih kategori…</option>
                  <option>Retail / Toko</option><option>Kuliner / F&amp;B</option><option>Jasa</option><option>E-commerce</option><option>Digital / SaaS</option><option>Lainnya</option>
                </select>
              </div>
            </div>
            <div className="field"><label className="label">Website (opsional)</label><input className="input" value={f.website} onChange={set('website')} placeholder="https://…" /></div>
            <div className="field"><label className="label">Alamat bisnis (opsional)</label><textarea className="input" rows={2} value={f.address} onChange={set('address')} /></div>
            <button className="btn btn-primary btn-block" disabled={busy} type="submit">{busy ? 'Mendaftar…' : 'Daftar & Masuk Dashboard'}</button>
          </form>
          <p className="center small muted mt24">Sudah punya akun? <Link href="/login" style={{ color: '#fff', fontWeight: 700 }}>Masuk</Link></p>
        </div>
      </div>
    </PublicShell>
  );
}
