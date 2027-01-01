'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox, Pager } from '../../../components/common';
import { api, toast, fmtDate, Badge } from '../../../components/ui';

const TABS = [
  { id: 'audit', label: 'Audit Log', path: '/api/admin/audit-logs' },
  { id: 'api', label: 'API Logs', path: '/api/admin/api-logs' },
  { id: 'tickets', label: 'Tiket Support', path: '/api/admin/support-tickets' },
];

export default function AdminLogsPage() {
  const [tab, setTab] = useState('audit');
  const [page, setPage] = useState(1);
  const cfg = TABS.find((t) => t.id === tab);
  const list = useApi(() => `${cfg.path}?page=${page}&limit=20`, [tab, page]);

  async function setTicketStatus(t) {
    const next = t.status === 'OPEN' ? 'IN_PROGRESS' : 'CLOSED';
    try { await api('/api/admin/support-tickets/' + t.id, { method: 'PATCH', body: { status: next } }); toast('Tiket → ' + next); list.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }

  const items = list.data?.items || [];
  return (
    <AppShell kind="admin" title="Audit, API Logs & Tiket">
      <PageHead title="Audit, API Logs & Tiket" sub="Audit log bersifat append-only untuk keperluan forensik. API logs mencatat setiap panggilan merchant API." />
      <ErrBox msg={list.error} />
      <div className="pill-tabs mt24">
        {TABS.map((t) => (
          <button key={t.id} className={'pill-tab' + (tab === t.id ? ' active' : '')} onClick={() => { setTab(t.id); setPage(1); }}>{t.label}</button>
        ))}
        <button className="pill-tab" onClick={list.reload}>Muat Ulang</button>
      </div>
      {list.loading && <p className="muted">Memuat…</p>}

      {tab === 'audit' && (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Waktu</th><th>Aktor</th><th>Aksi</th><th>Target</th><th>Detail</th><th>IP</th></tr></thead>
          <tbody>{items.map((a) => (
            <tr key={a.id}>
              <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(a.createdAt)}</td>
              <td className="small">{a.actorEmail || a.actorUserId || 'system'}</td>
              <td className="mono small">{a.action}</td>
              <td className="mono small muted">{a.target || '—'}</td>
              <td className="tiny muted" style={{ maxWidth: 320 }}><span style={{ wordBreak: 'break-all' }}>{a.details ? JSON.stringify(a.details) : ''}</span></td>
              <td className="tiny muted">{a.ip || '—'}</td>
            </tr>
          ))}</tbody></table></div>
      )}
      {tab === 'api' && (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Waktu</th><th>Merchant</th><th>Method</th><th>Path</th><th>Status</th><th>Durasi</th></tr></thead>
          <tbody>{items.map((l) => (
            <tr key={l.id}>
              <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(l.createdAt)}</td>
              <td className="mono small muted">{l.merchantId || '—'}</td>
              <td className="mono small">{l.method}</td>
              <td className="mono small" style={{ wordBreak: 'break-all' }}>{l.path}</td>
              <td><Badge status={l.statusCode >= 200 && l.statusCode < 300 ? 'SUCCESS' : 'FAILED'} /><span className="tiny muted"> {l.statusCode}</span></td>
              <td className="tiny muted">{l.durationMs != null ? l.durationMs + ' ms' : '—'}</td>
            </tr>
          ))}</tbody></table></div>
      )}
      {tab === 'tickets' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.map((t) => (
            <div className="card" key={t.id}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <b>{t.subject}</b><span className="mono tiny muted">{t.id} · merchant {t.merchantId}</span>
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Badge status={t.status} />
                  <button className="btn btn-sm" onClick={() => setTicketStatus(t)}>{t.status === 'OPEN' ? 'Mulai Tangani' : 'Tutup Tiket'}</button>
                </span>
              </div>
              <p className="muted small mt8">{t.message}</p>
              <p className="tiny muted mt8">{fmtDate(t.createdAt)}</p>
            </div>
          ))}
          {!items.length && !list.loading && <div className="card empty">Tidak ada tiket.</div>}
        </div>
      )}
      {!!items.length && (
        <>
          <h3 className="hidden">.</h3>
        </>
      )}
      {tab !== 'tickets' && !items.length && !list.loading && <div className="card empty">Tidak ada data.</div>}
      <Pager meta={list.data} onPage={setPage} />
    </AppShell>
  );
}
