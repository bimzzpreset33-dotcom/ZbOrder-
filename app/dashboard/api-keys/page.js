'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox } from '../../../components/common';
import { api, toast, Modal, copyText, Badge, fmtDate } from '../../../components/ui';

export default function ApiKeysPage() {
  const { data, error, loading, reload } = useApi('/api/merchant/api-keys');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ env: 'test', label: '', rateLimitPerMin: '' });
  const [created, setCreated] = useState(null);
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function create(e) {
    e.preventDefault(); setBusy(true); setErrMsg('');
    try {
      const d = await api('/api/merchant/api-keys', { method: 'POST', body: { ...form, rateLimitPerMin: form.rateLimitPerMin || undefined } });
      setCreated(d); setOpen(false); reload();
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }
  async function act(id, kind) {
    const label = kind === 'revoke' ? 'Cabut' : 'Regenerasi';
    if (!confirm(label + ' API key ini?')) return;
    try {
      const d = await api(`/api/merchant/api-keys/${id}/${kind}`, { method: 'POST', body: {} });
      if (kind === 'regenerate') setCreated(d);
      toast('API key ' + (kind === 'revoke' ? 'dicabut.' : 'diregenerasi — simpan secret baru.'));
      reload();
    } catch (e) { toast(e.message, 'err'); }
  }

  return (
    <AppShell kind="merchant" title="API Keys">
      <PageHead title="API Keys" sub="Kunci sandbox (zbpay_id_test_) dan production (zbpay_id_live_). Secret hanya ditampilkan sekali — simpan di server Anda."
        actions={<button className="btn btn-primary" onClick={() => { setOpen(true); setErrMsg(''); }}>+ Buat API Key</button>} />
      <ErrBox msg={error} />
      {created && (
        <div className="alert alert-ok mt16">
          <b>Secret baru — simpan sekarang, tidak akan ditampilkan lagi:</b>
          <div className="mono mt8" style={{ wordBreak: 'break-all' }}>API Key: {created.apiKey}</div>
          <div className="mono" style={{ wordBreak: 'break-all' }}>Secret: {created.secret}</div>
          <div className="mt8"><button className="btn btn-sm" onClick={() => copyText('API Key: ' + created.apiKey + '\nSecret: ' + created.secret)}>Salin keduanya</button>{' '}
          <button className="btn btn-sm" onClick={() => setCreated(null)}>Sudah disimpan · Tutup</button></div>
        </div>
      )}
      {loading && <p className="muted mt16">Memuat…</p>}
      {!loading && (!data || data.length === 0) && <div className="card empty mt16">Belum ada API key. Buat key TEST untuk mulai integrasi sandbox.</div>}
      {!!data?.length && (
        <div className="tbl-wrap mt16"><table className="tbl"><thead><tr><th>Label</th><th>Key ID / Prefix</th><th>Env</th><th>Status</th><th>Rate limit</th><th>Dibuat</th><th>Terakhir dipakai</th><th>Aksi</th></tr></thead>
          <tbody>{data.map((k) => (
            <tr key={k.id}>
              <td><b>{k.label || '—'}</b></td>
              <td className="mono small">{k.keyId || k.prefix || k.id}</td>
              <td>{k.env === 'live' ? <span className="badge b-ok">LIVE</span> : <span className="badge b-pending">TEST</span>}</td>
              <td><Badge status={k.status} /></td>
              <td className="small muted">{k.rateLimitPerMin ? k.rateLimitPerMin + '/mnt' : 'default platform'}</td>
              <td className="small muted">{fmtDate(k.createdAt)}</td>
              <td className="small muted">{fmtDate(k.lastUsedAt)}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <button className="btn btn-sm" onClick={() => act(k.id, 'regenerate')}>Regenerasi</button>{' '}
                {k.status !== 'revoked' && <button className="btn btn-sm btn-danger" onClick={() => act(k.id, 'revoke')}>Cabut</button>}
              </td>
            </tr>
          ))}</tbody></table></div>
      )}

      <Modal open={open} onClose={() => setOpen(false)}>
        <h2 style={{ fontSize: '1.2rem', marginBottom: 14 }}>Buat API Key</h2>
        {errMsg && <div className="alert alert-error">{errMsg}</div>}
        <form onSubmit={create}>
          <div className="field"><label className="label">Label</label><input className="input" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Server production utama" /></div>
          <div className="field"><label className="label">Environment</label>
            <select className="input" value={form.env} onChange={(e) => setForm({ ...form, env: e.target.value })}>
              <option value="test">TEST · Sandbox</option>
              <option value="live">LIVE · Production (harus disetujui admin)</option>
            </select>
          </div>
          <div className="field"><label className="label">Rate limit per menit (opsional)</label><input className="input" type="number" min="1" value={form.rateLimitPerMin} onChange={(e) => setForm({ ...form, rateLimitPerMin: e.target.value })} placeholder="60" /></div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-primary" disabled={busy} type="submit">{busy ? 'Membuat…' : 'Buat Key'}</button>
            <button className="btn" type="button" onClick={() => setOpen(false)}>Batal</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
