'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox, Pager } from '../../../components/common';
import { api, toast, fmtDate, Badge } from '../../../components/ui';

export default function AdminProductionPage() {
  const [page, setPage] = useState(1);
  const [reasons, setReasons] = useState({});
  const list = useApi(() => `/api/admin/production-access?page=${page}&limit=15`, [page]);

  async function decide(m, status) {
    const reason = reasons[m.id] || '';
    if (!confirm(`Ubah akses production ${m.businessName} menjadi ${status}?`)) return;
    try {
      await api('/api/admin/production-access/' + m.id + '/decide', { method: 'POST', body: { status, reason } });
      toast('Keputusan production tersimpan: ' + status);
      list.reload();
    } catch (e) { toast(e.message, 'err'); }
  }

  const items = list.data?.items || [];
  return (
    <AppShell kind="admin" title="Persetujuan Production">
      <PageHead title="Persetujuan Production" sub="Merchant harus berstatus ACTIVE dan provider live aktif sebelum API key production dapat dibuat." />
      <ErrBox msg={list.error} />
      {list.loading && <p className="muted mt16">Memuat…</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 20 }}>
        {items.map((m) => (
          <div className="card" key={m.id}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <div>
                <b>{m.businessName}</b> <span className="mono tiny muted">{m.id}</span>
                <div className="tiny muted">{m.email} · diajukan {fmtDate(m.productionRequestedAt)}</div>
              </div>
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
                <Badge status={m.status} /><Badge status={m.productionStatus} />
              </span>
            </div>
            {m.productionReason && <p className="small muted mt8">Catatan: {m.productionReason}</p>}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
              <input className="input" style={{ maxWidth: 420, flex: 1 }} placeholder="Alasan keputusan (opsional, tercatat di audit)" value={reasons[m.id] || ''} onChange={(e) => setReasons({ ...reasons, [m.id]: e.target.value })} />
              <button className="btn btn-sm" onClick={() => decide(m, 'UNDER_REVIEW')}>Tinjau</button>
              <button className="btn btn-sm btn-primary" onClick={() => decide(m, 'APPROVED')}>Setujui</button>
              <button className="btn btn-sm btn-danger" onClick={() => decide(m, 'REJECTED')}>Tolak</button>
              {m.productionStatus === 'APPROVED' && <button className="btn btn-sm btn-danger" onClick={() => decide(m, 'SUSPENDED')}>Cabut Akses</button>}
            </div>
          </div>
        ))}
        {!list.loading && !items.length && <div className="card empty">Belum ada pengajuan production.</div>}
      </div>
      <Pager meta={list.data} onPage={setPage} />
    </AppShell>
  );
}
