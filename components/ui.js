'use client';
import { useEffect, useState } from 'react';

/* ---------- formatting ---------- */
export const fmtRp = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');
export const fmtDate = (s) =>
  s ? new Date(s).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
export const fmtD = (s) =>
  s ? new Date(s).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/* ---------- API client (cookie session + CSRF) ---------- */
let csrfToken = null;
export async function api(path, { method = 'GET', body = null } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (csrfToken && method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  let json = null;
  try { json = await res.json(); } catch {}
  if (json?.data?.csrfToken && json?.data?.user) csrfToken = json.data.csrfToken;
  if (!res.ok || (json && json.success === false)) {
    const e = new Error((json && json.error && json.error.message) || 'HTTP ' + res.status);
    e.code = (json && json.error && json.error.code) || 'HTTP_' + res.status;
    e.status = res.status;
    throw e;
  }
  return json ? json.data : null;
}
export async function fetchMe() {
  try { return await api('/api/auth/me'); } catch { return null; }
}
/** undefined = loading, null = anonymous, object = logged in */
export function useMe() {
  const [me, setMe] = useState(undefined);
  useEffect(() => { fetchMe().then(setMe); }, []);
  return me;
}
export async function logoutUser(router) {
  try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch {}
  csrfToken = null;
  if (router) router.replace('/login');
  else window.location.href = '/login';
}
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Disalin ke clipboard.'); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
    toast('Disalin ke clipboard.');
  }
}

/* ---------- toast ---------- */
export function toast(msg, type = 'ok') {
  window.dispatchEvent(new CustomEvent('zb:toast', { detail: { msg, type } }));
}
export function Toaster() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const h = (e) => {
      const id = Math.random().toString(36).slice(2);
      setItems((arr) => [...arr, { id, ...e.detail }]);
      setTimeout(() => setItems((arr) => arr.filter((x) => x.id !== id)), 4200);
    };
    window.addEventListener('zb:toast', h);
    return () => window.removeEventListener('zb:toast', h);
  }, []);
  return (
    <div id="toasts">
      {items.map((t) => (
        <div key={t.id} className={'toast ' + (t.type === 'err' ? 'err-t' : 'ok-t')}>{t.msg}</div>
      ))}
    </div>
  );
}

/* ---------- badges ---------- */
const BADGE_MAP = {
  SUCCESS: 'b-ok', ACTIVE: 'b-ok', APPROVED: 'b-ok', ok: 'b-ok', active: 'b-ok', success: 'b-ok', CLOSED: 'b-ok',
  PENDING: 'b-pending', UNDER_REVIEW: 'b-pending', NOT_REQUESTED: 'b-neutral', PROCESSING: 'b-pending',
  PENDING_TRANSFER: 'b-pending', PENDING_PROVIDER: 'b-pending', PENDING_PROVIDER_ACTIVATION: 'b-pending', OPEN: 'b-pending', pending: 'b-pending',
  FAILED: 'b-fail', REJECTED: 'b-fail', SUSPENDED: 'b-fail', DISABLED: 'b-fail', NOT_CONFIGURED: 'b-fail', revoked: 'b-fail', disabled: 'b-fail', failed: 'b-fail',
  EXPIRED: 'b-expired', REFUNDED: 'b-expired', CANCELLED: 'b-neutral',
};
export function Badge({ status }) {
  return <span className={'badge ' + (BADGE_MAP[status] || 'b-neutral')}>{String(status)}</span>;
}
export function EnvBadge({ env }) {
  return env === 'live'
    ? <span className="badge b-ok">LIVE · PRODUCTION</span>
    : <span className="badge b-pending">TEST · SANDBOX</span>;
}

/* ---------- modal ---------- */
export function Modal({ open, onClose, children }) {
  if (!open) return null;
  return (
    <div className="modal-bg" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="card modal-card glass">{children}</div>
    </div>
  );
}

/* ---------- pseudo QR (sandbox visual only) ---------- */
export function pseudoQR(payload, size = 230) {
  let h = 2166136261 >>> 0;
  for (const c of String(payload)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  let seed = h || 12345;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) | 0; return ((seed >>> 16) & 0x7fff) / 0x7fff; };
  const N = 29, cell = size / N;
  const finder = (x0, y0) => {
    let s = '';
    for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
      const edge = x === 0 || y === 0 || x === 6 || y === 6;
      const core = x >= 2 && x <= 4 && y >= 2 && y <= 4;
      if (edge || core) s += `<rect x="${((x0 + x) * cell).toFixed(1)}" y="${((y0 + y) * cell).toFixed(1)}" width="${cell}" height="${cell}" fill="#000"/>`;
    }
    return s;
  };
  let rects = '';
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const inFinder = (x < 8 && y < 8) || (x >= N - 8 && y < 8) || (x < 8 && y >= N - 8);
    if (inFinder) continue;
    if (rnd() < 0.44) rects += `<rect x="${(x * cell).toFixed(1)}" y="${(y * cell).toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" fill="#000"/>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" fill="#fff"/>${rects}${finder(0, 0)}${finder(N - 7, 0)}${finder(0, N - 7)}</svg>`;
}

export const Spinner = () => <p className="muted">Memuat…</p>;
export const Logo = ({ sub = 'by Bimz Studio' }) => (
  <span className="logo">
    <span className="logo-mark">Z</span>
    <span>ZbPay<span className="logo-sub">{sub}</span></span>
  </span>
);
