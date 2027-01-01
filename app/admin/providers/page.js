'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox } from '../../../components/common';
import { api, toast, Modal, fmtDate, Badge } from '../../../components/ui';

const EMPTY = { code: '', name: '', adapterType: 'buatqris', env: 'live', enabled: false, isPrimary: true, isFallback: false, supportsPayout: true, bqAccountId: '', bqSecretToken: '', bqSigningSecret: '', bqQrisMethod: '', bqFeeBy: 'user', bqUmkmName: '', baseUrl: '' };

export default function AdminProvidersPage() {
  const list = useApi('/api/admin/providers');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [eventsFor, setEventsFor] = useState(null);
  const events = useApi(eventsFor ? `/api/admin/providers/${eventsFor.id}/events?page=1&limit=20` : null, [eventsFor]);

  function openCreate() { setEditing(null); setForm(EMPTY); setErrMsg(''); setOpen(true); }
  function openEdit(p) {
    setEditing(p);
    setForm({ ...EMPTY, code: p.code, name: p.name, adapterType: p.adapterType, env: p.env, enabled: p.enabled, isPrimary: p.isPrimary, isFallback: p.isFallback, supportsPayout: p.supportsPayout, bqAccountId: p.bqAccountId || '', bqQrisMethod: p.bqQrisMethod || '', bqFeeBy: p.bqFeeBy || 'user', bqUmkmName: p.bqUmkmName || '', baseUrl: p.baseUrl || '' });
    setErrMsg(''); setOpen(true);
  }
  async function save(e) {
    e.preventDefault(); setBusy(true); setErrMsg('');
    try {
      const body = { ...form };
      if (editing) { delete body.code; delete body.adapterType; delete body.env; }
      if (editing) await api('/api/admin/providers/' + editing.id, { method: 'PATCH', body });
      else await api('/api/admin/providers', { method: 'POST', body });
      toast(editing ? 'Provider diperbarui.' : 'Provider dibuat.');
      setOpen(false); list.reload();
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }
  async function toggle(p) {
    try { await api('/api/admin/providers/' + p.id, { method: 'PATCH', body: { enabled: !p.enabled } }); toast('Status provider diubah.'); list.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function testConn(p) {
    try {
      const r = await api('/api/admin/providers/' + p.id + '/test', { method: 'POST', body: {} });
      toast((r.ok ? '✅ ' : '✕ ') + (r.message || 'Tes selesai'), r.ok ? 'ok' : 'err');
      list.reload();
    } catch (e) { toast(e.message, 'err'); }
  }

  const isBq = form.adapterType === 'buatqris';
  return (
    <AppShell kind="admin" title="Provider Pembayaran">
      <PageHead title="Provider Pembayaran" sub="BuatQris Open API resmi: secret_token, account_id, dan signing_secret tersimpan terenkripsi server-side dan tidak pernah ditampilkan kembali."
        actions={<button className="btn btn-primary" onClick={openCreate}>+ Provider Baru</button>} />
      <ErrBox msg={list.error} />
      {list.loading && <p className="muted mt16">Memuat…</p>}
      <div className="tbl-wrap mt16"><table className="tbl"><thead><tr><th>Provider</th><th>Env</th><th>Status</th><th>Kredensial</th><th>Mode</th><th>Tes Terakhir</th><th>Aksi</th></tr></thead>
        <tbody>{(list.data || []).map((p) => (
          <tr key={p.id}>
            <td><b>{p.name}</b><div className="tiny muted mono">{p.code} · {p.adapterType}</div></td>
            <td>{p.env === 'live' ? <span className="badge b-ok">LIVE</span> : <span className="badge b-pending">TEST</span>}</td>
            <td><Badge status={p.enabled ? 'ACTIVE' : 'DISABLED'} />{p.isPrimary && <span className="badge b-neutral" style={{ marginLeft: 6 }}>PRIMER</span>}</td>
            <td className="small muted">
              {p.adapterType === 'buatqris'
                ? <>account_id: {p.bqAccountId ? '••••' + String(p.bqAccountId).slice(-4) : '—'}<br />secret_token: {p.bqHasSecretToken ? 'tersimpan' : 'belum'}</>
                : <>API key: {p.hasApiKey ? 'tersimpan' : 'belum'} · secret: {p.hasSecret ? 'tersimpan' : 'belum'}</>}
            </td>
            <td className="small muted">{p.supportsPayout ? 'Payout ✓' : 'Tanpa payout'}{p.adapterType === 'buatqris' && <div className="tiny">fee_by: {p.bqFeeBy}{p.bqQrisMethod ? ' · ' + p.bqQrisMethod : ''}</div>}</td>
            <td className="small muted">{p.lastTestResult || 'Belum dites'}<div className="tiny">{fmtDate(p.lastTestAt)}</div></td>
            <td style={{ whiteSpace: 'nowrap' }}>
              <button className="btn btn-sm" onClick={() => openEdit(p)}>Ubah</button>{' '}
              <button className="btn btn-sm" onClick={() => testConn(p)}>Tes</button>{' '}
              <button className="btn btn-sm" onClick={() => setEventsFor(p)}>Event</button>{' '}
              {p.code !== 'sandbox' && <button className="btn btn-sm" onClick={() => toggle(p)}>{p.enabled ? 'Nonaktifkan' : 'Aktifkan'}</button>}
            </td>
          </tr>
        ))}</tbody></table></div>

      <Modal open={open} onClose={() => setOpen(false)}>
        <h2 style={{ fontSize: '1.2rem', marginBottom: 14 }}>{editing ? 'Ubah Provider: ' + editing.code : 'Provider Baru'}</h2>
        {errMsg && <div className="alert alert-error">{errMsg}</div>}
        <form onSubmit={save}>
          {!editing && (
            <div className="grid g2">
              <div className="field"><label className="label">Kode *</label><input className="input mono" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="buatqris" /></div>
              <div className="field"><label className="label">Jenis adapter</label>
                <select className="input" value={form.adapterType} onChange={(e) => setForm({ ...form, adapterType: e.target.value })}>
                  <option value="buatqris">BuatQris (Open API resmi)</option>
                  <option value="http_signed">HTTP signed (provider kustom)</option>
                </select>
              </div>
            </div>
          )}
          <div className="field"><label className="label">Nama tampilan *</label><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="BuatQris Platform" /></div>
          {isBq ? (
            <>
              <div className="grid g2">
                <div className="field"><label className="label">account_id {editing?.bqAccountId ? '(tersimpan: ••••' + String(editing.bqAccountId).slice(-4) + ')' : ''}</label><input className="input mono" value={form.bqAccountId} onChange={(e) => setForm({ ...form, bqAccountId: e.target.value })} placeholder={editing ? 'isi untuk mengganti' : ''} /></div>
                <div className="field"><label className="label">secret_token</label><input className="input mono" type="password" autoComplete="new-password" value={form.bqSecretToken} onChange={(e) => setForm({ ...form, bqSecretToken: e.target.value })} placeholder={editing ? 'isi untuk mengganti' : ''} /></div>
              </div>
              <div className="field"><label className="label">signing_secret (webhook BuatQris)</label><input className="input mono" type="password" autoComplete="new-password" value={form.bqSigningSecret} onChange={(e) => setForm({ ...form, bqSigningSecret: e.target.value })} placeholder={editing ? 'isi untuk mengganti' : ''} /></div>
              <div className="grid g3">
                <div className="field"><label className="label">Metode QRIS</label><input className="input mono" value={form.bqQrisMethod} onChange={(e) => setForm({ ...form, bqQrisMethod: e.target.value })} placeholder="qris_two / kosong" /></div>
                <div className="field"><label className="label">fee_by</label><select className="input" value={form.bqFeeBy} onChange={(e) => setForm({ ...form, bqFeeBy: e.target.value })}><option value="user">user</option><option value="buyer">buyer</option></select></div>
                <div className="field"><label className="label">Nama UMKM (≤15)</label><input className="input" maxLength={15} value={form.bqUmkmName} onChange={(e) => setForm({ ...form, bqUmkmName: e.target.value })} /></div>
              </div>
            </>
          ) : (
            <p className="muted small mb16">Provider HTTP signed kustom dikelola melalui kredensial standar (apiKey/secret/webhookSecret) pada endpoint provider Anda.</p>
          )}
          <div className="checkrow"><input type="checkbox" id="p-enabled" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /><label htmlFor="p-enabled">Aktif</label></div>
          <div className="checkrow"><input type="checkbox" id="p-primary" checked={form.isPrimary} onChange={(e) => setForm({ ...form, isPrimary: e.target.checked })} /><label htmlFor="p-primary">Provider primer</label></div>
          <div className="checkrow"><input type="checkbox" id="p-fallback" checked={form.isFallback} onChange={(e) => setForm({ ...form, isFallback: e.target.checked })} /><label htmlFor="p-fallback">Fallback</label></div>
          <div className="checkrow"><input type="checkbox" id="p-payout" checked={form.supportsPayout} onChange={(e) => setForm({ ...form, supportsPayout: e.target.checked })} /><label htmlFor="p-payout">Mendukung payout (api_withdraw)</label></div>
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button className="btn btn-primary" disabled={busy} type="submit">{busy ? 'Menyimpan…' : editing ? 'Simpan Perubahan' : 'Buat Provider'}</button>
            <button className="btn" type="button" onClick={() => setOpen(false)}>Batal</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!eventsFor} onClose={() => setEventsFor(null)}>
        <h2 style={{ fontSize: '1.15rem', marginBottom: 12 }}>Event Provider — {eventsFor?.code}</h2>
        <ErrBox msg={events.error} />
        {events.loading && <p className="muted">Memuat…</p>}
        {(events.data?.items || []).slice(0, 15).map((ev) => (
          <div className="kv" key={ev.id}><span className="small mono">{ev.eventType || ev.type || ev.event}<div className="tiny muted">{ev.transactionId || ''} · {fmtDate(ev.createdAt)}</div></span><Badge status={(ev.status || ev.result || 'OK').toUpperCase()} /></div>
        ))}
        {!!eventsFor && !(events.data?.items || []).length && !events.loading && <p className="muted small">Belum ada event tercatat.</p>}
        <button className="btn btn-sm mt16" onClick={() => setEventsFor(null)}>Tutup</button>
      </Modal>
    </AppShell>
  );
}
