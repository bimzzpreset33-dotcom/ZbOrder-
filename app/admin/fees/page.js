'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox } from '../../../components/common';
import { api, toast, Modal } from '../../../components/ui';

const EMPTY = { method: 'QRIS', env: 'live', percentBps: 150, fixedFee: 0, minFee: 0, maxFee: 0, minTxn: 0, maxTxn: 0, active: true };

export default function AdminFeesPage() {
  const list = useApi('/api/admin/fees');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);

  function openCreate() { setEditing(null); setForm(EMPTY); setErrMsg(''); setOpen(true); }
  function openEdit(f) { setEditing(f); setForm({ ...EMPTY, ...f }); setErrMsg(''); setOpen(true); }

  async function save(e) {
    e.preventDefault(); setBusy(true); setErrMsg('');
    try {
      const body = { ...form, percentBps: Number(form.percentBps), fixedFee: Number(form.fixedFee), minFee: Number(form.minFee), maxFee: Number(form.maxFee), minTxn: Number(form.minTxn), maxTxn: Number(form.maxTxn) };
      if (editing) await api('/api/admin/fees/' + editing.id, { method: 'PATCH', body });
      else await api('/api/admin/fees', { method: 'POST', body });
      toast('Fee tersimpan (perubahan fee tercatat di audit log).');
      setOpen(false); list.reload();
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }

  return (
    <AppShell kind="admin" title="Pengaturan Fee">
      <PageHead title="Pengaturan Fee" sub="Persentase dalam basis poin (150 bps = 1,5%). Fee berlaku per transaksi SUCCESS sesuai method & environment."
        actions={<button className="btn btn-primary" onClick={openCreate}>+ Aturan Fee</button>} />
      <ErrBox msg={list.error} />
      {list.loading && <p className="muted mt16">Memuat…</p>}
      <div className="tbl-wrap mt16"><table className="tbl"><thead><tr><th>Method</th><th>Env</th><th>Persentase</th><th>Fee Tetap</th><th>Min / Maks Fee</th><th>Min / Maks Tx</th><th>Aktif</th><th>Aksi</th></tr></thead>
        <tbody>{(list.data || []).map((f) => (
          <tr key={f.id}>
            <td><b>{f.method}</b></td>
            <td>{f.env}</td>
            <td>{(f.percentBps / 100).toLocaleString('id-ID')}% <span className="tiny muted">({f.percentBps} bps)</span></td>
            <td>Rp{Number(f.fixedFee || 0).toLocaleString('id-ID')}</td>
            <td className="small muted">Rp{Number(f.minFee || 0).toLocaleString('id-ID')} / {f.maxFee ? 'Rp' + Number(f.maxFee).toLocaleString('id-ID') : '∞'}</td>
            <td className="small muted">{f.minTxn ? 'Rp' + Number(f.minTxn).toLocaleString('id-ID') : '—'} / {f.maxTxn ? 'Rp' + Number(f.maxTxn).toLocaleString('id-ID') : '∞'}</td>
            <td>{f.active ? <span className="badge b-ok">AKTIF</span> : <span className="badge b-fail">NONAKTIF</span>}</td>
            <td><button className="btn btn-sm" onClick={() => openEdit(f)}>Ubah</button></td>
          </tr>
        ))}</tbody></table></div>
      {!list.loading && !(list.data || []).length && <div className="card empty mt16">Belum ada aturan fee.</div>}

      <Modal open={open} onClose={() => setOpen(false)}>
        <h2 style={{ fontSize: '1.2rem', marginBottom: 14 }}>{editing ? 'Ubah Aturan Fee' : 'Aturan Fee Baru'}</h2>
        {errMsg && <div className="alert alert-error">{errMsg}</div>}
        <form onSubmit={save}>
          <div className="grid g2">
            <div className="field"><label className="label">Method</label><input className="input mono" disabled={!!editing} required value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })} /></div>
            <div className="field"><label className="label">Environment</label><select className="input" disabled={!!editing} value={form.env} onChange={(e) => setForm({ ...form, env: e.target.value })}><option value="live">live</option><option value="test">test</option></select></div>
          </div>
          <div className="grid g2">
            <div className="field"><label className="label">Persentase (bps; 150 = 1,5%)</label><input className="input" type="number" min="0" required value={form.percentBps} onChange={(e) => setForm({ ...form, percentBps: e.target.value })} /></div>
            <div className="field"><label className="label">Fee tetap per tx (Rp)</label><input className="input" type="number" min="0" value={form.fixedFee} onChange={(e) => setForm({ ...form, fixedFee: e.target.value })} /></div>
          </div>
          <div className="grid g2">
            <div className="field"><label className="label">Fee minimum (Rp)</label><input className="input" type="number" min="0" value={form.minFee} onChange={(e) => setForm({ ...form, minFee: e.target.value })} /></div>
            <div className="field"><label className="label">Fee maksimum (Rp, 0 = ∞)</label><input className="input" type="number" min="0" value={form.maxFee} onChange={(e) => setForm({ ...form, maxFee: e.target.value })} /></div>
          </div>
          <div className="grid g2">
            <div className="field"><label className="label">Nominal tx minimum (Rp)</label><input className="input" type="number" min="0" value={form.minTxn} onChange={(e) => setForm({ ...form, minTxn: e.target.value })} /></div>
            <div className="field"><label className="label">Nominal tx maksimum (Rp, 0 = ∞)</label><input className="input" type="number" min="0" value={form.maxTxn} onChange={(e) => setForm({ ...form, maxTxn: e.target.value })} /></div>
          </div>
          <div className="checkrow"><input type="checkbox" id="f-active" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /><label htmlFor="f-active">Aturan aktif</label></div>
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button className="btn btn-primary" disabled={busy} type="submit">{busy ? 'Menyimpan…' : 'Simpan Fee'}</button>
            <button className="btn" type="button" onClick={() => setOpen(false)}>Batal</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
