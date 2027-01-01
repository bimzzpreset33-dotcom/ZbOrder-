'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox, Pager } from '../../../components/common';
import { api, toast, fmtRp, fmtDate, Badge } from '../../../components/ui';

export default function AdminPayoutsPage() {
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState('');
  const list = useApi(() => `/api/admin/payouts?page=${page}&limit=20`, [page]);
  const items = list.data?.items || [];

  async function complete(p) {
    const ref = prompt(`Tandai payout ${p.id} SELESAI.\nPastikan Anda sudah mentransfer ${fmtRp(p.amount)} ke ${p.bankName} ••••${p.accountNumberLast4}.\nReferensi transfer (opsional):`, '');
    if (ref === null) return;
    setBusyId(p.id);
    try {
      await api('/api/admin/payouts/' + encodeURIComponent(p.id) + '/complete', { method: 'POST', body: { reference: ref || '' } });
      toast('Payout ditandai selesai — jurnal ledger & notifikasi merchant diperbarui.');
      list.reload();
    } catch (e) { toast(e.message, 'err'); }
    finally { setBusyId(''); }
  }

  return (
    <AppShell kind="admin" title="Payout">
      <PageHead title="Payout" sub="Payout via provider (api_withdraw BuatQris) berstatus otomatis dari webhook. Payout mode QRIS statis: transfer manual oleh admin ke rekening/e-wallet merchant (GoPay/Dana/ShopeePay/OVO/bank), lalu tandai selesai di sini — tercatat di audit log & jurnal ledger." />
      <ErrBox msg={list.error} />
      {list.loading && <p className="muted mt16">Memuat…</p>}
      <div className="tbl-wrap mt16"><table className="tbl"><thead><tr><th>ID</th><th>Merchant</th><th>Nominal</th><th>Tujuan</th><th>Provider</th><th>Status</th><th>Dibuat</th><th>Aksi</th></tr></thead>
        <tbody>{items.map((p) => (
          <tr key={p.id}>
            <td className="mono small">{p.id}{p.providerRef ? <div className="tiny muted">ref: {p.providerRef}</div> : null}</td>
            <td className="small mono">{p.merchantId}</td>
            <td><b>{fmtRp(p.amount)}</b></td>
            <td className="small">{p.bankName} ••••{p.accountNumberLast4}<div className="tiny muted">{p.accountName}</div></td>
            <td className="small muted">{p.providerCode || '—'}{p.note ? <div className="tiny">{p.note}</div> : null}</td>
            <td><Badge status={p.status} /></td>
            <td className="small muted">{fmtDate(p.createdAt)}</td>
            <td>{p.status !== 'SUCCESS' && <button className="btn btn-sm btn-primary" disabled={busyId === p.id} onClick={() => complete(p)}>{busyId === p.id ? 'Memproses…' : '✓ Tandai Ditransfer'}</button>}</td>
          </tr>
        ))}</tbody></table></div>
      {!list.loading && !items.length && <div className="card empty mt16">Belum ada payout.</div>}
      <Pager meta={list.data} onPage={setPage} />
    </AppShell>
  );
}
