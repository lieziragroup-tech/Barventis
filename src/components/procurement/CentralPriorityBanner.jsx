import React from 'react';
import { Truck, Split, AlertCircle } from 'lucide-react';

const OVERRIDE_PRESETS = [
  'Urgent untuk operasional shift hari ini',
  'Stok Central disiapkan untuk kebutuhan cabang lain',
  'Kondisi fisik stok Central tidak mencukupi standar'
];

export default function CentralPriorityBanner({
  analysis,
  processingSplit = false,
  allowOverride = false,
  setAllowOverride,
  overrideReason = '',
  setOverrideReason,
  onExecuteCentralAction
}) {
  if (!analysis || !analysis.hasCentralCoverage) return null;

  const isFull = analysis.allCoveredByCentral;
  const primaryLabel = isFull
    ? 'Ambil Semua dari Central (Mutasi Rp 0)'
    : `Auto-Split: Mutasi Central (${analysis.transferItems.length} item) + PO Sisa (${analysis.remainingPoItems.length} item)`;

  return (
    <div style={{ padding: '14px 16px', borderRadius: '12px', background: '#f0fdfa', border: '1.5px solid #5eead4', display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
        <div style={{ padding: '7px', borderRadius: '8px', background: '#ccfbf1', color: '#0f766e', flexShrink: 0 }}>
          {isFull ? <Truck size={18} /> : <Split size={18} />}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0f766e' }}>
            {isFull ? 'Stok Tersedia di Gudang Central (Prioritas Mutasi Rp 0)' : 'Sebagian Stok Tersedia di Gudang Central (Disarankan Auto-Split)'}
          </div>
          <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#115e59', lineHeight: 1.45 }}>
            {isFull
              ? 'Semua bahan yang diminta masih tersedia di Central. Gunakan menu Barang dari Gudang (Rp 0) agar tidak terjadi belanja ganda.'
              : 'Sebagian kebutuhan dapat langsung diambil dari Central (Rp 0) dan sisanya otomatis diajukan sebagai PO ke Purchasing.'}
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', background: '#ffffff', border: '1px solid #99f6e4', borderRadius: '8px', padding: '8px 10px' }}>
        {analysis.transferItems.map((it, idx) => (
          <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.77rem', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 700, color: '#0f172a' }}>{it.item_name}</span>
            <span style={{ color: '#0f766e', fontWeight: 600 }}>
              Tersedia Central: {it.availableCentral} {it.unit}
              {' · '}
              {it.toPo > 0
                ? `Ambil ${it.fromCentral} ${it.unit} + PO ${it.toPo} ${it.unit}`
                : `Ambil penuh ${it.fromCentral} ${it.unit} (Rp 0)`}
            </span>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={processingSplit}
          onClick={onExecuteCentralAction}
          style={{ fontWeight: 700, fontSize: '0.8rem', padding: '8px 14px', background: '#0f766e', borderColor: '#0f766e' }}
        >
          {processingSplit ? 'Memproses...' : primaryLabel}
        </button>

        <button
          type="button"
          className="btn btn-secondary"
          disabled={processingSplit}
          onClick={() => setAllowOverride(prev => !prev)}
          style={{ fontSize: '0.76rem', fontWeight: 600, padding: '7px 11px' }}
        >
          {allowOverride ? 'Batal Override' : 'Tetap Ajukan Semua ke Purchasing'}
        </button>
      </div>

      {allowOverride && (
        <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', fontWeight: 700, color: '#92400e' }}>
            <AlertCircle size={14} />
            <span>Alasan wajib (akan terlihat oleh tim Purchasing):</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {OVERRIDE_PRESETS.map(p => (
              <button
                key={p}
                type="button"
                className="btn btn-secondary"
                style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                onClick={() => setOverrideReason(p)}
              >
                {p}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="form-control"
            style={{ fontSize: '0.8rem', padding: '7px 10px' }}
            placeholder="Tulis alasan kenapa tetap perlu PO ke Purchasing..."
            value={overrideReason}
            onChange={e => setOverrideReason(e.target.value)}
          />
        </div>
      )}
    </div>
  );
}
