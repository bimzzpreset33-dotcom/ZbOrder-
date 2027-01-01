'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox, TxTable, Pager } from '../../../components/common';
import { api, toast, Modal, fmtRp, fmtDate } from '../../../components/ui';

export default function AdminTransactionsPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [detail, setDetail] = useState(null);
  const [busyId, setBusyId] = useState('');
  const list = useApi(() => `/api/admin/transactions?page=${page}&limit=15&q=${encodeURIComponent(q)}&status=${status}`, [page, q, status]);

  async function openDetail(t) {
    try { setDetail(await api('/api/admin/transactions/' + encodeURIComponent(t.transaction_id))); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function reconcile(t) {
    setBusyId(t.transaction_id);
    try {
      const r = await api('/api/admin/transactions/' + encodeURIComponent(t.transaction_id) + '/reconcile', { method: 'POST', body: {} });
      toast('Status provider: ' + r.providerStatus + ' · Sekarang: ' + r.transaction.status);
      list.reload();
      if (detail) openDetail(t);
    } catch (e) { toast(e.message, 'err'); }
    finally { setBusyId(''); }
  }

  const items = list.data?.items || [];
  return (
    <AppShell kind="admin" title="Transaksi">
      <PageHead title="Transaksi" sub="Rekonsiliasi menanyakan status otoritatif ke provider. Tidak ada tombol &quot;paksa lunas&quot; — entry hanya dari bukti provider." />
      <ErrBox msg={list.error} />
      <div className="toolbar">
        <input className="input search-input" placeholder="Cari ID / external / merchant…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="input" style={{ maxWidth: 200 }} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Semua status</option><option>PENDING</option><option>SUCCESS</option><option>FAILED</option><option>EXPIRED</option><option>CANCELLED</option><option>REFUNDED</option>
        </select>
        <button className="btn btn-sm" onClick={list.reload}>Muat Ulang</button>
      </div>
      {list.loading && <p className="muted">Memuat…</p>}
      <TxTable items={items} showMerchant onRow={openDetail} />
      <Pager meta={list.data} onPage={setPage} />

      <Modal open={!!detail} onClose={() => setDetail(null)}>
        {detail && (
          <>
            <h2 style={{ fontSize: '1.2rem' }}>{detail.transaction.transaction_id}</h2>
            <p className="muted small mb16">{detail.merchant?.businessName || '—'} · {detail.transaction.provider || '—'} · {detail.transaction.provider_mode || ''}</p>
            <div className="kv"><span className="k">Status</span><b>{detail.transaction.status}</b></div>
            <div className="kv"><span className="k">Gross / dibayar</span><span>{fmtRp(detail.transaction.amount)} / {fmtRp(detail.transaction.payable_amount)}</span></div>
            <div className="kv"><span className="k">Fee ZbPay / provider</span><span>{fmtRp(detail.transaction.fee)} / {detail.transaction.provider_fee != null ? fmtRp(detail.transaction.provider_fee) : '—'}</span></div>
            <div className="kv"><span className="k">Net merchant</span><span>{fmtRp(detail.transaction.net_amount)}</span></div>
            <div className="kv"><span className="k">Dibuat / lunas</span><span>{fmtDate(detail.transaction.created_at)} / {fmtDate(detail.transaction.paid_at)}</span></div>
            <h4 style={{ margin: '20px 0 8px' }}>Jurnal Ledger ({detail.ledgerEntries?.length || 0})</h4>
            {(detail.ledgerEntries || []).map((e) => (
              <div className="kv" key={e.id}><span className="mono tiny">{e.accountCode}</span><span className="small">D {fmtRp(e.debit || 0)} · C {fmtRp(e.credit || 0)}</span></div>
            ))}
            <h4 style={{ margin: '20px 0 8px' }}>Event Provider ({detail.providerEvents?.length || 0})</h4>
            {(detail.providerEvents || []).slice(0, 6).map((ev) => (
              <div className="kv" key={ev.id}><span className="small mono">{ev.eventType || ev.type || ev.event}</span><span className="tiny muted">{fmtDate(ev.createdAt)}</span></div>
            ))}
            {detail.transaction.provider_mode === 'static_qris' && (
              <div className="alert alert-warn mt16" style={{ textAlign: 'left' }}>
                <b>QRIS dinamis dari QRIS statis.</b> Uang pembayaran masuk ke akun QRIS statis berikut: <b>{detail.transaction.static_qris_account || '—'}</b>.
                Periksa mutasi akun tersebut; setelah benar-benar masuk, tekan tombol di bawah. Konfirmasi bersifat manual dan tercatat di audit log.
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
              {detail.transaction.provider_mode === 'static_qris'
                ? detail.transaction.status === 'PENDING' && (
                    <button className="btn btn-sm btn-primary" disabled={busyId === detail.transaction.transaction_id} onClick={() => confirmManual(detail.transaction)}>
                      {busyId === detail.transaction.transaction_id ? 'Mengonfirmasi…' : '✓ Konfirmasi Diterima (mutasi terverifikasi)'}
                    </button>
                  )
                : (
                    <button className="btn btn-sm btn-primary" disabled={busyId === detail.transaction.transaction_id} onClick={() => reconcile(detail.transaction)}>
                      {busyId === detail.transaction.transaction_id ? 'Merekonsiliasi…' : 'Rekonsiliasi ke Provider'}
                    </button>
                  )}
              <button className="btn btn-sm" onClick={() => setDetail(null)}>Tutup</button>
            </div>
          </>
        )}
      </Modal>
    </AppShell>
  );
}
