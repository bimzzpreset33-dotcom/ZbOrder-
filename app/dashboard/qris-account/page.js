'use client';
import { useEffect, useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox } from '../../../components/common';
import { api, toast, copyText } from '../../../components/ui';

export default function QrisAccountPage() {
  const { data, error, loading, reload } = useApi('/api/merchant/qris-connection');
  const [form, setForm] = useState({ account_id: '', secret_token: '', signing_secret: '', qris_method: '', fee_by: 'user', umkm_name: '' });
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (data) setForm((f) => ({ ...f, qris_method: data.qrisMethod || '', fee_by: data.feeBy || 'user', umkm_name: data.umkmName || '' }));
  }, [data]);

  async function save(e) {
    e.preventDefault(); setBusy(true); setErrMsg('');
    try {
      await api('/api/merchant/qris-connection', { method: 'POST', body: form });
      toast('Kredensial BuatQris tersimpan (terenkripsi server-side).');
      reload();
    } catch (e) { setErrMsg(e.message); }
    finally { setBusy(false); }
  }
  async function testConn() {
    setTesting(true);
    try {
      const r = await api('/api/merchant/qris-connection/test', { method: 'POST', body: {} });
      toast(r.message || 'Tes selesai.', r.ok ? 'ok' : 'err');
      reload();
    } catch (e) { toast(e.message, 'err'); }
    finally { setTesting(false); }
  }
  async function setMode(mode) {
    try { await api('/api/merchant/qris-connection/mode', { method: 'POST', body: { mode } }); toast('Mode QRIS: ' + mode); reload(); }
    catch (e) { toast(e.message, 'err'); }
  }

  return (
    <AppShell kind="merchant" title="QRIS Account · BuatQris">
      <PageHead title="QRIS Account — BuatQris" sub="Hubungkan akun BuatQris milik Anda: dana QRIS langsung masuk saldo BuatQris Anda dan fee ZbPay = 0 pada mode ini." />
      <ErrBox msg={error} />
      {loading && <p className="muted mt16">Memuat…</p>}
      {data && (
        <div className="grid g2 mt24" style={{ alignItems: 'start' }}>
          <div className="card">
            <h3 style={{ marginBottom: 12 }}>Status Koneksi</h3>
            <div className="kv"><span className="k">Mode aktif</span><b>{data.mode === 'own' ? 'Akun BuatQris sendiri' : 'Platform ZbPay'}</b></div>
            <div className="kv"><span className="k">Terhubung</span><span>{data.connected ? '✅ Ya (' + data.accountIdMasked + ')' : 'Belum'}</span></div>
            <div className="kv"><span className="k">Secret token</span><span>{data.hasSecretToken ? 'Tersimpan (terenkripsi)' : 'Belum diisi'}</span></div>
            <div className="kv"><span className="k">Signing secret</span><span>{data.hasSigningSecret ? 'Tersimpan (terenkripsi)' : 'Belum diisi'}</span></div>
            <div className="kv"><span className="k">Tes terakhir</span><span className="small">{data.lastTestResult || 'Belum pernah dites'}</span></div>
            <div className="kv"><span className="k">Platform provider</span><span>{data.platformProviderActive ? 'Aktif' : 'PENDING_PROVIDER_ACTIVATION'}</span></div>
            <div className="mt16">
              <label className="label">Callback URL webhook BuatQris (tanam di dashboard BuatQris Anda)</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input mono" readOnly value={data.callbackUrl} />
                <button className="btn" onClick={() => copyText(data.callbackUrl)}>Salin</button>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
              <button className="btn" disabled={testing} onClick={testConn}>{testing ? 'Menguji…' : 'Tes Koneksi'}</button>
              <button className="btn" onClick={() => setMode('own')}>Pakai Mode Akun Sendiri</button>
              <button className="btn" onClick={() => setMode('platform')}>Pakai Mode Platform</button>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginBottom: 6 }}>Kredensial BuatQris Anda</h3>
            <p className="muted small mb16">Dari dashboard BuatQris → Open API. Tersimpan terenkripsi AES-256-GCM di server; tidak pernah ditampilkan kembali.</p>
            {errMsg && <div className="alert alert-error">{errMsg}</div>}
            <form onSubmit={save}>
              <div className="field"><label className="label">account_id</label><input className="input mono" value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })} placeholder={data.connected ? '•••• tersimpan — isi untuk mengganti' : ''} /></div>
              <div className="field"><label className="label">secret_token</label><input className="input mono" type="password" value={form.secret_token} onChange={(e) => setForm({ ...form, secret_token: e.target.value })} placeholder={data.hasSecretToken ? '•••• tersimpan — isi untuk mengganti' : ''} autoComplete="new-password" /></div>
              <div className="field"><label className="label">signing_secret (webhook)</label><input className="input mono" type="password" value={form.signing_secret} onChange={(e) => setForm({ ...form, signing_secret: e.target.value })} placeholder={data.hasSigningSecret ? '•••• tersimpan — isi untuk mengganti' : ''} autoComplete="new-password" /></div>
              <div className="grid g2">
                <div className="field"><label className="label">Metode QRIS</label>
                  <select className="input" value={form.qris_method} onChange={(e) => setForm({ ...form, qris_method: e.target.value })}>
                    <option value="">Otomatis (BuatQris)</option>
                    <option value="qris_two">qris_two</option>
                    <option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option>
                  </select>
                </div>
                <div className="field"><label className="label">Fee BuatQris ditanggung</label>
                  <select className="input" value={form.fee_by} onChange={(e) => setForm({ ...form, fee_by: e.target.value })}>
                    <option value="user">user (dari saldo Anda)</option>
                    <option value="buyer">buyer (pembeli)</option>
                  </select>
                </div>
              </div>
              <div className="field"><label className="label">Nama UMKM (maks. 15 karakter)</label><input className="input" maxLength={15} value={form.umkm_name} onChange={(e) => setForm({ ...form, umkm_name: e.target.value })} /></div>
              <button className="btn btn-primary btn-block" disabled={busy} type="submit">{busy ? 'Menyimpan…' : 'Simpan Kredensial'}</button>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
