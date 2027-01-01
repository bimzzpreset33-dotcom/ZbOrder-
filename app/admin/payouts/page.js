'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox, Pager } from '../../../components/common';
import { fmtRp, fmtDate, Badge } from '../../../components/ui';

export default function AdminPayoutsPage() {
  const [page, setPage] = useState(1);
  const list = useApi(() => `/api/admin/payouts?page=${page}&limit=20`, [page]);
  const items = list.data?.items || [];
  return (
    <AppShell kind="admin" title="Payout">
      <PageHead title="Payout" sub="Eksekusi pencairan selalu melalui provider (mis. api_withdraw BuatQris) — status akhir berasal dari webhook provider, bukan tombol manual." />
      <ErrBox msg={list.error} />
      {list.loading && <p className="muted mt16">Memuat…</p>}
      <div className="tbl-wrap mt16"><table className="tbl"><thead><tr><th>ID</th><th>Merchant</th><th>Nominal</th><th>Tujuan</th><th>Provider</th><th>Status</th><th>Dibuat</th></tr></thead>
        <tbody>{items.map((p) => (
          <tr key={p.id}>
            <td className="mono small">{p.id}{p.providerRef ? <div className="tiny muted">ref: {p.providerRef}</div> : null}</td>
            <td className="small mono">{p.merchantId}</td>
            <td><b>{fmtRp(p.amount)}</b></td>
            <td className="small">{p.bankName} ••••{p.accountNumberLast4}<div className="tiny muted">{p.accountName}</div></td>
            <td className="small muted">{p.providerCode || '—'}</td>
            <td><Badge status={p.status} /></td>
            <td className="small muted">{fmtDate(p.createdAt)}</td>
          </tr>
        ))}</tbody></table></div>
      {!list.loading && !items.length && <div className="card empty mt16">Belum ada payout.</div>}
      <Pager meta={list.data} onPage={setPage} />
    </AppShell>
  );
}
