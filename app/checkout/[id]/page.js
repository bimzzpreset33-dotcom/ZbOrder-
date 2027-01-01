'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtRp, pseudoQR, Badge, Logo } from '../../../components/ui';

function useCountdown(expiresAt) {
  const [left, setLeft] = useState('');
  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => {
      const ms = new Date(expiresAt).getTime() - Date.now();
      if (ms <= 0) { setLeft('00:00'); return; }
      const s = Math.floor(ms / 1000);
      setLeft(String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'));
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [expiresAt]);
  return left;
}

export default function CheckoutPage() {
  const { id } = useParams();
  const [txn, setTxn] = useState(null);
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const countdown = useCountdown(txn?.expires_at);
  const doneRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await api('/api/public/transactions/' + encodeURIComponent(id));
      setTxn(d);
      if (['SUCCESS', 'FAILED', 'EXPIRED', 'CANCELLED'].includes(d.status)) doneRef.current = true;
    } catch (e) { setErrMsg(e.message); }
  }, [id]);

  useEffect(() => {
    load();
    const iv = setInterval(() => { if (!doneRef.current) load(); }, 4000);
    return () => clearInterval(iv);
  }, [load]);

  async function simulate(kind) {
    setBusy(true);
    try {
      await api('/api/public/sandbox/' + encodeURIComponent(id) + '/' + kind, { method: 'POST', body: {} });
      await load();
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }

  const isTest = txn?.env === 'test';
  const final = txn && ['SUCCESS', 'FAILED', 'EXPIRED', 'CANCELLED'].includes(txn.status);

  return (
    <div className="checkout-wrap">
      <div className="card checkout-card glass">
        <div className="center"><div style={{ display: 'inline-flex' }}><Logo /></div></div>
        {errMsg && !txn && <div className="alert alert-error mt24">{errMsg}</div>}
        {!txn && !errMsg && <p className="muted mt32">Memuat pembayaran…</p>}
        {txn && (
          <>
            <p className="muted mt24 small">Pembayaran kepada</p>
            <h1 style={{ fontSize: '1.5rem', margin: '4px 0 2px' }}>{txn.merchant_name || 'Merchant'}</h1>
            <div className="mt8">{isTest ? <span className="badge b-pending">TEST · SANDBOX</span> : <span className="badge b-ok">LIVE · PRODUCTION</span>}</div>
            <div style={{ fontSize: '2.1rem', fontWeight: 850, letterSpacing: '-.02em', marginTop: 14 }}>{fmtRp(txn.payable_amount || txn.amount)}</div>
            <div className="mt8"><Badge status={txn.status} /> <span className="mono muted small">{txn.transaction_id}</span></div>

            {txn.status === 'SUCCESS' ? (
              <div className="mt32">
                <div className="status-hero">✅</div>
                <h2 style={{ fontSize: '1.3rem' }}>Pembayaran berhasil</h2>
                <p className="muted small mt8">Status ini terkonfirmasi dari provider pembayaran.</p>
              </div>
            ) : txn.status === 'EXPIRED' || txn.status === 'FAILED' || txn.status === 'CANCELLED' ? (
              <div className="mt32">
                <div className="status-hero">{txn.status === 'EXPIRED' ? '⌛' : '✕'}</div>
                <h2 style={{ fontSize: '1.3rem' }}>Transaksi {txn.status.toLowerCase()}</h2>
                <p className="muted small mt8">Silakan kembali ke merchant untuk membuat transaksi baru.</p>
              </div>
            ) : (
              <>
                <div className="qr-box" dangerouslySetInnerHTML={{ __html: txn.qr_image_url ? `<img src="${txn.qr_image_url}" width="230" height="230" alt="QRIS" />` : pseudoQR(txn.qr_payload || txn.transaction_id) }} />
                <p className="tiny muted">Pindai QRIS dengan aplikasi pembayaran apa pun (QRIS all payment). Bayar <b>persis</b> sesuai nominal di atas.</p>
                {txn.provider_invoice_url && (
                  <p className="mt8 small"><a href={txn.provider_invoice_url} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>atau bayar melalui halaman pembayaran provider ↗</a></p>
                )}
                <div className="countdown mt16">{countdown}</div>
                <p className="tiny muted">sisa waktu pembayaran · status diperiksa otomatis</p>
                {txn.confirmation_mode === 'manual_mutation' && (
                  <div className="alert alert-warn mt16" style={{ textAlign: 'left' }}>
                    <b>QRIS dinamis dari QRIS statis merchant.</b> Setelah membayar, simpan bukti dari aplikasi pembayaran Anda.
                    Status berubah menjadi lunas setelah merchant memverifikasi mutasi masuk ke akun QRIS-nya.
                  </div>
                )}
              </>
            )}

            {isTest && !final && (
              <div className="alert alert-warn mt24" style={{ textAlign: 'left' }}>
                <b>Mode Sandbox (TEST)</b> — tidak ada uang nyata. Simulasi callback provider:
                <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                  <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => simulate('pay')}>Simulasikan Pembayaran Lunas</button>
                  <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => simulate('fail')}>Simulasikan Gagal</button>
                </div>
              </div>
            )}
            <p className="tiny muted mt24">Status lunas hanya berubah setelah webhook/API provider terverifikasi. ID: <span className="mono">{txn.transaction_id}</span></p>
          </>
        )}
      </div>
    </div>
  );
}
