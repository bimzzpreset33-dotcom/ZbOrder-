'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox, Pager } from '../../../components/common';
import { api, toast, Modal, fmtRp, fmtDate, Badge } from '../../../components/ui';

export default function AdminMerchantsPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState(null);
  const [limits, setLimits] = useState({ perTxnLimit: '', dailyLimit: '' });
  const list = useApi(() => `/api/admin/merchants?page=${page}&limit=15&q=${encodeURIComponent(q)}`, [page, q]);

  async function openDetail(id) {
    try {
      const d = await api('/api/admin/merchants/' + id);
      setDetail(d);
      setLimits({ perTxnLimit: d.merchant.perTxnLimit || 0, dailyLimit: d.merchant.dailyLimit || 0 });
    } catch (e) { toast(e.message, 'err'); }
  }
  async function patch(id, body, msg) {
    try { const d = await api('/api/admin/merchants/' + id, { method: 'PATCH', body }); toast(msg); list.reload(); if (detail) openDetail(id); return d; }
    catch (e) { toast(e.message, 'err'); }
  }

  const items = list.data?.items || [];
  return (
    <AppShell kind="admin" title="Merchant">
      <PageHead title="Merchant" sub="Verifikasi, suspend, dan atur limit transaksi per merchant." />
      <ErrBox msg={list.error} />
      <div className="toolbar">
        <input className="input search-input" placeholder="Cari nama / email / ID…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <button className="btn btn-sm" onClick={list.reload}>Muat Ulang</button>
      </div>
      {list.loading && <p className="muted">Memuat…</p>}
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Bisnis</th><th>Email</th><th>Status</th><th>Production</th><th>Limit / tx</th><th>Terdaftar</th><th>Aksi</th></tr></thead>
        <tbody>{items.map((m) => (
          <tr key={m.id} className="rowlink" onClick={() => openDetail(m.id)}>
            <td><b>{m.businessName}</b><div className="tiny muted mono">{m.id}</div></td>
            <td className="small">{m.email}</td>
            <td><Badge status={m.status} /></td>
            <td><Badge status={m.productionStatus} /></td>
            <td className="small muted">{m.perTxnLimit ? fmtRp(m.perTxnLimit) : '—'}</td>
            <td className="small muted">{fmtDate(m.createdAt)}</td>
            <td style={{ whiteSpace: 'nowrap', position: 'relative' }} onClick={(e) => e.stopPropagation()}>
              {m.status !== 'ACTIVE' && <button className="btn btn-sm" onClick={() => patch(m.id, { status: 'ACTIVE' }, 'Merchant diaktifkan (terverifikasi).')}>Aktifkan</button>}{' '}
              {m.status !== 'SUSPENDED' && <button className="btn btn-sm btn-danger" onClick={() => patch(m.id, { status: 'SUSPENDED' }, 'Merchant ditangguhkan.')}>Suspend</button>}
            </td>
          </tr>
        ))}</tbody></table></div>
      {!list.loading && !items.length && <div className="card empty mt16">Tidak ada merchant.</div>}
      <Pager meta={list.data} onPage={setPage} />

      <Modal open={!!detail} onClose={() => setDetail(null)}>
        {detail && (
          <>
            <h2 style={{ fontSize: '1.25rem' }}>{detail.merchant.businessName}</h2>
            <p className="muted small mb16 mono">{detail.merchant.id} · {detail.merchant.email} · {detail.merchant.phone || '—'}</p>
            <div className="kv"><span className="k">Status</span><Badge status={detail.merchant.status} /></div>
            <div className="kv"><span className="k">Verifikasi</span><span>{detail.merchant.verificationStatus}</span></div>
            <div className="kv"><span className="k">Production</span><span>{detail.merchant.productionStatus}</span></div>
            <div className="kv"><span className="k">Kategori</span><span>{detail.merchant.category || '—'}</span></div>
            <div className="kv"><span className="k">Saldo (available · pending · paidout)</span><span>{fmtRp(detail.balances.available)} · {fmtRp(detail.balances.pending)} · {fmtRp(detail.balances.paidout)}</span></div>
            <div className="kv"><span className="k">API keys</span><span className="small">{(detail.apiKeys || []).map((k) => `${k.env}:${k.status}`).join(' · ') || '—'} (total panggilan API tercatat: {detail.apiLogCount})</span></div>
            <div className="grid g2 mt16">
              <div className="field"><label className="label">Limit per transaksi (Rp, 0 = platform)</label><input className="input" type="number" min="0" value={limits.perTxnLimit} onChange={(e) => setLimits({ ...limits, perTxnLimit: e.target.value })} /></div>
              <div className="field"><label className="label">Limit harian (Rp, 0 = platform)</label><input className="input" type="number" min="0" value={limits.dailyLimit} onChange={(e) => setLimits({ ...limits, dailyLimit: e.target.value })} /></div>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
              <button className="btn btn-sm btn-primary" onClick={() => patch(detail.merchant.id, { perTxnLimit: Number(limits.perTxnLimit), dailyLimit: Number(limits.dailyLimit) }, 'Limit disimpan.')}>Simpan Limit</button>
              {detail.merchant.status !== 'ACTIVE' && <button className="btn btn-sm" onClick={() => patch(detail.merchant.id, { status: 'ACTIVE' }, 'Merchant diaktifkan.')}>Aktifkan Merchant</button>}
              {detail.merchant.status !== 'SUSPENDED' && <button className="btn btn-sm btn-danger" onClick={() => patch(detail.merchant.id, { status: 'SUSPENDED' }, 'Merchant ditangguhkan.')}>Suspend</button>}
              <button className="btn btn-sm" onClick={() => setDetail(null)}>Tutup</button>
            </div>
            <h4 style={{ marginTop: 24, marginBottom: 8 }}>Transaksi Terakhir</h4>
            {(detail.recentTransactions || []).slice(0, 5).map((t) => (
              <div className="kv" key={t.transaction_id}><span className="mono small">{t.transaction_id}</span><span>{fmtRp(t.amount)} · {t.status}</span></div>
            ))}
          </>
        )}
      </Modal>
    </AppShell>
  );
}
