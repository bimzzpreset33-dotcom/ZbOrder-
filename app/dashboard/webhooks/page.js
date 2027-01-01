'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox } from '../../../components/common';
import { api, toast, Modal, copyText, Badge, fmtDate } from '../../../components/ui';

export default function WebhooksPage() {
  const hooks = useApi('/api/merchant/webhooks');
  const deliveries = useApi('/api/merchant/webhook-deliveries');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ url: '', description: '' });
  const [created, setCreated] = useState(null);
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function create(e) {
    e.preventDefault(); setBusy(true); setErrMsg('');
    try {
      const d = await api('/api/merchant/webhooks', { method: 'POST', body: { url: form.url, description: form.description } });
      setCreated(d); setOpen(false); hooks.reload(); deliveries.reload();
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }
  async function act(id, kind) {
    try {
      if (kind === 'delete') { if (!confirm('Hapus webhook ini?')) return; await api('/api/merchant/webhooks/' + id, { method: 'DELETE' }); }
      else if (kind === 'test') { await api('/api/merchant/webhooks/' + id + '/test', { method: 'POST', body: {} }); toast('Event test dikirim. Cek riwayat delivery.'); }
      else if (kind === 'toggle') { const w = hooks.data.find((x) => x.id === id); await api('/api/merchant/webhooks/' + id, { method: 'PUT', body: { status: w.status === 'active' ? 'disabled' : 'active' } }); }
      hooks.reload(); deliveries.reload();
    } catch (e) { toast(e.message, 'err'); }
  }
  async function retry(id) {
    try { await api('/api/merchant/webhook-deliveries/' + id + '/retry', { method: 'POST', body: {} }); toast('Delivery dijadwalkan ulang.'); deliveries.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }

  const del = deliveries.data;
  const delItems = Array.isArray(del) ? del : (del?.items || []);

  return (
    <AppShell kind="merchant" title="Webhooks">
      <PageHead title="Webhooks" sub="Callback HMAC-SHA256 (t=…,v1=…) untuk event transaction.* dengan retry exponential backoff hingga 5×."
        actions={<button className="btn btn-primary" onClick={() => { setOpen(true); setErrMsg(''); }}>+ Tambah Webhook</button>} />
      <ErrBox msg={hooks.error || deliveries.error} />
      {created && (
        <div className="alert alert-ok mt16">
          <b>Webhook signing secret (sekali tampil):</b>
          <div className="mono mt8">{created.secret}</div>
          <div className="mt8"><button className="btn btn-sm" onClick={() => copyText(created.secret)}>Salin secret</button>{' '}
          <button className="btn btn-sm" onClick={() => setCreated(null)}>Sudah disimpan</button></div>
        </div>
      )}
      {hooks.loading && <p className="muted mt16">Memuat…</p>}
      {!hooks.loading && (!hooks.data || hooks.data.length === 0) && <div className="card empty mt16">Belum ada webhook. Tambahkan endpoint server Anda untuk menerima notifikasi pembayaran.</div>}
      {!!hooks.data?.length && (
        <div className="tbl-wrap mt16"><table className="tbl"><thead><tr><th>URL</th><th>Event</th><th>Status</th><th>Dibuat</th><th>Aksi</th></tr></thead>
          <tbody>{hooks.data.map((w) => (
            <tr key={w.id}>
              <td className="mono small" style={{ wordBreak: 'break-all' }}>{w.url}<div className="tiny muted">{w.description || ''}</div></td>
              <td className="small muted">{(w.events || []).join(', ')}</td>
              <td><Badge status={w.status} /></td>
              <td className="small muted">{fmtDate(w.createdAt)}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <button className="btn btn-sm" onClick={() => act(w.id, 'test')}>Kirim Test</button>{' '}
                <button className="btn btn-sm" onClick={() => act(w.id, 'toggle')}>{w.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}</button>{' '}
                <button className="btn btn-sm btn-danger" onClick={() => act(w.id, 'delete')}>Hapus</button>
              </td>
            </tr>
          ))}</tbody></table></div>
      )}

      <h2 style={{ fontSize: '1.15rem', margin: '34px 0 14px' }}>Riwayat Delivery</h2>
      {!delItems.length && <div className="card empty">Belum ada delivery.</div>}
      {!!delItems.length && (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Event</th><th>Transaksi</th><th>HTTP</th><th>Percobaan</th><th>Status</th><th>Waktu</th><th>Aksi</th></tr></thead>
          <tbody>{delItems.slice(0, 20).map((d) => (
            <tr key={d.id}>
              <td className="mono small">{d.event || d.eventType}</td>
              <td className="mono small">{d.transactionId || d.payload?.data?.transaction_id || '—'}</td>
              <td className="small muted">{d.lastStatusCode ?? d.responseStatus ?? '—'}</td>
              <td className="small muted">{d.attempts ?? d.attemptCount ?? '—'} / 5</td>
              <td><Badge status={(d.status || '').toUpperCase()} /></td>
              <td className="small muted">{fmtDate(d.createdAt || d.updatedAt)}</td>
              <td>{d.status !== 'delivered' && d.status !== 'DELIVERED' && <button className="btn btn-sm" onClick={() => retry(d.id)}>Retry</button>}</td>
            </tr>
          ))}</tbody></table></div>
      )}

      <Modal open={open} onClose={() => setOpen(false)}>
        <h2 style={{ fontSize: '1.2rem', marginBottom: 14 }}>Tambah Webhook</h2>
        {errMsg && <div className="alert alert-error">{errMsg}</div>}
        <form onSubmit={create}>
          <div className="field"><label className="label">URL endpoint *</label><input className="input mono" type="url" required value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://merchant.example/webhook" /></div>
          <div className="field"><label className="label">Deskripsi (opsional)</label><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-primary" disabled={busy} type="submit">{busy ? 'Menyimpan…' : 'Simpan Webhook'}</button>
            <button className="btn" type="button" onClick={() => setOpen(false)}>Batal</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
