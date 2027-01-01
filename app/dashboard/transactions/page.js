'use client';
import Link from 'next/link';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox, TxTable, Pager } from '../../../components/common';
import { api, toast, Modal, fmtRp, pseudoQR, fmtDate } from '../../../components/ui';

export default function TransactionsPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState({ amount: 50000, env: 'test', external_id: '', description: '', method: 'QRIS' });
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const { data, error, loading, reload } = useApi(() => `/api/merchant/transactions?page=${page}&limit=15&q=${encodeURIComponent(q)}`, [page, q]);

  async function create(e) {
    e.preventDefault();
    setBusy(true); setErrMsg('');
    try {
      const d = await api('/api/merchant/transactions', { method: 'POST', body: { amount: Number(form.amount), env: form.env, external_id: form.external_id || undefined, description: form.description, method: form.method } });
      toast('Transaksi dibuat: ' + d.transaction_id);
      setDetail(d);
      reload();
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }
  async function cancel(t) {
    if (!confirm('Batalkan transaksi ' + t.transaction_id + '?')) return;
    try { await api('/api/merchant/transactions/' + encodeURIComponent(t.id || t.transaction_id) + '/cancel', { method: 'POST', body: {} }); toast('Transaksi dibatalkan.'); reload(); if (detail) setDetail(null); }
    catch (e) { toast(e.message, 'err'); }
  }

  const items = data?.items || [];

  return (
    <AppShell kind="merchant" title="Transaksi">
      <PageHead title="Transaksi" sub="Buat transaksi sandbox atau production (setelah disetujui) dan pantau statusnya. Status SUCCESS hanya dari webhook/API provider terverifikasi."
        actions={<button className="btn btn-primary" onClick={() => { setOpen(true); setErrMsg(''); }}>+ Transaksi Baru</button>} />
      <ErrBox msg={error} />
      <div className="toolbar">
        <input className="input search-input" placeholder="Cari ID / external_id…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <button className="btn btn-sm" onClick={reload}>Muat Ulang</button>
      </div>
      {loading && <p className="muted">Memuat…</p>}
      <TxTable items={items} onRow={setDetail} />
      <Pager meta={data} onPage={setPage} />

      <Modal open={open} onClose={() => setOpen(false)}>
        <h2 style={{ fontSize: '1.25rem', marginBottom: 6 }}>Transaksi Baru</h2>
        <p className="muted small mb16">Nominal integer rupiah. QRIS diterbitkan provider — sandbox memakai provider simulasi berlabel TEST.</p>
        {errMsg && <div className="alert alert-error">{errMsg}</div>}
        <form onSubmit={create}>
          <div className="grid g2">
            <div className="field"><label className="label">Nominal (Rp) *</label><input className="input" type="number" min="1" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
            <div className="field"><label className="label">Environment — Sandbox atau Live</label>
              <div className="env-toggle">
                <button type="button" className={form.env === 'test' ? 'active-test' : ''} onClick={() => setForm({ ...form, env: 'test' })}>SANDBOX · TEST</button>
                <button type="button" className={form.env === 'live' ? 'active-live' : ''} onClick={() => setForm({ ...form, env: 'live' })}>LIVE · PRODUCTION</button>
              </div>
              <p className="tiny muted mt8">{form.env === 'live' ? 'Live membutuhkan persetujuan produksi admin. QRIS dinamis asli diterbitkan provider (BuatQris / QRIS statis admin terkonversi).' : 'Sandbox tidak melibatkan uang nyata.'}</p>
            </div>
          </div>
          <div className="field"><label className="label">External ID (opsional)</label><input className="input mono" value={form.external_id} onChange={(e) => setForm({ ...form, external_id: e.target.value })} placeholder="order-1742" /></div>
          <div className="field"><label className="label">Deskripsi (opsional)</label><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Pembayaran order #1742" /></div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-primary" disabled={busy} type="submit">{busy ? 'Membuat…' : 'Buat Transaksi'}</button>
            <button className="btn" type="button" onClick={() => setOpen(false)}>Batal</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!detail} onClose={() => setDetail(null)}>
        {detail && (
          <>
            <h2 style={{ fontSize: '1.2rem', marginBottom: 4 }}>{detail.transaction_id}</h2>
            <p className="muted small mb16">{detail.external_id || '—'} · {fmtDate(detail.created_at)}</p>
            <div className="center mb16">
              <div className="qr-box" style={{ margin: 0 }} dangerouslySetInnerHTML={{ __html: detail.qr_image_url ? `<img src="${detail.qr_image_url}" width="200" height="200" alt="QRIS" />` : pseudoQR(detail.qr_payload || detail.transaction_id, 200) }} />
              {detail.env === 'test' && <p className="tiny muted mt8">QR sandbox — bukan QRIS uang nyata.</p>}
            </div>
            <div className="kv"><span className="k">Nominal dibayar</span><b>{fmtRp(detail.payable_amount || detail.amount)}</b></div>
            <div className="kv"><span className="k">Fee ZbPay</span><span>{fmtRp(detail.fee || 0)}</span></div>
            <div className="kv"><span className="k">Net merchant</span><span>{fmtRp(detail.net_amount || 0)}</span></div>
            <div className="kv"><span className="k">Status</span><span>{detail.status}</span></div>
            <div className="kv"><span className="k">Berakhir</span><span>{fmtDate(detail.expires_at)}</span></div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
              {detail.checkout_url && <Link className="btn btn-sm btn-primary" href={detail.checkout_url.startsWith('/') ? detail.checkout_url : '/checkout/' + detail.transaction_id}>Buka Checkout</Link>}
              {detail.status === 'PENDING' && <button className="btn btn-sm btn-danger" onClick={() => cancel(detail)}>Batalkan</button>}
              <button className="btn btn-sm" onClick={() => setDetail(null)}>Tutup</button>
            </div>
          </>
        )}
      </Modal>
    </AppShell>
  );
}
