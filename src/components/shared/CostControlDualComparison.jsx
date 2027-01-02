import { useState, useMemo, useEffect } from 'react';
import { costControlAdjustmentService } from '../../services/modules/stakeholderV4Service';
import { Scale, Plus, Trash2, Info, CheckCircle2, AlertTriangle } from 'lucide-react';
import { formatIDR } from '../../services/costUtils';
import { useToast } from '../../contexts/ToastContext';
import EstimateTag from './EstimateTag';

const DEFAULT_CC_ADJUSTMENTS = [];

export default function CostControlDualComparison({
  branchId = null,
  period = '2026-08',
  openingStock = 0,
  totalPembelian = 0,
  kirimanBersih = 0,
  closingStock = 0,
  pemakaianByStokan = 0,
  actualDailyUsageCost = 0,
  theoreticalCogsCost = 0,
  totalSalesBeverage = 0,
  isEstimate = false,
  isUnknown = false,
  openingBackcalculated = false,
  canEdit = false
}) {
  const toast = useToast();
  const [adjustments, setAdjustments] = useState(() => {
    try {
      const raw = localStorage.getItem(`bv_cc_adj_${branchId || 'default'}_${period}`);
      return raw ? JSON.parse(raw) : DEFAULT_CC_ADJUSTMENTS;
    } catch {
      return DEFAULT_CC_ADJUSTMENTS;
    }
  });

  useEffect(() => {
    let active = true;
    costControlAdjustmentService.listByPeriod(period, branchId)
      .then((rows) => {
        if (active && Array.isArray(rows)) setAdjustments(rows.filter(r => String(r.type || '').toUpperCase() !== 'VARIANCE_NOTE'));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [period, branchId]);

  const [newAdj, setNewAdj] = useState({
    type: 'BUFFET',
    title: '',
    date: `${period}-25`,
    pax_or_qty: 20,
    estimated_cost: 150000,
    notes: ''
  });

  const effectiveDailyInputUsage = Number(actualDailyUsageCost) || 0;

  const effectiveStokanUsage = useMemo(() => {
    if (Number(pemakaianByStokan) > 0) return Number(pemakaianByStokan);
    const calc = Number(openingStock) + Number(totalPembelian) + Number(kirimanBersih) - Number(closingStock);
    return calc > 0 ? calc : 0;
  }, [pemakaianByStokan, openingStock, totalPembelian, kirimanBersih, closingStock]);

  const totalAdjustmentsNominal = useMemo(
    () => adjustments.reduce((acc, a) => acc + (Number(a.estimated_cost) || 0), 0),
    [adjustments]
  );

  // Net Stokan Usage after deducting non-POS Buffet/Event/Compliment usage
  const netStokanForRegularPos = Math.max(0, effectiveStokanUsage - totalAdjustmentsNominal);
  const rawGap = Math.abs(effectiveStokanUsage - effectiveDailyInputUsage);
  const reconciledGap = Math.abs(netStokanForRegularPos - effectiveDailyInputUsage);

  const dailyInputCostPct = totalSalesBeverage > 0 ? (effectiveDailyInputUsage / totalSalesBeverage) * 100 : 0;
  const stokanRawCostPct = totalSalesBeverage > 0 ? (effectiveStokanUsage / totalSalesBeverage) * 100 : 0;
  const stokanAdjustedCostPct = totalSalesBeverage > 0 ? (netStokanForRegularPos / totalSalesBeverage) * 100 : 0;

  const handleAddAdjustment = async (e) => {
    e.preventDefault();
    if (!newAdj.title.trim()) return;
    const item = {
      id: `adj-${Date.now()}`,
      ...newAdj,
      pax_or_qty: Number(newAdj.pax_or_qty) || 1,
      estimated_cost: Number(newAdj.estimated_cost) || 0
    };
    let savedItem = item;
    try {
      const dbRow = await costControlAdjustmentService.create(period, item);
      if (dbRow) savedItem = dbRow;
    } catch {
      // fallback to local cache if offline
    }
    const next = [savedItem, ...adjustments];
    setAdjustments(next);
    try {
      localStorage.setItem(`bv_cc_adj_${branchId || 'default'}_${period}`, JSON.stringify(next));
    } catch {
      // ignore
    }
    setNewAdj((prev) => ({ ...prev, title: '', notes: '' }));
  };

  const handleRemoveAdjustment = async (id) => {
    if (id && !String(id).startsWith('adj-')) {
      try {
        await costControlAdjustmentService.remove(id);
      } catch {
        toast?.showError('Penyesuaian gagal dihapus. Silakan coba lagi.');
        return;
      }
    }
    const next = adjustments.filter((a) => a.id !== id);
    setAdjustments(next);
    try {
      localStorage.setItem(`bv_cc_adj_${branchId || 'default'}_${period}`, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  return (
    <div className="glass-card" style={{ padding: '22px 24px', marginBottom: '24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <Scale size={20} style={{ color: 'var(--accent)' }} />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0 }}>
              Perbandingan Pemakaian: Stok Harian dan Hitung Stok
            </h3>
          </div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
            Pemakaian dari hitung stok = stok awal + pembelian + kiriman masuk - kiriman keluar - stok akhir. Buffet, event, dan compliment dihitung terpisah.
          </p>
        </div>
        <span style={{
          fontSize: '0.74rem',
          fontWeight: 800,
          padding: '4px 10px',
          borderRadius: '999px',
          background: 'rgba(16,185,129,0.12)',
          color: 'var(--success)',
          border: '1px solid rgba(16,185,129,0.3)'
        }}>
          Basis Omzet POS ESB: Kolom SUBTOTAL (Sebelum Service &amp; PB1)
        </span>
      </div>

      {/* 3 Side-by-Side Comparison Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '14px' }}>
        <div style={{ padding: '16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            1. Pemakaian By Input Harian (Head Bar)
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '6px' }}>
            {formatIDR(effectiveDailyInputUsage)}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--accent)', fontWeight: 700, marginTop: '4px' }}>
            Rasio terhadap Subtotal POS: {dailyInputCostPct.toFixed(2)}%
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Akumulasi input EOD harian yang dicatat staf/Head Bar di Resto.
          </div>
        </div>

        <div style={{ padding: '16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            2. Pemakaian By Data Stokan (Rumus SO){isEstimate && <EstimateTag />}
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 800, color: isUnknown ? 'var(--text-secondary)' : '#d97706', marginTop: '6px' }}>
            {isUnknown ? 'Belum bisa dihitung' : formatIDR(effectiveStokanUsage)}
          </div>
          <div style={{ fontSize: '0.78rem', color: '#d97706', fontWeight: 700, marginTop: '4px' }}>
            {!isUnknown && <>Rasio Kotor (Sebelum Dikurangi Buffet/Comp): {stokanRawCostPct.toFixed(2)}%</>}
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Stok Resto dan Central dihitung bersama.
          </div>
        </div>

        <div style={{ padding: '16px', borderRadius: '12px', background: isUnknown ? 'var(--bg-secondary)' : 'rgba(16,185,129,0.06)', border: `1px solid ${isUnknown ? 'var(--border)' : 'rgba(16,185,129,0.3)'}` }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--success)', textTransform: 'uppercase' }}>
            3. Stokan Bersih Reguler (Setelah Kurangi Buffet/Event/Comp){isEstimate && <EstimateTag />}
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 800, color: isUnknown ? 'var(--text-secondary)' : 'var(--success)', marginTop: '6px' }}>
            {isUnknown ? 'Belum bisa dihitung' : formatIDR(netStokanForRegularPos)}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--success)', fontWeight: 700, marginTop: '4px' }}>
            {!isUnknown && <>Rasio Biaya Bahan Bersih: {stokanAdjustedCostPct.toFixed(2)}% {openingBackcalculated
              ? '(diturunkan dari input harian, tidak bisa dibandingkan)'
              : `(Selisih dgn Input Harian: ${formatIDR(reconciledGap)})`}</>}
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Total Penyesuaian Non-POS (Buffet/Event/Compliment): <strong>{formatIDR(totalAdjustmentsNominal)}</strong>.
          </div>
        </div>
      </div>

      {/* Non-POS Adjustments Section (Buffet, Event, Compliment Rp 0) */}
      <div style={{ padding: '16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
        <div style={{ fontSize: '0.88rem', fontWeight: 800, marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Info size={16} style={{ color: 'var(--accent)' }} />
          Rincian Penyesuaian Pemakaian Non-POS (Buffet, Event, &amp; Compliment Harga Rp 0)
        </div>

        {canEdit && (
        <form
          onSubmit={handleAddAdjustment}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: '10px',
            marginBottom: '12px',
            alignItems: 'end'
          }}
        >
          <div>
            <label className="form-label" style={{ fontSize: '0.73rem', fontWeight: 700 }}>Kategori</label>
            <select
              className="form-control"
              style={{ fontSize: '0.8rem', padding: '6px 8px' }}
              value={newAdj.type}
              onChange={(e) => setNewAdj({ ...newAdj, type: e.target.value })}
            >
              <option value="BUFFET">BUFFET (Paket Prasmanan)</option>
              <option value="EVENT">EVENT (Acara Khusus)</option>
              <option value="COMPLIMENT">COMPLIMENT (Harga POS Rp 0)</option>
            </select>
          </div>
          <div>
            <label className="form-label" style={{ fontSize: '0.73rem', fontWeight: 700 }}>Keterangan Acara / Compliment</label>
            <input
              type="text"
              className="form-control"
              style={{ fontSize: '0.8rem', padding: '6px 8px' }}
              placeholder="Mis. Buffet Gathering 100 Pax / Compliment Tamu VIP"
              value={newAdj.title}
              onChange={(e) => setNewAdj({ ...newAdj, title: e.target.value })}
              required
            />
          </div>
          <div>
            <label className="form-label" style={{ fontSize: '0.73rem', fontWeight: 700 }}>Jumlah Pax / Cup</label>
            <input
              type="number"
              className="form-control"
              style={{ fontSize: '0.8rem', padding: '6px 8px' }}
              value={newAdj.pax_or_qty}
              onChange={(e) => setNewAdj({ ...newAdj, pax_or_qty: e.target.value })}
            />
          </div>
          <div>
            <label className="form-label" style={{ fontSize: '0.73rem', fontWeight: 700 }}>Nilai HPP Bahan Terpakai (Rp)</label>
            <input
              type="number"
              className="form-control"
              style={{ fontSize: '0.8rem', padding: '6px 8px' }}
              value={newAdj.estimated_cost}
              onChange={(e) => setNewAdj({ ...newAdj, estimated_cost: e.target.value })}
            />
          </div>
          <button type="submit" className="btn btn-primary" style={{ padding: '7px 12px', fontSize: '0.8rem', fontWeight: 700 }}>
            <Plus size={14} style={{ marginRight: '4px' }} /> Tambah Penyesuaian
          </button>
        </form>
        )}

        <div className="table-container">
          <table className="custom-table" style={{ fontSize: '0.8rem' }}>
            <thead>
              <tr>
                <th>Tipe</th>
                <th>Keterangan Buffet / Event / Compliment</th>
                <th>Tanggal</th>
                <th style={{ textAlign: 'center' }}>Volume</th>
                <th style={{ textAlign: 'right' }}>Nilai HPP Bahan</th>
                <th style={{ width: '50px', textAlign: 'center' }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {adjustments.map((a) => (
                <tr key={a.id}>
                  <td>
                    <span style={{
                      fontSize: '0.7rem',
                      fontWeight: 800,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      background: a.type === 'COMPLIMENT' ? 'rgba(168,85,247,0.14)' : 'rgba(59,130,246,0.14)',
                      color: a.type === 'COMPLIMENT' ? '#9333ea' : '#2563eb'
                    }}>
                      {a.type}
                    </span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{a.title}</div>
                    {a.notes && <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{a.notes}</div>}
                  </td>
                  <td>{a.date}</td>
                  <td style={{ textAlign: 'center', fontWeight: 700 }}>{a.pax_or_qty} pax/cup</td>
                  <td style={{ textAlign: 'right', fontWeight: 800 }}>{formatIDR(a.estimated_cost)}</td>
                  {canEdit && (
                    <td style={{ textAlign: 'center' }}>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: '4px', color: 'var(--danger)', background: 'transparent' }}
                      aria-label={`Hapus penyesuaian ${a.title}`}
                      onClick={() => handleRemoveAdjustment(a.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                    )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
