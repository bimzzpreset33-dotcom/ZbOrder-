'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, useMe, logoutUser, Logo } from './ui';

export default function PublicShell({ children }) {
  const me = useMe();
  const router = useRouter();
  const [liveStatus, setLiveStatus] = useState('memeriksa…');
  useEffect(() => {
    api('/api/public/settings')
      .then((s) => setLiveStatus(s.liveProviderStatus === 'ACTIVE' ? 'ACTIVE' : 'PENDING PROVIDER ACTIVATION'))
      .catch(() => setLiveStatus('—'));
  }, []);
  const year = new Date().getFullYear();
  return (
    <>
      <nav className="pubnav">
        <div className="pubnav-in">
          <Link href="/"><Logo /></Link>
          <div className="navlinks">
            <Link href="/#fitur">Fitur</Link>
            <Link href="/#cara-kerja">Cara Kerja</Link>
            <Link href="/#biaya">Biaya</Link>
            <Link href="/docs">Dokumentasi API</Link>
          </div>
          <div className="nav-cta" style={{ marginLeft: 'auto' }}>
            {me ? (
              <>
                <Link className="btn btn-sm" href={me.user.role === 'admin' ? '/admin' : '/dashboard'}>Dashboard</Link>
                <button className="btn btn-sm btn-primary" onClick={() => logoutUser(router)}>Keluar</button>
              </>
            ) : (
              <>
                <Link className="btn btn-sm" href="/login">Masuk</Link>
                <Link className="btn btn-sm btn-primary" href="/register">Mulai Gratis</Link>
              </>
            )}
          </div>
        </div>
      </nav>
      <main>{children}</main>
      <footer className="pubfoot">
        <div className="container">
          <div className="grid g3" style={{ marginBottom: 34 }}>
            <div>
              <Logo />
              <p className="mt16 small">One Payment Platform. Unlimited Possibilities.<br />Payment gateway oleh <b>Bimz Studio</b>.</p>
            </div>
            <div>
              <div className="stat-lbl mb16">Platform</div>
              <p><Link href="/docs">Dokumentasi API</Link></p>
              <p className="mt8"><Link href="/login">Masuk Merchant</Link></p>
              <p className="mt8"><Link href="/register">Daftar Merchant</Link></p>
            </div>
            <div>
              <div className="stat-lbl mb16">Status</div>
              <p className="small">Sandbox: <span style={{ color: 'var(--green)' }}>● TEST aktif</span></p>
              <p className="mt8 small">Production QRIS: <span style={{ color: 'var(--amber)' }}>● {liveStatus}</span></p>
            </div>
          </div>
          <hr className="sep" />
          <p className="tiny">© {year} ZbPay by Bimz Studio. Transaksi production hanya diproses melalui provider pembayaran berlisensi (BuatQris) yang telah aktif. Mode sandbox diberi label TEST dan tidak melibatkan uang nyata.</p>
        </div>
      </footer>
    </>
  );
}
