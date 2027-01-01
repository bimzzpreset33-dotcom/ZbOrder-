'use client';
import { useRef, useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox } from '../../../components/common';
import { api, toast, copyText, fmtDate, fmtRp, Badge } from '../../../components/ui';

async function decodeQrImage(file) {
  const { default: jsQR } = await import('jsqr');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const result = jsQR(data.data, data.width, data.height);
    return result ? result.data : null;
  } finally { URL.revokeObjectURL(url); }
}

export default function AdminStaticQrisPage() {
  const list = useApi('/api/admin/static-qris');
  const [form, setForm] = useState({ label: '', payload: '' });
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [drag, setDrag] = useState(false);
  const fileRef = useRef(null);

  const [conv, setConv] = useState({ accountId: '', payload: '', amount: '50000' });
  const [convResult, setConvResult] = useState(null);
  const [convBusy, setConvBusy] = useState(false);
  const [convErr, setConvErr] = useState('');

  async function handleImage(file) {
    if (!file) return;
    try {
      const text = await decodeQrImage(file);
      if (!text) { toast('Tidak ada QR terbaca pada gambar itu. Coba gambar yang lebih tajam.', 'err'); return; }
      setForm((f) => ({ ...f, payload: text }));
      toast('QR terbaca: ' + text.length + ' karakter payload.');
    } catch (e) { toast('Gagal membaca gambar: ' + e.message, 'err'); }
  }

  async function create(e) {
    e.preventDefault(); setBusy(true); setErrMsg('');
    try {
      const d = await api('/api/admin/static-qris', { method: 'POST', body: { label: form.label, payload: form.payload } });
      toast(`Akun "${d.label}" tersimpan${d.merchantName ? ' — ' + d.merchantName : ''}.`);
      setForm({ label: '', payload: '' });
      list.reload();
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }
  async function toggle(a) {
    try { await api('/api/admin/static-qris/' + a.id, { method: 'PATCH', body: { isActive: !a.isActive } }); list.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function remove(a) {
    if (!confirm(`Hapus akun QRIS statis "${a.label}"? Transaksi lama yang sudah dibuat tidak terpengaruh.`)) return;
    try { await api('/api/admin/static-qris/' + a.id, { method: 'DELETE' }); toast('Akun dihapus.'); list.reload(); }
    catch (e) { toast(e.message, 'err'); }
  }

  async function testConvert(e) {
    e.preventDefault(); setConvBusy(true); setConvErr(''); setConvResult(null);
    try {
      const body = { amount: conv.amount };
      if (conv.accountId) body.accountId = conv.accountId;
      else body.payload = conv.payload;
      const d = await api('/api/admin/static-qris/test-convert', { method: 'POST', body });
      setConvResult(d);
    } catch (e) { setConvErr(e.message); }
    finally { setConvBusy(false); }
  }

  const accounts = list.data || [];
  return (
    <AppShell kind="admin" title="QRIS Statis → Dinamis">
      <PageHead title="QRIS Statis → Dinamis" sub="Upload QRIS statis milik Anda (satu per akun bank/e-wallet). Sistem membuat QRIS dinamis ber-nominal dari payload statis tersebut — bisa digunakan semua merchant. Uang pembayaran masuk ke akun pemilik QRIS statis; per akun merchant dicatat terpisah di ledger ZbPay." />
      <ErrBox msg={list.error} />

      <div className="grid g2 mt24" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 style={{ marginBottom: 6 }}>Tambah Akun QRIS Statis</h3>
          <p className="muted small mb16">Tempel payload EMVCo dari QR statis asli, atau upload gambar QR-nya (dibaca langsung di browser Anda). Payload tersimpan terenkripsi dan tidak pernah ditampilkan lagi.</p>
          {errMsg && <div className="alert alert-error">{errMsg}</div>}
          <form onSubmit={create}>
            <div
              className={'dropzone mb16' + (drag ? ' drag' : '')}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); handleImage(e.dataTransfer.files?.[0]); }}
            >
              <div style={{ fontSize: '1.6rem' }}>⬢</div>
              <div className="small" style={{ fontWeight: 700 }}>Drop gambar QRIS statis di sini, atau klik untuk memilih</div>
              <div className="tiny muted">PNG/JPG hasil screenshot/foto QR statis bank atau e-wallet Anda</div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleImage(e.target.files?.[0])} />
            </div>
            <div className="field"><label className="label">Label akun *</label><input className="input" required value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="cth: BCA Utama — Admin 1" /></div>
            <div className="field"><label className="label">Payload QRIS statis *</label>
              <textarea className="input mono" rows={4} required value={form.payload} onChange={(e) => setForm({ ...form, payload: e.target.value })} placeholder="00020101021126610014ID.CO.QRIS.WWW0215ID2020151234567890303UMI5204541153033605802ID5914TOKO CONTOH6007JAKARTA61051011062070703A016304XXXX" />
            </div>
            <button className="btn btn-primary btn-block" disabled={busy} type="submit">{busy ? 'Menyimpan…' : 'Simpan Akun QRIS Statis'}</button>
          </form>
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 6 }}>Coba Convert (Test)</h3>
          <p className="muted small mb16">Pilih akun terdaftar atau tempel payload apa pun, masukkan nominal, lalu lihat QRIS dinamis hasilnya — tanpa membuat transaksi.</p>
          {convErr && <div className="alert alert-error">{convErr}</div>}
          <form onSubmit={testConvert}>
            <div className="field"><label className="label">Sumber QRIS statis</label>
              <select className="input" value={conv.accountId} onChange={(e) => setConv({ ...conv, accountId: e.target.value })}>
                <option value="">Payload tempel di bawah…</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}{a.merchantName ? ' — ' + a.merchantName : ''}</option>)}
              </select>
            </div>
            {!conv.accountId && (
              <div className="field"><label className="label">Payload statis</label><textarea className="input mono" rows={3} value={conv.payload} onChange={(e) => setConv({ ...conv, payload: e.target.value })} placeholder="Tempel payload QRIS statis…" /></div>
            )}
            <div className="field"><label className="label">Nominal dinamis (Rp)</label><input className="input" type="number" min="1" required value={conv.amount} onChange={(e) => setConv({ ...conv, amount: e.target.value })} placeholder="1000 — 9999999999999" /></div>
            <button className="btn btn-primary btn-block" disabled={convBusy} type="submit">{convBusy ? 'Mengconvert…' : 'Buat QRIS Dinamis (Test)'}</button>
          </form>
          {convResult && (
            <div className="center mt24">
              <div className="qr-box" style={{ margin: '0 auto' }}>
                {convResult.qrSvgDataUrl
                  ? <img src={convResult.qrSvgDataUrl} width="220" height="220" alt="QRIS dinamis hasil convert" />
                  : <span className="muted small">QR tidak ter-render di server</span>}
              </div>
              <div className="small mt16">{convResult.merchantName || '—'} · <b>{fmtRp(convResult.amount)}</b></div>
              <div className="mono tiny muted" style={{ wordBreak: 'break-all', marginTop: 8 }}>{convResult.dynamicPayload}</div>
              <button className="btn btn-sm mt16" onClick={() => copyText(convResult.dynamicPayload)}>Salin Payload Dinamis</button>
            </div>
          )}
        </div>
      </div>

      <h2 style={{ fontSize: '1.2rem', margin: '34px 0 14px' }}>Akun QRIS Statis Terdaftar</h2>
      {list.loading && <p className="muted">Memuat…</p>}
      {!list.loading && !accounts.length && <div className="card empty">Belum ada akun QRIS statis. Tambahkan QRIS statis bank/e-wallet Anda agar transaksi LIVE dapat membuat QRIS dinamis nyata.</div>}
      {!!accounts.length && (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Label</th><th>Nama Merchant (QRIS)</th><th>Payload</th><th>Status</th><th>Dipakai</th><th>Terakhir Dipakai</th><th>Aksi</th></tr></thead>
          <tbody>{accounts.map((a) => (
            <tr key={a.id}>
              <td><b>{a.label}</b><div className="tiny muted mono">{a.id}</div></td>
              <td className="small">{a.merchantName || '—'}<div className="tiny muted">{a.merchantCity}</div></td>
              <td className="mono tiny muted">{a.payloadMasked}</td>
              <td><Badge status={a.isActive ? 'ACTIVE' : 'DISABLED'} /></td>
              <td className="small">{a.useCount}x</td>
              <td className="small muted">{fmtDate(a.lastUsedAt)}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <button className="btn btn-sm" onClick={() => toggle(a)}>{a.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>{' '}
                <button className="btn btn-sm btn-danger" onClick={() => remove(a)}>Hapus</button>
              </td>
            </tr>
          ))}</tbody></table></div>
      )}
      <div className="alert mt24" style={{ background: '#fff3cf' }}>
        <b>Cara kerja:</b> pembayaran masuk ke akun bank/e-wallet pemilik QRIS statis yang dipakai. Karena QRIS statis tidak punya webhook, admin wajib memeriksa mutasi akun tersebut lalu menekan <b>Konfirmasi Diterima</b> pada detail transaksi — hanya setelah itu saldo merchant bertambah dan webhook <span className="mono">transaction.success</span> terkirim. Nominal maksimum per QRIS: <b>Rp9.999.999.999.999</b> (batas 13 digit standar EMVCo).
      </div>
    </AppShell>
  );
}
