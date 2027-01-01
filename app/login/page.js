'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import PublicShell from '../../components/PublicShell';
import { api, toast, Logo } from '../../components/ui';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaToken, setMfaToken] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErrMsg('');
    try {
      const body = mfaToken ? { email, password, mfaToken, mfaCode } : { email, password };
      const data = await api('/api/auth/login', { method: 'POST', body });
      if (data?.mfaRequired) {
        setMfaToken(data.mfaToken);
        toast('Masukkan kode MFA dari aplikasi authenticator Anda.', 'err');
        return;
      }
      toast('Login berhasil. Selamat datang kembali!');
      router.replace(data?.user?.role === 'admin' ? '/admin' : '/dashboard');
    } catch (e) {
      setErrMsg(e.message);
    } finally { setBusy(false); }
  }

  return (
    <PublicShell>
      <div className="auth-wrap">
        <div className="card auth-card glass">
          <div className="center mb24">
            <div style={{ display: 'inline-flex' }}><Logo /></div>
            <h1 style={{ fontSize: '1.5rem', marginTop: 16 }}>Masuk ke ZbPay</h1>
            <p className="muted small mt8">Dashboard merchant &amp; panel administrator</p>
          </div>
          {errMsg && <div className="alert alert-error">{errMsg}</div>}
          <form onSubmit={submit}>
            <div className="field">
              <label className="label" htmlFor="email">Email</label>
              <input id="email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="merchant@bisnis.id" autoComplete="email" />
            </div>
            <div className="field">
              <label className="label" htmlFor="password">Password</label>
              <input id="password" className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" />
            </div>
            {mfaToken && (
              <div className="field">
                <label className="label" htmlFor="mfa">Kode MFA (TOTP 6 digit)</label>
                <input id="mfa" className="input mono" inputMode="numeric" required value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="000000" autoComplete="one-time-code" />
                <p className="tiny muted mt8">Akun dengan MFA aktif wajib memasukkan kode authenticator.</p>
              </div>
            )}
            <button className="btn btn-primary btn-block" disabled={busy} type="submit">{busy ? 'Memproses…' : mfaToken ? 'Verifikasi & Masuk' : 'Masuk'}</button>
          </form>
          <p className="center small muted mt24">Belum punya akun? <Link href="/register" style={{ color: '#fff', fontWeight: 700 }}>Daftar merchant</Link></p>
        </div>
      </div>
    </PublicShell>
  );
}
