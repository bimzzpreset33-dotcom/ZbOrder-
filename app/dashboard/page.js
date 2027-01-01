'use client';
import Link from 'next/link';
import AppShell from '../../components/AppShell';
import { useApi, PageHead, ErrBox, StatCard, TxTable } from '../../components/common';
import { fmtRp, Badge } from '../../components/ui';

export default function DashboardHome() {
  const { data, error, loading } = useApi('/api/merchant/overview');
  const maxAmt = Math.max(1000, ...(data?.series || []).map((d) => d.amount));
  return (
    <AppShell kind="merchant" title="Ringkasan">
      <PageHead title={'Halo, ' + (data?.merchant?.businessName || 'Merchant')} sub="Ringkasan transaksi, saldo ledger, dan status provider QRIS Anda." />
      <ErrBox msg={error} />
      {loading && <p className="muted mt24">Memuat…</p>}
      {data && (
        <>
          <div className="grid g4 mt24">
            <StatCard label="Saldo Tersedia" value={fmtRp(data.balance?.available || 0)} sub={'Pending: ' + fmtRp(data.balance?.pending || 0) + ' · Paid-out: ' + fmtRp(data.balance?.paidout || 0)} />
            <StatCard label="Transaksi Sukses (14 hari)" value={data.series.reduce((a, d) => a + d.success, 0)} sub={fmtRp(data.series.reduce((a, d) => a + d.amount, 0)) + ' gross'} />
            <StatCard label="Total Transaksi" value={data.stats.total} sub={data.stats.success + ' sukses · ' + data.stats.pending + ' pending'} />
            <StatCard label="Volume Sukses" value={fmtRp(data.stats.successAmount)} sub={'Mode: ' + (data.qrisMode === 'own' ? 'BuatQris akun sendiri' : 'Platform ZbPay')} />
          </div>

          <div className="grid g2 mt24" style={{ alignItems: 'start' }}>
            <div className="card">
              <div className="stat-lbl mb16">Volume 14 Hari Terakhir</div>
              <div className="bars">
                {data.series.map((d) => (
                  <div className="bar-col" key={d.date}>
                    <div className="bar-track"><div className="bar" style={{ height: Math.max(3, (d.amount / maxAmt) * 118) + 'px' }} title={fmtRp(d.amount)} /></div>
                    <div className="bar-lbl">{d.date.slice(8)}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="card">
              <div className="stat-lbl mb16">Status Provider & Akun</div>
              <div className="kv"><span className="k">Merchant</span><Badge status={data.merchant.status} /></div>
              <div className="kv"><span className="k">Akses production</span><span>{data.merchant.productionStatus}</span></div>
              <div className="kv"><span className="k">Provider live</span><span>{data.liveProvider ? <b>{data.liveProvider.name}</b> : <span style={{ color: 'var(--amber)' }}>PENDING_PROVIDER_ACTIVATION</span>}</span></div>
              <div className="kv"><span className="k">Mode QRIS</span><span>{data.qrisMode === 'own' ? 'Akun BuatQris milik Anda (fee ZbPay 0)' : 'Platform ZbPay'}</span></div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
                <Link className="btn btn-sm btn-primary" href="/dashboard/transactions">Buat Transaksi Uji</Link>
                <Link className="btn btn-sm" href="/dashboard/qris-account">Hubungkan BuatQris</Link>
                {data.merchant.productionStatus !== 'APPROVED' && <Link className="btn btn-sm" href="/dashboard/profile">Ajukan Production</Link>}
              </div>
            </div>
          </div>

          <h2 style={{ fontSize: '1.15rem', margin: '30px 0 14px' }}>Transaksi Terbaru</h2>
          <TxTable items={data.recent} />
        </>
      )}
    </AppShell>
  );
}
