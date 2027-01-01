'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox, Pager } from '../../../components/common';
import { api, toast, fmtRp, fmtDate, Badge } from '../../../components/ui';

export default function AdminPayoutsPage() {
  const [page, setPage] = useState(1);
  const list = useApi(() => `/api/admin/payouts?page=${page}&limit=20`, [page]);
  const items = list.data?.items || [];
  async function settle(p, paid) {
    const text = window.prompt(paid
      ? `Sudah transfer ${fmtRp(p.amount)} ke ${p.bankName} ${p.accountNumber} a.n. ${p.accountName}? Isi nomor referensi transfer:`
      : 'Alasan penolakan:');
    if (!text) return;
    try {
      await api(`/api/admin/payouts/${p.id}/${paid ? 'paid' : 'reject'}`, { method: 'POST', body: paid ? { reference: text } : { reason: text } });
      toast(paid ? 'Ditandai sudah dibayar.' : 'Ditolak, saldo dikembalikan.');
    } catch (e) { toast(e.message, 'error'); }
    list.reload();
  }
  return (
    <AppShell kind="admin" title="Payout">
      <PageHead title="Payout" sub="Transfer dulu dari GoPay, DANA, atau bank Anda, baru tekan Sudah ditransfer. Tolak mengembalikan saldo merchant." />
      <ErrBox msg={list.error} />
      {list.loading && <p className="muted mt16">Memuat…</p>}
      <div className="tbl-wrap mt16"><table className="tbl"><thead><tr><th>ID</th><th>Merchant</th><th>Nominal</th><th>Tujuan</th><th>Status</th><th>Dibuat</th><th>Aksi</th></tr></thead>
        <tbody>{items.map((p) => (
          <tr key={p.id}>
            <td className="mono small" title={p.id}>{p.id.slice(0, 10)}{p.providerRef ? <div className="tiny muted">ref: {p.providerRef}</div> : null}</td>
            <td className="small">{p.merchantName}</td>
            <td><b>{fmtRp(p.amount)}</b></td>
            <td className="small">{p.bankName} {p.accountNumber || '••••' + p.accountNumberLast4}<div className="tiny muted">{p.accountName}</div></td>
            <td><Badge status={p.status} /></td>
            <td className="small muted">{fmtDate(p.createdAt)}</td>
            <td>{p.status === 'PENDING_TRANSFER' && (<div style={{ display: 'flex', flexDirection: 'column', gap: 6, whiteSpace: 'nowrap' }}>
              <button className="btn btn-sm btn-primary" onClick={() => settle(p, true)}>Sudah ditransfer</button>
              <button className="btn btn-sm btn-danger" onClick={() => settle(p, false)}>Tolak</button>
            </div>)}</td>
          </tr>
        ))}</tbody></table></div>
      {!list.loading && !items.length && <div className="card empty mt16">Belum ada payout.</div>}
      <Pager meta={list.data} onPage={setPage} />
    </AppShell>
  );
}
