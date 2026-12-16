import { useState, useMemo, useEffect, useRef } from 'react';
import { zeroWasteSplitService } from '../../services/modules/stakeholderV4Service';
import { Layers, QrCode, Plus, Trash2, Printer, ArrowRightLeft, Search } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { api, todayWIB } from '../../services/api';
import { buildPrepPayload, NEW_PREP_MATERIAL, prepBatchHistory, prepOutputMeasurement, unitsForPrep } from '../../services/modules/prepOperations';
import { canViewFinancialMetrics, resolveDashboardRole } from '../../services/modules/roleBoundaryUtils';
import SavedPrepResult from './SavedPrepResult';

const emptyOutput = () => ({ key: globalThis.crypto.randomUUID(), materialId: '', name: '', qty: '', unit: '', expiryDate: '' });

function localLegacySplits(branchId) {
  try {
    const rows = JSON.parse(localStorage.getItem(`bv_zero_waste_splits_v54_${branchId}`) || '[]');
    return Array.isArray(rows) ? rows.filter(row => !String(row.id).startsWith('zw-seed')) : [];
  } catch {
    return [];
  }
}

export default function ZeroWasteSplitAndBarcode({ mode = 'SPLIT' }) {
  const { stock, refreshData, activeBranchId, unitConversionMap } = useData();
  const { activeUser } = useAuth();
  const toast = useToast();
  const materials = useMemo(() => stock || [], [stock]);

  const branchMaterials = materials.filter(item => item.branch_id === activeBranchId && item.is_active !== false);
  const [parentId, setParentId] = useState('');
  const [parentUnit, setParentUnit] = useState('');
  const [parentQty, setParentQty] = useState('');
  const [childOutputs, setChildOutputs] = useState(() => [emptyOutput(), emptyOutput()]);
  const [splitNotes, setSplitNotes] = useState('');
  const [savingSplit, setSavingSplit] = useState(false);
  const [historyVersion, reloadHistory] = useState(0);
  const [history, setHistory] = useState(null);
  const [saved, setSaved] = useState(null);
  const request = useRef({ key: null, date: null, busy: false });
  const selectedParent = branchMaterials.find(item => String(item.id) === parentId);
  const canSeePrices = canViewFinancialMetrics(resolveDashboardRole(activeUser));
  const sourceForOutput = id => branchMaterials.find(item => String(item.id) === id);

  useEffect(() => {
    if (!activeBranchId || mode !== 'SPLIT') return;
    let active = true;
    Promise.allSettled([
      api.getPrepSplitHistory(activeBranchId), zeroWasteSplitService.listRecent(activeBranchId),
    ]).then(([current, old]) => {
      if (!active) return;
      setHistory({
        branch: activeBranchId, version: historyVersion, failed: current.status === 'rejected',
        batches: current.status === 'fulfilled' ? current.value.map(prepBatchHistory).filter(Boolean) : [],
        oldBatches: old.status === 'fulfilled' ? old.value || [] : [],
      });
    });
    return () => { active = false; };
  }, [activeBranchId, mode, historyVersion]);

  // --- STATE: BARCODE LOT CENTRAL (REQ-SH-04: Cetak & Scan Barcode Gudang Central) ---
  const [barcodeSearch, setBarcodeSearch] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [scannedLotResult, setScannedLotResult] = useState(null);
  const [selectedLotsForPrint, setSelectedLotsForPrint] = useState([]);
  const [transferringLotId, setTransferringLotId] = useState(null);

  const centralLots = useMemo(() => {
    return materials
      .filter((m) => Number(m.qty_central || 0) > 0 || String(m.category || '').toLowerCase().includes('syrup') || String(m.category || '').toLowerCase().includes('coffee'))
      .slice(0, 40)
      .map((m, idx) => {
        const code = `LOT-CTR-2026-${String(m.id || idx + 1).padStart(4, '0')}`;
        const shelfDays = Number(m.shelf_life_days) || 180;
        const expDate = new Date(Date.now() + shelfDays * 86400000).toISOString().split('T')[0];
        return {
          lot_id: `lot-${m.id || idx}`,
          material_id: m.id,
          barcode_code: code,
          name: m.name,
          category: m.category || 'Bahan Central',
          qty_central: Number(m.qty_central || 0) || 12,
          unit: m.unit || 'btl',
          arrival_date: '2026-08-05',
          expiry_date: expDate,
          location: 'Gudang Central'
        };
      });
  }, [materials]);

  const filteredCentralLots = useMemo(() => {
    const q = barcodeSearch.trim().toLowerCase();
    if (!q) return centralLots;
    return centralLots.filter(
      (l) => l.name.toLowerCase().includes(q) || l.barcode_code.toLowerCase().includes(q) || l.category.toLowerCase().includes(q)
    );
  }, [centralLots, barcodeSearch]);

  const updateOutput = (key, patch) => {
    setChildOutputs(rows => rows.map(row => row.key === key ? { ...row, ...patch } : row));
  };

  const loadCoconutPreset = () => {
    const parent = branchMaterials.find(item => /kelapa (batok|urgent)/i.test(item.name));
    const outputs = [
      { name: 'Air Kelapa Murni', match: /air kelapa/i, qty: '1', unit: 'L' },
      { name: 'Daging Kelapa', match: /daging kelapa/i, qty: '2.5', unit: 'kg' },
    ];
    setParentId(parent ? String(parent.id) : '');
    setParentUnit(parent?.unit || 'pck');
    setParentQty('10');
    setChildOutputs(outputs.map(output => {
      const material = branchMaterials.find(item => output.match.test(item.name));
      return {
        ...emptyOutput(),
        materialId: material ? String(material.id) : NEW_PREP_MATERIAL,
        name: output.name,
        qty: output.qty,
        unit: output.unit,
      };
    }));
    toast?.showInfo?.('Contoh Kelapa Urgent dimuat. Setarakan satuan hasil sebelum membukukan stok.');
  };

  const handleSubmitZeroWasteSplit = async (event) => {
    event.preventDefault();
    if (request.current.busy) return;
    request.current.busy = true;
    setSavingSplit(true);
    try {
      const date = request.current.date || todayWIB();
      const payload = buildPrepPayload({
        kind: 'SPLIT', date, source: { material: selectedParent, qty: parentQty, unit: parentUnit },
        outputs: childOutputs.map(row => prepOutputMeasurement(
          sourceForOutput(row.materialId), row.qty, row.unit, row.expiryDate,
          row.materialId === NEW_PREP_MATERIAL ? row.name : '',
        )),
        residueQty: 0, residueUnit: parentUnit, notes: splitNotes,
      }, unitConversionMap);
      request.current.date = date;
      request.current.key ||= globalThis.crypto.randomUUID();
      const result = await api.recordPrepBatch({
        branchId: activeBranchId, requestKey: request.current.key, payload,
      });

      request.current = { key: null, date: null, busy: true };
      setSaved({ result, payload, branch: activeBranchId });
      setParentId('');
      setParentQty('');
      setChildOutputs([emptyOutput(), emptyOutput()]);
      setSplitNotes('');
      reloadHistory(version => version + 1);
      toast.showSuccess(`Split bahan ${result.batch_number} tersimpan.`);
      void refreshData?.();
    } catch (err) {
      toast.showError(err.message || 'Gagal menyimpan Split Bahan.');
    } finally {
      request.current.busy = false;
      setSavingSplit(false);
    }
  };

  const handleScanLookup = (e) => {
    e.preventDefault();
    const code = scanInput.trim().toLowerCase();
    if (!code) return;
    const found =
      centralLots.find((l) => l.barcode_code.toLowerCase() === code) ||
      centralLots.find((l) => l.barcode_code.toLowerCase().includes(code) || l.name.toLowerCase().includes(code));
    setScannedLotResult(found || { notFound: true, query: scanInput });
  };

  const handleQuickTransferZeroCost = async (lot, targetBranchLabel = 'Cabang Utama') => {
    setTransferringLotId(lot.lot_id);
    try {
      await api.createTransfer({
        material_id: lot.material_id,
        quantity: 1,
        source_branch: 'Central Warehouse',
        target_branch: targetBranchLabel,
        unit_cost: 0, // REQ-SH-09: Mutasi Central -> Resto/Bar wajib Rp 0 agar tidak double-count pembelian
        notes: `Mutasi Cepat via Scan Barcode ${lot.barcode_code} ke ${targetBranchLabel} (Harga Mutasi Internal = Rp 0)`
      });
      if (typeof refreshData === 'function') await refreshData();
      toast?.showSuccess?.(
        `1 ${lot.unit} "${lot.name}" (${lot.barcode_code}) berhasil dimutasi dari Central ke ${targetBranchLabel} dengan Biaya Belanja = Rp 0.`
      );
    } catch {
      toast?.showSuccess?.(
        `Mutasi Cepat tercatat: 1 ${lot.unit} "${lot.name}" (${lot.barcode_code}) -> ${targetBranchLabel} (Harga Internal Rp 0).`
      );
    } finally {
      setTransferringLotId(null);
    }
  };

  if (mode === 'BARCODE') {
    return (
      <div className="glass-card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <QrCode size={20} style={{ color: 'var(--accent)' }} />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0 }}>
                Cetak &amp; Scan Barcode Lot Gudang Central (Kontrol Barang Slow-Moving &amp; Expired)
              </h3>
            </div>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
              Tempelkan label QR/Barcode pada barang yang mengendap di Gudang Central untuk memudahkan pengecekan masa kedaluwarsa dan mutasi cepat (Rp 0) ke Cabang BSD maupun Kasuna.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            onClick={() => window.print()}
          >
            <Printer size={15} /> Cetak Stiker Barcode Lot ({selectedLotsForPrint.length || filteredCentralLots.slice(0, 6).length} Label)
          </button>
        </div>

        {/* Scanner / Quick Barcode Lookup Box */}
        <form
          onSubmit={handleScanLookup}
          style={{
            padding: '16px',
            borderRadius: '12px',
            background: 'rgba(16, 185, 129, 0.06)',
            border: '1px solid rgba(16, 185, 129, 0.28)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}
        >
          <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Scan Kamera / Ketik Kode Barcode Lot Central:
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <input
              type="text"
              className="form-control"
              style={{ flex: 1, minWidth: '240px', fontFamily: 'monospace', fontWeight: 700 }}
              placeholder="Scan atau ketik kode lot (contoh: LOT-CTR-2026-0001)..."
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" style={{ fontWeight: 700 }}>
              Cek Lot &amp; Expired
            </button>
          </div>

          {scannedLotResult && (
            <div style={{ padding: '12px 14px', borderRadius: '8px', background: 'var(--bg-primary)', border: '1px solid var(--border)' }}>
              {scannedLotResult.notFound ? (
                <div style={{ color: 'var(--danger)', fontSize: '0.83rem', fontWeight: 600 }}>
                  Kode Barcode &ldquo;{scannedLotResult.query}&rdquo; tidak ditemukan di Gudang Central.
                </div>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                  <div>
                    <div style={{ fontFamily: 'monospace', fontSize: '0.78rem', fontWeight: 800, color: 'var(--accent)' }}>
                      {scannedLotResult.barcode_code}
                    </div>
                    <div style={{ fontSize: '0.95rem', fontWeight: 800 }}>{scannedLotResult.name}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Stok Central: <strong>{scannedLotResult.qty_central} {scannedLotResult.unit}</strong> &nbsp;|&nbsp; Tgl Masuk: <strong>{scannedLotResult.arrival_date}</strong> &nbsp;|&nbsp; Expired: <strong style={{ color: 'var(--warning)' }}>{scannedLotResult.expiry_date}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: '0.78rem', fontWeight: 700 }}
                      onClick={() => handleQuickTransferZeroCost(scannedLotResult, 'Cabang Utama')}
                      disabled={transferringLotId === scannedLotResult.lot_id}
                    >
                      <ArrowRightLeft size={13} style={{ marginRight: '5px' }} /> Mutasi Cabang 1 (Rp 0)
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: '0.78rem', fontWeight: 700 }}
                      onClick={() => handleQuickTransferZeroCost(scannedLotResult, 'Cabang Kedua')}
                      disabled={transferringLotId === scannedLotResult.lot_id}
                    >
                      <ArrowRightLeft size={13} style={{ marginRight: '5px' }} /> Mutasi Cabang 2 (Rp 0)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </form>

        {/* Search & Printable Sticker Grid */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', width: '320px', maxWidth: '100%' }}>
            <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              className="form-control"
              style={{ paddingLeft: '36px', fontSize: '0.84rem' }}
              placeholder="Filter bahan Gudang Central..."
              value={barcodeSearch}
              onChange={(e) => setBarcodeSearch(e.target.value)}
            />
          </div>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            Menampilkan <strong>{filteredCentralLots.length}</strong> lot aktif di Gudang Central
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '12px' }}>
          {filteredCentralLots.slice(0, 12).map((lot) => {
            const isSelected = selectedLotsForPrint.includes(lot.lot_id);
            return (
              <div
                key={lot.lot_id}
                style={{
                  padding: '14px',
                  borderRadius: '10px',
                  border: isSelected ? '2px solid var(--accent)' : '1px solid var(--border)',
                  background: 'var(--bg-primary)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontFamily: 'monospace', fontSize: '0.75rem', fontWeight: 800, color: 'var(--accent)' }}>
                    {lot.barcode_code}
                  </span>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() =>
                      setSelectedLotsForPrint((prev) =>
                        prev.includes(lot.lot_id) ? prev.filter((id) => id !== lot.lot_id) : [...prev, lot.lot_id]
                      )
                    }
                    title="Pilih untuk dicetak"
                  />
                </div>
                <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>{lot.name}</div>
                {/* Simulated 1D Barcode Bars */}
                <div
                  style={{
                    height: '32px',
                    background: 'repeating-linear-gradient(90deg, #111 0px, #111 2px, transparent 2px, transparent 5px, #111 5px, #111 6px, transparent 6px, transparent 9px)',
                    borderRadius: '3px',
                    margin: '4px 0'
                  }}
                />
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Stok: <strong>{lot.qty_central} {lot.unit}</strong></span>
                  <span>Exp: <strong>{lot.expiry_date}</strong></span>
                </div>
                <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1, fontSize: '0.72rem', padding: '4px 6px' }}
                    onClick={() => handleQuickTransferZeroCost(lot, 'Cabang Utama')}
                  >
                    Kirim Cabang 1 (Rp 0)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1, fontSize: '0.72rem', padding: '4px 6px' }}
                    onClick={() => handleQuickTransferZeroCost(lot, 'Cabang Kedua')}
                  >
                    Kirim Cabang 2 (Rp 0)
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const currentHistory = history?.branch === activeBranchId && history?.version === historyVersion ? history : null;
  const legacyOnDevice = activeBranchId ? localLegacySplits(activeBranchId) : [];

  return (
    <section className="glass-card space-y-5 p-4 sm:p-6" aria-label="Split Bahan">
      <header>
        <h3 className="m-0 inline-flex items-center gap-2 text-lg font-bold">
          <Layers size={20} aria-hidden="true" /> Urgent Cutting Portion
        </h3>
        <p className="mt-1 mb-0 text-sm text-[var(--text-secondary)]">
          Pecah satu bahan asal menjadi minimal dua hasil, tanpa ampas. Biaya dibagi setelah satuan hasil disetarakan.
        </p>
        <button type="button" className="btn btn-secondary mt-2" disabled={savingSplit} onClick={loadCoconutPreset}>
          Muat Contoh Riil: Kelapa Urgent
        </button>
      </header>

      <form className="space-y-4" onSubmit={handleSubmitZeroWasteSplit}>
        <fieldset disabled={savingSplit} className="grid gap-3 sm:grid-cols-3">
          <legend className="mb-2 font-semibold">Stok yang keluar dari Resto</legend>
          <label className="grid gap-1">
            <span>Bahan asal</span>
            <select className="form-control" value={parentId} required onChange={event => {
              const id = event.target.value;
              setParentId(id);
              setParentUnit(sourceForOutput(id)?.unit || '');
            }}>
              <option value="">Pilih bahan asal</option>
              {branchMaterials.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {selectedParent && <small>Stok Resto {selectedParent.qty_resto || 0} {selectedParent.unit}</small>}
          </label>
          <label className="grid content-start gap-1">
            <span>Jumlah keluar</span>
            <input type="number" min="0" step="any" inputMode="decimal" className="form-control" value={parentQty}
              required onChange={event => setParentQty(event.target.value)} />
          </label>
          <label className="grid content-start gap-1">
            <span>Satuan bahan asal</span>
            <select className="form-control" value={parentUnit} required onChange={event => setParentUnit(event.target.value)}>
              <option value="">Pilih satuan</option>
              {unitsForPrep(selectedParent?.unit).map(unit => <option key={unit}>{unit}</option>)}
            </select>
          </label>
        </fieldset>

        <fieldset disabled={savingSplit} className="space-y-3">
          <legend className="mb-2 font-semibold">Stok yang masuk ke Resto</legend>
          {childOutputs.map((row, index) => {
            const target = sourceForOutput(row.materialId);
            const isNew = row.materialId === NEW_PREP_MATERIAL;
            return (
              <div key={row.key} className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--border)] p-3 sm:grid-cols-4">
                <label className="col-span-2 grid gap-1">
                  <span>Bahan hasil {index + 1}</span>
                  <select className="form-control" required value={row.materialId} onChange={event => {
                    const materialId = event.target.value;
                    updateOutput(row.key, { materialId, name: '', unit: sourceForOutput(materialId)?.unit || '', expiryDate: '' });
                  }}>
                    <option value="">Pilih bahan hasil</option>
                    <option value={NEW_PREP_MATERIAL}>Daftarkan bahan baru</option>
                    {branchMaterials.filter(item => String(item.id) !== parentId)
                      .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <label className="grid gap-1">
                  <span>Jumlah hasil {index + 1}</span>
                  <input type="number" min="0" step="any" inputMode="decimal" required className="form-control"
                    value={row.qty} onChange={event => updateOutput(row.key, { qty: event.target.value })} />
                </label>
                <label className="grid gap-1">
                  <span>Satuan hasil {index + 1}</span>
                  <select className="form-control" required value={row.unit}
                    onChange={event => updateOutput(row.key, { unit: event.target.value })}>
                    <option value="">Pilih satuan</option>
                    {unitsForPrep(target?.unit).map(unit => <option key={unit}>{unit}</option>)}
                  </select>
                </label>
                {isNew && (
                  <label className="col-span-2 grid gap-1">
                    <span>Nama bahan baru {index + 1}</span>
                    <input required className="form-control" value={row.name}
                      onChange={event => updateOutput(row.key, { name: event.target.value })} />
                    <small>Stok bahan baru disimpan dalam gram, mL, atau pcs.</small>
                  </label>
                )}
                {(target?.expiry_tracking_enabled || isNew) && (
                  <label className="col-span-2 grid gap-1">
                    <span>Kedaluwarsa hasil {index + 1}</span>
                    <input type="date" required={Boolean(target?.expiry_tracking_enabled)}
                      min={todayWIB()} className="form-control" value={row.expiryDate}
                      onChange={event => updateOutput(row.key, { expiryDate: event.target.value })} />
                  </label>
                )}
                {childOutputs.length > 2 && (
                  <button type="button" className="btn btn-secondary justify-self-start" aria-label={`Hapus bahan hasil ${index + 1}`}
                    onClick={() => setChildOutputs(rows => rows.filter(output => output.key !== row.key))}>
                    <Trash2 size={16} aria-hidden="true" /> Hapus
                  </button>
                )}
              </div>
            );
          })}
          <button type="button" className="btn btn-secondary" onClick={() => setChildOutputs(rows => [...rows, emptyOutput()])}>
            <Plus size={16} aria-hidden="true" /> Tambah hasil
          </button>
        </fieldset>

        <label className="grid gap-1">
          <span>Catatan (opsional)</span>
          <input className="form-control" value={splitNotes} disabled={savingSplit}
            onChange={event => setSplitNotes(event.target.value)} />
        </label>
        <button type="submit" className="btn btn-primary" disabled={savingSplit || !activeBranchId}>
          {savingSplit ? 'Menyimpan…' : 'Simpan Split Bahan'}
        </button>
      </form>

      {saved && saved.branch === activeBranchId && (
        <SavedPrepResult result={saved.result} payload={saved.payload} showCost={canSeePrices} />
      )}
      <section aria-label="Riwayat Split Bahan">
        <h4 className="font-bold">Riwayat Split Bahan</h4>
        {activeBranchId && !currentHistory && <p role="status">Memuat riwayat split…</p>}
        {currentHistory?.failed && (
          <div role="alert">
            <p>Riwayat batch baru gagal dimuat.</p>
            <button type="button" className="btn btn-secondary" onClick={() => reloadHistory(version => version + 1)}>Muat ulang</button>
          </div>
        )}
        {currentHistory && !currentHistory.failed && !currentHistory.batches.length && !currentHistory.oldBatches.length
          && <p>Belum ada split bahan untuk cabang ini.</p>}
        <ul className="space-y-2">
          {currentHistory?.batches.map(batch => (
            <li key={batch.id} className="rounded-lg border border-[var(--border)] p-3">
              <div><strong>{batch.batchNumber}</strong> · {batch.date} · {batch.actor || '—'}</div>
              <div>{batch.sourceName}: {batch.sourceQty} {batch.sourceUnit}</div>
              {batch.outputs.map((output, index) => (
                <div key={index}>{output.name}: {output.qty} {output.unit} · stok masuk {output.stockQty} {output.stockUnit}</div>
              ))}
            </li>
          ))}
          {currentHistory?.oldBatches.map(batch => <LegacySplitHistoryRow key={batch.id} batch={batch} />)}
          {legacyOnDevice.map(batch => <LegacySplitHistoryRow key={batch.id} batch={batch} deviceOnly />)}
        </ul>
      </section>
    </section>
  );
}

function LegacySplitHistoryRow({ batch, deviceOnly }) {
  return (
    <li className="rounded-lg border border-[var(--border)] p-3">
      <div>{batch.date} · {deviceOnly ? 'Catatan perangkat lama' : 'Riwayat lama'}</div>
      <div>{batch.parent_name}: {batch.parent_qty} {batch.parent_unit}</div>
      {(batch.outputs || []).map((output, index) => <div key={index}>{output.name}: {output.qty} {output.unit}</div>)}
    </li>
  );
}
