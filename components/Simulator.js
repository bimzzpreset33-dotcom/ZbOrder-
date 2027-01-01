'use client';
import { useState } from 'react';
import { fmtRp } from './ui';

export default function Simulator({ feePct = 0, fixedFee = 0 }) {
  const [count, setCount] = useState(300);
  const [avg, setAvg] = useState(50000);
  const gmv = count * avg;
  const feeTx = Math.round((avg * feePct) / 100) + (fixedFee || 0);
  return (
    <div className="card mt32 rise" style={{ maxWidth: 760, marginLeft: 'auto', marginRight: 'auto' }}>
      <div className="grid g2">
        <div>
          <label className="label">Transaksi lunas per bulan: <b style={{ color: '#fff' }}>{count.toLocaleString('id-ID')}</b></label>
          <input type="range" min="1" max="5000" value={count} onChange={(e) => setCount(parseInt(e.target.value, 10))} className="sim-slider" />
          <label className="label mt24">Nominal rata-rata per transaksi: <b style={{ color: '#fff' }}>{fmtRp(avg)}</b></label>
          <input type="range" min="1000" max="1000000" step="1000" value={avg} onChange={(e) => setAvg(parseInt(e.target.value, 10))} className="sim-slider" />
        </div>
        <div>
          <div className="kv"><span className="k">Total penjualan (GMV)</span><b>{fmtRp(gmv)}</b></div>
          <div className="kv"><span className="k">Biaya per transaksi</span><b>{fmtRp(feeTx)}</b></div>
          <div className="kv"><span className="k">Total biaya ZbPay</span><b style={{ color: 'var(--red)' }}>- {fmtRp(feeTx * count)}</b></div>
          <div className="kv"><span className="k">Bersih untuk merchant</span><b style={{ color: 'var(--green)' }}>{fmtRp(gmv - feeTx * count)}</b></div>
          <p className="tiny muted mt8">Simulasi perkiraan sebelum fee provider (jika ada). Pencairan hanya melalui provider yang mendukung payout.</p>
        </div>
      </div>
    </div>
  );
}
