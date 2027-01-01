'use client';
import { useEffect, useState } from 'react';
import AppShell from '../../../components/AppShell';
import { useApi, PageHead, ErrBox } from '../../../components/common';
import { api, toast, useMe } from '../../../components/ui';

export default function AdminSettingsPage() {
  const me = useMe();
  const { data, error, loading, reload } = useApi('/api/admin/settings');
  const [form, setForm] = useState({ platform_name: '', platform_tagline: '', support_email: '', maintenance_mode: false, txn_expiry_minutes: 15, default_api_rate_limit: 60, base_url: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setForm({ platform_name: data.platform_name || 'ZbPay', platform_tagline: data.platform_tagline || '', support_email: data.support_email || '', maintenance_mode: !!data.maintenance_mode, txn_expiry_minutes: data.txn_expiry_minutes || 15, default_api_rate_limit: data.default_api_rate_limit || 60, base_url: data.base_url || '' });
  }, [data]);

  async function save(e) {
    e.preventDefault(); setBusy(true);
    try { await api('/api/admin/settings', { method: 'PUT', body: form }); toast('Pengaturan tersimpan (tercatat di audit log).'); reload(); }
    catch (e) { toast(e.message, 'err'); }
    finally { setBusy(false); }
  }

  return (
    <AppShell kind="admin" title="Pengaturan">
      <PageHead title="Pengaturan Platform" sub="Nama brand, mode maintenance, kedaluwarsa transaksi, dan rate limit API default." />
      <ErrBox msg={error} />
      {loading && <p className="muted mt16">Memuat…</p>}
      {data && (
        <form onSubmit={save} className="card mt24" style={{ maxWidth: 720 }}>
          <div className="field"><label className="label">Nama platform</label><input className="input" value={form.platform_name} onChange={(e) => setForm({ ...form, platform_name: e.target.value })} /></div>
          <div className="field"><label className="label">Tagline</label><input className="input" value={form.platform_tagline} onChange={(e) => setForm({ ...form, platform_tagline: e.target.value })} /></div>
          <div className="field"><label className="label">Email support</label><input className="input" type="email" value={form.support_email} onChange={(e) => setForm({ ...form, support_email: e.target.value })} /></div>
          <div className="field"><label className="label">Base URL publik (untuk checkout & callback)</label><input className="input mono" value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} placeholder="https://zbpay.example.com" /></div>
          <div className="grid g2">
            <div className="field"><label className="label">Kedaluwarsa transaksi (menit)</label><input className="input" type="number" min="1" value={form.txn_expiry_minutes} onChange={(e) => setForm({ ...form, txn_expiry_minutes: e.target.value })} /></div>
            <div className="field"><label className="label">Rate limit API default (/menit)</label><input className="input" type="number" min="1" value={form.default_api_rate_limit} onChange={(e) => setForm({ ...form, default_api_rate_limit: e.target.value })} /></div>
          </div>
          <div className="checkrow"><input type="checkbox" id="maint" checked={form.maintenance_mode} onChange={(e) => setForm({ ...form, maintenance_mode: e.target.checked })} /><label htmlFor="maint">Mode maintenance (blokir pembuatan transaksi baru)</label></div>
          <div className="kv mt16"><span className="k">MFA admin Anda</span><b>{data.adminMfaEnabled ? 'Aktif' : 'NONAKTIF — panel terkunci'}</b></div>
          <div className="kv"><span className="k">Login sebagai</span><span className="small">{me?.user?.email}</span></div>
          <button className="btn btn-primary btn-block mt16" disabled={busy} type="submit">{busy ? 'Menyimpan…' : 'Simpan Pengaturan'}</button>
        </form>
      )}
    </AppShell>
  );
}
