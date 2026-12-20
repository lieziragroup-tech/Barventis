import { confirmAction } from '../../utils/confirmDialog';
import { useState, useMemo, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import useDebounce from '../../hooks/useDebounce';
import {
  Search, Plus, Edit, History, X, Trash2,
  Package, UploadCloud
} from 'lucide-react';
import BulkImport from '../../components/BulkImport';
import Pagination from '../../components/shared/Pagination';
import { TableSkeletonRows, TableLoadingOverlay } from '../../components/shared/TableSkeleton';
import TwoTierConversionEditor from '../../components/shared/TwoTierConversionEditor';

import { useData } from '../../contexts/DataContext';
import ExportButton from '../../components/shared/ExportButton';
import PrintButton from '../../components/shared/PrintButton';
import { exportWithAudit } from '../../services/export/exportAudit';
import { useAuth } from '../../contexts/AuthContext';
import { formatIDR, parseStructuredFullPack, resolvePackInfo, formatCleanFullPackLabel } from '../../services/costUtils';
import { api } from '../../services/api';
import { defaultStockLocationForRole, ledgerPriceView } from '../../services/stockLedgerView';
import { locationService, getMaterialDivision, getUserDivisionScope } from '../../services/locationService';
import ErrorBoundary from '../../components/ErrorBoundary';

// MANUAL UNIT CONVERSION (2026-08): lets a user say e.g. "1 Carton = 24 pcs"
// directly in the Add/Edit Material form instead of typing a free-text Full
// Pack string by hand. Composes `full_pack` into the structured "PackLabel =
// Qty Unit" form costUtils.js already parses (see getPackUnitInfo/
// parseStructuredFullPack) — once saved, this reaches Recipe Builder, Cost
// Control, and Waste (Daily Inventory) automatically, since all of them
// already read `full_pack`/`unit` off the same material row. Left blank,
// nothing changes: the plain "Full Pack Size" field below still works
// exactly as before for materials that don't need a pack/content split.
function KonversiSatuanFields({ packUnit, fullPack, price, onChangeFullPack, instanceId }) {
  const structured = parseStructuredFullPack(fullPack);
  const isi = structured ? String(structured.contentQty) : '';
  const satuanIsi = structured ? structured.contentUnit : '';
  const label = (packUnit || '').trim() || 'Pack';
  // Unique datalist id — prevents DOM ambiguity when Add + Edit modals both render simultaneously
  const datalistId = `satuan-isi-list-${instanceId || 'default'}`;

  const compose = (nextIsi, nextSatuan) => {
    const qty = parseFloat(nextIsi);
    if (nextIsi === '' || isNaN(qty) || qty <= 0) {
      // Jangan blank seluruh full_pack — hanya clear jika memang structured format.
      // Jika full_pack adalah format lama ("1000 gr"), biarkan apa adanya.
      if (structured) onChangeFullPack('');
      return;
    }
    onChangeFullPack(`${label} = ${nextIsi}${nextSatuan ? ' ' + nextSatuan : ''}`);
  };

  const priceNum = parseFloat(price || 0);
  const pricePerContent = structured && structured.contentQty > 0 ? priceNum / structured.contentQty : null;

  return (
    <div className="form-group">
      <label className="form-label">Konversi Isi (opsional)</label>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>1 {label} =</span>
        <input
          type="number" min="0" step="any" className="form-control" style={{ width: '90px' }}
          placeholder="mis. 24"
          value={isi}
          onChange={e => compose(e.target.value, satuanIsi)}
        />
        <input
          type="text" list={datalistId} className="form-control" style={{ width: '110px' }}
          placeholder="pcs / gr / ml"
          value={satuanIsi}
          onChange={e => {
            // Jika isi masih kosong dan user mengisi satuan, default qty ke 1 agar compose valid
            // tapi jangan otomatis flush ke full_pack — compose hanya write jika qty valid
            compose(isi || '', e.target.value);
          }}
        />
        <datalist id={datalistId}>
          <option value="pcs" /><option value="gr" /><option value="ml" />
        </datalist>
      </div>
      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px' }}>
        Opsional: jika 1 {label} berisi satuan kecil (mis. 24 pcs).
        {pricePerContent != null && (
          <> &nbsp;→ {formatIDR(pricePerContent)} / {satuanIsi || 'unit'}.</>
        )}
      </div>
    </div>
  );
}

// ponytail: parseFullPack sekarang di-import sebagai resolvePackInfo dari costUtils (single source)
const parseFullPack = resolvePackInfo;

function StockLedgerInner({ readOnly = false }) {
  const { profile } = useAuth();
  const { currentTenant, stock, loadingData, handleAdjustStock, handleUpdateItem, handleAddItem, handleDeleteItem, refreshData, activeBranchId, activeBranch, branches, canSwitchBranch, switchBranch } = useData();
  
  const onAdjustStock = handleAdjustStock;
  const onUpdateItem = handleUpdateItem;
  const onAddItem = handleAddItem;
  const onDeleteItem = handleDeleteItem;

  // Dynamic Locations Management
  const [locations, setLocations] = useState(() => locationService.getLocations(currentTenant?.id));
  useEffect(() => {
    const updateLocs = () => {
      setLocations(locationService.getLocations(currentTenant?.id));
    };
    updateLocs();
    return locationService.subscribe(updateLocs);
  }, [currentTenant]);

  const [searchParamsInit] = useSearchParams();
  const [activeLoc, setActiveLoc] = useState(() => (String(searchParamsInit.get('loc') || '').toUpperCase() === 'CENTRAL' ? 'CENTRAL' : defaultStockLocationForRole(profile?.role)));
  useEffect(() => {
    const qLoc = String(searchParamsInit.get('loc') || '').toUpperCase();
    if (qLoc === 'CENTRAL') setActiveLoc('CENTRAL');
  }, [searchParamsInit]);
  // Role Central membuka lokasi Central secara default (profil bisa tiba setelah render pertama).
  const roleDefaultApplied = useRef(false);
  useEffect(() => {
    if (roleDefaultApplied.current || !profile?.role) return;
    roleDefaultApplied.current = true;
    setActiveLoc(prev => (prev === 'RESTO' ? defaultStockLocationForRole(profile.role) : prev));
  }, [profile?.role]);

  // WAC per lokasi (O-a): ditampilkan di samping harga beli terakhir.
  const [costMap, setCostMap] = useState({});
  useEffect(() => {
    let cancelled = false;
    api.getLocationAverageCosts(activeBranchId)
      .then(map => { if (!cancelled) setCostMap(map); })
      .catch(() => { if (!cancelled) setCostMap({}); });
    return () => { cancelled = true; };
  }, [activeBranchId, stock]);
  const safeActiveLoc = activeLoc === 'CENTRAL' ? 'CENTRAL' : 'RESTO';
  const roleLow = String(profile?.role || '').trim().toLowerCase();
  const canEditCentral = roleLow.includes('owner') || roleLow === 'superadmin' || roleLow === 'super admin' || roleLow === 'central';
  const isReadOnlyStock = Boolean(readOnly || roleLow === 'purchasing' || (safeActiveLoc === 'CENTRAL' && !canEditCentral));
  const locationDropdownValue = safeActiveLoc === 'CENTRAL'
    ? 'CENTRAL'
    : (canSwitchBranch && activeBranchId ? `BRANCH:${activeBranchId}` : 'RESTO');

  const handleSelectDirectLocation = (val) => {
    if (val === 'CENTRAL') {
      setActiveLoc('CENTRAL');
      setCurrentPage(1);
      return;
    }
    if (val.startsWith('BRANCH:')) {
      const targetBranchId = val.slice(7);
      if (targetBranchId && targetBranchId !== activeBranchId && switchBranch) {
        switchBranch(targetBranchId);
      }
      setActiveLoc('RESTO');
      setCurrentPage(1);
      return;
    }
    setActiveLoc('RESTO');
    setCurrentPage(1);
  };

  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const userDivisionScope = getUserDivisionScope(profile?.role);
  const [divisionFilter, setDivisionFilter] = useState(() => userDivisionScope !== 'ALL' ? userDivisionScope : 'ALL');
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const debouncedSearch = useDebounce(search, 250);
  const [catFilter, setCatFilter] = useState('ALL');
  const [supFilter, setSupFilter] = useState('ALL');
  const [alertFilter, setAlertFilter] = useState('ALL');
  const [selectedItem, setSelectedItem] = useState(null);
  const [adjustItem, setAdjustItem] = useState(null);
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustLoc, setAdjustLoc] = useState('RESTO');
  const [adjustType, setAdjustType] = useState('OPNAME_ADJ');
  const [adjustNotes, setAdjustNotes] = useState('');
  const PAGE_SIZE = 20;
  const [currentPage, setCurrentPage] = useState(1);

  // Auto-populate search debounce & open material detail drawer when navigated from COGS Recipe shortcut (?search=...)
  useEffect(() => {
    const qSearch = searchParams.get('search');
    const qDiv = searchParams.get('division');
    if (qDiv && ['BAR', 'KITCHEN', 'SERVICE', 'ALL'].includes(qDiv.toUpperCase())) {
      setDivisionFilter(qDiv.toUpperCase());
    } else if (userDivisionScope !== 'ALL') {
      setDivisionFilter(userDivisionScope);
    }
    if (qSearch !== null && qSearch.trim() !== '') {
      const cleanQ = qSearch.trim();
      setSearch(cleanQ);
      setCatFilter('ALL');
      setSupFilter('ALL');
      setAlertFilter('ALL');
      setActiveLoc('ALL');
      setCurrentPage(1);
      if (stock && stock.length > 0) {
        const exactMatch = stock.find(s => (s.name || '').toLowerCase().trim() === cleanQ.toLowerCase())
          || stock.find(s => (s.name || '').toLowerCase().includes(cleanQ.toLowerCase()));
        if (exactMatch) {
          setSelectedItem(exactMatch);
        }
      }
    }
  }, [searchParams, stock, userDivisionScope]);
  const [editItem, setEditItem] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [dependencyDeleteModal, setDependencyDeleteModal] = useState(null);
  const [unsavedCloseConfirm, setUnsavedCloseConfirm] = useState(null);
  const [newItem, setNewItem] = useState({ name: '', category: 'Coffee & Tea', unit: 'pck', full_pack: '1000 grm', price: 0, new_price: 0, supplier: '', min_stock: 15, initial_qty_resto: 0, initial_qty_central: 0, broken_tracking_enabled: true, expiry_tracking_enabled: false });
  const [selectedItems, setSelectedItems] = useState([]);

  const isAddModalDirty = Boolean(
    (newItem.name && newItem.name.trim() !== '') ||
    (newItem.supplier && newItem.supplier.trim() !== '') ||
    Number(newItem.price) > 0 ||
    Number(newItem.initial_qty_resto) > 0 ||
    Number(newItem.initial_qty_central) > 0
  );

  const requestCloseAddModal = () => {
    if (isAddModalDirty) {
      setUnsavedCloseConfirm({ modalType: 'ADD' });
    } else {
      setShowAddModal(false);
    }
  };

  const requestCloseEditModal = () => {
    if (editItem) {
      setUnsavedCloseConfirm({ modalType: 'EDIT' });
    } else {
      setEditItem(null);
    }
  };

  const requestCloseAdjustModal = () => {
    if (adjustQty !== '' || (adjustNotes && adjustNotes.trim() !== '')) {
      setUnsavedCloseConfirm({ modalType: 'ADJUST' });
    } else {
      setAdjustItem(null);
    }
  };

  // Supplier & Purchase integration states
  const [suppliers, setSuppliers] = useState([]);
  const [purchaseHistory, setPurchaseHistory] = useState([]);
  const [historyTab, setHistoryTab] = useState('LEDGER');

  const [expiryMap, setExpiryMap] = useState({});
  useEffect(() => {
    api.getNearestExpiry().then(setExpiryMap).catch(console.error);
  }, [activeBranchId]);

  useEffect(() => {
    api.getSuppliers().then(setSuppliers).catch(console.error);
  }, [activeBranchId]);

  useEffect(() => {
    if (selectedItem && historyTab === 'PURCHASES') {
      api.getPurchaseEntriesPaged({ material_id: selectedItem.id, pageSize: 20 })
        .then(res => setPurchaseHistory(res.data))
        .catch(console.error);
    }
  }, [selectedItem, historyTab]);

  const categories = useMemo(() => ['ALL', ...new Set(stock.map(item => item.category))], [stock]);
  const uniqueSuppliersInStock = useMemo(() => ['ALL', ...new Set(stock.map(item => item.supplier).filter(Boolean))], [stock]);

  // Filtered stock with debounced search & role division separation
  const filteredStock = useMemo(() => stock.filter(item => {
    const rQty = item.qty_resto || 0;
    const cQty = item.qty_central || 0;
    const totalQty = rQty + cQty;
    const minLevel = item.min_stock || 15;
    const q = (debouncedSearch || '').toLowerCase().trim();
    const matchesSearch = !q || (item.name || '').toLowerCase().includes(q) || (item.supplier || '').toLowerCase().includes(q) || (item.code || '').toLowerCase().includes(q);
    const matchesCat = catFilter === 'ALL' || item.category === catFilter;
    const matchesSup = supFilter === 'ALL' || item.supplier === supFilter;
    const itemDiv = getMaterialDivision(item);
    const matchesDivision = divisionFilter === 'ALL' || itemDiv === divisionFilter;

    // Evaluate stock alerts based on active location view
    let evalQty = totalQty;
    if (safeActiveLoc === 'RESTO') evalQty = rQty;
    else if (safeActiveLoc === 'CENTRAL') evalQty = cQty;

    let matchesAlert = true;
    if (alertFilter === 'CRITICAL') matchesAlert = evalQty === 0;
    else if (alertFilter === 'WARNING') matchesAlert = evalQty > 0 && evalQty < minLevel;
    else if (alertFilter === 'SAFE') matchesAlert = evalQty >= minLevel;

    // Location filtering logic
    let matchesLoc;
    if (safeActiveLoc === 'ALL' || safeActiveLoc === 'RESTO' || safeActiveLoc === 'CENTRAL') {
      matchesLoc = true;
    } else if (safeActiveLoc === 'KITCHEN') {
      const cat = (item.category || '').toLowerCase();
      const name = (item.name || '').toLowerCase();
      const loc = (item.location || item.storage_location || item.notes || '').toLowerCase();
      const kitchenKeywords = [
        'food', 'meat', 'poultry', 'seafood', 'vegetable', 'sauce', 'dairy', 'bakery', 
        'spice', 'seasoning', 'dapur', 'kitchen', 'bahan makanan', 'ayam', 'daging', 
        'ikan', 'sayur', 'bumbu', 'telur', 'beras', 'minyak', 'fresh', 'chilled', 'frozen', 
        'pasta', 'flour', 'tepung', 'buah', 'fruit', 'cooking', 'masak'
      ];
      matchesLoc = loc.includes('kitchen') || loc.includes('dapur') || kitchenKeywords.some(kw => cat.includes(kw) || name.includes(kw));
    } else if (safeActiveLoc === 'SERVICE') {
      const cat = (item.category || '').toLowerCase();
      const name = (item.name || '').toLowerCase();
      const loc = (item.location || item.storage_location || item.notes || '').toLowerCase();
      const serviceKeywords = [
        'beverage', 'coffee', 'tea', 'syrup', 'bar', 'packaging', 'cup', 'straw', 
        'tissue', 'service', 'minuman', 'consumable', 'sirup', 'susu', 'sedotan', 'gelas', 'takeaway', 'plastik', 'paper', 'napkin'
      ];
      matchesLoc = loc.includes('service') || loc.includes('bar') || loc.includes('floor') || serviceKeywords.some(kw => cat.includes(kw) || name.includes(kw));
    } else {
      // Custom location created in admin (e.g. PASTRY, CHILLER, BAR_2)
      const loc = (item.location || item.storage_location || item.notes || item.category || '').toLowerCase();
      const target = safeActiveLoc.toLowerCase();
      matchesLoc = loc.includes(target);
    }

    return matchesSearch && matchesCat && matchesSup && matchesDivision && matchesAlert && matchesLoc;
  }), [stock, debouncedSearch, catFilter, supFilter, divisionFilter, alertFilter, safeActiveLoc]);

  const paginatedStock = useMemo(() => {
    const start = (currentPage - 1) * 20;
    return filteredStock.slice(start, start + 20);
  }, [filteredStock, currentPage]);

  const toggleSelectAll = (e) => {
    if (e.target.checked) setSelectedItems(filteredStock.map(i => i.name));
    else setSelectedItems([]);
  };

  const toggleSelectItem = (name) => {
    setSelectedItems(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]);
  };

  const handleAttemptDelete = async (itemName) => {
    if (!(await confirmAction(`Hapus "${itemName}" dari inventory?`))) return;
    try {
      await onDeleteItem(itemName);
    } catch (err) {
      if (err.hasDependencies) {
        setDependencyDeleteModal({ name: itemName, count: err.dependencyCount });
      } else {
        window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: err.message, type: 'warning' } }));
      }
    }
  };

  const confirmForceDelete = async () => {
    if (!dependencyDeleteModal) return;
    try {
      await onDeleteItem(dependencyDeleteModal.name, true);
      setDependencyDeleteModal(null);
    } catch (err) {
      window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: err.message, type: 'warning' } }));
    }
  };

  const handleBulkDelete = async () => {
    if (!(await confirmAction(`Hapus ${selectedItems.length} bahan terpilih secara permanen?`))) return;

    let failedCount = 0;
    let failedNames = [];
    
    for (const name of selectedItems) {
      try {
        await onDeleteItem(name);
      } catch {
        failedCount++;
        failedNames.push(name);
      }
    }
    
    if (failedCount > 0) {
      window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: `Berhasil menghapus ${selectedItems.length - failedCount} bahan. ${failedCount} bahan gagal dihapus karena masih digunakan di resep.`, type: 'warning' } }));
    } else {
      window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: `Berhasil menghapus ${selectedItems.length} bahan.`, type: 'warning' } }));
    }
    
    setSelectedItems(prev => prev.filter(name => failedNames.includes(name)));
  };

  // Adjust submit
  const handleAdjustSubmit = async (e) => {
    e.preventDefault();
    if (!adjustItem || !adjustQty || isNaN(adjustQty)) return;
    if (!adjustNotes.trim()) {
      window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: 'Alasan penyesuaian wajib diisi.', type: 'warning' } }));
      return;
    }
    if (!(await confirmAction(`Simpan penyesuaian stok ${adjustItem.name}?`))) return;
    try {
      await onAdjustStock(adjustItem.name, adjustLoc, adjustType, parseFloat(adjustQty), adjustNotes);
      setAdjustItem(null); setAdjustQty(''); setAdjustNotes('');
    } catch (err) {
      window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: "Gagal menyimpan penyesuaian stok: " + err.message, type: 'warning' } }));
    }
  };

  // Edit item submit
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editItem) return;
    if (!(await confirmAction(`Simpan perubahan bahan "${editItem.name}"?`))) return;
    
    try {
      // First, handle stock adjustments if they changed the physical stock fields
      const originalItem = stock.find(s => s.id === editItem.id);
      if (originalItem) {
        const oldResto = originalItem.qty_resto || 0;
        const newResto = editItem.qty_resto !== undefined ? editItem.qty_resto : oldResto;
        const diffResto = newResto - oldResto;
        if (diffResto !== 0) {
          const type = diffResto > 0 ? 'IN' : 'OUT';
          await onAdjustStock(originalItem.name, 'RESTO', type, Math.abs(diffResto), 'Penyesuaian stok fisik via Edit Configuration');
        }

        const oldCentral = originalItem.qty_central || 0;
        const newCentral = editItem.qty_central !== undefined ? editItem.qty_central : oldCentral;
        const diffCentral = newCentral - oldCentral;
        if (diffCentral !== 0) {
          const type = diffCentral > 0 ? 'IN' : 'OUT';
          await onAdjustStock(originalItem.name, 'CENTRAL', type, Math.abs(diffCentral), 'Penyesuaian stok fisik via Edit Configuration');
        }
      }
      
      // Clean up temporary stock fields before updating
      const updatePayload = { ...editItem };
      delete updatePayload.qty_resto; 
      delete updatePayload.qty_central;
      
      await onUpdateItem(updatePayload);
      setEditItem(null);
    } catch (err) {
      window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: "Gagal menyimpan: " + err.message, type: 'warning' } }));
    }
  };

  // Add item submit
  const handleAddSubmit = async (e) => {
    e.preventDefault();
    if (!newItem.name.trim()) return;

    // Client-side duplicate check before hitting the DB
    const isDuplicate = stock.some(
      item => item.name.trim().toLowerCase() === newItem.name.trim().toLowerCase()
    );
    if (isDuplicate) {
      window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: `Bahan "${newItem.name}" sudah ada.`, type: 'warning' } }));
      return;
    }

    if (!(await confirmAction(`Simpan bahan baru "${newItem.name}"?`))) return;
    try {
      const payload = { ...newItem, new_price: newItem.price };
      delete payload.initial_qty_resto;
      delete payload.initial_qty_central;

      const createdMaterial = await onAddItem(payload);

      // Add initial stock if configured, passing the returned material object to avoid state-lag
      if (newItem.initial_qty_resto > 0) {
        await onAdjustStock(createdMaterial, 'RESTO', 'IN', newItem.initial_qty_resto, 'Stok awal saat penambahan bahan');
      }
      if (newItem.initial_qty_central > 0) {
        await onAdjustStock(createdMaterial, 'CENTRAL', 'IN', newItem.initial_qty_central, 'Stok awal saat penambahan bahan');
      }

      setShowAddModal(false);
      setNewItem({ name: '', category: 'Coffee & Tea', unit: 'pck', full_pack: '1000 grm', price: 0, new_price: 0, supplier: '', min_stock: 15, initial_qty_resto: 0, initial_qty_central: 0, broken_tracking_enabled: true, expiry_tracking_enabled: false });
    } catch (err) {
      // Friendly message for DB-level duplicate (race condition edge case)
      if (err.message?.includes('duplicate key') || err.message?.includes('unique constraint')) {
        window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: `Bahan "${newItem.name}" sudah ada di inventory. Gunakan nama yang berbeda.`, type: 'warning' } }));
      } else {
        window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: "Gagal menambahkan bahan: " + err.message, type: 'warning' } }));
      }
    }
  };

  // Export to Excel (FT-02.3: Exports complete material catalog when using default filter)
  const handleExportExcel = async () => {
    try {
      let rowNum = 1;
      let exportSource = filteredStock;
      const isDefaultFilter = (safeActiveLoc === 'ALL' && catFilter === 'ALL' && supFilter === 'ALL' && alertFilter === 'ALL' && !search.trim());
      if (isDefaultFilter && typeof api.getAllCatalogMaterialsForExport === 'function') {
        try {
          const allCatalog = await api.getAllCatalogMaterialsForExport();
          if (Array.isArray(allCatalog) && allCatalog.length > exportSource.length) {
            exportSource = allCatalog;
          }
        } catch (e) {
          console.warn('Export fallback to filteredStock:', e);
        }
      }
      const data = exportSource.map(item => {
        const rQty = item.qty_resto || 0;
        const cQty = item.qty_central || 0;
        const total = rQty + cQty;
        const minLevel = item.min_stock || 15;
        let statusLabel = 'AMAN';
        if (total === 0) statusLabel = 'HABIS (KRITIS)';
        else if (total < minLevel) statusLabel = 'MENIPIS (WARNING)';

        const parsed = parseFullPack(item.full_pack, item.unit);
        const conversionLabel = parsed.size > 0 ? `${(total * parsed.size).toLocaleString('id-ID')} ${parsed.unit}` : '-';
        const price = Number(item.new_price) > 0 ? Number(item.new_price) : Number(item.price || 0);
        const totalVal = total * price;

        return {
          'NO': rowNum++,
          'KODE / SKU': item.sku || (item.id != null ? '#MAT-' + String(item.id).slice(0, 8).toUpperCase() : '-'),
          'NAMA BAHAN BAKU': item.name,
          'KATEGORI': item.category || '-',
          'SUPPLIER': item.supplier || '-',
          'STOK RESTO': rQty,
          'STOK CENTRAL': cQty,
          'TOTAL STOK (PACK)': total,
          'SATUAN PACK': item.unit || 'pck',
          'UKURAN PACK': formatCleanFullPackLabel(item.full_pack, item.unit),
          'KONVERSI RESEP': conversionLabel,
          'MINIMUM STOK': minLevel,
          'STATUS STOK': statusLabel,
          'HARGA SATUAN (RP)': price,
          'TOTAL HARGA MATERIAL (RP)': totalVal
        };
      });

      const locSuffix = activeLoc !== 'ALL' ? `_${activeLoc}` : '';
      const catSuffix = catFilter !== 'ALL' ? `_${catFilter.replace(/[^a-zA-Z0-9]/g, '')}` : '';

      await exportWithAudit({
        format: 'excel',
        filename: `Laporan_Stok_Ledger${locSuffix}${catSuffix}`,
        sheets: [{ name: 'Stok Gudang', rows: data }],
        actionName: 'Stock Ledger Export Excel',
        role: profile?.role || 'SuperAdmin'
      });
    } catch (err) {
      console.error('Export failed', err);
      window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: 'Gagal mengekspor data: ' + err.message, type: 'warning' } }));
    }
  };
  
  const handleExportPDF = async () => {
    try {
      const columns = [
        { key: 'no', label: '#' },
        { key: 'name', label: 'Nama Bahan Baku' },
        { key: 'category', label: 'Kategori' },
        { key: 'supplier', label: 'Supplier' },
        { key: 'resto', label: 'Resto' },
        { key: 'central', label: 'Central' },
        { key: 'total', label: 'Total Stok' },
        { key: 'price', label: 'Harga Satuan' },
        { key: 'total_value', label: 'Total Harga Material' },
        { key: 'status', label: 'Status' }
      ];
      let rowNum = 1;
      const rows = filteredStock.map(item => {
        const rQty = item.qty_resto || 0;
        const cQty = item.qty_central || 0;
        const total = rQty + cQty;
        const minLevel = item.min_stock || 15;
        let statusText = 'Aman';
        if (total === 0) statusText = 'Habis';
        else if (total < minLevel) statusText = 'Menipis';

        const unitPrice = Number(item.new_price) > 0 ? Number(item.new_price) : Number(item.price || 0);
        const totalMaterialVal = Math.round(total * unitPrice);
        return {
          no: rowNum++,
          name: item.name,
          category: item.category || '-',
          supplier: item.supplier || '-',
          resto: `${rQty} ${item.unit || ''}`,
          central: `${cQty} ${item.unit || ''}`,
          total: `${total} ${item.unit || ''}`,
          price: `Rp ${unitPrice.toLocaleString('id-ID')}`,
          total_value: `Rp ${totalMaterialVal.toLocaleString('id-ID')}`,
          status: statusText
        };
      });

      const locText = safeActiveLoc === 'CENTRAL' ? 'Central' : (activeBranch?.name || 'Resto');
      const catText = catFilter === 'ALL' ? 'Semua Kategori' : catFilter;
      const queryText = search ? ` | Pencarian: "${search}"` : '';

      await exportWithAudit({
        format: 'pdf',
        filename: `Laporan_Stok_Ledger_${activeLoc}`,
        title: `Laporan Stok Barang (Stock Ledger)\nLokasi: ${locText} | Kategori: ${catText}${queryText} (${rows.length} item)`,
        tenantName: 'BARVENTIS - Sistem Manajemen Gudang',
        columns,
        rows,
        actionName: 'Stock Ledger Export PDF',
        role: profile?.role || 'SuperAdmin'
      });
    } catch (err) {
      console.error('Export PDF failed', err);
      window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: 'Gagal mengekspor PDF: ' + err.message, type: 'warning' } }));
    }
  };

  const [itemHistory, setItemHistory] = useState([]);
  const [ledgerLocationFilter, setLedgerLocationFilter] = useState('ALL');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const selectedMaterialId = selectedItem?.id;

  useEffect(() => {
    if (selectedMaterialId == null || historyTab !== 'LEDGER') return;
    let disposed = false;
    setItemHistory([]);
    setHistoryError('');
    setHistoryLoading(true);

    api.getTransactionsPaged({
      materialId: selectedMaterialId,
      pageSize: 50,
      location: ledgerLocationFilter !== 'ALL' ? ledgerLocationFilter : null,
    }).then(res => {
      if (!disposed) setItemHistory(res.data);
    }).catch(err => {
      if (!disposed) setHistoryError(err.message || 'Gagal memuat riwayat stok.');
    }).finally(() => {
      if (!disposed) setHistoryLoading(false);
    });

    return () => { disposed = true; };
  }, [selectedMaterialId, historyTab, ledgerLocationFilter]);

  return (
    <div className="stock-ledger-layout fade-in" style={{ display: 'flex', gap: '24px', position: 'relative' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* Filters */}
        <div data-tour="ledger-search-filter" className="glass-card" style={{ marginBottom: '24px', padding: '20px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
            {selectedItems.length > 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, background: 'var(--bg-secondary)', border: '1px solid var(--border)', padding: '6px 12px', borderRadius: 'var(--radius-md)' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>{selectedItems.length} Item Terpilih</span>
                <button className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.8rem', color: 'var(--danger)', borderColor: 'rgba(239,68,68,0.3)', background: 'rgba(239,68,68,0.05)' }} onClick={handleBulkDelete}>
                  <Trash2 size={14} style={{ marginRight: '6px' }}/> Hapus
                </button>
                <button className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.8rem' }} onClick={() => setSelectedItems([])}>Batal</button>
              </div>
            ) : (
              <>
                <div style={{ position: 'relative', flex: 1, minWidth: '200px' }}>
                  <Search size={18} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                  <input type="text" placeholder="Cari bahan atau supplier..." className="form-control" style={{ paddingLeft: '44px' }} value={search} onChange={e => { setSearch(e.target.value); setCurrentPage(1); }} />
                </div>
                {userDivisionScope === 'ALL' ? (
                  <select className="form-control" style={{ width: '165px', fontWeight: 600 }} value={divisionFilter} onChange={e => { setDivisionFilter(e.target.value); setCatFilter('ALL'); setCurrentPage(1); }}>
                    <option value="ALL">Semua Divisi</option>
                    <option value="BAR">Divisi Bar</option>
                    <option value="KITCHEN">Divisi Kitchen</option>
                    <option value="SERVICE">Divisi Service &amp; Alat</option>
                  </select>
                ) : (
                  <span style={{ padding: '7px 12px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent)' }}>
                    Divisi: {divisionFilter}
                  </span>
                )}
                <select className="form-control" style={{ width: '170px' }} value={catFilter} onChange={e => { setCatFilter(e.target.value); setCurrentPage(1); }}>
                  {categories.map(cat => <option key={cat} value={cat}>{cat === 'ALL' ? 'Semua Kategori' : cat}</option>)}
                  {!categories.includes('BEER') && <option value="BEER">BEER</option>}
                </select>
                <select className="form-control" style={{ width: '170px' }} value={supFilter} onChange={e => { setSupFilter(e.target.value); setCurrentPage(1); }}>
                  {uniqueSuppliersInStock.map(sup => <option key={sup} value={sup}>{sup === 'ALL' ? 'Semua Supplier' : sup}</option>)}
                </select>
                <select className="form-control" style={{ width: '150px' }} value={alertFilter} onChange={e => { setAlertFilter(e.target.value); setCurrentPage(1); }}>
                  <option value="ALL">Semua Status</option>
                  <option value="SAFE">Aman</option>
                  <option value="WARNING">Stok Menipis</option>
                  <option value="CRITICAL">Habis</option>
                </select>
                <select
                  className="form-control"
                  style={{ width: '155px', fontWeight: 600 }}
                  value={locationDropdownValue}
                  onChange={e => handleSelectDirectLocation(e.target.value)}
                  title="Pilih area stok"
                >
                  {canSwitchBranch && Array.isArray(branches) && branches.length > 0 ? (
                    branches.map(b => (
                      <option key={b.id} value={`BRANCH:${b.id}`}>
                        {b.name}
                      </option>
                    ))
                  ) : (
                    <option value="RESTO">{activeBranch?.name || 'Resto'}</option>
                  )}
                  <option value="CENTRAL">Central</option>
                </select>
                {!isReadOnlyStock && (
                  <>
                    <button className="btn btn-primary" style={{ padding: '8px 14px', fontSize: '0.8rem' }} onClick={() => setShowAddModal(true)}>
                      <Plus size={14} style={{ marginRight: '4px' }}/> Tambah Bahan
                    </button>
                    <button className="btn btn-secondary" style={{ padding: '8px 14px', fontSize: '0.8rem' }} onClick={() => setShowBulkImport(true)}>
                      <UploadCloud size={14} style={{ marginRight: '4px' }}/> Import
                    </button>
                  </>
                )}
                <ExportButton 
                  onExportExcel={handleExportExcel} 
                  onExportPDF={handleExportPDF} 
                  currentRole={profile?.role || 'SuperAdmin'} 
                />
                <PrintButton
                  currentRole={profile?.role || 'SuperAdmin'}
                  title="Cetak kartu stok"
                />
              </>
            )}
          </div>
        </div>

        {/* Print-only Document Header */}
        <div className="print-only print-header">
          <div className="print-header-brand">BARVENTIS — SISTEM MANAJEMEN GUDANG</div>
          <div style={{ fontSize: '13pt', fontWeight: 700, margin: '2px 0' }}>Laporan Kartu Stok Bahan Baku</div>
          <div className="print-header-meta">
            Lokasi: {activeLoc} | Kategori: {catFilter} | Pencarian: {search || 'Semua'} | Tanggal Cetak: {new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })}
          </div>
        </div>

        {/* Stock Table */}
        <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div data-tour="ledger-stock-table" className="table-container relative">
            <TableLoadingOverlay loading={loadingData && stock.length > 0} message="Menyinkronkan stok..." />
            {/* STOCK TABLE */}
            <table className="custom-table">
              <thead>
                <tr>
                  <th className="no-print" style={{ width: '40px', textAlign: 'center', padding: '14px 10px' }}>
                    <input type="checkbox" checked={filteredStock.length > 0 && selectedItems.length === filteredStock.length} onChange={toggleSelectAll} style={{ cursor: 'pointer' }} />
                  </th>
                  <th>Nama Bahan</th>
                  <th>Kategori</th>
                  <th>Supplier</th>
                  <th style={{ textAlign: 'right' }}>{activeLoc === 'ALL' ? 'Stok (Pack)' : `Stok (${activeLoc})`}</th>
                  <th style={{ textAlign: 'right' }}>Konversi</th>
                  <th style={{ textAlign: 'right' }} title="Harga beli terakhir dan WAC (rata-rata tertimbang) di lokasi yang dipilih">Harga/Pack<div style={{ fontSize: '0.6rem', fontWeight: 500 }}>terakhir · WAC</div></th>
                  <th style={{ textAlign: 'center' }}>Status</th>
                  <th className="no-print" style={{ textAlign: 'center' }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loadingData && stock.length === 0 ? (
                  <TableSkeletonRows
                    rows={8}
                    columns={[
                      { width: '40px', type: 'checkbox' },
                      { width: '220px', type: 'dual-text' },
                      { width: '130px', type: 'text' },
                      { width: '140px', type: 'text' },
                      { width: '110px', type: 'text', align: 'right' },
                      { width: '130px', type: 'text', align: 'right' },
                      { width: '110px', type: 'text', align: 'right' },
                      { width: '120px', type: 'badge' },
                      { width: '160px', type: 'actions' }
                    ]}
                  />
                ) : (
                  paginatedStock.map(item => {
                  const rQty = item.qty_resto || 0;
                  const cQty = item.qty_central || 0;
                  const total = rQty + cQty;
                  const min = item.min_stock || 15;
                  const priceView = ledgerPriceView(item, costMap, activeLoc);
                  const locQty = activeLoc === 'RESTO' ? rQty : (activeLoc === 'CENTRAL' ? cQty : total);
                  const pack = parseFullPack(item.full_pack, item.unit);
                  const convertedTotal = locQty * pack.size;
                  const convertedUnit = pack.unit.toUpperCase();

                  let badge = <span className="badge badge-success">Safe</span>;
                  if (locQty === 0) badge = <span className="badge badge-danger">Out</span>;
                  else if (locQty < min) badge = <span className="badge badge-warning">Low</span>;

                  // Expiry visual
                  const nearestExpiry = expiryMap[item.id];
                  const daysToExpiry = nearestExpiry
                    ? Math.ceil((new Date(nearestExpiry) - new Date()) / 86400000)
                    : null;

                  let expiryBadge;
                  if (daysToExpiry === null) {
                    expiryBadge = <div style={{width: 10, height: 10, borderRadius: '50%', background: '#9ca3af', display: 'inline-block'}} title="Tidak ada data" />;
                  } else if (daysToExpiry > 14) {
                    expiryBadge = <div style={{width: 10, height: 10, borderRadius: '50%', background: '#10b981', display: 'inline-block'}} title="Aman (>14 hari)" />;
                  } else if (daysToExpiry >= 4) {
                    expiryBadge = <div style={{width: 10, height: 10, borderRadius: '50%', background: '#f59e0b', display: 'inline-block'}} title="Peringatan (4-14 hari)" />;
                  } else {
                    expiryBadge = <div style={{width: 10, height: 10, borderRadius: '50%', background: '#ef4444', display: 'inline-block', animation: 'pulse 2s infinite'}} title="Kritis (<=3 hari)" />;
                  }

                  return (
                    <tr key={item.id ?? item.name} style={{ background: selectedItems.includes(item.name) ? 'rgba(59,130,246,0.05)' : 'transparent', transition: 'background 0.2s' }}>
                      <td className="no-print" style={{ textAlign: 'center', padding: '14px 10px' }}>
                        <input type="checkbox" checked={selectedItems.includes(item.name)} onChange={() => toggleSelectItem(item.name)} style={{ cursor: 'pointer' }} />
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontFamily: 'monospace', fontSize: '0.65rem', fontWeight: 700, padding: '1px 5px', borderRadius: '4px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--accent)' }}>
                            {item.sku || ('#MAT-' + String(item.id || '').slice(0, 6).toUpperCase())}
                          </span>
                          <div style={{ fontWeight: 600 }}>{item.name}</div>
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{formatCleanFullPackLabel(item.full_pack, item.unit)}</div>
                      </td>
                      <td><span className="badge badge-info" style={{ fontSize: '0.65rem' }}>{item.category}</span></td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{item.supplier}</td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 600, color: locQty < min ? 'var(--warning)' : 'var(--text-primary)' }}>
                          {locQty.toFixed(1)} <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{item.unit}</span>
                        </div>
                        {activeLoc === 'ALL' ? (
                          <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                            R: {rQty.toFixed(0)} | C: {cQty.toFixed(0)}
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.65rem', color: 'var(--accent)', fontWeight: 600 }}>
                            {activeLoc === 'RESTO' ? `Resto: ${rQty.toFixed(0)}` : activeLoc === 'CENTRAL' ? `Central: ${cQty.toFixed(0)}` : `Area: ${activeLoc}`}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 500, color: 'var(--accent)' }}>
                          {convertedTotal.toFixed(0)} <span style={{ fontSize: '0.7rem' }}>{convertedUnit}</span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        <div>{formatIDR(priceView.last)}</div>
                        {priceView.wac !== null && (
                          <div data-testid="ledger-wac" style={{ fontSize: '0.65rem', color: 'var(--accent)', fontWeight: 600 }}>
                            WAC {formatIDR(priceView.wac)}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'center', display: 'flex', gap: '6px', justifyContent: 'center', alignItems: 'center' }}>
                        {expiryBadge} {badge}
                      </td>
                      <td style={{ textAlign: 'center' }} className="no-print">
                        <div style={{ display: 'inline-flex', gap: '4px' }}>
                          {!isReadOnlyStock && (
                            <>
                              <button className="btn btn-secondary" style={{ padding: '5px', borderRadius: 'var(--radius-sm)' }} title="Edit Item" onClick={() => setEditItem({ ...item, originalName: item.name })}>
                                <Edit size={13} />
                              </button>
                              <button className="btn btn-secondary" style={{ padding: '5px', borderRadius: 'var(--radius-sm)' }} title="Sesuaikan / Ganti Stok" onClick={() => {
                                const targetLoc = (activeLoc !== 'ALL' && (activeLoc === 'CENTRAL' || activeLoc === 'RESTO')) ? activeLoc : 'RESTO';
                                const currentVal = targetLoc === 'CENTRAL' ? (item.qty_central || 0) : (item.qty_resto || 0);
                                setAdjustItem(item);
                                setAdjustLoc(targetLoc);
                                setAdjustType('OPNAME_ADJ');
                                setAdjustQty(String(currentVal));
                                setAdjustNotes('Koreksi stok awal / penyesuaian stok fisik aktual');
                              }}>
                                <Package size={13} />
                              </button>
                              <button
                                className="btn btn-secondary"
                                style={{ padding: '4px 7px', borderRadius: 'var(--radius-sm)', fontSize: '0.68rem', fontWeight: 700, color: total <= min ? 'var(--warning)' : 'var(--accent)' }}
                                title="Lapor Stok Habis / Ajukan Permintaan PO Cabang ke Purchasing"
                                onClick={() => navigate(`/dashboard/procurement?tab=invoicing&prefillMaterial=${encodeURIComponent(item.name)}`)}
                              >
                                Ajukan PO
                              </button>
                            </>
                          )}
                          <button className="btn btn-secondary" style={{ padding: '5px', borderRadius: 'var(--radius-sm)' }} title="Riwayat Mutasi Stok" onClick={() => { setSelectedItem(item); setLedgerLocationFilter(safeActiveLoc); }}>
                            <History size={13} />
                          </button>
                          {!isReadOnlyStock && (
                            <button className="btn btn-secondary" style={{ padding: '5px', borderRadius: 'var(--radius-sm)', color: 'var(--danger)' }} title="Delete" onClick={() => handleAttemptDelete(item.name)}>
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                }))}
                {!loadingData && filteredStock.length === 0 && (
                  <tr>
                    <td colSpan="9" style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--text-muted)' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                        <Package size={28} style={{ opacity: 0.35 }} />
                        <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>Tidak ada bahan baku ditemukan</span>
                        <span style={{ fontSize: '0.75rem', maxWidth: '380px', color: 'var(--text-secondary)' }}>
                          {safeActiveLoc !== 'ALL'
                            ? `Tidak ada item yang sesuai untuk filter lokasi "${safeActiveLoc}".`
                            : 'Coba sesuaikan kata kunci pencarian atau filter kategori Anda.'}
                        </span>
                        {safeActiveLoc !== 'ALL' && (
                          <button 
                            className="btn btn-secondary" 
                            style={{ marginTop: '6px', fontSize: '0.75rem', padding: '4px 12px' }}
                            onClick={() => setActiveLoc('ALL')}
                          >
                            Tampilkan Semua Lokasi
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '0 20px 16px' }}>
            <Pagination
              page={currentPage}
              pageSize={PAGE_SIZE}
              totalCount={filteredStock.length}
              onPageChange={setCurrentPage}
              itemLabel="bahan"
            />
          </div>
        </div>
      </div>

      {/* History Side Panel */}
      {selectedItem && (
        <div className="glass-card stock-ledger-detail-panel no-print" style={{ width: '360px', flexShrink: 0, position: 'sticky', top: 0, height: 'calc(100vh - 150px)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>Riwayat Stok</h3>
            <button className="btn btn-secondary" style={{ padding: '4px', borderRadius: '50%' }} onClick={() => setSelectedItem(null)}><X size={16} /></button>
          </div>
          <div style={{ padding: '12px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
              <span style={{ fontFamily: 'monospace', fontSize: '0.65rem', fontWeight: 700, padding: '1px 5px', borderRadius: '4px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--accent)' }}>
                {selectedItem.sku || ('#MAT-' + String(selectedItem.id || '').slice(0, 8).toUpperCase())}
              </span>
              <h4 style={{ fontWeight: 700, fontSize: '0.9rem', margin: 0 }}>{selectedItem.name}</h4>
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{selectedItem.category} · {selectedItem.supplier}</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px' }}>Pack: {selectedItem.full_pack || selectedItem.unit}</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', borderTop: '1px solid var(--border)', paddingTop: '8px' }}>
              <div><div style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>Resto</div><div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{(selectedItem.qty_resto || 0).toFixed(1)} {selectedItem.unit}</div></div>
              <div><div style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>Central</div><div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{(selectedItem.qty_central || 0).toFixed(1)} {selectedItem.unit}</div></div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '4px', marginBottom: '8px' }}>
            <button className={`btn ${historyTab === 'LEDGER' ? 'btn-primary' : 'btn-secondary'}`} style={{ padding: '4px 8px', fontSize: '0.75rem', flex: 1 }} onClick={() => setHistoryTab('LEDGER')}>Mutasi Gudang</button>
            <button className={`btn ${historyTab === 'PURCHASES' ? 'btn-primary' : 'btn-secondary'}`} style={{ padding: '4px 8px', fontSize: '0.75rem', flex: 1 }} onClick={() => setHistoryTab('PURCHASES')}>Riwayat Pembelian</button>
          </div>
          {historyTab === 'LEDGER' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px', padding: '0 2px' }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Filter Lokasi:</span>
              <select
                className="form-control"
                style={{ padding: '2px 8px', fontSize: '0.7rem', height: '26px', width: 'auto', flex: 1, maxWidth: '180px' }}
                value={ledgerLocationFilter}
                onChange={e => setLedgerLocationFilter(e.target.value)}
              >
                {locations.filter(l => ['ALL', 'RESTO', 'CENTRAL'].includes(l.code)).map(l => (
                  <option key={l.code} value={l.code}>{l.shortName || l.name}</option>
                ))}
              </select>
            </div>
          )}
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {historyTab === 'LEDGER' && itemHistory.map(tx => (
              <div key={tx.id} style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border)', padding: '8px 10px', borderRadius: 'var(--radius-md)', fontSize: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ fontFamily: 'monospace', fontSize: '0.6rem', color: 'var(--text-muted)', background: 'var(--bg-secondary)', padding: '1px 4px', borderRadius: '3px', border: '1px solid var(--border)' }}>
                      #{String(tx.id || '').slice(0, 8)}
                    </span>
                    <span style={{ fontWeight: 600 }}>{tx.type}</span>
                  </div>
                  <span style={{ color: tx.qty > 0 ? 'var(--success)' : 'var(--danger)', fontWeight: 700 }}>{tx.qty > 0 ? `+${tx.qty}` : tx.qty}</span>
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.65rem' }}>{tx.location} · {tx.date}</div>
                {tx.notes && <div style={{ fontSize: '0.65rem', marginTop: '4px', color: 'var(--text-secondary)', fontStyle: 'italic' }}>"{tx.notes}"</div>}
              </div>
            ))}
            {historyTab === 'LEDGER' && historyLoading && <div role="status">Memuat riwayat stok…</div>}
            {historyTab === 'LEDGER' && historyError && <div role="alert">{historyError}</div>}
            {historyTab === 'LEDGER' && !historyLoading && !historyError && itemHistory.length === 0 && <div style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)', fontSize: '0.75rem' }}>Belum ada riwayat.</div>}
            
            {historyTab === 'PURCHASES' && purchaseHistory.map(p => (
              <div key={p.id} style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border)', padding: '8px 10px', borderRadius: 'var(--radius-md)', fontSize: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ fontFamily: 'monospace', fontSize: '0.6rem', color: 'var(--text-muted)', background: 'var(--bg-secondary)', padding: '1px 4px', borderRadius: '3px', border: '1px solid var(--border)' }}>
                      #{String(p.id || '').slice(0, 8)}
                    </span>
                    <span style={{ fontWeight: 700, color: 'var(--accent)' }}>{p.suppliers?.name || 'Tunai / Tanpa Supplier'}</span>
                  </div>
                  <span style={{ fontWeight: 700, color: 'var(--success)' }}>+{p.qty} {p.unit}</span>
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.65rem', display: 'flex', justifyContent: 'space-between' }}>
                  <span>{p.date}</span>
                  <span style={{ fontWeight: 600 }}>{formatIDR(p.qty * p.unit_price)}</span>
                </div>
                {p.notes && <div style={{ fontSize: '0.65rem', marginTop: '4px', color: 'var(--text-secondary)', fontStyle: 'italic' }}>"{p.notes}"</div>}
              </div>
            ))}
            {historyTab === 'PURCHASES' && purchaseHistory.length === 0 && <div style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)', fontSize: '0.75rem' }}>Belum ada riwayat pembelian.</div>}
          </div>
        </div>
      )}

      {/* Adjust Stock Slide-over Modal */}
      {adjustItem && (
        <div onClick={requestCloseAdjustModal} style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)', zIndex: 1000, display: 'flex', justifyContent: 'flex-end', animation: 'fadeIn 0.2s ease' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '400px', background: 'var(--bg-primary)', height: '100vh', padding: '32px 24px', overflowY: 'auto', borderLeft: '1px solid var(--border)', boxShadow: '-10px 0 30px rgba(0,0,0,0.1)', animation: 'slideInRight 0.3s ease' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Koreksi Stok</h3>
              <button style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-muted)' }} onClick={() => setAdjustItem(null)}><X size={16} /></button>
            </div>
            <div style={{ marginBottom: '20px', padding: '12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Bahan</span>
              <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '1rem' }}>{adjustItem.name}</div>
            </div>
            <form onSubmit={handleAdjustSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">Lokasi Gudang</label>
                <select
                  className="form-control"
                  value={adjustLoc}
                  onChange={e => {
                    const nextLoc = e.target.value;
                    setAdjustLoc(nextLoc);
                    if (adjustType === 'OPNAME_ADJ') {
                      const cur = nextLoc === 'CENTRAL' ? (adjustItem.qty_central || 0) : (adjustItem.qty_resto || 0);
                      setAdjustQty(String(cur));
                    }
                  }}
                >
                  {locations.filter(l => l.code !== 'ALL').map(l => (
                    <option key={l.code} value={l.code}>{l.name} ({l.code})</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Mode Penyesuaian Stok</label>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '6px' }}>
                  Pilih <strong>Ganti Stok Aktual</strong> untuk menggantikan angka stok yang salah, atau <strong>Tambah Stok</strong> untuk menambah saldo.
                </div>
                <select className="form-control" value={adjustType} onChange={e => setAdjustType(e.target.value)}>
                  <option value="OPNAME_ADJ">Ganti Stok Aktual / Koreksi Saldo Awal (Set Nilai Baru)</option>
                  <option value="IN">Tambah Stok Masuk (+ IN)</option>
                </select>
              </div>
              {(() => {
                const currentVal = Number(adjustLoc === 'CENTRAL' ? (adjustItem.qty_central || 0) : (adjustItem.qty_resto || 0));
                const inputNum = parseFloat(adjustQty);
                const resultingStock = Number.isFinite(inputNum)
                  ? (adjustType === 'OPNAME_ADJ' ? Math.max(0, inputNum) : currentVal + Math.abs(inputNum))
                  : currentVal;
                const delta = resultingStock - currentVal;
                return (
                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Stok Saat Ini ({adjustLoc}):</div>
                      <strong style={{ fontSize: '0.95rem', color: 'var(--text-primary)' }}>{currentVal} {adjustItem.unit}</strong>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ color: 'var(--text-muted)' }}>Stok Setelah Simpan:</div>
                      <strong style={{ fontSize: '0.95rem', color: 'var(--accent)' }}>
                        {Number(resultingStock.toFixed(4))} {adjustItem.unit}
                      </strong>
                      <span style={{ marginLeft: '6px', fontSize: '0.72rem', color: delta >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                        ({delta >= 0 ? `+${Number(delta.toFixed(4))}` : Number(delta.toFixed(4))})
                      </span>
                    </div>
                  </div>
                );
              })()}
              <div className="form-group">
                <label className="form-label">
                  {adjustType === 'OPNAME_ADJ' ? `Stok Aktual Baru (${adjustItem.unit})` : `Jumlah Tambahan (${adjustItem.unit})`}
                </label>
                <input type="number" step="any" min="0" className="form-control" placeholder="Isi angka stok..." required value={adjustQty} onChange={e => setAdjustQty(e.target.value)} />
              </div>
              <div className="form-group">
                <label className="form-label">Catatan Koreksi *</label>
                <textarea className="form-control" rows="3" placeholder="Alasan koreksi stok awal / fisik..." value={adjustNotes} onChange={e => setAdjustNotes(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
                <button type="button" className="btn btn-secondary" style={{ flex: 1, padding: '12px' }} onClick={() => setAdjustItem(null)}>Batal</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2, padding: '12px', fontWeight: 700 }}>
                  {adjustType === 'OPNAME_ADJ' ? 'Ganti Stok Sekarang' : 'Tambah Stok'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Item Slide-over Modal */}
      {editItem && (
        <div onClick={requestCloseEditModal} style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)', zIndex: 1000, display: 'flex', justifyContent: 'flex-end', animation: 'fadeIn 0.2s ease' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '450px', background: 'var(--bg-primary)', height: '100vh', padding: '32px 24px', overflowY: 'auto', borderLeft: '1px solid var(--border)', boxShadow: '-10px 0 30px rgba(0,0,0,0.1)', animation: 'slideInRight 0.3s ease' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Edit Bahan</h3>
              <button style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-muted)' }} onClick={() => setEditItem(null)}><X size={16} /></button>
            </div>
            <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">Nama Bahan</label>
                <input type="text" className="form-control" value={editItem.name} onChange={e => setEditItem({ ...editItem, name: e.target.value })} />
              </div>
              <div className="form-group">
                <label className="form-label">Kategori</label>
                <select className="form-control" value={editItem.category} onChange={e => setEditItem({ ...editItem, category: e.target.value })}>
                  {[...new Set(stock.map(s => s.category))].map(cat => <option key={cat} value={cat}>{cat}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Supplier</label>
                <input type="text" list="supplier-list-edit" className="form-control" placeholder="Pilih atau ketik supplier..." value={editItem.supplier} onChange={e => setEditItem({ ...editItem, supplier: e.target.value })} />
                <datalist id="supplier-list-edit">
                  {suppliers.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
                </datalist>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">Satuan Pack</label>
                  <input
                    type="text" list="pack-unit-list-edit" className="form-control"
                    placeholder="mis. Carton, pck, kaleng"
                    value={editItem.unit || ''}
                    onChange={e => {
                      const newUnit = e.target.value;
                      // Keep the pack-label side of a structured "X = Y unit"
                      // Full Pack in sync with this field, so they never disagree.
                      const structured = parseStructuredFullPack(editItem.full_pack);
                      const newFullPack = structured
                        ? `${newUnit} = ${structured.contentQty}${structured.contentUnit ? ' ' + structured.contentUnit : ''}`
                        : editItem.full_pack;
                      setEditItem({ ...editItem, unit: newUnit, full_pack: newFullPack });
                    }}
                  />
                  <datalist id="pack-unit-list-edit">
                    {['pck', 'Btl', 'Carton', 'kaleng', 'pcs', 'Galon', 'Kg', 'gr', 'ml'].map(u => <option key={u} value={u} />)}
                  </datalist>
                </div>
                <div className="form-group">
                  <label className="form-label">Isi Kemasan</label>
                  <input type="text" className="form-control" placeholder="contoh: 1000 gr" value={editItem.full_pack || ''} onChange={e => setEditItem({ ...editItem, full_pack: e.target.value })} />
                </div>
              </div>
              <KonversiSatuanFields
                packUnit={editItem.unit}
                fullPack={editItem.full_pack}
                price={editItem.new_price ?? editItem.price}
                onChangeFullPack={fp => setEditItem({ ...editItem, full_pack: fp })}
                instanceId="edit"
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 my-3">
                <label className="flex items-start gap-2 rounded-lg border p-3" style={{ borderColor: 'var(--border)' }}>
                  <input type="checkbox" checked={Boolean(editItem.broken_tracking_enabled)} onChange={e => setEditItem({ ...editItem, broken_tracking_enabled: e.target.checked })} />
                  <span><strong className="block text-sm">Wajib timbang BROKEN</strong><small style={{ color: 'var(--text-muted)' }}>Input sisa kemasan terbuka saat closing.</small></span>
                </label>
                <label className="flex items-start gap-2 rounded-lg border p-3" style={{ borderColor: 'var(--border)' }}>
                  <input type="checkbox" checked={Boolean(editItem.expiry_tracking_enabled)} onChange={e => setEditItem({ ...editItem, expiry_tracking_enabled: e.target.checked })} />
                  <span><strong className="block text-sm">Lacak kedaluwarsa (FEFO)</strong><small style={{ color: 'var(--text-muted)' }}>Lacak batch dan tanggal kedaluwarsa.</small></span>
                </label>
              </div>
              <div className="form-group">
                <label className="form-label">Stok Minimum ({editItem.unit})</label>
                <input type="number" className="form-control" value={editItem.min_stock || 15} onChange={e => setEditItem({ ...editItem, min_stock: parseInt(e.target.value) || 15 })} />
              </div>
              
              <div style={{ padding: '16px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                <h4 style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '12px', color: 'var(--text-primary)' }}>Stok Fisik (Opsional)</h4>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '16px' }}>
                  Mengubah angka ini mencatat koreksi stok.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                  <div className="form-group mb-0">
                    <label className="form-label" style={{fontSize: '0.75rem'}}>Stok Resto Bar</label>
                    <input type="number" step="any" className="form-control" 
                      value={editItem.qty_resto !== undefined ? editItem.qty_resto : (stock.find(s => s.id === editItem.id)?.qty_resto || 0)} 
                      onChange={e => setEditItem({ ...editItem, qty_resto: parseFloat(e.target.value) || 0 })} />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label" style={{fontSize: '0.75rem'}}>Stok Central</label>
                    <input type="number" step="any" className="form-control" 
                      value={editItem.qty_central !== undefined ? editItem.qty_central : (stock.find(s => s.id === editItem.id)?.qty_central || 0)} 
                      onChange={e => setEditItem({ ...editItem, qty_central: parseFloat(e.target.value) || 0 })} />
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginTop: '16px' }}>
                <div className="form-group">
                  <label className="form-label">Harga Lama (IDR)</label>
                  <input type="number" className="form-control" value={editItem.price || 0} readOnly style={{ color: 'var(--text-muted)' }} />
                </div>
                <div className="form-group">
                  <label className="form-label">Harga Baru (IDR)</label>
                  <input type="number" className="form-control" value={editItem.new_price || 0} onChange={e => setEditItem({ ...editItem, new_price: parseInt(e.target.value) || 0 })} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
                <button type="button" className="btn btn-secondary" style={{ flex: 1, padding: '12px' }} onClick={() => setEditItem(null)}>Batal</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2, padding: '12px', fontWeight: 700 }}>Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add New Material Slide-over Modal */}
      {showAddModal && (
        <div onClick={requestCloseAddModal} style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)', zIndex: 1000, display: 'flex', justifyContent: 'flex-end', animation: 'fadeIn 0.2s ease' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '450px', background: 'var(--bg-primary)', height: '100vh', padding: '32px 24px', overflowY: 'auto', borderLeft: '1px solid var(--border)', boxShadow: '-10px 0 30px rgba(0,0,0,0.1)', animation: 'slideInRight 0.3s ease' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Tambah Bahan</h3>
              <button style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-muted)' }} onClick={requestCloseAddModal}><X size={16} /></button>
            </div>
            <form onSubmit={handleAddSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">Nama Bahan</label>
                <input type="text" className="form-control" required placeholder="Contoh: Vanilla Extract" value={newItem.name} onChange={e => setNewItem({ ...newItem, name: e.target.value })} />
              </div>
              <div className="form-group">
                <label className="form-label">Kategori</label>
                <select className="form-control" value={newItem.category} onChange={e => setNewItem({ ...newItem, category: e.target.value })}>
                  {[...new Set(stock.map(s => s.category))].map(cat => <option key={cat} value={cat}>{cat}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Supplier</label>
                <input type="text" list="supplier-list-add" className="form-control" placeholder="Pilih atau ketik supplier..." value={newItem.supplier} onChange={e => setNewItem({ ...newItem, supplier: e.target.value })} />
                <datalist id="supplier-list-add">
                  {suppliers.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
                </datalist>
              </div>
              <TwoTierConversionEditor
                allowDirect
                unit={newItem.unit}
                fullPack={newItem.full_pack}
                price={newItem.price}
                onChange={({ unit, full_pack, directMode }) => setNewItem(current => ({
                  ...current, unit, full_pack,
                  ...(directMode === undefined ? {} : {
                    price: '', initial_qty_resto: 0, initial_qty_central: 0,
                    broken_tracking_enabled: !directMode,
                  }),
                }))}
                instanceId="ledger-add"
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 my-3">
                <label className="flex items-start gap-2 rounded-lg border p-3" style={{ borderColor: 'var(--border)' }}>
                  <input type="checkbox" checked={Boolean(newItem.broken_tracking_enabled)} onChange={e => setNewItem({ ...newItem, broken_tracking_enabled: e.target.checked })} />
                  <span><strong className="block text-sm">Wajib timbang BROKEN</strong><small style={{ color: 'var(--text-muted)' }}>Input sisa kemasan terbuka saat closing.</small></span>
                </label>
                <label className="flex items-start gap-2 rounded-lg border p-3" style={{ borderColor: 'var(--border)' }}>
                  <input type="checkbox" checked={Boolean(newItem.expiry_tracking_enabled)} onChange={e => setNewItem({ ...newItem, expiry_tracking_enabled: e.target.checked })} />
                  <span><strong className="block text-sm">Lacak kedaluwarsa (FEFO)</strong><small style={{ color: 'var(--text-muted)' }}>Lacak batch dan tanggal kedaluwarsa.</small></span>
                </label>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">Stok Minimum ({newItem.unit})</label>
                  <input type="number" className="form-control" value={newItem.min_stock} onChange={e => setNewItem({ ...newItem, min_stock: parseInt(e.target.value) || 15 })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Harga beli per {newItem.unit} (Rp)</label>
                  <input type="number" min="0" step="0.01" className="form-control" placeholder="Harga beli" value={newItem.price ?? ''} onChange={e => setNewItem({ ...newItem, price: e.target.value })} />
                </div>
              </div>

              <div style={{ padding: '16px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                <h4 style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '12px', color: 'var(--text-primary)' }}>Stok Awal (Opsional)</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                  <div className="form-group mb-0">
                    <label className="form-label" style={{fontSize: '0.75rem'}}>Stok Resto Bar ({newItem.unit})</label>
                    <input type="number" step="any" className="form-control"
                      value={newItem.initial_qty_resto}
                      onChange={e => setNewItem({ ...newItem, initial_qty_resto: parseFloat(e.target.value) || 0 })} />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label" style={{fontSize: '0.75rem'}}>Stok Central ({newItem.unit})</label>
                    <input type="number" step="any" className="form-control"
                      value={newItem.initial_qty_central}
                      onChange={e => setNewItem({ ...newItem, initial_qty_central: parseFloat(e.target.value) || 0 })} />
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
                <button type="button" className="btn btn-secondary" style={{ flex: 1, padding: '12px' }} onClick={requestCloseAddModal}>Batal</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2, padding: '12px', fontWeight: 700 }}>Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <BulkImport
        isOpen={showBulkImport}
        onClose={() => setShowBulkImport(false)}
        type="materials"
        title="Import Bahan Baku"
        description="Unggah master bahan dari Excel."
        currentData={stock}
        onCommit={async (rows) => {
          const res = await api.bulkImportMaterials(rows);
          if (res.success > 0) refreshData();
          return res;
        }}
        expectedColumns={[
          { key: 'NO', label: 'NO', required: false, type: 'number', description: 'Nomor', sample: 1 },
          { key: 'sku', label: 'KODE ITEM', required: false, type: 'string', description: 'Kode/ID unik bahan baku (opsional) — dipakai resep untuk mencocokkan bahan secara otomatis & integrasi backend lain. Kosongkan untuk bahan lama tanpa kode.', sample: 'MTR-0001' },
          { key: 'name', label: 'NAMA ITEM', required: true, type: 'string', description: 'Nama unik bahan baku', sample: 'Espresso Bean' },
          { key: 'category', label: 'Kategori', required: true, type: 'string', description: 'Kategori (Coffee, Milk, dll)', sample: 'Coffee & Tea' },
          { key: 'supplier', label: 'SUPPLIER', required: false, type: 'string', description: 'Nama supplier', sample: 'Vendor A' },
          { key: 'unit', label: 'UNIT', required: true, type: 'string', description: 'Satuan beli (pck, btl, ltr, dll)', sample: 'kg' },
          { key: 'full_pack', label: 'Full', required: false, type: 'string', description: 'Isi per pack. Format bebas (1000 gr) untuk kasus sederhana, atau format terstruktur "PackLabel = Qty Satuan" (mis. "Carton = 24 pcs") kalau 1 pack berisi beberapa satuan kecil — sama dengan kolom Konversi Isi di halaman Materials.', sample: 'Carton = 24 pcs' },
          { key: 'price', label: 'Price', required: true, type: 'number', description: 'Harga beli (angka)', sample: 120000 },
          { key: 'min_stock', label: 'Min Stock', required: false, type: 'number', description: 'Batas alert stok minimum', sample: 5 },
          { key: 'qty_resto', label: 'Stok Awal', labels: ['Stok Awal', 'Stok Akhir Resto 31 Agu'], required: false, type: 'number', description: 'Stok aktif Bar Resto (diisi Stok Akhir 31 Agustus 2026)', sample: 10 },
          { key: 'qty_central', label: 'Stok Central', labels: ['Stok Central', 'Stok Akhir Central 31 Agu'], required: false, type: 'number', description: 'Stok aktif Gudang Central (opsional)', sample: 5 },
          { key: 'history_opening_qty', label: 'Histori Stok Awal 1 Agu', required: false, type: 'number', description: 'Riwayat stok awal 1 Agustus 2026 (opsional, dicatat ke ledger histori)', sample: 12 },
          { key: 'history_in_qty', label: 'Histori Masuk Agu', required: false, type: 'number', description: 'Riwayat total barang masuk Agustus 2026 (opsional)', sample: 5 },
          { key: 'history_out_qty', label: 'Histori Keluar Agu', required: false, type: 'number', description: 'Riwayat total pemakaian Agustus 2026 (opsional)', sample: 7 },
          { key: 'history_full_qty', label: 'Histori Fisik Full 31 Agu', required: false, type: 'number', description: 'Riwayat stok fisik utuh 31 Agustus 2026 (opsional)', sample: 9 },
          { key: 'history_broken_qty', label: 'Histori Fisik Broken 31 Agu', required: false, type: 'number', description: 'Riwayat stok fisik bukaan 31 Agustus 2026 (opsional)', sample: 1 }
        ]}
      />

      {/* Unsaved Input Confirmation Modal (FT-02.2 Safety Guard) */}
      {unsavedCloseConfirm && (
        <div
          className="modal-overlay"
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: '16px' }}
          onClick={() => setUnsavedCloseConfirm(null)}
        >
          <div
            className="glass-card modal-card"
            style={{ width: '420px', maxWidth: 'calc(100vw - 32px)', padding: '24px', border: '1px solid var(--border)' }}
            onClick={e => e.stopPropagation()}
          >
            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: '0 0 8px 0', color: 'var(--text-primary)' }}>
              Data Input Belum Disimpan
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '0 0 20px 0', lineHeight: 1.5 }}>
              Kamu sudah mengisi beberapa kolom pada formulir ini. Apakah ingin melanjutkan pengisian atau keluar dari sidebar?
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, minWidth: '140px', padding: '10px 14px', fontWeight: 600 }}
                onClick={() => {
                  const type = unsavedCloseConfirm.modalType;
                  setUnsavedCloseConfirm(null);
                  if (type === 'ADD') {
                    setShowAddModal(false);
                    setNewItem({ name: '', category: 'Coffee & Tea', unit: 'pck', full_pack: '1000 grm', price: 0, new_price: 0, supplier: '', min_stock: 15, initial_qty_resto: 0, initial_qty_central: 0, broken_tracking_enabled: true, expiry_tracking_enabled: false });
                  } else if (type === 'EDIT') {
                    setEditItem(null);
                  } else if (type === 'ADJUST') {
                    setAdjustItem(null);
                    setAdjustQty('');
                    setAdjustNotes('');
                  }
                }}
              >
                Keluar & Hapus Isian
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1, minWidth: '140px', padding: '10px 14px', fontWeight: 700 }}
                onClick={() => setUnsavedCloseConfirm(null)}
              >
                Lanjutkan Input
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Force Delete Dependency Modal */}
      {dependencyDeleteModal && (
        <div className="modal-overlay" style={{ position: 'fixed', top: '0', left: '0', right: '0', bottom: '0', background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div className="glass-card modal-card" style={{ width: '400px', maxWidth: 'calc(100vw - 32px)', maxHeight: '90vh', overflowY: 'auto', padding: '24px', border: '1px solid var(--danger)' }}>
            <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
              <div style={{ background: 'rgba(239, 68, 68, 0.1)', padding: '12px', borderRadius: '50%' }}>
                <Trash2 size={24} style={{ color: 'var(--danger)' }} />
              </div>
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0 0 8px 0', color: 'var(--danger)' }}>Hapus Bahan Baku?</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
                  Bahan <strong>"{dependencyDeleteModal.name}"</strong> masih dipakai di <strong>{dependencyDeleteModal.count} resep</strong>. Lanjut hapus dari semua resep tersebut?
                </p>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setDependencyDeleteModal(null)}>Batal</button>
              <button type="button" className="btn btn-danger" style={{ background: 'var(--danger)', color: 'white' }} onClick={confirmForceDelete}>Hapus</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function StockLedger(props) {
  return <ErrorBoundary><StockLedgerInner {...props} /></ErrorBoundary>;
}
