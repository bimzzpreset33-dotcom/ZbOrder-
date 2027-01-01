'use client';
import { useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox, StatCard } from '../../../components/common';
import { api, toast, fmtRp, fmtDate, Badge } from '../../../components/ui';

export default function BalancePage() {
  const bal = useApi('/api/merchant/balance?page=1&limit=30');
  const payouts = useApi('/api/merchant/payouts');
  const [form, setForm] = useState({ amount: '', bankName: '', accountName: '', accountNumber: '' });
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  async function submitPayout(e) {
    e.preventDefault(); setBusy(true); setErrMsg('');
    try {
      const d = await api('/api/merchant/payouts', { method: 'POST', body: { ...form, amount: Number(form.amount) } });
      toast('Pengajuan payout dibuat (status: ' + d.status + ').');
      setForm({ amount: '', bankName: '', accountName: '', accountNumber: '' });
      bal.reload(); payouts.reload();
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }

  const b = bal.data?.balances || { available: 0, pending: 0, paidout: 0 };
  const entries = bal.data?.entries?.items || [];

  return (
    <AppShell kind="merchant" title="Saldo & Payout">
      <PageHead title="Saldo & Payout" sub="Saldo berasal dari jurnal double-entry atas transaksi SUCCESS terkonfirmasi provider — bukan dari transaksi pending." />
      <ErrBox msg={bal.error || payouts.error} />
      <div className="grid g3 mt24">
        <StatCard label="Tersedia untuk Payout" value={fmtRp(b.available)} />
        <StatCard label="Pending (belum lunas)" value={fmtRp(b.pending)} />
        <StatCard label="Sudah Di-Payout" value={fmtRp(b.paidout)} />
      </div>

      <div className="grid g2 mt24" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 style={{ marginBottom: 6 }}>Ajukan Pencairan</h3>
          <p className="muted small mb16">Min. pencairan mengikuti aturan provider. Pada mode akun BuatQris sendiri, dana nyata berada di saldo BuatQris Anda — tarik langsung dari dashboard BuatQris.</p>
          {errMsg && <div className="alert alert-error">{errMsg}</div>}
          <form onSubmit={submitPayout}>
            <div className="field"><label className="label">Nominal (Rp) *</label><input className="input" type="number" min="10000" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder={'maks ' + b.available} /></div>
            <div className="field"><label className="label">Bank / E-wallet *</label><input className="input" required value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} placeholder="BCA / BRI / DANA ..." /></div>
            <div className="grid g2">
              <div className="field"><label className="label">Nama pemilik rekening *</label><input className="input" required value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} /></div>
              <div className="field"><label className="label">Nomor rekening *</label><input className="input mono" required value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} /></div>
            </div>
            <button className="btn btn-primary btn-block" disabled={busy} type="submit">{busy ? 'Mengajukan…' : 'Ajukan Payout'}</button>
          </form>
          <h3 style={{ marginTop: 28, marginBottom: 10 }}>Riwayat Payout</h3>
          {!payouts.data?.length && <p className="muted small">Belum ada payout.</p>}
          {(payouts.data || []).map((p) => (
            <div className="kv" key={p.id}>
              <span><b>{fmtRp(p.amount)}</b> · {p.bankName} ••••{p.accountNumberLast4}<div className="tiny muted">{fmtDate(p.createdAt)}{p.note ? ' — ' + p.note : ''}</div></span>
              <Badge status={p.status} />
            </div>
          ))}
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Jurnal Ledger Terbaru</h3>
          {!entries.length && <p className="muted small">Belum ada jurnal. Jurnal tercipta otomatis setiap transaksi SUCCESS.</p>}
          {entries.map((e) => (
            <div className="kv" key={e.id}>
              <span>
                <div className="small">{e.description || e.accountCode}</div>
                <div className="tiny muted mono">{e.accountCode} · {fmtDate(e.createdAt)}</div>
              </span>
              <span style={{ textAlign: 'right' }}>
                {e.credit > 0 && <span style={{ color: 'var(--green)' }}>+{fmtRp(e.credit)}</span>}
                {e.debit > 0 && <span style={{ color: 'var(--red)' }}>-{fmtRp(e.debit)}</span>}
              </span>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
