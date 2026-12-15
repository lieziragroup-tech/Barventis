import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Upload, FileSpreadsheet, CheckCircle,
  Calendar, Database, ShieldAlert, X, AlertTriangle, Sparkles, Check, CheckCheck
} from 'lucide-react';
import { findBestMatch, isLikelyAddonOrFree } from '../../utils/fuzzyMatch';
import { api } from '../../services/api';
import { useData } from '../../contexts/DataContext';
import { useAuth } from '../../contexts/AuthContext';
import { resolveDashboardRole, canUploadEsbSales } from '../../services/modules/roleBoundaryUtils';
import { formatIDR } from '../../services/costUtils';
import { esbMenuKey, esbTargetLookup, esbTargets } from '../../services/modules/esbImport';

let _XLSX;
const getXLSX = async () => { if (!_XLSX) _XLSX = await import('xlsx'); return _XLSX; };
let _confetti;
const getConfetti = async () => { if (!_confetti) _confetti = (await import('canvas-confetti')).default; return _confetti; };

async function getLegacyFileHash(filename, sales) {
  const legacyShape = sales.map(({ source_category: _sourceCategory, ...legacyRow }) => legacyRow);
  const bytes = new TextEncoder().encode(filename + JSON.stringify(legacyShape));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return 'sha256-' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function useDebouncedValue(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function RecipeCombobox({ recipes, materials, value, onSelect, placeholder }) {
  const [query, setQuery] = useState(value || '');
  const [open, setOpen] = useState(false);
  const [hoverIdx, setHoverIdx] = useState(-1);
  const wrapRef = useRef(null);
  const debouncedQuery = useDebouncedValue(query, 250);

  // eslint-disable-next-line
  useEffect(() => { setQuery(value || ''); }, [value]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const allTargets = useMemo(() => esbTargets(recipes, materials), [recipes, materials]);

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const base = q ? allTargets.filter(t => t.name.toLowerCase().includes(q)) : allTargets;
    return base.slice(0, 30);
  }, [allTargets, debouncedQuery]);

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-block', width: '200px', marginLeft: '8px', verticalAlign: 'top' }}>
      <input
        type="text"
        className="form-control"
        style={{ width: '100%', padding: '6px 8px', fontSize: '0.8rem', height: 'auto' }}
        value={query}
        placeholder={placeholder || 'Cari resep atau bahan...'}
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
      />
      {open && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 30,
          maxHeight: '220px', overflowY: 'auto', marginTop: '4px', textAlign: 'left',
          background: 'var(--bg-secondary)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)', boxShadow: '0 8px 24px rgba(0,0,0,0.25)'
        }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '8px 10px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>Tidak ada yang cocok</div>
          ) : filtered.map((t, idx) => (
            <div
              key={t.kind + ':' + t.id}
              onClick={() => { onSelect(t); setQuery(t.name); setOpen(false); }}
              onMouseEnter={() => setHoverIdx(idx)}
              style={{
                padding: '8px 10px', fontSize: '0.8rem', cursor: 'pointer', color: 'var(--text-primary)',
                background: hoverIdx === idx ? 'var(--bg-tertiary)' : 'transparent',
                display: 'flex', justifyContent: 'space-between', gap: '8px'
              }}
            >
              <span>{t.name} <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>({t.category})</span></span>
              <span style={{
                fontSize: '0.65rem', fontWeight: 700, padding: '1px 6px', borderRadius: '999px',
                background: t.kind === 'material' ? 'rgba(16,185,129,0.15)' : 'rgba(99,102,241,0.15)',
                color: t.kind === 'material' ? 'var(--success)' : 'var(--accent)', flexShrink: 0
              }}>{t.kind === 'material' ? 'Bahan' : 'Resep'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PosUpload() {
  const { activeUser } = useAuth();
  const canUploadEsb = canUploadEsbSales(resolveDashboardRole(activeUser));

  const { recipes, stock, refreshData, activeBranch } = useData();
  const materials = stock;
  const candidateTargets = useMemo(() => esbTargets(recipes, materials), [recipes, materials]);
  const lookupTarget = useMemo(() => esbTargetLookup(recipes, materials), [recipes, materials]);
  const navigate = useNavigate();
  const location = useLocation();
  const recipesPath = '/dashboard/pricing-cogs?tab=cogs-all';
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [parsedData, setParsedData] = useState(null);
  const [uploadStatus, setUploadStatus] = useState(null);
  const [duplicateInfo, setDuplicateInfo] = useState(null);
  const [activeTab, setActiveTab] = useState('summary');
  const [searchMenu, setSearchMenu] = useState('');
  const [missingMenuMappings, setMissingMenuMappings] = useState({});
  const [categories, setCategories] = useState([]);
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [pendingRecipeReview, setPendingRecipeReview] = useState([]);
  const fileInputRef = useRef(null);

  const categoryOptions = useMemo(() => {
    const set = new Set(['Lainnya']);
    categories.forEach(c => c && set.add(c));
    recipes.forEach(r => r.category && set.add(r.category));
    return Array.from(set);
  }, [categories, recipes]);

  // Derived state untuk summary dinamis
  const filteredSales = React.useMemo(() => {
    if (!parsedData) return [];
    return parsedData.sales.filter(s => selectedCategories.includes(s.category));
  }, [parsedData, selectedCategories]);

  const summaryStats = React.useMemo(() => {
    let tQty = 0;
    let tRev = 0;
    const uniq = new Set();
    filteredSales.forEach(s => {
      tQty += s.qty;
      tRev += s.total;
      uniq.add(esbMenuKey(s));
    });

    // Filter missing menus based on selected categories
    const activeMissing = parsedData ? parsedData.missingMenus.filter(m => selectedCategories.includes(m.category)) : [];

    return { totalQty: tQty, totalRevenue: tRev, uniqueMenus: uniq.size, missingMenus: activeMissing };
  }, [filteredSales, parsedData, selectedCategories]);

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true);
    else if (e.type === 'dragleave') setDragActive(false);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileParsing(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = async (e) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      handleFileParsing(e.target.files[0]);
    }
  };

  const handleFileParsing = async (file) => {
    if (!canUploadEsb) return;
    setLoading(true);
    setUploadStatus(null);
    try {
      const XLSX = await getXLSX();
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

      if (jsonData.length < 10) throw new Error("File ESB tidak valid atau kosong.");

      // ESB usually has header around row 9 or 10. Let's find "Menu Name"
      let headerRowIdx = -1;
      let colName = -1;
      let colQty = -1;
      let colTotal = -1;
      let colDate = -1;
      let colCode = -1;
      let colCategory = -1;
      let colType = -1;

      for (let i = 0; i < Math.min(20, jsonData.length); i++) {
        const row = jsonData[i];
        if (!row) continue;
        const lowerRow = row.map(c => String(c || '').toLowerCase().trim());

        if (lowerRow.includes('menu name') && lowerRow.includes('qty')) {
          headerRowIdx = i;
          colName = lowerRow.indexOf('menu name');
          colQty = lowerRow.indexOf('qty');

          // REQ-SH-06: Wajib prioritaskan kolom 'Subtotal' ESB (sebelum Service Charge & Pajak PB1, setelah diskon)
          if (lowerRow.includes('subtotal')) colTotal = lowerRow.indexOf('subtotal');
          else if (lowerRow.includes('sub total')) colTotal = lowerRow.indexOf('sub total');
          else if (lowerRow.includes('net sales')) colTotal = lowerRow.indexOf('net sales');
          else if (lowerRow.includes('total')) colTotal = lowerRow.indexOf('total');

          if (lowerRow.includes('sales date')) colDate = lowerRow.indexOf('sales date');
          if (lowerRow.includes('menu code')) colCode = lowerRow.indexOf('menu code');
          if (lowerRow.includes('category')) colCategory = lowerRow.indexOf('category');
          else if (lowerRow.includes('kategori')) colCategory = lowerRow.indexOf('kategori');
          else if (lowerRow.includes('menu category')) colCategory = lowerRow.indexOf('menu category');

          if (lowerRow.includes('type')) colType = lowerRow.indexOf('type');
          else if (lowerRow.includes('item type')) colType = lowerRow.indexOf('item type');
          else if (lowerRow.includes('tipe')) colType = lowerRow.indexOf('tipe');

          break;
        }
      }

      if (headerRowIdx === -1 || colName === -1 || colQty === -1) {
        throw new Error("Format tidak dikenali sebagai ESB. Kolom 'Menu Name' atau 'Qty' tidak ditemukan.");
      }
      if (colDate === -1 || colTotal === -1) {
        throw new Error('File ESB perlu memuat tanggal penjualan dan subtotal.');
      }

      let totalQty = 0;
      let totalRevenue = 0;
      const salesRows = [];
      const menuAggr = new Map();

      let sampleDate = null;

      // FIX: banyak template ESB (mis. "Penjualan Beverage (ESB).xlsx") sudah
      // di-export per jenis oleh software kasir, jadi file-nya sendiri TIDAK
      // punya kolom Category/Kategori sama sekali (colCategory === -1). Kalau
      // dibiarkan, semua baris jatuh ke satu bucket generik "Lainnya" dan chip
      // filter kategori jadi nggak berguna (cuma 1 opsi, bukan Minuman/Makanan).
      // Fallback: kalau file tidak menyediakan kategori untuk sebuah baris,
      // kita ambil dari `recipes.category` (menu tsb sudah dikategorikan saat
      // dibuat resepnya), baru jatuh ke 'Lainnya' kalau memang tidak ketemu.
      const recipeCatByCode = new Map(recipes.filter(r => r.pos_code).map(r => [r.pos_code.toLowerCase().trim(), r.category]));
      const recipeCatByName = new Map(recipes.map(r => [r.menu_name.toLowerCase().trim(), r.category]));
      const resolveCategory = (mName, code, rawCategory) => {
        if (rawCategory) return rawCategory; // Kolom di file selalu diprioritaskan kalau memang ada isinya
        const lookupCode = String(code || '').toLowerCase().trim();
        const lookupName = String(mName).toLowerCase().trim();
        return recipeCatByCode.get(lookupCode) || recipeCatByName.get(lookupName) || 'Lainnya';
      };

      for (let i = headerRowIdx + 1; i < jsonData.length; i++) {
        const row = jsonData[i];
        if (!row || !row[colName]) continue;

        const mName = String(row[colName]).trim();
        if (/^(?:grand\s+total|subtotal|total)$/i.test(mName)) continue;

        const qty = Number(row[colQty]);
        const total = Number(row[colTotal]);
        let sDate = row[colDate] ? String(row[colDate]) : null;

        // Clean date
        if (sDate && sDate.includes(' ')) {
          sDate = sDate.split(' ')[0];
        } else if (!isNaN(sDate) && typeof row[colDate] === 'number') {
           // Excel serial date
           const d = new Date(Math.round((row[colDate] - 25569)*86400*1000));
           sDate = d.toISOString().split('T')[0];
        }
        if (!sDate || !Number.isFinite(qty) || !Number.isFinite(total)) {
          throw new Error(`Tanggal, Qty atau subtotal ESB tidak valid pada baris ${i + 1}.`);
        }

        if (!sampleDate && sDate && sDate.length >= 10) sampleDate = sDate;

        totalQty += qty;
        totalRevenue += total;

        const menuCode = colCode !== -1 ? String(row[colCode] || '') : '';
        const rawCategory = colCategory !== -1 ? String(row[colCategory] || '').trim() : '';
        const category = resolveCategory(mName, menuCode, rawCategory);

        const sale = { menu_name: mName, menu_code: menuCode, qty, total, salesDate: sDate, category, source_category: rawCategory };
        salesRows.push(sale);

        const key = esbMenuKey(sale);
        const aggregate = menuAggr.get(key) || { key, name: mName, menu_code: menuCode, category, source_category: rawCategory, qty: 0, revenue: 0 };
        aggregate.qty += qty;
        aggregate.revenue += total;
        menuAggr.set(key, aggregate);
      }

      if (salesRows.length === 0) throw new Error("Tidak ada data transaksi yang ditemukan.");

      const periodStr = sampleDate || new Date().toISOString().split('T')[0];
      const sourceOutlet = String(jsonData.slice(0, headerRowIdx).find(row =>
        ['branch', 'outlet', 'cabang'].includes(String(row?.[0] || '').trim().toLowerCase())
      )?.[1] || '').trim();
      const parts = periodStr.split('-');
      const periodYear = parts[0];
      const periodMonth = parts[1];

      // Kumpulkan kategori unik dari data
      const uniqueCategories = [...new Set(Array.from(menuAggr.values(), menu => menu.category))];
      setCategories(uniqueCategories);
      setSelectedCategories(uniqueCategories); // default: semua dipilih

      const missingMenus = Array.from(menuAggr.values()).filter(menu => {
        const { recipe, material, ambiguous } = lookupTarget({ ...menu, menu_name: menu.name });
        menu.ambiguous = ambiguous;
        if (!menu.menu_code && (recipe || material)) {
          menu.automaticTarget = recipe
            ? { kind: 'recipe', id: recipe.id, name: recipe.menu_name }
            : { kind: 'material', id: material.id, name: material.name };
          return true;
        }
        return !recipe && !material;
      });

      // Duplicate Check
      // Use existing API duplicate check logic
      const { isDuplicate, message } = await api.checkPosSalesDuplicate(periodMonth, periodYear);
      if (isDuplicate) {
          setDuplicateInfo({
             sales: salesRows,
             filename: file.name,
             totalQty,
             totalRevenue,
             periodMonth,
             periodYear,
             periodStr: `${periodMonth}/${periodYear}`,
             sourceOutlet,
             uniqueMenus: menuAggr.size,
             missingMenus
          });
          setUploadStatus({ type: 'warning', message });
          setLoading(false);
          return;
      }

      // Hash file
      const fileHash = await getLegacyFileHash(file.name, salesRows);

      setParsedData({
        sales: salesRows,
        filename: file.name,
        totalQty,
        totalRevenue,
        periodMonth,
        periodYear,
        periodStr: `${periodMonth}/${periodYear}`,
        sourceOutlet,
        uniqueMenus: menuAggr.size,
        missingMenus,
        fileHash,
        uploadMode: 'append'
      });

      initializeMappings(missingMenus);

    } catch (err) {
      setUploadStatus({ type: 'error', message: err.message });
    } finally {
      setLoading(false);
    }
  };

  const initializeMappings = (missingMenus) => {
    const mappings = {};
    for (const menu of missingMenus) {
      if (menu.automaticTarget) {
        mappings[menu.key] = { type: 'map', target: menu.automaticTarget, autoSuggested: true };
      } else if (!menu.ambiguous && isLikelyAddonOrFree(menu.name)) {
        mappings[menu.key] = { type: 'ignore', isAddon: true };
      }
    }
    setMissingMenuMappings(mappings);
  };

  const proceedDuplicate = async (mode) => {
    try {
      const fileHash = await getLegacyFileHash(duplicateInfo.filename, duplicateInfo.sales);
      const nextCategories = [...new Set(duplicateInfo.sales.map(item => item.category))];
      setCategories(nextCategories);
      setSelectedCategories(nextCategories);
      initializeMappings(duplicateInfo.missingMenus || []);
      setParsedData({ ...duplicateInfo, uploadMode: mode, fileHash });
      setDuplicateInfo(null);
      setUploadStatus(null);
    } catch (error) {
      setUploadStatus({ type: 'error', message: error.message });
    }
  };

  const handleCommit = async () => {
    if (!canUploadEsb || !parsedData || loading || !filteredSales.length) return;
    setLoading(true);
    try {
      const mappings = {};
      for (const menu of summaryStats.missingMenus) {
        const config = missingMenuMappings[menu.key];
        if (!config || config.type === 'unresolved') continue;
        if (config.type === 'map' && !config.target) throw new Error(`Pilih resep atau bahan untuk ${menu.name}.`);
        mappings[menu.key] = { ...config, menuName: menu.name, menuCode: menu.menu_code, sourceCategory: menu.category };
      }
      const res = await api.processESBSalesImport(filteredSales, {
        mode: parsedData.uploadMode || 'append',
        periodMonth: parsedData.periodMonth,
        periodYear: parsedData.periodYear,
        filename: parsedData.filename,
        fileHash: parsedData.fileHash,
        categoryFilter: selectedCategories.length < categories.length ? selectedCategories.join(',') : 'ALL',
        mappings
      });

      let message = res.duplicate
        ? (res.message || 'File POS sudah pernah diimpor.')
        : `Penjualan POS diimpor (${res.theoretical_materials || 0} bahan dihitung).`;
      if (res.reference_id) message += ` Referensi impor #${res.reference_id}.`;
      if (res.unmapped_items?.length) message += ` ${res.unmapped_items.length} menu belum memiliki teori.`;
      if (res.data_issues?.length) message += ` ${res.data_issues.length} bahan perlu diperiksa di Resep & HPP.`;
      setUploadStatus({ type: res.duplicate || res.unmapped_items?.length || res.data_issues?.length ? 'warning' : 'success', message });
      if (res.created_recipes?.length) {
        setPendingRecipeReview(previous => [...previous, ...res.created_recipes]);
      }
      setParsedData(null);

      if (!res.duplicate) {
        void getConfetti().then(confetti => confetti({ particleCount: 150, spread: 80, origin: { y: 0.6 } }))
          .catch(error => console.warn('[PosUpload] Efek visual diabaikan:', error));
        if (typeof refreshData === 'function') {
          void Promise.resolve().then(() => refreshData())
            .catch(error => console.warn('[PosUpload] Muat ulang data tertunda:', error));
        }
      }
    } catch (err) {
      setUploadStatus({ type: 'error', message: err.message || 'Gagal memproses data.' });
    } finally {
      setLoading(false);
    }
  };

  if (!canUploadEsb) {
    return <div className="glass-card p-6 max-w-xl mx-auto mt-6 text-center">
      <h1>Upload Penjualan ESB Khusus Head Bar</h1>
    </div>;
  }

  const sourceOutlet = (parsedData || duplicateInfo)?.sourceOutlet;
  const activeBranchLabel = activeBranch?.name || activeUser?.branch_name;
  const sourceWords = sourceOutlet?.toLowerCase().split(/[^a-z0-9]+/) || [];
  const branchWords = activeBranchLabel?.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) || [];
  const outletNeedsReview = sourceOutlet && branchWords.length && !branchWords.every(word => sourceWords.includes(word));

  return (
    <div className="animate-in fade-in duration-500">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '4px' }}>
            Upload Penjualan POS
          </h1>
          <p style={{ color: 'var(--text-secondary)' }}>
            Unggah penjualan POS untuk hitung pemakaian.
          </p>
        </div>
      </div>

      {uploadStatus && (
        <div style={{
          padding: '14px 20px', borderRadius: 'var(--radius-lg)', marginBottom: '20px',
          display: 'flex', alignItems: 'center', gap: '12px',
          background: uploadStatus.type === 'success' ? 'rgba(16,185,129,0.06)' : uploadStatus.type === 'warning' ? 'rgba(245,158,11,0.06)' : 'rgba(239,68,68,0.06)',
          border: `1px solid ${uploadStatus.type === 'success' ? 'rgba(16,185,129,0.2)' : uploadStatus.type === 'warning' ? 'rgba(245,158,11,0.2)' : 'rgba(239,68,68,0.2)'}`
        }}>
          {uploadStatus.type === 'success' && <CheckCircle size={18} style={{ color: 'var(--success)' }} />}
          {uploadStatus.type === 'warning' && <ShieldAlert size={18} style={{ color: 'var(--warning)' }} />}
          {uploadStatus.type === 'error' && <ShieldAlert size={18} style={{ color: 'var(--danger)' }} />}
          <span style={{ flex: 1, fontSize: '0.875rem', color: 'var(--text-primary)' }}>{uploadStatus.message}</span>
          <button onClick={() => { setUploadStatus(null); setDuplicateInfo(null); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={16} /></button>
        </div>
      )}

      {pendingRecipeReview.length > 0 && (
        <div style={{
          padding: '14px 20px', borderRadius: 'var(--radius-lg)', marginBottom: '20px',
          display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap',
          background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.2)'
        }}>
          <ShieldAlert size={18} style={{ color: 'var(--warning)', flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: '240px', fontSize: '0.875rem', color: 'var(--text-primary)' }}>
            {pendingRecipeReview.length} resep baru ({pendingRecipeReview.map(r => r.name).join(', ')}) perlu dilengkapi bahan baku untuk menghitung HPP dan pemakaian teoretis.
          </span>
          <button
            type="button"
            className="btn btn-primary"
            style={{ fontWeight: 700, padding: '8px 14px', fontSize: '0.82rem' }}
            onClick={() => {
              const firstPending = pendingRecipeReview[0] || {};
              const params = new URLSearchParams({ tab: 'cogs-all' });
              if (firstPending.id) params.set('targetRecipeId', String(firstPending.id));
              if (firstPending.name) params.set('targetRecipeName', String(firstPending.name));
              navigate(`/dashboard/pricing-cogs?${params.toString()}`, {
                state: { targetRecipeId: firstPending.id || null, targetRecipeName: firstPending.name || null }
              });
            }}
          >
            Isi Resep Sekarang
          </button>
          <button onClick={() => setPendingRecipeReview([])} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={16} /></button>
        </div>
      )}

      {(parsedData || duplicateInfo) && (
        <div role={outletNeedsReview ? 'alert' : undefined} className="glass-card" style={{ padding: '14px 20px', marginBottom: '20px' }}>
          <div>Outlet file ESB · <strong>{sourceOutlet || 'Tidak tercantum'}</strong></div>
          <div>Cabang tujuan · <strong>{activeBranchLabel || 'Belum diketahui'}</strong></div>
          {outletNeedsReview && <div style={{ color: 'var(--warning)' }}>Nama outlet file berbeda dari nama cabang. Periksa tujuan sebelum menyimpan.</div>}
        </div>
      )}

      {duplicateInfo && (
        <div style={{
          padding: '20px', borderRadius: 'var(--radius-lg)', marginBottom: '20px',
          background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.2)',
          display: 'flex', flexDirection: 'column', gap: '14px'
        }}>
          <div>
            <h4 style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--warning)', marginBottom: '4px' }}>Data POS Sudah Ada ({duplicateInfo.periodStr})</h4>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              Periksa impor ulang atau timpa data periode ini.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button className="btn btn-secondary" onClick={() => { setDuplicateInfo(null); setUploadStatus(null); }}>Batal</button>
            <button className="btn btn-primary" onClick={() => void proceedDuplicate('append')}>Periksa Impor Ulang</button>
            <button className="btn btn-warning" onClick={() => void proceedDuplicate('overwrite')}>Timpa Baru</button>
          </div>
        </div>
      )}

      {!parsedData ? (
        <div
          className={`glass-card upload-zone ${dragActive ? 'active' : ''}`}
          onDragEnter={handleDrag}
          onDragOver={handleDrag}
          onDragLeave={handleDrag}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current.click()}
          style={{ minHeight: '340px' }}
        >
          <input
            type="file"
            ref={fileInputRef}
            style={{ display: 'none' }}
            accept=".xlsx, .xls"
            onChange={handleFileChange}
          />
          <div className="upload-icon-circle">
            {loading ? <Database className="animate-spin" size={32} /> : <Upload size={32} />}
          </div>
          <div>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
              {loading ? "Memproses Data..." : "Unggah File Penjualan POS"}
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', maxWidth: '420px', margin: '0 auto' }}>
              Tarik atau pilih file Excel POS ke sini.
            </p>
          </div>
        </div>
      ) : (
        <div className="glass-card" style={{ padding: '24px' }}>

          {/* CATEGORY FILTER */}
          {categories.length > 0 && (
            <div style={{ marginBottom: '20px' }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>Filter Kategori:</div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {categories.map(cat => {
                  const isSelected = selectedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      className="btn"
                      style={{
                        padding: '6px 14px', fontSize: '0.8rem', borderRadius: 'var(--radius-md)',
                        border: `1px solid ${isSelected ? 'var(--accent)' : 'var(--border)'}`,
                        background: isSelected ? 'var(--accent-glow)' : 'var(--bg-secondary)',
                        color: isSelected ? 'var(--accent)' : 'var(--text-muted)',
                        fontWeight: isSelected ? 600 : 400
                      }}
                      onClick={() => {
                        setSelectedCategories(prev =>
                          prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]
                        );
                      }}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TABS */}
          <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', borderBottom: '1px solid var(--border)' }}>
            <button
              className="btn"
              style={{
                background: 'transparent', border: 'none', padding: '12px 20px',
                borderBottom: activeTab === 'summary' ? '2px solid var(--accent)' : '2px solid transparent',
                color: activeTab === 'summary' ? 'var(--accent)' : 'var(--text-muted)',
                fontWeight: activeTab === 'summary' ? 700 : 500,
                borderRadius: 0
              }}
              onClick={() => setActiveTab('summary')}
            >
              Summary & Validasi Resep
            </button>
            <button
              className="btn"
              style={{
                background: 'transparent', border: 'none', padding: '12px 20px',
                borderBottom: activeTab === 'raw' ? '2px solid var(--accent)' : '2px solid transparent',
                color: activeTab === 'raw' ? 'var(--accent)' : 'var(--text-muted)',
                fontWeight: activeTab === 'raw' ? 700 : 500,
                borderRadius: 0
              }}
              onClick={() => setActiveTab('raw')}
            >
              Data Mentah (Raw Viewer)
            </button>
          </div>

          {activeTab === 'summary' ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '24px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', padding: '20px', borderRadius: 'var(--radius-lg)', marginBottom: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: '200px' }}>
              <div className="kpi-icon-wrap" style={{ background: 'var(--accent-glow)', color: 'var(--accent)' }}>
                <Calendar size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Periode Deteksi</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>{parsedData.periodStr}</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: '200px' }}>
              <div className="kpi-icon-wrap" style={{ background: 'rgba(16, 185, 129, 0.1)', color: 'var(--success)' }}>
                <FileSpreadsheet size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Item Terjual</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>{summaryStats.totalQty.toLocaleString('id-ID')} unit menu</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: '200px' }}>
              <div className="kpi-icon-wrap" style={{ background: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6' }}>
                <Database size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Menu Unik</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>{summaryStats.uniqueMenus} Menu</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: '200px' }}>
              <div className="kpi-icon-wrap" style={{ background: 'var(--accent-glow)', color: 'var(--accent)' }}>
                <span style={{ fontWeight: 800 }}>Rp</span>
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Subtotal Revenue</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>{formatIDR(summaryStats.totalRevenue)}</div>
              </div>
            </div>
          </div>

          {summaryStats.missingMenus.length > 0 ? (
            <div style={{
              marginBottom: '24px',
              padding: '20px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              background: 'rgba(239, 68, 68, 0.05)'
            }}>
               <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                 <div>
                   <h3 style={{ color: 'var(--danger)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
                      <AlertTriangle size={20} /> {summaryStats.missingMenus.length} Menu Perlu Ditinjau
                   </h3>
                   <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: 0, marginTop: '4px' }}>
                      Konfirmasi resep atau bahan untuk menu berikut.
                   </p>
                 </div>
                 <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                   <button
                     type="button"
                     onClick={() => {
                       setMissingMenuMappings(prev => {
                         const next = { ...prev };
                         summaryStats.missingMenus.forEach(m => {
                           if (m.ambiguous || next[m.key]?.type && next[m.key].type !== 'unresolved') return;
                           const matchResult = findBestMatch(m.name, candidateTargets, 0.65);
                           if (matchResult.match?.name) {
                             next[m.key] = { type: 'map', target: matchResult.match, autoSuggested: true, score: matchResult.score };
                           }
                         });
                         return next;
                       });
                     }}
                     className="btn"
                     style={{ background: '#059669', color: 'white', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', padding: '6px 12px' }}
                     title="Cocokkan otomatis menu yang mirip"
                   >
                     <Sparkles size={14} /> Cocokkan Otomatis
                   </button>
                   <button
                     type="button"
                     onClick={() => {
                       setMissingMenuMappings(prev => {
                         const next = { ...prev };
                         summaryStats.missingMenus.forEach(m => {
                           if (!m.ambiguous && !next[m.key]?.target && next[m.key]?.type !== 'new' && isLikelyAddonOrFree(m.name)) {
                             next[m.key] = { type: 'ignore', isAddon: true };
                           }
                         });
                         return next;
                       });
                     }}
                     className="btn btn-secondary"
                     style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', padding: '6px 12px' }}
                     title="Abaikan item pelengkap"
                   >
                     <CheckCheck size={14} /> Abaikan Add-on
                   </button>
                 </div>
               </div>
               <div style={{ maxHeight: '300px', overflowY: 'auto' }}>
                  <table style={{ width: '100%', fontSize: '0.85rem' }}>
                    <tbody>
                      {summaryStats.missingMenus.map(m => {
                         const mapping = missingMenuMappings[m.key] || { type: 'unresolved' };
                         const smartMatch = findBestMatch(m.name, candidateTargets, 0.65);
                         return (
                         <tr key={m.key} style={{ borderBottom: '1px solid var(--border-light)' }}>
                            <td style={{ padding: '8px', color: 'var(--text-primary)', fontWeight: 600, verticalAlign: 'middle' }}>
                              <div>{m.name} <span style={{ fontSize: '0.75rem', fontWeight: 'normal', color: 'var(--text-muted)' }}>({m.category})</span></div>
                              {m.ambiguous && <div style={{ color: 'var(--warning)' }}>Beberapa target cocok. Pilih resep atau bahan secara manual.</div>}
                              {!m.ambiguous && smartMatch.match && mapping.type !== 'map' && (
                                <div style={{ marginTop: '4px' }}>
                                  <button
                                    type="button"
                                    onClick={() => setMissingMenuMappings(prev => ({ ...prev, [m.key]: { type: 'map', target: smartMatch.match, score: smartMatch.score } }))}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded cursor-pointer transition-colors"
                                  >
                                    <Sparkles size={11} /> Saran Cocok: {smartMatch.match.name} ({Math.round(smartMatch.score * 100)}%)
                                  </button>
                                </div>
                              )}
                              {mapping.type === 'map' && mapping.target?.name && (
                                <div className="text-[11px] text-emerald-600 font-medium mt-1 flex items-center gap-1">
                                  <Check size={12} /> Terpetakan ke: <strong>{mapping.target?.name}</strong>
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '8px', color: 'var(--text-muted)', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>{m.qty} terjual</td>
                            <td style={{ padding: '8px', textAlign: 'right', verticalAlign: 'middle' }}>
                              <select
                                className="form-control"
                                style={{ width: '180px', padding: '6px 8px', fontSize: '0.8rem', height: 'auto', display: 'inline-block' }}
                                value={mapping.type}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setMissingMenuMappings(prev => {
                                    if (val === 'map') return { ...prev, [m.key]: { type: 'map', target: null } };
                                    if (val === 'new') return { ...prev, [m.key]: { type: 'new', category: m.category || 'Lainnya', price: m.qty > 0 ? Math.round(m.revenue / m.qty) : 0 } };
                                    return { ...prev, [m.key]: { type: val } };
                                  });
                                }}
                              >
                                <option value="unresolved" disabled>Perlu pemetaan</option>
                                <option value="ignore">Abaikan dari teori</option>
                                <option value="new">Buat Menu Baru</option>
                                <option value="map">Map ke Menu Ada</option>
                              </select>

                              {mapping.type === 'map' && (
                                <RecipeCombobox
                                  recipes={recipes}
                                  materials={materials}
                                  value={mapping.target?.name}
                                  placeholder="Cari resep atau bahan..."
                                  onSelect={(target) => setMissingMenuMappings(prev => ({ ...prev, [m.key]: { type: 'map', target } }))}
                                />
                              )}

                              {mapping.type === 'new' && (
                                <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'flex-end' }}>
                                  <div style={{ display: 'flex', gap: '8px' }}>
                                    <select
                                      className="form-control"
                                      style={{ width: '130px', padding: '6px 8px', fontSize: '0.8rem', height: 'auto' }}
                                      value={mapping.category || m.category || 'Lainnya'}
                                      onChange={(e) => setMissingMenuMappings(prev => ({ ...prev, [m.key]: { ...prev[m.key], category: e.target.value } }))}
                                    >
                                      {categoryOptions.map(c => (<option key={c} value={c}>{c}</option>))}
                                    </select>
                                    <input
                                      type="number"
                                      className="form-control"
                                      style={{ width: '110px', padding: '6px 8px', fontSize: '0.8rem', height: 'auto' }}
                                      value={mapping.price ?? (m.qty > 0 ? Math.round(m.revenue / m.qty) : 0)}
                                      onChange={(e) => setMissingMenuMappings(prev => ({ ...prev, [m.key]: { ...prev[m.key], price: parseFloat(e.target.value) || 0 } }))}
                                    />
                                  </div>
                                  <span style={{ fontSize: '0.7rem', color: 'var(--warning)', maxWidth: '260px', textAlign: 'right' }}>
                                    ⚠ Bahan baku kosong — stok tidak terpotong & Food Cost 0% sampai diisi manual.
                                  </span>
                                </div>
                              )}
                            </td>
                         </tr>
                      )})}
                    </tbody>
                  </table>
               </div>
            </div>
          ) : (
            <div style={{
              marginBottom: '24px',
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(16, 185, 129, 0.1)',
              color: 'var(--success)',
              display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600
            }}>
              <CheckCircle size={20} />
              Semua menu sudah dipetakan ke resep.
            </div>
          )}

            </>
          ) : (
            <div style={{ marginBottom: '24px' }}>
              <div style={{ marginBottom: '16px', display: 'flex', gap: '12px' }}>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Cari Menu..."
                  value={searchMenu}
                  onChange={(e) => setSearchMenu(e.target.value)}
                  style={{ maxWidth: '300px' }}
                />
                <div style={{ padding: '10px 16px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', fontSize: '0.85rem', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>
                  Total Baris Excel: <strong>{filteredSales.length}</strong>
                </div>
              </div>
              <div className="table-container" style={{ maxHeight: '400px', overflowY: 'auto' }}>
                <table className="custom-table" style={{ fontSize: '0.85rem' }}>
                  <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary)' }}>
                    <tr>
                      <th style={{ width: '120px' }}>Tanggal Sales</th>
                      <th>Menu Name</th>
                      <th style={{ width: '100px', textAlign: 'right' }}>Unit menu</th>
                      <th style={{ width: '150px', textAlign: 'right' }}>Subtotal (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSales
                      .filter(r => r.menu_name.toLowerCase().includes(searchMenu.toLowerCase()))
                      .slice(0, 500) // limit display for performance
                      .map((row, i) => (
                      <tr key={i}>
                        <td>{row.salesDate}</td>
                        <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{row.menu_name}</td>
                        <td style={{ textAlign: 'right' }}>{row.qty}</td>
                        <td style={{ textAlign: 'right' }}>{formatIDR(row.total)}</td>
                      </tr>
                    ))}
                    {filteredSales.filter(r => r.menu_name.toLowerCase().includes(searchMenu.toLowerCase())).length > 500 && (
                      <tr>
                        <td colSpan="4" style={{ textAlign: 'center', padding: '12px', color: 'var(--text-muted)' }}>
                          ... dan {filteredSales.length - 500} baris lainnya (dibatasi 500 untuk performa UI).
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '16px', justifyContent: 'flex-end', marginTop: '24px', paddingTop: '20px', borderTop: '1px solid var(--border)' }}>
            <button
              className="btn btn-secondary"
              onClick={() => { setParsedData(null); setDuplicateInfo(null); setUploadStatus(null); }}
              disabled={loading}
            >
              Batal
            </button>
            <button
              className="btn btn-primary"
              style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--accent)' }}
              onClick={handleCommit}
              disabled={loading || !filteredSales.length}
            >
              {loading ? (
                <>Menyimpan...</>
              ) : (
                <><Database size={18} /> Simpan Data POS</>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
