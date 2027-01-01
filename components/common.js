'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, fmtRp, fmtDate, Badge } from './ui';

/** Fetch helper: path can be a string or a function of deps. */
export function useApi(path, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const p = typeof path === 'function' ? path() : path;
      if (!p) { setData(null); return; }
      setData(await api(p));
      setError('');
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function PageHead({ title, sub, actions }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
      <div>
        <h1 className="page-title">{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{actions}</div>}
    </div>
  );
}

export function ErrBox({ msg }) {
  if (!msg) return null;
  return <div className="alert alert-error mt16">{msg}</div>;
}

export function TxTable({ items, showMerchant = false, onRow }) {
  if (!items?.length) return <div className="empty card">Belum ada transaksi.</div>;
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead><tr>
          <th>Transaksi</th><th>Nominal</th><th>Fee ZbPay</th><th>Net</th>{showMerchant && <th>Merchant</th>}<th>Env</th><th>Mode</th><th>Status</th><th>Waktu</th>
        </tr></thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.transaction_id} className={onRow ? 'rowlink' : ''} onClick={onRow ? () => onRow(t) : undefined}>
              <td><span className="mono">{t.transaction_id}</span><div className="tiny muted">{t.external_id || ''}</div></td>
              <td><b>{fmtRp(t.payable_amount ?? t.amount)}</b></td>
              <td className="muted">-{fmtRp(t.fee || 0)}{t.provider_fee ? <div className="tiny">prov. -{fmtRp(t.provider_fee)}</div> : null}</td>
              <td style={{ color: 'var(--green)' }}>{fmtRp(t.net_amount ?? 0)}</td>
              {showMerchant && <td className="small">{t.merchant_name || t.merchant_id}</td>}
              <td>{t.env === 'live' ? <span className="badge b-ok">LIVE</span> : <span className="badge b-pending">TEST</span>}</td>
              <td className="small muted">{t.provider_mode === 'own_account' ? 'BuatQris merchant' : t.provider_mode === 'platform_account' ? 'Platform' : (t.provider || '—')}</td>
              <td><Badge status={t.status} /></td>
              <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(t.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ meta, onPage }) {
  if (!meta || (meta.totalPages || 1) <= 1) return null;
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 16 }}>
      <button className="btn btn-sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>← Sebelumnya</button>
      <span className="small muted">Halaman {meta.page} / {meta.totalPages} · {meta.total} data</span>
      <button className="btn btn-sm" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>Berikutnya →</button>
    </div>
  );
}

export const StatCard = ({ label, value, sub }) => (
  <div className="card card-hover">
    <div className="stat-lbl">{label}</div>
    <div className="stat-num mt8">{value}</div>
    {sub && <div className="tiny muted mt8">{sub}</div>}
  </div>
);

export const BackLink = ({ href, label }) => (
  <Link href={href} className="small muted" style={{ display: 'inline-block', marginBottom: 14 }}>← {label}</Link>
);
