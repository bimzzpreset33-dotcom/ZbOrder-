'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, useMe, logoutUser, toast, Logo } from './ui';

const MERCHANT_LINKS = [
  { group: 'Utama' },
  { href: '/dashboard', icon: '▦', label: 'Ringkasan' },
  { href: '/dashboard/transactions', icon: '⇄', label: 'Transaksi' },
  { href: '/dashboard/balance', icon: '⚖', label: 'Saldo & Payout' },
  { group: 'Integrasi' },
  { href: '/dashboard/qris-account', icon: '⬢', label: 'QRIS Account (BuatQris)' },
  { href: '/dashboard/api-keys', icon: '⚿', label: 'API Keys' },
  { href: '/dashboard/webhooks', icon: '⌘', label: 'Webhooks' },
  { group: 'Akun' },
  { href: '/dashboard/profile', icon: '♟', label: 'Profil & Keamanan' },
];
const ADMIN_LINKS = [
  { group: 'Utama' },
  { href: '/admin', icon: '▦', label: 'Ringkasan' },
  { href: '/admin/merchants', icon: '♟', label: 'Merchant' },
  { href: '/admin/production', icon: '✓', label: 'Persetujuan Production' },
  { group: 'Operasional' },
  { href: '/admin/static-qris', icon: '⬢', label: 'QRIS Statis → Dinamis' },
  { href: '/admin/transactions', icon: '⇄', label: 'Transaksi' },
  { href: '/admin/providers', icon: '⚿', label: 'Provider Pembayaran' },
  { href: '/admin/fees', icon: '%', label: 'Pengaturan Fee' },
  { href: '/admin/payouts', icon: '⚖', label: 'Payout' },
  { group: 'Sistem' },
  { href: '/admin/logs', icon: '≡', label: 'Audit, API Logs & Tiket' },
  { href: '/admin/settings', icon: '⚙', label: 'Pengaturan' },
];

function Bell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const ref = useRef(null);
  const router = useRouter();
  async function load() {
    try { setData(await api('/api/merchant/notifications')); } catch {}
  }
  useEffect(() => {
    load();
    const iv = setInterval(load, 30000);
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => { clearInterval(iv); document.removeEventListener('mousedown', onDoc); };
  }, []);
  async function readAll() {
    try { await api('/api/merchant/notifications/read-all', { method: 'POST', body: {} }); load(); }
    catch (e) { toast(e.message, 'err'); }
  }
  const unread = data?.unread || 0;
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="bell" onClick={() => { setOpen(!open); load(); }} aria-label="Notifikasi">
        🔔{unread > 0 && <span className="bell-dot">{unread}</span>}
      </button>
      {open && (
        <div className="card glass" style={{ position: 'absolute', right: 0, top: 52, width: 360, maxWidth: '90vw', padding: 16, zIndex: 60 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <b>Notifikasi</b>
            {unread > 0 && <button className="btn btn-sm" onClick={readAll}>Tandai dibaca</button>}
          </div>
          {!data?.items?.length && <p className="muted small">Tidak ada notifikasi.</p>}
          {(data?.items || []).slice(0, 12).map((n) => (
            <div key={n.id} style={{ padding: '9px 2px', borderBottom: '1px solid rgba(255,255,255,.06)', opacity: n.readAt ? 0.65 : 1 }}>
              <div className="small"><b>{n.title}</b></div>
              <div className="tiny muted">{n.message}</div>
            </div>
          ))}
          <button className="btn btn-sm btn-block mt16" onClick={() => { setOpen(false); router.push('/dashboard/profile'); }}>Buka Profil & Keamanan</button>
        </div>
      )}
    </div>
  );
}

export default function AppShell({ kind, title, children }) {
  const me = useMe();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (me === null) router.replace('/login');
    else if (me && kind === 'merchant' && me.user.role === 'admin') router.replace('/admin');
    else if (me && kind === 'admin' && me.user.role !== 'admin') router.replace('/dashboard');
  }, [me, kind, router]);

  if (me === undefined) return <div style={{ paddingTop: 200 }} className="center muted">Memuat…</div>;
  if (!me) return null;

  const links = kind === 'admin' ? ADMIN_LINKS : MERCHANT_LINKS;
  const home = kind === 'admin' ? '/admin' : '/dashboard';
  const isActive = (href) => (href === home ? pathname === href : pathname.startsWith(href));
  const bnav = kind === 'admin'
    ? {
        items: [
          { href: '/admin', icon: '⌂', label: 'Beranda' },
          { href: '/admin/merchants', icon: '♟', label: 'Merchant' },
        ],
        center: { href: '/admin/static-qris', glyph: '⬢', label: 'QRIS' },
        tail: [
          { href: '/admin/providers', icon: '⚿', label: 'Provider' },
          { href: '/admin/logs', icon: '≡', label: 'Lainnya' },
        ],
      }
    : {
        items: [
          { href: '/dashboard', icon: '⌂', label: 'Beranda' },
          { href: '/dashboard/transactions', icon: '⇄', label: 'Pesanan' },
        ],
        center: { href: '/dashboard/transactions', glyph: '＋', label: 'Buat QRIS' },
        tail: [
          { href: '/dashboard/balance', icon: '⚖', label: 'Saldo' },
          { href: '/dashboard/profile', icon: '♟', label: 'Lainnya' },
        ],
      };

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link href={home} style={{ padding: '2px 10px 6px', display: 'inline-flex' }}><Logo sub={kind === 'admin' ? 'by Bimz Studio · Admin' : 'by Bimz Studio'} /></Link>
        {links.map((l, i) =>
          l.group ? (
            <div className="side-sec" key={'g' + i}>{l.group}</div>
          ) : (
            <Link key={l.href} href={l.href} className={'side-link' + (isActive(l.href) ? ' active' : '')}>
              <span className="ic">{l.icon}</span>{l.label}
            </Link>
          )
        )}
        <div className="side-foot" style={{ marginTop: 'auto', paddingTop: 20 }}>
          <hr className="sep" style={{ margin: '0 0 16px' }} />
          <div className="small" style={{ padding: '0 10px' }}>
            <div style={{ fontWeight: 700 }}>{me.user.name}</div>
            <div className="muted tiny">{me.user.email} · {me.user.role}</div>
            {me.merchant && <div className="mt8">Status: <b>{me.merchant.status}</b> · Production: <b>{me.merchant.productionStatus}</b></div>}
          </div>
          <button className="btn btn-sm btn-block mt16" onClick={() => logoutUser(router)}>Keluar</button>
        </div>
      </aside>
      <div className="maincol">
        <div className="topbar">
          <b style={{ fontSize: '.98rem' }}>{title}</b>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center' }}>
            {me.user.mustChangePassword && <span className="badge b-pending">Ganti password</span>}
            {kind === 'merchant' && <Bell />}
            <Link className="btn btn-sm" href="/">Situs Publik</Link>
          </div>
        </div>
        <div className="content">{children}</div>
      </div>
      <nav className="bottomnav" aria-label="Navigasi bawah">
        {bnav.items.map((l) => (
          <Link key={l.href} href={l.href} className={'bnav-item' + (isActive(l.href) ? ' active' : '')}>
            <span className="bic">{l.icon}</span>{l.label}
          </Link>
        ))}
        <div className="bnav-fab-wrap">
          <Link href={bnav.center.href} className="bnav-fab" aria-label={bnav.center.label}>{bnav.center.glyph}</Link>
          {bnav.center.label}
        </div>
        {bnav.tail.map((l) => (
          <Link key={l.href} href={l.href} className={'bnav-item' + (isActive(l.href) ? ' active' : '')}>
            <span className="bic">{l.icon}</span>{l.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
