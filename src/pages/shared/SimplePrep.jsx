import { useAuth } from '../../contexts/AuthContext';
import { resolveDashboardRole, canViewFinancialMetrics } from '../../services/modules/roleBoundaryUtils';
import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { api, todayWIB } from '../../services/api';
import { Search, Camera, RefreshCw, X, Eye, Plus, Check } from 'lucide-react';
import { OFFICIAL_CATEGORIES } from './Marketlist';
import { triggerHaptic } from '../../utils/haptics';
import { formatIDR } from '../../services/costUtils';
import { convertMaterialQuantity } from '../../services/quantityUnits';
import { buildPrepPayload, NEW_PREP_MATERIAL, prepBatchHistory, prepOutputMeasurement, preparePrepPhoto, prepYield, unitsForPrep } from '../../services/modules/prepOperations';
import { getExpiryColor } from '../../utils/expiryColor';
import SavedPrepResult from '../../components/shared/SavedPrepResult';

const COMMON_UNITS = ['gr', 'kg', 'ml', 'L', 'pck', 'pcs', 'btl', 'can'];

const PROCESSING_TYPES = [
  { key: 'Kupas / Potong Bersih', label: 'Kupas / Potong Bersih', suffix: 'Bersih Siap Pakai', defaultUnit: null },
  { key: 'Peras / Sari Murni (Jus)', label: 'Peras / Sari Murni (Jus)', suffix: 'Sari / Jus Murni', defaultUnit: 'ml' },
  { key: 'Iris / Porsi Siap Masak', label: 'Iris / Porsi Siap Masak', suffix: 'Iris / Porsi', defaultUnit: null },
  { key: 'Marinasi / Bumbu', label: 'Marinasi / Bumbu', suffix: 'Marinasi', defaultUnit: null },
  { key: 'Rebus / Matang (Prep)', label: 'Rebus / Matang (Prep)', suffix: 'Matang / Prep', defaultUnit: null },
];

export default function SimplePrep() {
  const { activeUser } = useAuth();
  const canSeePrices = canViewFinancialMetrics(resolveDashboardRole(activeUser));
  const { stock: rawStock, refreshData, activeBranchId, unitConversionMap } = useData();
  const materials = useMemo(() => (rawStock || []).filter(material => material.branch_id === activeBranchId
    && material.is_active !== false), [rawStock, activeBranchId]);
  const toast = useToast();

  const [loading, setLoading] = useState(false);
  const request = useRef({ key: null, date: null, busy: false });
  const [savedResult, setSavedResult] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyResponse, setHistoryResponse] = useState(null);
  const historyRequest = useRef(0);
  const history = useMemo(() => historyResponse && historyResponse.branch === activeBranchId ? historyResponse.rows : [], [historyResponse, activeBranchId]);
  const historyError = historyResponse && historyResponse.branch === activeBranchId && historyResponse.error;
  const [selectedPhotoModal, setSelectedPhotoModal] = useState(null);

  // Step 1: Bahan Mentah Asal (Input)
  const [sourceSearch, setSourceSearch] = useState('');
  const [debouncedSourceSearch, setDebouncedSourceSearch] = useState('');
  const [selectedSourceMat, setSelectedSourceMat] = useState(null);
  const [sourceQty, setSourceQty] = useState('');
  const [sourceUnit, setSourceUnit] = useState('kg');
  const [photoBefore, setPhotoBefore] = useState(null);
  const [photoBeforePreview, setPhotoBeforePreview] = useState(null);

  // Step 2: Hasil Bersih & Diolah Menjadi Apa (Otomatis Terintegrasi dari Step 1)
  const [processedInto, setProcessedInto] = useState(PROCESSING_TYPES[0].key);
  const [customProcessedName, setCustomProcessedName] = useState('');
  const [manualTargetOverride, setManualTargetOverride] = useState(false);
  const [targetSearch, setTargetSearch] = useState('');
  const [debouncedTargetSearch, setDebouncedTargetSearch] = useState('');
  const [selectedTargetMat, setSelectedTargetMat] = useState(null);
  const [targetQty, setTargetQty] = useState('');
  const [targetUnit, setTargetUnit] = useState('kg');
  const [photoClean, setPhotoClean] = useState(null);
  const [photoCleanPreview, setPhotoCleanPreview] = useState(null);
  const [expiryDate, setExpiryDate] = useState('');

  // Step 3: Ampas / Waste (Otomatis Dihitung dari Berat Mentah - Berat Bersih)
  const [wasteQty, setWasteQty] = useState('');
  const [wasteUnit, setWasteUnit] = useState('kg');
  const [isWasteManual, setIsWasteManual] = useState(false);
  const [photoWaste, setPhotoWaste] = useState(null);
  const [photoWastePreview, setPhotoWastePreview] = useState(null);
  const [extraOutputs, setExtraOutputs] = useState([]);
  const [notes, setNotes] = useState('');

  // Quick Setup Modal for Missing Raw Materials
  const [showCreateRawModal, setShowCreateRawModal] = useState(false);
  const [creatingRawMat, setCreatingRawMat] = useState(false);
  const [newRawMat, setNewRawMat] = useState({
    name: '',
    trim_stage: 'RAW_UNTRIMMED',
    category: 'Bahan Mentah / Raw Material',
    unit: 'kg',
    price: '',
    qty_resto: '',
    shelf_life_days: '',
    min_stock: '5'
  });


  // Nama Hasil Olahan Otomatis berdasarkan Bahan Mentah + Diolah Menjadi Apa
  const autoTargetMaterialName = useMemo(() => {
    if (manualTargetOverride && selectedTargetMat) {
      return selectedTargetMat.name;
    }
    if (customProcessedName.trim()) {
      return customProcessedName.trim();
    }
    if (!selectedSourceMat) return '';
    const procObj = PROCESSING_TYPES.find((p) => p.key === processedInto) || PROCESSING_TYPES[0];
    return `${selectedSourceMat.name} (${procObj.suffix})`;
  }, [selectedSourceMat, processedInto, customProcessedName, manualTargetOverride, selectedTargetMat]);

  const sourceMaterial = selectedSourceMat?.branch_id === activeBranchId ? selectedSourceMat : null;
  const targetMaterial = selectedTargetMat?.branch_id === activeBranchId ? selectedTargetMat : null;
  const sourceMeasurement = { material: sourceMaterial, qty: sourceQty, unit: sourceUnit };
  const creatingMainOutput = !selectedTargetMat && !manualTargetOverride && Boolean(autoTargetMaterialName);
  const outputMeasurements = [
    prepOutputMeasurement(targetMaterial, targetQty, targetUnit, targetMaterial?.expiry_tracking_enabled || creatingMainOutput ? expiryDate : null,
      creatingMainOutput ? autoTargetMaterialName : ''),
    ...extraOutputs.map(row => prepOutputMeasurement(
      materials.find(material => String(material.id) === row.materialId), row.qty, row.unit,
      row.expiryDate, row.materialId === NEW_PREP_MATERIAL ? row.name : '',
    )),
  ];
  const yieldPreview = prepYield(sourceMeasurement, outputMeasurements, unitConversionMap);
  const automaticResidue = yieldPreview
    ? convertMaterialQuantity(sourceMaterial, yieldPreview.remaining, yieldPreview.unit, wasteUnit, unitConversionMap)
    : null;
  const automaticResidueQty = automaticResidue?.resolved ? String(Number(automaticResidue.qty.toFixed(9))) : '';

  // Cari otomatis apakah bahan hasil olahan sudah pernah terdaftar di tabel materials
  useEffect(() => {
    if (!selectedSourceMat || manualTargetOverride) return;
    const expectedName = autoTargetMaterialName.toLowerCase();
    const matches = materials.filter((m) => {
      if (Number(m.id) === Number(selectedSourceMat.id)) return false;
      return String(m.name || '').toLowerCase() === expectedName;
    });
    setSelectedTargetMat(matches.length === 1 ? matches[0] : null);
  }, [selectedSourceMat, autoTargetMaterialName, materials, manualTargetOverride]);

  // OTOMATIS HITUNG AMPAS (WASTE) begitu pengguna mengisi Berat Mentah (sourceQty) & Berat Bersih (targetQty)
  useEffect(() => {
    if (isWasteManual) return;
    setWasteQty(automaticResidueQty);
  }, [automaticResidueQty, isWasteManual]);

  const openCreateRawModal = (initialName = '', stage = 'RAW_UNTRIMMED') => {
    const isPrepped = stage === 'PREPPED_TRIMMED';
    setNewRawMat({
      name: initialName || (isPrepped ? targetSearch : sourceSearch) || '',
      trim_stage: stage,
      category: isPrepped ? 'Bahan Olahan / Prep' : 'Bahan Mentah / Raw Material',
      unit: isPrepped ? 'gr' : 'kg',
      price: '',
      qty_resto: '0',
      shelf_life_days: isPrepped ? '3' : '',
      min_stock: '5'
    });
    setShowCreateRawModal(true);
  };

  const handleCreateRawMaterial = async (e) => {
    e.preventDefault();
    if (!newRawMat.name.trim()) {
      return toast.showError('Nama bahan wajib diisi.');
    }
    setCreatingRawMat(true);
    try {
      const isPrepped = newRawMat.trim_stage === 'PREPPED_TRIMMED';
      const defaultFullPack =
        newRawMat.unit === 'kg' ? '1000 gr' :
        newRawMat.unit === 'L' ? '1000 ml' :
        `1 ${newRawMat.unit || 'kg'}`;

      const created = await api.createMaterial({
        name: newRawMat.name.trim(),
        category: newRawMat.category || (isPrepped ? 'Bahan Olahan / Prep' : 'Bahan Mentah / Raw Material'),
        unit: newRawMat.unit || 'kg',
        full_pack: defaultFullPack,
        price: parseFloat(newRawMat.price) || 0,
        qty_resto: parseFloat(newRawMat.qty_resto) || 0,
        shelf_life_days: newRawMat.shelf_life_days ? parseInt(newRawMat.shelf_life_days, 10) : null,
        min_stock: parseFloat(newRawMat.min_stock) || 5,
        is_preparable: !isPrepped
      });
      await refreshData();
      if (isPrepped) {
        setManualTargetOverride(true);
        handleSelectTarget(created);
      } else {
        handleSelectSource(created);
      }
      setShowCreateRawModal(false);
      toast.showSuccess(`Bahan "${created.name}" berhasil ditambahkan.`);
    } catch (err) {
      toast.showError(err.message || 'Gagal menambah bahan.');
    } finally {
      setCreatingRawMat(false);
    }
  };

  const expiryFefo = useMemo(() => {
    return expiryDate ? getExpiryColor(expiryDate) : null;
  }, [expiryDate]);

  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSourceSearch(sourceSearch), 200);
    return () => clearTimeout(handler);
  }, [sourceSearch]);

  useEffect(() => {
    const handler = setTimeout(() => setDebouncedTargetSearch(targetSearch), 200);
    return () => clearTimeout(handler);
  }, [targetSearch]);

  const sourceSuggestions = useMemo(() => {
    if (!debouncedSourceSearch.trim() || selectedSourceMat) return [];
    return materials
      .filter((m) => m.name.toLowerCase().includes(debouncedSourceSearch.toLowerCase()))
      .slice(0, 8);
  }, [materials, debouncedSourceSearch, selectedSourceMat]);

  const targetSuggestions = useMemo(() => {
    if (!debouncedTargetSearch.trim()) return [];
    return materials
      .filter((m) => m.name.toLowerCase().includes(debouncedTargetSearch.toLowerCase()))
      .slice(0, 8);
  }, [materials, debouncedTargetSearch]);

  const fetchHistory = useCallback(async () => {
    if (!activeBranchId) return;
    const id = ++historyRequest.current;
    setHistoryLoading(true);
    try {
      const data = await api.getOlahBahanHistory(activeBranchId);
      if (id === historyRequest.current) {
        setHistoryResponse({ branch: activeBranchId, rows: (data || []).filter(row => row.prep_data?.kind !== 'SPLIT') });
      }
    } catch {
      if (id === historyRequest.current) setHistoryResponse({ branch: activeBranchId, rows: [], error: true });
    } finally {
      if (id === historyRequest.current) setHistoryLoading(false);
    }
  }, [activeBranchId]);

  useEffect(() => {
    void fetchHistory();
    return () => { historyRequest.current += 1; };
  }, [fetchHistory]);

  // Saat Bahan Mentah dipilih di Step 1 -> Otomatis isi satuan, stok, dan sambungkan ke Step 2 & Step 3
  const handleSelectSource = (mat) => {
    setSelectedSourceMat(mat);
    setSourceSearch(mat.name);
    const defaultUnit = mat.unit || 'kg';
    setSourceUnit(defaultUnit);
    setWasteUnit(defaultUnit);
    setIsWasteManual(false);

    // Otomatis sesuaikan satuan bersih (jika bahan mentah kg, hasil bersih bisa kg atau gr)
    const procObj = PROCESSING_TYPES.find((p) => p.key === processedInto);
    if (procObj?.defaultUnit) {
      setTargetUnit(procObj.defaultUnit);
    } else {
      setTargetUnit(defaultUnit);
    }

    setSourceQty('');
    setExpiryDate('');
  };

  const handleSelectProcessingType = (proc) => {
    setProcessedInto(proc.key);
    setManualTargetOverride(false);
    if (proc.defaultUnit) {
      setTargetUnit(proc.defaultUnit);
    } else if (selectedSourceMat?.unit) {
      setTargetUnit(selectedSourceMat.unit);
    }
    setIsWasteManual(false);
  };

  const handleSelectTarget = (mat) => {
    setSelectedTargetMat(mat);
    setTargetSearch(mat.name);
    if (mat.unit) setTargetUnit(mat.unit);
    if (mat.shelf_life_days && Number(mat.shelf_life_days) > 0) {
      const d = new Date();
      d.setDate(d.getDate() + Number(mat.shelf_life_days));
      setExpiryDate(d.toISOString().split('T')[0]);
    }
  };

  const summary = useMemo(() => {
    const measuredYield = [];
    const residueByUnit = new Map();
    for (const row of history) {
      const batch = prepBatchHistory(row);
      if (batch?.yieldPercent != null) measuredYield.push(Number(batch.yieldPercent));
      const unit = batch?.residueUnit || row.display_waste_unit;
      const qty = Number(batch?.residueQty ?? row.display_waste_qty ?? row.waste_weight);
      if (unit && qty > 0) residueByUnit.set(unit, (residueByUnit.get(unit) || 0) + qty);
    }
    const avg = measuredYield.length ? measuredYield.reduce((sum, value) => sum + value, 0) / measuredYield.length : null;
    return {
      avgYield: avg == null ? 'Tidak tersedia' : `${avg.toFixed(1)}%`,
      residue: [...residueByUnit].map(([unit, qty]) => `${Number(qty.toFixed(4))} ${unit}`).join(' · ') || '0',
    };
  }, [history]);

  const handleReset = () => {
    setSelectedSourceMat(null);
    setSourceSearch('');
    setSourceQty('');
    setPhotoBefore(null);
    setPhotoBeforePreview(null);

    setProcessedInto(PROCESSING_TYPES[0].key);
    setCustomProcessedName('');
    setManualTargetOverride(false);
    setSelectedTargetMat(null);
    setTargetSearch('');
    setTargetQty('');
    setPhotoClean(null);
    setPhotoCleanPreview(null);

    setWasteQty('');
    setIsWasteManual(false);
    setPhotoWaste(null);
    setPhotoWastePreview(null);
    setExtraOutputs([]);
    setNotes('');
    setExpiryDate('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (request.current.busy) return;
    if (!photoBefore || !photoClean) {
      return toast.showError('Lampirkan foto bahan mentah dan hasil olahan.');
    }
    const residue = isWasteManual ? wasteQty : automaticResidueQty;
    if (residue === '') return toast.showError('Isi jumlah ampas atau pilih Set 0 Waste.');
    if (Number(residue) > 0 && !photoWaste) {
      return toast.showError('Lampirkan foto ampas atau gunakan Foto 2 jika difoto bersamaan.');
    }

    request.current.busy = true;
    setLoading(true);
    try {
      const date = request.current.date || todayWIB();
      const payload = buildPrepPayload({
        kind: 'TRIMMING', date, source: sourceMeasurement, outputs: outputMeasurements,
        residueQty: residue, residueUnit: wasteUnit, processedInto, notes,
      }, unitConversionMap);
      const [before, clean, waste] = await Promise.all([
        preparePrepPhoto(photoBefore), preparePrepPhoto(photoClean), preparePrepPhoto(Number(residue) > 0 ? photoWaste : null),
      ]);
      request.current.date = date;
      request.current.key ||= globalThis.crypto.randomUUID();
      const result = await api.recordPrepBatch({
        branchId: activeBranchId, requestKey: request.current.key,
        payload: { ...payload, photo_before: before, photo_clean: clean, photo_waste: waste },
      });

      request.current = { key: null, date: null, busy: true };
      setSavedResult({ result, payload, branch: activeBranchId });
      triggerHaptic('success');
      toast.showSuccess(`Olah bahan ${result.batch_number} tersimpan.`);
      handleReset();
      void refreshData?.();
      void fetchHistory();
    } catch (err) {
      triggerHaptic('error');
      toast.showError(err.message || 'Gagal menyimpan data olah bahan.');
    } finally {
      request.current.busy = false;
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 pb-24" style={{ fontFamily: 'var(--font-sans)' }}>
      {/* Header */}
      <div className="glass-card p-5 md:p-6 rounded-2xl border border-[var(--border)] bg-gradient-to-r from-emerald-50/40 via-teal-50/20 to-blue-50/30">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-extrabold text-[var(--text-primary)]">Olah Bahan</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Catat olahan bahan mentah dan ampas.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchHistory}
              disabled={historyLoading}
              className="btn btn-secondary text-xs px-3 py-2 flex items-center gap-1.5"
            >
              <RefreshCw size={13} className={historyLoading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Top 3 Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
          <div className="p-3.5 bg-white/80 border border-emerald-100 rounded-xl shadow-xs">
            <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">Batch Terbaru</div>
            <div className="text-lg font-extrabold text-[var(--text-primary)] mt-1">{history.length} Batch</div>
          </div>

          <div className="p-3.5 bg-white/80 border border-teal-100 rounded-xl shadow-xs">
            <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">Rata-rata Hasil</div>
            <div className="text-lg font-extrabold text-teal-700 mt-1">{summary.avgYield}</div>
          </div>

          <div className="p-3.5 bg-white/80 border border-amber-100 rounded-xl shadow-xs">
            <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">Total Ampas</div>
            <div className="text-lg font-extrabold text-amber-700 mt-1">{summary.residue}</div>
          </div>
        </div>
      </div>

      {/* Main Dual-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Kolom Kiri: Formulir Terintegrasi (7 Kolom) */}
        <div data-tour="prep-form-section" className="lg:col-span-7 space-y-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* STEP 1: BAHAN MENTAH ASAL (TERINTEGRASI DARI DATA BARANG RAW) */}
            <div className="glass-card p-5 rounded-2xl border border-[var(--border)] bg-white shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <span className="text-xs font-extrabold text-[var(--text-primary)] uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[11px] font-bold">1</span>
                  Bahan Mentah
                </span>
                <span className="text-[11px] font-medium text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                  Stok Raw
                </span>
              </div>


              {/* Pencarian Bahan Mentah */}
              <div className="relative">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-gray-700">Cari Bahan Mentah *</label>
                  <button
                    type="button"
                    onClick={() => openCreateRawModal(sourceSearch, 'RAW_UNTRIMMED')}
                    className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 hover:underline flex items-center gap-1"
                  >
                    <Plus size={12} />
                    <span>Bahan Baru</span>
                  </button>
                </div>
                <div className="relative">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    placeholder="Cari nama bahan mentah..."
                    className="form-control pl-9 w-full text-sm py-2.5"
                    value={sourceSearch}
                    onChange={(e) => {
                      setSelectedSourceMat(null);
                      setSourceSearch(e.target.value);
                    }}
                  />
                  {selectedSourceMat && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSourceMat(null);
                        setSourceSearch('');
                      }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {debouncedSourceSearch.trim().length > 0 && !selectedSourceMat && (
                  <div className="absolute top-full left-0 right-0 z-40 mt-1 bg-white border border-[var(--border)] rounded-xl shadow-2xl max-h-60 overflow-y-auto divide-y divide-gray-100">
                    {sourceSuggestions.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleSelectSource(m)}
                        className="w-full text-left p-3 text-xs hover:bg-emerald-50 cursor-pointer flex justify-between items-center transition-colors"
                      >
                        <span className="grid">
                          <span className="font-semibold text-gray-800">{m.name}</span>
                          {canSeePrices && <span className="text-[10px] text-gray-400">Modal: {formatIDR(m.price || m.cost_per_base_unit || 0)} / {m.unit}</span>}
                        </span>
                        <span className="text-gray-500 font-mono text-[11px] bg-gray-100 px-2 py-0.5 rounded">
                          Stok Resto: {m.qty_resto || 0} {m.unit}
                        </span>
                      </button>
                    ))}

                    <div className="p-3 bg-gray-50 flex items-center justify-between gap-2">
                      <div className="text-xs text-gray-600 truncate">
                        {sourceSuggestions.length === 0 ? (
                          <span>Bahan <strong>"{debouncedSourceSearch}"</strong> belum ada di daftar.</span>
                        ) : (
                          <span>Bahan belum terdaftar?</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => openCreateRawModal(debouncedSourceSearch, 'RAW_UNTRIMMED')}
                        className="btn btn-sm btn-primary text-xs py-1.5 px-3 flex items-center gap-1 font-bold whitespace-nowrap shrink-0"
                      >
                        <Plus size={12} />
                        <span>Tambah Bahan Raw</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Berat Mentah Diambil + Foto 1 */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                <div className="sm:col-span-7 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="prep-source-qty" className="text-xs font-bold text-gray-700">Jumlah bahan asal *</label>
                    {selectedSourceMat && Number(selectedSourceMat.qty_resto) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSourceQty(String(selectedSourceMat.qty_resto));
                          setSourceUnit(selectedSourceMat.unit || 'kg');
                        }}
                        className="text-[11px] font-semibold text-blue-600 hover:underline"
                      >
                        Pakai Semua ({selectedSourceMat.qty_resto} {selectedSourceMat.unit})
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2 items-center">
                    <input
                      id="prep-source-qty"
                      type="number"
                      step="any"
                      min="0"
                      required
                      placeholder="0.00"
                      className="form-control flex-1 text-sm py-2 font-bold font-mono text-blue-700"
                      style={{ flex: '1 1 0%', minWidth: '120px', width: 'auto' }}
                      value={sourceQty}
                      onChange={(e) => setSourceQty(e.target.value)}
                    />
                    <select
                      aria-label="Satuan bahan asal"
                      className="form-control w-24 text-xs font-bold"
                      style={{ width: '96px', flex: '0 0 96px' }}
                      value={sourceUnit}
                      onChange={(e) => {
                        setSourceUnit(e.target.value);
                        setWasteUnit(e.target.value);
                      }}
                    >
                      {unitsForPrep(selectedSourceMat?.unit).map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                </div>

                {/* Foto 1: Bahan Mentah di Timbangan */}
                <div className="sm:col-span-5">
                  <label className="text-xs font-bold text-gray-700 block mb-1.5">Foto Berat Kotor *</label>
                  <div className="relative border-2 border-dashed border-[var(--border)] rounded-xl h-[42px] flex items-center justify-center overflow-hidden bg-gray-50 hover:bg-gray-100 transition-colors">
                    {photoBeforePreview ? (
                      <div className="relative w-full h-full flex items-center justify-between px-3 bg-blue-50/50">
                        <span className="text-xs font-semibold text-blue-700 flex items-center gap-1.5 truncate">
                          <Check size={14} className="text-blue-600 shrink-0" /> Foto Siap
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoBefore(null);
                            setPhotoBeforePreview(null);
                          }}
                          className="p-1 text-gray-400 hover:text-red-500 z-10"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5 cursor-pointer">
                        <Camera size={14} className="text-blue-600" /> Ambil Foto
                      </span>
                    )}
                    <input
                      type="file"
                      aria-label="Foto bahan asal"
                      accept="image/*"
                      capture="environment"
                      className="absolute inset-0 opacity-0 cursor-pointer"
                      onChange={(e) => {
                        if (e.target.files[0]) {
                          setPhotoBefore(e.target.files[0]);
                          setPhotoBeforePreview(URL.createObjectURL(e.target.files[0]));
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Separator */}
            <div className="flex items-center justify-center -my-2 text-[var(--text-muted)] gap-2">
              <div className="h-px bg-gray-200 flex-1" />
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-widest">
                Otomatis Diolah Menjadi
              </span>
              <div className="h-px bg-gray-200 flex-1" />
            </div>

            {/* STEP 2: HASIL BERSIH, DIOLAH MENJADI APA, & FOTO BERAT BERSIH */}
            <div className="glass-card p-5 rounded-2xl border border-emerald-200/80 bg-white shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <span className="text-xs font-extrabold text-[var(--text-primary)] uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-[11px] font-bold">2</span>
                  Hasil Olahan
                </span>
                <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                  Otomatis
                </span>
              </div>

              {/* Pilihan Diolah Menjadi Apa */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-700">Jenis Olahan *</label>
                  <button
                    type="button"
                    onClick={() => setManualTargetOverride((prev) => !prev)}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline"
                  >
                    {manualTargetOverride ? 'Pakai Nama Otomatis' : 'Pilih dari Daftar Bahan'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PROCESSING_TYPES.map((proc) => {
                    const isSelected = !manualTargetOverride && processedInto === proc.key;
                    return (
                      <button
                        key={proc.key}
                        type="button"
                        onClick={() => handleSelectProcessingType(proc)}
                        className={`text-xs px-3 py-1.5 rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-600 text-white border-emerald-600 font-bold shadow-xs'
                            : 'bg-gray-50 hover:bg-emerald-50 text-gray-700 border-gray-200 font-medium'
                        }`}
                      >
                        {proc.label}
                      </button>
                    );
                  })}
                </div>

                {/* Preview Hasil Olahan Otomatis */}
                {!manualTargetOverride ? (
                  <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-emerald-800 font-semibold">
                        Item Hasil Bersih:
                      </div>
                      <div className="text-sm font-extrabold text-emerald-950 mt-0.5">
                        {selectedTargetMat?.name || autoTargetMaterialName || 'Pilih bahan asal'}
                      </div>
                      {creatingMainOutput && <p className="m-0 text-xs">Bahan baru akan terdaftar saat batch disimpan. Stok disimpan dalam gram, mL, atau pcs.</p>}
                    </div>
                    {selectedSourceMat && (
                      <input
                        type="text"
                        placeholder="Cari nama bahan yang sudah terdaftar"
                        className="form-control text-xs py-1.5 px-2.5 bg-white sm:w-56"
                        value={customProcessedName}
                        onChange={(e) => setCustomProcessedName(e.target.value)}
                      />
                    )}
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="Cari bahan hasil olahan..."
                      className="form-control text-xs py-2 w-full"
                      value={targetSearch}
                      onChange={(e) => {
                        setSelectedTargetMat(null);
                        setTargetSearch(e.target.value);
                      }}
                    />
                    {targetSuggestions.length > 0 && !selectedTargetMat && (
                      <div className="absolute top-full left-0 right-0 z-40 mt-1 bg-white border border-[var(--border)] rounded-xl shadow-2xl max-h-52 overflow-y-auto divide-y divide-gray-100">
                        {targetSuggestions.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleSelectTarget(m)}
                            className="w-full text-left p-2.5 text-xs hover:bg-emerald-50 cursor-pointer flex justify-between items-center"
                          >
                            <span className="font-semibold text-gray-800">{m.name}</span>
                            <span className="text-[11px] font-mono text-gray-500">Stok: {m.qty_resto || 0} {m.unit}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Input Berat Bersih + Foto 2 */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                <div className="sm:col-span-7">
                  <label htmlFor="prep-target-qty" className="text-xs font-bold text-gray-700 block mb-1.5">
                    Jumlah hasil utama *
                  </label>
                  <div className="flex gap-2 items-center">
                    <input
                      id="prep-target-qty"
                      type="number"
                      step="any"
                      min="0"
                      required
                      placeholder="0.00"
                      className="form-control flex-1 text-sm py-2 font-bold font-mono text-emerald-700"
                      style={{ flex: '1 1 0%', minWidth: '120px', width: 'auto' }}
                      value={targetQty}
                      onChange={(e) => {
                        setTargetQty(e.target.value);
                      }}
                    />
                    <select
                      aria-label="Satuan hasil utama"
                      className="form-control w-24 text-xs font-bold"
                      style={{ width: '96px', flex: '0 0 96px' }}
                      value={targetUnit}
                      onChange={(e) => {
                        setTargetUnit(e.target.value);
                      }}
                    >
                      {unitsForPrep(selectedTargetMat?.unit).map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                </div>

                {/* Foto 2 */}
                <div className="sm:col-span-5">
                  <label className="text-xs font-bold text-emerald-800 block mb-1.5">
                    Foto Berat Bersih *
                  </label>
                  <div className="relative border-2 border-dashed border-emerald-300 rounded-xl h-[42px] flex items-center justify-center overflow-hidden bg-emerald-50/30 hover:bg-emerald-50/70 transition-colors">
                    {photoCleanPreview ? (
                      <div className="relative w-full h-full flex items-center justify-between px-3 bg-emerald-50">
                        <span className="text-xs font-semibold text-emerald-800 flex items-center gap-1.5 truncate">
                          <Check size={14} className="text-emerald-600 shrink-0" /> Foto Siap
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoClean(null);
                            setPhotoCleanPreview(null);
                          }}
                          className="p-1 text-gray-400 hover:text-red-500 z-10"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5 cursor-pointer">
                        <Camera size={14} /> Ambil Foto
                      </span>
                    )}
                    <input
                      type="file"
                      aria-label="Foto hasil olahan"
                      accept="image/*"
                      capture="environment"
                      className="absolute inset-0 opacity-0 cursor-pointer"
                      onChange={(e) => {
                        if (e.target.files[0]) {
                          setPhotoClean(e.target.files[0]);
                          setPhotoCleanPreview(URL.createObjectURL(e.target.files[0]));
                        }
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Ringkasan Instan Hasil Bersih & Ampas Otomatis */}
              {parseFloat(sourceQty) > 0 && parseFloat(targetQty) > 0 && (
                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <div className="text-[10px] font-semibold text-gray-500 uppercase">Berat Mentah</div>
                    <div className="text-xs font-extrabold font-mono text-blue-700 mt-0.5">
                      {sourceQty} {sourceUnit}
                    </div>
                  </div>
                  <div className="border-x border-gray-200">
                    <div className="text-[10px] font-semibold text-emerald-700 uppercase">Hasil utama</div>
                    <div className="text-xs font-extrabold font-mono text-emerald-700 mt-0.5">
                      {targetQty} {targetUnit}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold text-red-600 uppercase">Ampas</div>
                    <div className="text-xs font-extrabold font-mono text-red-600 mt-0.5">
                      {wasteQty === '' ? 'Belum diisi' : `${wasteQty} ${wasteUnit}`}
                    </div>
                  </div>
                </div>
              )}

              {/* Multi-Output: Tambah Hasil Olahan Lain (opsional, untuk pemecahan 1 bahan -> 2+ hasil) */}
              <div className="pt-3 border-t border-[var(--border)]/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-gray-700">Hasil Olahan Tambahan (Opsional)</span>
                    <p className="text-[11px] text-[var(--text-muted)] m-0">Tambahkan jika 1 bahan induk menghasilkan lebih dari 1 bahan jadi (misal air &amp; daging buah).</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExtraOutputs(prev => [...prev, { id: globalThis.crypto.randomUUID(), materialId: '', name: '', qty: '', unit: '', expiryDate: '' }])}
                    className="btn btn-secondary text-xs font-semibold px-2.5 py-1.5 whitespace-nowrap shrink-0"
                  >
                    + Tambah Hasil
                  </button>
                </div>
                {extraOutputs.length > 0 && (
                  <div className="space-y-2">
                    {extraOutputs.map((row, idx) => (
                      <div key={row.id} className="grid grid-cols-12 gap-2 items-center bg-slate-50/80 p-2 rounded-xl border border-slate-200">
                        <select
                          className="form-control col-span-5 text-xs py-1.5"
                          value={row.materialId}
                          aria-label={`Bahan hasil ke-${idx + 2}`}
                          required
                          onChange={(event) => {
                            const materialId = event.target.value;
                            const output = materials.find(material => String(material.id) === materialId);
                            setExtraOutputs(prev => prev.map(r => r.id === row.id
                              ? { ...r, materialId, unit: output?.unit || '', expiryDate: '' } : r));
                          }}
                        >
                          <option value="">Pilih bahan</option>
                          <option value={NEW_PREP_MATERIAL}>Daftarkan bahan baru</option>
                          {materials.filter(m => m.id !== selectedSourceMat?.id && m.id !== selectedTargetMat?.id)
                            .map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          className="form-control col-span-3 text-xs py-1.5 font-mono"
                          placeholder="Qty"
                          aria-label={`Jumlah hasil ke-${idx + 2}`}
                          value={row.qty}
                          onChange={(e) => setExtraOutputs(prev => prev.map(r => r.id === row.id ? { ...r, qty: e.target.value } : r))}
                        />
                        <input
                          type="text"
                          list="bv-prep-units"
                          className="form-control col-span-3 text-xs py-1.5"
                          placeholder="Satuan"
                          aria-label={`Satuan hasil ke-${idx + 2}`}
                          value={row.unit}
                          onChange={(e) => setExtraOutputs(prev => prev.map(r => r.id === row.id ? { ...r, unit: e.target.value } : r))}
                        />
                        <button
                          type="button"
                          onClick={() => setExtraOutputs(prev => prev.filter(r => r.id !== row.id))}
                          className="col-span-1 text-xs font-bold text-rose-600 hover:text-rose-800 py-1 cursor-pointer"
                          aria-label="Hapus baris hasil"
                        >
                          ×
                        </button>
                        {row.materialId === NEW_PREP_MATERIAL && (
                          <input className="form-control col-span-12 text-xs" required
                            aria-label={`Nama bahan hasil ke-${idx + 2}`} placeholder="Nama bahan baru" value={row.name}
                            onChange={event => setExtraOutputs(prev => prev.map(r => r.id === row.id
                              ? { ...r, name: event.target.value } : r))} />
                        )}
                        {(outputMeasurements[idx + 1]?.material?.expiry_tracking_enabled || row.materialId === NEW_PREP_MATERIAL) && (
                          <label className="col-span-12 text-xs">
                            Kedaluwarsa hasil ke-{idx + 2}
                            <input type="date" className="form-control mt-1"
                              required={Boolean(outputMeasurements[idx + 1]?.material?.expiry_tracking_enabled)} value={row.expiryDate}
                              onChange={event => setExtraOutputs(prev => prev.map(r => r.id === row.id
                                ? { ...r, expiryDate: event.target.value } : r))} />
                          </label>
                        )}
                      </div>
                    ))}
                    <datalist id="bv-prep-units">
                      <option value="kg" />
                      <option value="gr" />
                      <option value="L" />
                      <option value="ml" />
                      <option value="pcs" />
                      <option value="porsi" />
                      <option value="btl" />
                      <option value="pack" />
                    </datalist>
                  </div>
                )}
              </div>

              {(targetMaterial?.expiry_tracking_enabled || creatingMainOutput) && (
              <div className="pt-3 border-t border-[var(--border)]/60 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-700">
                    Tanggal Kedaluwarsa Hasil Olahan {creatingMainOutput ? '(opsional)' : '(wajib)'}
                  </label>
                  {expiryFefo && (
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      Masa simpan: {expiryFefo.days} hari lagi
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <div className="sm:col-span-5">
                    <input
                      type="date"
                      aria-label="Tanggal kedaluwarsa hasil utama"
                      className="form-control w-full text-xs py-1.5 font-medium font-mono"
                      value={expiryDate}
                      min={todayWIB()}
                      required={Boolean(targetMaterial?.expiry_tracking_enabled)}
                      onChange={(e) => setExpiryDate(e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-7 flex flex-wrap gap-1">
                    {[
                      { label: '+1 Hari', days: 1 },
                      { label: '+3 Hari', days: 3 },
                      { label: '+7 Hari', days: 7 },
                      { label: '+14 Hari', days: 14 },
                      { label: '+30 Hari', days: 30 }
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() => {
                          const d = new Date();
                          d.setDate(d.getDate() + preset.days);
                          setExpiryDate(d.toISOString().split('T')[0]);
                        }}
                        className="text-[11px] px-2 py-1 rounded-md bg-gray-100 hover:bg-emerald-50 hover:text-emerald-700 text-gray-600 font-medium transition-colors border border-gray-200"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              )}
            </div>

            {/* STEP 3: AMPAS / WASTE OTOMATIS & TINGGAL BUKTI FOTO */}
            <div className="glass-card p-5 rounded-2xl border border-red-200/60 bg-red-50/20 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-red-200/40 pb-3">
                <span className="text-xs font-extrabold text-red-700 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-red-100 text-red-700 flex items-center justify-center text-[11px] font-bold">3</span>
                  Ampas & Susut
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { setIsWasteManual(true); setWasteQty('0'); setPhotoWaste(null); setPhotoWastePreview(null); }}
                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border cursor-pointer transition-colors ${
                      wasteQty === '0'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50'
                    }`}
                  >
                    {wasteQty === '0' ? 'Tanpa ampas' : 'Set 0 Waste'}
                  </button>
                  <span className="text-[11px] font-medium text-red-600 bg-red-100/60 px-2 py-0.5 rounded-full">
                    {isWasteManual ? 'Manual' : 'Otomatis'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                <div className="sm:col-span-7">
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="prep-residue-qty" className="text-xs font-bold text-gray-700">Jumlah ampas</label>
                    {isWasteManual && (
                      <button
                        type="button"
                        onClick={() => setIsWasteManual(false)}
                        className="text-[11px] font-semibold text-red-600 hover:underline"
                      >
                        Hitung Otomatis
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2 items-center">
                    <input
                      id="prep-residue-qty"
                      type="number"
                      step="any"
                      min="0"
                      placeholder="Otomatis..."
                      className="form-control flex-1 text-sm py-2 font-bold font-mono text-red-600 bg-white"
                      style={{ flex: '1 1 0%', minWidth: '120px', width: 'auto' }}
                      value={wasteQty}
                      onChange={(e) => {
                        setIsWasteManual(true);
                        setWasteQty(e.target.value);
                      }}
                    />
                    <select
                      aria-label="Satuan ampas"
                      className="form-control w-24 text-xs font-bold"
                      style={{ width: '96px', flex: '0 0 96px' }}
                      value={wasteUnit}
                      onChange={(e) => {
                        setWasteUnit(e.target.value);
                      }}
                    >
                      {unitsForPrep(selectedSourceMat?.unit).map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                </div>

                {/* Foto 3: Bukti Ampas */}
                <div className="sm:col-span-5">
{Number(wasteQty || 0) > 0 ? (
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-red-700">Foto Ampas *</label>
                    {photoClean && !photoWaste && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoWaste(photoClean);
                          setPhotoWastePreview(photoCleanPreview);
                        }}
                        className="text-[10px] font-semibold text-red-600 hover:underline"
                      >
                        Pakai Foto 2
                      </button>
                    )}
                  </div>
) : (
  <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 font-medium">
    0 Waste aktif: foto ampas tidak diperlukan dan tidak masuk ke Berita Acara Waste.
  </div>
)}
                  <div className="relative border-2 border-dashed border-red-300 rounded-xl h-[42px] flex items-center justify-center overflow-hidden bg-white hover:bg-red-50/50 transition-colors">
                    {photoWastePreview ? (
                      <div className="relative w-full h-full flex items-center justify-between px-3 bg-red-50/50">
                        <span className="text-xs font-semibold text-red-700 flex items-center gap-1.5 truncate">
                          <Check size={14} className="text-red-600 shrink-0" /> Foto Siap
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoWaste(null);
                            setPhotoWastePreview(null);
                          }}
                          className="p-1 text-gray-400 hover:text-red-500 z-10"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-red-600 flex items-center gap-1.5 cursor-pointer">
                        <Camera size={14} /> Ambil Foto
                      </span>
                    )}
                    <input
                      type="file"
                        aria-label="Foto ampas"
                      accept="image/*"
                      capture="environment"
                      className="absolute inset-0 opacity-0 cursor-pointer"
                      onChange={(e) => {
                        if (e.target.files[0]) {
                          setPhotoWaste(e.target.files[0]);
                          setPhotoWastePreview(URL.createObjectURL(e.target.files[0]));
                        }
                      }}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1.5">Catatan (Opsional)</label>
                <input
                  type="text"
                  placeholder="Catatan tambahan..."
                  className="form-control w-full text-xs py-2"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full btn btn-primary py-3.5 justify-center font-extrabold text-sm rounded-xl shadow-lg shadow-emerald-600/25 active:scale-[0.98] transition-all disabled:opacity-50 h-[48px]"
            >
              {loading ? (
                <span className="flex items-center gap-2">
                  <RefreshCw size={16} className="animate-spin" /> Menyimpan...
                </span>
              ) : (
                <span>Simpan Hasil Olahan</span>
              )}
            </button>
          </form>
        </div>

        {/* Kolom Kanan: Ringkasan Rendemen, HPP & Pratinjau 3 Foto Bukti (5 Kolom) */}
        <div data-tour="prep-history-section" className="lg:col-span-5 space-y-4">
          <div className="glass-card p-5 rounded-2xl border border-[var(--border)] bg-white shadow-xs space-y-5 sticky top-20">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="font-extrabold text-sm text-[var(--text-primary)]">
                Ringkasan Hasil & HPP
              </h3>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                Otomatis
              </span>
            </div>

            <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-2">
              <p className="m-0">Bahan asal <strong>{sourceQty || '—'} {sourceUnit}</strong></p>
              {outputMeasurements.map((output, index) => (
                <p className="m-0" key={index}>
                  {output.material?.name || `Hasil ke-${index + 1}`} <strong>{output.qty || '—'} {output.unit}</strong>
                </p>
              ))}
              <p className="m-0">
                {yieldPreview
                  ? `Perkiraan rendemen ${yieldPreview.percent.toFixed(1)}%`
                  : 'Rendemen tersedia jika bahan asal dan semua hasil dapat dibandingkan dalam satu satuan ukur.'}
              </p>
              {canSeePrices && <p className="m-0 text-sm">HPP per satuan stok dihitung saat batch tersimpan.</p>}
            </div>
            {savedResult && savedResult.branch === activeBranchId && (
              <SavedPrepResult result={savedResult.result} payload={savedResult.payload} showCost={canSeePrices} />
            )}


            {/* Status 3 Bukti Foto */}
            <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-200/80 space-y-2">
              <div className="text-xs font-bold text-gray-800">Bukti Foto Timbangan:</div>
              <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className={`p-2 rounded-lg border ${photoBefore ? 'bg-blue-50 border-blue-200 text-blue-800 font-bold' : 'bg-white border-gray-200 text-gray-400'}`}>
                  1. Mentah {photoBefore ? '✓' : 'Belum'}
                </div>
                <div className={`p-2 rounded-lg border ${photoClean ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-bold' : 'bg-white border-gray-200 text-gray-400'}`}>
                  2. Bersih {photoClean ? '✓' : 'Belum'}
                </div>
                <div className={`p-2 rounded-lg border ${(photoWaste || photoClean) ? 'bg-red-50 border-red-200 text-red-800 font-bold' : 'bg-white border-gray-200 text-gray-400'}`}>
                  3. Ampas {Number(wasteQty || 0) <= 0 ? '0 Waste' : (photoWaste ? '✓' : 'Belum')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Section: Riwayat Olahan Hari Ini */}
      <div className="glass-card rounded-2xl border border-[var(--border)] overflow-hidden bg-white shadow-xs">
        <div className="p-4 md:p-5 border-b border-[var(--border)] bg-gray-50/60 flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="font-extrabold text-base text-[var(--text-primary)]">
              Riwayat Olah Bahan
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Catatan olahan, ampas, dan foto.
            </p>
          </div>
          <span className="text-xs font-bold bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full">
            {history.length} Batch
          </span>
        </div>

        {historyLoading ? (
          <div className="p-12 text-center text-sm text-[var(--text-muted)] flex flex-col items-center justify-center gap-2">
            <RefreshCw size={24} className="animate-spin text-emerald-600" />
            <span>Memuat riwayat olahan bahan...</span>
          </div>
        ) : historyError ? (
          <p className="p-4" role="alert">Riwayat olah bahan gagal dimuat. Tekan Refresh untuk mencoba lagi.</p>
        ) : history.length === 0 ? (
          <div className="p-12 text-center text-sm text-[var(--text-muted)]">
            <p className="font-semibold text-gray-600">Belum ada bahan diolah hari ini</p>
            <p className="text-xs text-gray-400 mt-1">Pilih bahan mentah di atas, masukkan berat bersihnya, dan lampirkan foto timbangan.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 font-bold uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-3 px-4">No & Batch</th>
                  <th className="py-3 px-4">Waktu</th>
                  <th className="py-3 px-4">Bahan Mentah (Input)</th>
                  <th className="py-3 px-4">Diolah Menjadi Apa</th>
                  <th className="py-3 px-4">Jumlah Hasil</th>
                  <th className="py-3 px-4">Ampas (Waste)</th>
                  <th className="py-3 px-4">Rendemen</th>
                  <th className="py-3 px-4 text-center">Bukti Foto (Mentah / Bersih / Ampas)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
                {history.map((h, idx) => {
                  const gross = parseFloat(h.gross_weight) || 0;
                  const clean = parseFloat(h.clean_weight) || 0;
                  const batch = prepBatchHistory(h);
                  const yieldRate = batch?.yieldPercent == null ? null : Number(batch.yieldPercent);
                  const dateStr = batch?.date || (h.created_at
                    ? new Date(h.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : '—');

                  return (
                    <tr key={h.id || idx} className="hover:bg-gray-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-gray-900">
                        <span className="text-gray-400 mr-2">#{idx + 1}</span>
                        {h.batch_number || `BATCH-${h.id}`}
                      </td>
                      <td className="py-3.5 px-4 text-gray-500">
                        {dateStr}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-gray-900">{batch?.sourceName || h.materials?.name || `Material #${h.material_id}`}</div>
                        <div className="font-mono text-[11px] text-blue-700 font-semibold">
                          {batch?.sourceQty ?? h.display_source_qty ?? gross} {batch?.sourceUnit || h.display_source_unit || h.materials?.unit || '—'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-emerald-900">{batch?.outputs.map(output => output.name).join(', ') || h.target_mat_name || 'Hasil olahan'}</div>
                        <div className="text-[10px] text-emerald-700 font-semibold">{h.prep_data?.request_payload?.processed_into || h.processed_into}</div>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-700">
                        {batch ? batch.outputs.map((output, slot) => (
                          <div key={slot}>{output.qty} {output.unit} · masuk {output.stockQty} {output.stockUnit}</div>
                        )) : `${h.display_target_qty ?? clean} ${h.display_target_unit || h.materials?.unit || '—'}`}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold text-red-600">
                        {batch
                          ? `${batch.residueQty ?? 0} ${batch.residueUnit || ''}`
                          : `${h.display_waste_qty ?? h.waste_weight ?? 0} ${h.display_waste_unit || ''}`}
                      </td>
                      <td className="py-3.5 px-4">
                        {yieldRate == null ? 'Tidak tersedia' : `${yieldRate.toFixed(1)}%`}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {h.gross_photo_url && (
                            <button
                              type="button"
                              onClick={() => setSelectedPhotoModal({ title: 'Foto 1: Bahan Mentah di Timbangan', url: h.gross_photo_url })}
                              className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-bold flex items-center gap-1"
                            >
                              <Eye size={11} /> Mentah
                            </button>
                          )}
                          {h.clean_photo_url && (
                            <button
                              type="button"
                              onClick={() => setSelectedPhotoModal({ title: `Foto 2: Berat Bersih (${h.target_mat_name || 'Hasil Olahan'})`, url: h.clean_photo_url })}
                              className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold flex items-center gap-1"
                            >
                              <Eye size={11} /> Bersih
                            </button>
                          )}
                          {h.waste_photo_url && (
                            <button
                              type="button"
                              onClick={() => setSelectedPhotoModal({ title: 'Foto 3: Bukti Ampas / Waste', url: h.waste_photo_url })}
                              className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 text-[10px] font-bold flex items-center gap-1"
                            >
                              <Eye size={11} /> Ampas
                            </button>
                          )}
                          {!h.gross_photo_url && !h.clean_photo_url && !h.waste_photo_url && (
                            <span className="text-gray-300">-</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal View Photo */}
      {selectedPhotoModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl space-y-3 p-4">
            <div className="flex justify-between items-center border-b pb-2">
              <h4 className="font-bold text-sm text-gray-800">{selectedPhotoModal.title}</h4>
              <button
                type="button"
                onClick={() => setSelectedPhotoModal(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>
            <div className="rounded-xl overflow-hidden bg-gray-100 aspect-video flex items-center justify-center">
              <img
                src={selectedPhotoModal.url}
                alt="Bukti Foto"
                className="w-full h-full object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah Bahan Baru (Opsional jika bahan belum pernah ada di Raw) */}
      {showCreateRawModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-[var(--border)]">
            <div className="p-4 md:p-5 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
              <div>
                <h4 className="font-bold text-base text-gray-900">Tambah Bahan Mentah</h4>
                <p className="text-xs text-gray-500 mt-0.5">
                  Daftarkan bahan mentah baru.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateRawModal(false)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateRawMaterial} className="p-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Nama Bahan *</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Jeruk Peras..."
                  className="form-control w-full text-sm py-2"
                  value={newRawMat.name}
                  onChange={(e) => setNewRawMat({ ...newRawMat, name: e.target.value })}
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Kategori</label>
                  <select
                    className="form-control w-full text-xs py-2"
                    value={newRawMat.category}
                    onChange={(e) => setNewRawMat({ ...newRawMat, category: e.target.value })}
                  >
                    {OFFICIAL_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Satuan *</label>
                  <select
                    className="form-control w-full text-xs py-2 font-bold"
                    value={newRawMat.unit}
                    onChange={(e) => setNewRawMat({ ...newRawMat, unit: e.target.value })}
                  >
                    {COMMON_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Harga Modal (Rp) *</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="25000"
                    className="form-control w-full text-xs py-2 font-mono"
                    value={newRawMat.price}
                    onChange={(e) => setNewRawMat({ ...newRawMat, price: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Stok Awal Resto</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="0"
                    className="form-control w-full text-xs py-2 font-mono"
                    value={newRawMat.qty_resto}
                    onChange={(e) => setNewRawMat({ ...newRawMat, qty_resto: e.target.value })}
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateRawModal(false)}
                  disabled={creatingRawMat}
                  className="btn btn-secondary text-xs px-4 py-2"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creatingRawMat}
                  className="btn btn-primary text-xs px-4 py-2 font-bold"
                >
                  {creatingRawMat ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
