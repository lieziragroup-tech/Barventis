import { resolveInternalRole, canReceiveBranchShipment } from '../../services/modules/internalRoles';
import { resolveDashboardRole, canViewFinancialMetrics } from '../../services/modules/roleBoundaryUtils';
import { confirmAction } from '../../utils/confirmDialog';
import { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Search,
  Plus,
  X,
  Check,
  ArrowRightLeft,
  ArrowRight,
  Info,
  Package,
  TrendingUp,
  AlertCircle,
  RotateCcw,
  CheckCircle2, XCircle,
  Loader2,
  Calendar,
  Building,
  Store,
  Send,
  HelpCircle,
  ChevronDown,
  Trash2,
  Sparkles,
  Truck,
  ClipboardCheck
} from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import { formatLocationDisplay } from '../../utils/locationLabelUtils';
import UnsavedChangesModal, { useBeforeUnloadGuard } from '../../components/shared/UnsavedChangesModal';
import Pagination from '../../components/shared/Pagination';
import MaterialAutocomplete from '../../components/shared/MaterialAutocomplete';
import useIsMobile from '../../hooks/useIsMobile';
import { locationService } from '../../services/locationService';
import { isOverReceived, transferItemName, transferItemUnit } from '../../services/transferItemLabel';

const formatTransferRef = (rawId) => {
  const s = String(rawId || '-');
  const uuidMatch = s.match(/^TRF-([0-9a-f]{6})[0-9a-f-]{20,}$/i);
  if (uuidMatch) return `TRF-${uuidMatch[1].toUpperCase()}`;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s)) return `TRF-${s.slice(0, 6).toUpperCase()}`;
  return s;
};

const CENTRAL_READINESS_LABELS = {
  WAREHOUSE_UNAVAILABLE: 'Gudang Central aktif belum dapat ditentukan.',
  MATERIAL_MISSING: 'Padanan bahan aktif dengan satuan yang sama belum tersedia.',
  MATERIAL_AMBIGUOUS: 'Ada lebih dari satu padanan bahan di master Central.',
  INSUFFICIENT_STOCK: 'Stok gudang Central tidak cukup.',
};

function DispatchReadiness({ request, error }) {
  const available = request.materials?.qty_central;
  return (
    <div className="text-xs">
      {available != null && <div>Stok gudang Central {available} {request.materials?.unit}</div>}
      {error
        ? <div role="alert" className="text-rose-600">{error}</div>
        : <div>{CENTRAL_READINESS_LABELS[request.central_readiness]}</div>}
    </div>
  );
}

export default function InterBranchTransfer() {
  const {
    currentTenant,
    stock,
    refreshData,
    showToast,
    branches,
    activeBranch,
    activeBranchId
  } = useData();
  const { activeUser } = useAuth();
  const internalRole = resolveInternalRole(activeUser);
  const canRequestShipment = internalRole === 'Head Bar';
  const canDispatchShipment = internalRole === 'Central';
  const isBranchReceiver = internalRole === 'Head Bar' || internalRole === 'Bar';
  const canCreateTransfer = canRequestShipment || canDispatchShipment;
  const transferActionLabel = canRequestShipment ? 'Minta Barang' : 'Buat Mutasi';
  const [receiptProofFile, setReceiptProofFile] = useState(null);
  const canSeeValuation = canViewFinancialMetrics(resolveDashboardRole(activeUser));
  const isMobile = useIsMobile(768);
  const [showTransferGuide, setShowTransferGuide] = useState(false);

  const activeBranches = useMemo(
    () => (branches || []).filter(b => b.is_active !== false),
    [branches]
  );
  const branchById = useMemo(
    () => new Map((branches || []).map(b => [b.id, b])),
    [branches]
  );
  const otherBranches = useMemo(
    () => activeBranches.filter(b => b.id !== activeBranchId),
    [activeBranches, activeBranchId]
  );

  const [selectedMode, setSelectedMode] = useState(null);
  const transferMode = 'INTERNAL'; // FT-05.1 & FT-05.2: Disatukan menjadi 1 segmen menu Mutasi Gudang terpadu
  const [filterByRoleUuid, setFilterByRoleUuid] = useState(true);
  const [locations, setLocations] = useState(() => locationService.getLocations(currentTenant?.id));
  useEffect(() => {
    const updateLocs = () => {
      setLocations(locationService.getLocations(currentTenant?.id));
    };
    updateLocs();
    return locationService.subscribe(updateLocs);
  }, [currentTenant]);

  // Multi-Item Transfer Cart & Global Route Header
  const [routeHeader, setRouteHeader] = useState({
    source_branch: 'Central',
    target_branch: 'Resto',
    notes: ''
  });

  const userRoleLower = String(activeUser?.role || '').trim().toLowerCase();
  const isMultiBranchTransferRole =
    userRoleLower.includes('owner') ||
    userRoleLower.includes('admin') ||
    userRoleLower === 'central';

  const unifiedEndpoints = useMemo(() => {
    const allEps = locationService.getUnifiedTransferEndpoints(currentTenant?.id, branches, activeBranchId) || [];
    if (isMultiBranchTransferRole) return allEps;
    // Branch-scoped users (Head Bar BSD, Bar BSD, Head Bar Kasuna, Bar Kasuna, Kitchen, Service)
    // only see Central Warehouse and their own active branch destinations (never other branches).
    const ownBranchGroup = `Area Internal (${activeBranch?.name || 'Cabang Aktif'})`;
    return allEps.filter((ep) => {
      if (ep.group === 'Gudang Pusat (Central)') return true;
      if (ep.group === ownBranchGroup) return true;
      if (activeBranchId && ep.branchId && String(ep.branchId) === String(activeBranchId)) return true;
      return false;
    });
  }, [currentTenant?.id, branches, activeBranchId, locations, isMultiBranchTransferRole, activeBranch?.name]);

  // Auto-set default route: Asal = Central Warehouse -> Tujuan = Area cabang sendiri (tidak pernah dobel Central)
  useEffect(() => {
    if (!Array.isArray(unifiedEndpoints) || unifiedEndpoints.length === 0) return;
    const validNames = new Set(unifiedEndpoints.map((ep) => ep.name));
    const centralEp = unifiedEndpoints.find((ep) => ep.group === 'Gudang Pusat (Central)') || unifiedEndpoints[0];
    const nonCentralEps = unifiedEndpoints.filter((ep) => ep.group !== 'Gudang Pusat (Central)');
    const preferredTarget =
      nonCentralEps.find((ep) => userRoleLower.includes('bar') && String(ep.name || '').toLowerCase().includes('bar')) ||
      nonCentralEps.find((ep) => userRoleLower.includes('kitchen') && String(ep.name || '').toLowerCase().includes('kitchen')) ||
      nonCentralEps[0] ||
      centralEp;

    setRouteHeader((prev) => {
      const nextSource = validNames.has(prev.source_branch) ? prev.source_branch : centralEp.name;
      let nextTarget = validNames.has(prev.target_branch) ? prev.target_branch : preferredTarget.name;
      if (nextTarget === nextSource && preferredTarget && preferredTarget.name !== nextSource) {
        nextTarget = preferredTarget.name;
      }
      if (nextSource === prev.source_branch && nextTarget === prev.target_branch) return prev;
      return { ...prev, source_branch: nextSource, target_branch: nextTarget };
    });
  }, [unifiedEndpoints, userRoleLower]);
  const requestSource = unifiedEndpoints.find(ep => ep.endpointType === 'CENTRAL');
  const requestTarget = unifiedEndpoints.find(ep => ep.code === 'RESTO' && ep.branchId === activeUser?.branch_id);
  const canRequestForActiveBranch = Boolean(requestSource && requestTarget && activeBranchId === activeUser?.branch_id);

  const targetEndpointMeta = useMemo(
    () => unifiedEndpoints.find(ep => ep.name === routeHeader.target_branch) || null,
    [unifiedEndpoints, routeHeader.target_branch]
  );
  const roleFilteredMaterials = useMemo(() => {
    if (!filterByRoleUuid || !targetEndpointMeta || !Array.isArray(targetEndpointMeta.allowedCategories) || targetEndpointMeta.allowedCategories.length === 0) {
      return stock || [];
    }
    const allowedSet = new Set(targetEndpointMeta.allowedCategories.map(c => c.toLowerCase().trim()));
    const filtered = (stock || []).filter(m => allowedSet.has(String(m.category || '').toLowerCase().trim()));
    return filtered.length > 0 ? filtered : (stock || []);
  }, [stock, filterByRoleUuid, targetEndpointMeta]);

  const [transfers, setTransfers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [dispatchFeedback, setDispatchFeedback] = useState(null);
  useEffect(() => setDispatchFeedback(null), [activeUser?.id, activeBranchId]);
  const [shipments, setShipments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyTxId, setBusyTxId] = useState(null);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [showModal, setShowModal] = useState(false);


  // Inter-Branch Dispatch & Receive Modals
  const [showInterBranchModal, setShowInterBranchModal] = useState(false);
  const [interBranchTargetId, setInterBranchTargetId] = useState('');
  const [interBranchNotes, setInterBranchNotes] = useState('');
  const [interBranchCart, setInterBranchCart] = useState([]);
  const [directionFilter, setDirectionFilter] = useState('ALL');
  const [receiveModalShipment, setReceiveModalShipment] = useState(null);
  const [receiveQtys, setReceiveQtys] = useState({});
  const [receivingSaving, setReceivingSaving] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [targetFilter, setTargetFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const itemsPerPage = 10;
  const [transferCart, setTransferCart] = useState([]);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
  const isTransferFormDirty = showModal && (transferCart.length > 0 || String(routeHeader?.notes || '').trim().length > 0);
  useBeforeUnloadGuard(isTransferFormDirty);
  const requestCloseTransferModal = () => {
    if (isTransferFormDirty) { setShowUnsavedConfirm(true); return; }
    setShowModal(false);
  };

  const fetchTransfers = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const [history, pending, shipmentList] = await Promise.allSettled([
      api.getTransfers(),
      api.getTransferRequests(),
      api.getInterBranchShipments(),
    ]);
    setTransfers(history.value || []);
    setRequests(pending.value || []);
    setShipments(shipmentList.value || []);
    const failed = [history, pending, shipmentList].filter(result => result.status === 'rejected');
    setLoadError(failed.map(result => result.reason?.message || 'Gagal memuat data mutasi.').join(' '));
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchTransfers();
  }, [fetchTransfers, activeBranchId, activeUser?.id]);

  // Close modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && showModal && !submitting) {
        if (isTransferFormDirty) setShowUnsavedConfirm(true);
        else setShowModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showModal, submitting]);

  const isSourceCentral = useMemo(
    () => String(routeHeader.source_branch || '').toLowerCase().includes('central'),
    [routeHeader.source_branch]
  );

  const getAvailableStockForMaterial = useCallback(
    (mat) => {
      if (!mat) return 0;
      if (isSourceCentral) {
        return Number(mat.qty_central) || 0;
      }
      return Number(mat.qty_resto ?? mat.stock) || 0;
    },
    [isSourceCentral]
  );

  const handleSwapBranches = () => {
    setRouteHeader(prev => ({
      ...prev,
      source_branch: prev.target_branch,
      target_branch: prev.source_branch
    }));
  };

  const handleAddMaterialToCart = (material) => {
    if (!material) return;
    setError('');
    setTransferCart(prev => {
      const existingIdx = prev.findIndex(item => String(item.material_id) === String(material.id));
      if (existingIdx !== -1) {
        const updated = [...prev];
        const currentQty = parseFloat(updated[existingIdx].qty) || 0;
        updated[existingIdx] = {
          ...updated[existingIdx],
          qty: String(currentQty + 1)
        };
        return updated;
      }
      return [
        ...prev,
        {
          cart_id: `${material.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          material_id: material.id,
          name: material.name,
          sku: material.sku || '',
          unit: material.unit || 'unit',
          category: material.category || 'Umum',
          qty_central: Number(material.qty_central || 0),
          qty_resto: Number(material.qty_resto ?? material.stock ?? 0),
          price: Number(material.new_price || material.price || 0),
          qty: '1',
          item_notes: ''
        }
      ];
    });
  };

  const handleAutoFillLowRestoStock = () => {
    if (!stock || stock.length === 0) return;
    const candidates = stock.filter(m => {
      const restoQty = Number(m.qty_resto ?? m.stock ?? 0);
      const centralQty = Number(m.qty_central ?? 0);
      const minStock = Number(m.min_stock ?? 5);
      return restoQty <= minStock && centralQty > 0;
    });

    if (candidates.length === 0) {
      if (showToast) showToast('Semua stok Resto di atas batas minimum atau stok Central sedang kosong.', 'info');
      return;
    }

    setTransferCart(prev => {
      const existingIds = new Set(prev.map(i => String(i.material_id)));
      const additions = candidates
        .filter(m => !existingIds.has(String(m.id)))
        .map(m => {
          const restoQty = Number(m.qty_resto ?? m.stock ?? 0);
          const centralQty = Number(m.qty_central ?? 0);
          const minStock = Number(m.min_stock ?? 5);
          const suggestedQty = Math.min(centralQty, Math.max(1, minStock - restoQty));
          return {
            cart_id: `${m.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            material_id: m.id,
            name: m.name,
            sku: m.sku || '',
            unit: m.unit || 'unit',
            category: m.category || 'Umum',
            qty_central: centralQty,
            qty_resto: restoQty,
            price: Number(m.new_price || m.price || 0),
            qty: String(suggestedQty),
            item_notes: 'Auto-restock stok tipis'
          };
        });
      return [...prev, ...additions];
    });
  };

  const updateCartItem = (cartId, field, value) => {
    setTransferCart(prev =>
      prev.map(item => (item.cart_id === cartId ? { ...item, [field]: value } : item))
    );
  };

  const removeCartItem = (cartId) => {
    setTransferCart(prev => prev.filter(item => item.cart_id !== cartId));
  };

  // Filtered transfers
  const filteredTransfers = useMemo(() => {
    return (transfers || []).filter(t => {
      const matchesSearch =
        `${formatTransferRef(t.id)} ${t.item_name} ${t.source_branch} ${t.target_branch} ${t.notes || ''}`
          .toLowerCase()
          .includes(searchTerm.toLowerCase());

      const matchesSource =
        sourceFilter === 'ALL' ||
        t.source_branch.toLowerCase().includes(sourceFilter.toLowerCase());

      const matchesTarget =
        targetFilter === 'ALL' ||
        t.target_branch.toLowerCase().includes(targetFilter.toLowerCase());

      return matchesSearch && matchesSource && matchesTarget;
    });
  }, [transfers, searchTerm, sourceFilter, targetFilter]);

  // Pagination
  const totalPages = Math.ceil(filteredTransfers.length / itemsPerPage) || 1;
  const paginatedTransfers = useMemo(() => {
    const start = (page - 1) * itemsPerPage;
    return filteredTransfers.slice(start, start + itemsPerPage);
  }, [filteredTransfers, page, itemsPerPage]);

  // Stat metrics
  const stats = useMemo(() => {
    const totalCount = transfers.length;
    const totalQty = transfers.reduce((sum, t) => sum + (Number(t.qty) || 0), 0);
    const totalValuation = transfers.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

    const now = new Date();
    const thisMonth = transfers.filter(t => {
      if (!t.date) return false;
      const d = new Date(t.date);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    });

    return {
      totalCount,
      thisMonthCount: thisMonth.length,
      totalQty,
      totalValuation
    };
  }, [transfers]);

  const openTransferForm = () => {
    if (!canCreateTransfer) return;
    if (canRequestShipment && !canRequestForActiveBranch) return;
    setError('');
    if (canRequestShipment) {
      setRouteHeader({ source_branch: requestSource.name, target_branch: requestTarget.name, notes: '' });
    }
    setShowModal(true);
  };

  const handleTransferSubmit = async (e) => {
    e?.preventDefault();
    if (!canCreateTransfer || submitting) return;
    if (canRequestShipment && (!canRequestForActiveBranch ||
      routeHeader.source_branch !== requestSource.name || routeHeader.target_branch !== requestTarget.name)) {
      setError('Permintaan hanya dapat diajukan dari Central untuk cabang akun Head Bar.');
      return;
    }
    if (transferCart.length === 0) {
      setError('Keranjang mutasi masih kosong. Cari dan pilih minimal 1 bahan baku.');
      return;
    }

    if (routeHeader.source_branch === routeHeader.target_branch) {
      setError('Lokasi asal dan lokasi tujuan tidak boleh sama.');
      return;
    }

    for (const item of transferCart) {
      const qty = parseFloat(item.qty);
      if (isNaN(qty) || qty <= 0) {
        setError(`Kuantitas untuk "${item.name}" harus lebih dari 0.`);
        return;
      }
      const avail = isSourceCentral ? item.qty_central : item.qty_resto;
      if (!canRequestShipment && avail > 0 && qty > avail) {
        const confirmExceed = (await confirmAction(
          `Perhatian: Kuantitas transfer "${item.name}" (${qty} ${item.unit}) melebihi stok tercatat di ${routeHeader.source_branch} (${avail} ${item.unit}). Tetap lanjutkan?`
        ));
        if (!confirmExceed) return;
      }
    }

    setSubmitting(true);
    setError('');

    try {
      const isRequestMode = canRequestShipment;
      if (!isRequestMode && !canDispatchShipment) throw new Error('Aksi pengiriman tidak diizinkan.');
      const targetEp = unifiedEndpoints.find(ep => ep.name === routeHeader.target_branch);
      const sourceEp = unifiedEndpoints.find(ep => ep.name === routeHeader.source_branch);
      const isCrossBranchRoute =
        (targetEp?.endpointType === 'BRANCH' && targetEp.branchId && targetEp.branchId !== activeBranchId) ||
        (sourceEp?.endpointType === 'BRANCH' && sourceEp.branchId && sourceEp.branchId !== activeBranchId);

      if (!isRequestMode && isCrossBranchRoute && targetEp?.branchId) {
        await api.dispatchInterBranchShipment({
          fromBranchId: sourceEp?.branchId || activeBranchId,
          toBranchId: targetEp.branchId,
          items: transferCart.map(i => ({
            material_id: i.material_id,
            qty: parseFloat(i.qty),
            notes: i.item_notes || routeHeader.notes || ''
          })),
          notes: `[Rute: ${routeHeader.source_branch} -> ${routeHeader.target_branch}] ${routeHeader.notes || ''}`.trim()
        });
      }

      if (isRequestMode || !isCrossBranchRoute) await Promise.all(
        transferCart.map(item => {
          const combinedNotes = [routeHeader.notes, item.item_notes].filter(Boolean).join(' | ');
          if (isRequestMode) {
            return api.createTransferRequest({
              material_id: item.material_id,
              qty: parseFloat(item.qty),
              source_branch: routeHeader.source_branch,
              target_branch: routeHeader.target_branch,
              notes: combinedNotes
            });
          }
          return api.createTransfer({
            material_id: item.material_id,
            quantity: parseFloat(item.qty),
            source_branch: routeHeader.source_branch,
            target_branch: routeHeader.target_branch,
            notes: combinedNotes
          });
        })
      );

      await fetchTransfers();
      if (refreshData) refreshData();

      const successMsg = isRequestMode
        ? `Berhasil mengajukan permintaan transfer ${transferCart.length} item dari ${routeHeader.source_branch} ke ${routeHeader.target_branch}.`
        : `Berhasil memindahkan ${transferCart.length} item dari ${routeHeader.source_branch} ke ${routeHeader.target_branch}.`;

      if (showToast) {
        showToast(successMsg, 'success');
      }

      setShowModal(false);
      setTransferCart([]);
      setRouteHeader({
        source_branch: 'Central Warehouse',
        target_branch: 'Resto Bar',
        notes: ''
      });
    } catch (err) {
      console.error('Error creating batch transfer:', err);
      setError(err.message || 'Gagal memproses transfer stok.');
      if (showToast) showToast(err.message || 'Gagal memproses transfer.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveRequest = async (txId) => {
    if (!canDispatchShipment || busyTxId) return;
    if (!(await confirmAction('Kirim barang dari Central? Stok cabang bertambah setelah barang diterima.'))) return;
    setBusyTxId(txId);
    setLoading(true);
    setDispatchFeedback(null);
    try {
      const shipment = await api.approveTransferRequest(txId);
      if (!shipment?.transfer_number) {
        throw new Error('Status pengiriman belum terverifikasi. Muat ulang sebelum mencoba kembali.');
      }
      const message = `Kiriman ${shipment.transfer_number} tercatat. Cabang tujuan dapat mengonfirmasi penerimaan.`;
      setDispatchFeedback({ message });
      setRequests(rows => rows.filter(row => row.id !== txId));
      showToast?.(message, 'success');
      await fetchTransfers();
      if (refreshData) refreshData();
    } catch (err) {
      const message = err.message || 'Gagal mengirim permintaan barang.';
      setDispatchFeedback({ txId, message });
      showToast?.(message, 'error');
    } finally {
      setBusyTxId(null);
      setLoading(false);
    }
  };

  const handleRejectRequest = async (txId) => {
    if (!canDispatchShipment || busyTxId) return;
    if (!(await confirmAction('Tolak permintaan transfer ini?'))) return;
    setBusyTxId(txId);
    setLoading(true);
    try {
      await api.rejectTransferRequest(txId, 'Ditolak oleh Central');
      if (showToast) showToast('Permintaan transfer ditolak dan masuk riwayat dengan status Ditolak.', 'info');
      await fetchTransfers();
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setLoading(false);
      setBusyTxId(null);
    }
  };

  const handleCancelRequest = async (txId) => {
    if (!canRequestShipment || busyTxId) return;
    if (!(await confirmAction('Batalkan pesanan mutasi ke Central ini?'))) return;
    setBusyTxId(txId);
    setLoading(true);
    try {
      const actor = activeUser?.name || activeUser?.role || 'Cabang';
      await api.cancelTransferRequest(txId, `Dibatalkan oleh ${actor}`);
      if (showToast) showToast('Pesanan mutasi ke Central dibatalkan.', 'info');
      await fetchTransfers();
    } catch (err) {
      if (showToast) showToast(err.message || 'Gagal membatalkan pesanan', 'error');
    } finally {
      setLoading(false);
      setBusyTxId(null);
    }
  };

  const incomingPendingShipments = useMemo(
    () => (shipments || []).filter(s => canReceiveBranchShipment(activeUser, s)),
    [shipments, activeUser]
  );

  const branchShipments = useMemo(() => {
    return (shipments || []).filter(s => {
      if (activeBranchId && s.from_branch_id !== activeBranchId && s.to_branch_id !== activeBranchId) {
        // Show all tenant shipments if activeBranchId matches neither, or restrict to active branch:
        return false;
      }
      if (directionFilter === 'INCOMING' && s.to_branch_id !== activeBranchId) return false;
      if (directionFilter === 'OUTGOING' && s.from_branch_id !== activeBranchId) return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      const fromName = branchById.get(s.from_branch_id)?.name || '';
      const toName = branchById.get(s.to_branch_id)?.name || '';
      const itemNames = (s.inter_branch_transfer_items || []).map(i => i.materials?.name || '').join(' ');
      return `${s.transfer_number} ${fromName} ${toName} ${s.notes || ''} ${itemNames}`.toLowerCase().includes(q);
    });
  }, [shipments, activeBranchId, directionFilter, searchTerm, branchById]);

  const interBranchStats = useMemo(() => {
    const incomingWait = incomingPendingShipments.length;
    const outgoingTransit = (shipments || []).filter(s => s.status === 'DISPATCHED' && s.from_branch_id === activeBranchId).length;
    const receivedCount = (shipments || []).filter(s => s.status === 'RECEIVED' && (s.from_branch_id === activeBranchId || s.to_branch_id === activeBranchId)).length;
    const varianceCount = (shipments || []).filter(s => s.status === 'VARIANCE_FLAGGED' && (s.from_branch_id === activeBranchId || s.to_branch_id === activeBranchId)).length;
    return { incomingWait, outgoingTransit, receivedCount, varianceCount };
  }, [shipments, incomingPendingShipments, activeBranchId]);

  const handleAddInterBranchMaterial = (material) => {
    if (!material) return;
    setError('');
    setInterBranchCart(prev => {
      const idx = prev.findIndex(i => String(i.material_id) === String(material.id));
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: String((parseFloat(next[idx].qty) || 0) + 1) };
        return next;
      }
      const avail = activeBranch?.is_central
        ? Number(material.qty_central || 0)
        : Number(material.qty_resto || material.qty_central || 0);
      return [
        ...prev,
        {
          cart_id: `${material.id}-${Date.now()}`,
          material_id: material.id,
          name: material.name,
          unit: material.unit || 'pck',
          category: material.category || 'Umum',
          available: avail,
          qty: '1',
          notes: ''
        }
      ];
    });
  };

  const handleOpenInterBranchModal = () => {
    if (!canDispatchShipment) return;
    setError('');
    setInterBranchTargetId(otherBranches[0]?.id || '');
    setInterBranchNotes('');
    setInterBranchCart([]);
    setShowInterBranchModal(true);
  };

  const handleDispatchInterBranch = async (e) => {
    e?.preventDefault();
    if (!canDispatchShipment) return;
    if (!activeBranchId || !interBranchTargetId) {
      setError('Pilih cabang tujuan pengiriman.');
      return;
    }
    if (interBranchCart.length === 0) {
      setError('Tambahkan minimal 1 bahan baku.');
      return;
    }
    for (const item of interBranchCart) {
      const q = parseFloat(item.qty);
      if (!Number.isFinite(q) || q <= 0) {
        setError(`Kuantitas "${item.name}" harus lebih dari 0.`);
        return;
      }
    }
    setSubmitting(true);
    setError('');
    try {
      await api.dispatchInterBranchShipment({
        fromBranchId: activeBranchId,
        toBranchId: interBranchTargetId,
        items: interBranchCart.map(i => ({ material_id: i.material_id, qty: parseFloat(i.qty), notes: i.notes })),
        notes: interBranchNotes
      });
      if (showToast) {
        const destName = branchById.get(interBranchTargetId)?.name || 'cabang tujuan';
        showToast(`Pengiriman ke ${destName} berhasil dibuat.`, 'success');
      }
      setShowInterBranchModal(false);
      setInterBranchCart([]);
      await fetchTransfers();
      if (refreshData) refreshData();
    } catch (err) {
      setError(err.message || 'Gagal mengirim stok ke cabang.');
      if (showToast) showToast(err.message || 'Gagal mengirim stok ke cabang.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenReceiveModal = (shipment) => {
    if (!canReceiveBranchShipment(activeUser, shipment)) return;
    setReceiptProofFile(null);
    const initial = {};
    (shipment.inter_branch_transfer_items || []).forEach(it => {
      initial[it.id] = String(it.qty_dispatched ?? 0);
    });
    setReceiveQtys(initial);
    setReceiveModalShipment(shipment);
  };

  const handleViewReceiptProof = async (shipment) => {
    try {
      const signedUrl = await api.getBranchReceiptProof(shipment.receipt_photo_url);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      if (showToast) showToast(err.message || 'Gagal membuka bukti penerimaan.', 'error');
    }
  };

  const handleConfirmReceiveShipment = async (e) => {
    e?.preventDefault();
    if (receivingSaving || !canReceiveBranchShipment(activeUser, receiveModalShipment)) return;
    if (!receiptProofFile) {
      if (showToast) showToast('Unggah foto bukti penerimaan.', 'error');
      return;
    }
    const overItem = (receiveModalShipment.inter_branch_transfer_items || [])
      .find(it => isOverReceived(receiveQtys[it.id], it.qty_dispatched));
    if (overItem) {
      showToast?.(`${transferItemName(overItem)}: jumlah diterima tidak boleh lebih dari yang dikirim (${Number(overItem.qty_dispatched || 0).toLocaleString('id-ID')}).`, 'error');
      return;
    }
    setReceivingSaving(true);
    try {
      const receivedItems = (receiveModalShipment.inter_branch_transfer_items || []).map(it => ({
        id: it.id,
        qty_received: Math.max(0, parseFloat(receiveQtys[it.id] ?? it.qty_dispatched) || 0)
      }));
      const completed = await api.receiveInterBranchShipment({
        transferId: receiveModalShipment.id,
        receivedItems,
        proofFile: receiptProofFile
      });
      if (completed.alreadyReceived) {
        showToast?.('Kiriman sudah diterima sebelumnya. Stok tidak berubah.', 'info');
      } else if (completed.status === 'VARIANCE_FLAGGED') {
        showToast?.('Barang diterima dengan catatan selisih kuantitas.', 'success');
      } else {
        showToast?.('Penerimaan barang tercatat.', 'success');
      }
      setReceiveModalShipment(null);
      await fetchTransfers();
      if (refreshData) refreshData();
    } catch (err) {
      if (showToast) showToast(err.message || 'Gagal memproses penerimaan barang.', 'error');
    } finally {
      setReceivingSaving(false);
    }
  };

  return (
    <div className="page-container fade-in space-y-5">
      {/* Header */}
      <div data-tour="transfer-action-bar" className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-500">
              <ArrowRightLeft size={22} />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-black m-0" style={{ color: 'var(--text-primary)' }}>
                Barang dari Gudang
              </h1>
              <p className="text-xs md:text-sm mt-0.5 m-0" style={{ color: 'var(--text-secondary)' }}>
                Distribusi stok antar cabang dan area.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            className="btn btn-secondary text-xs md:text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0"
            onClick={fetchTransfers}
            disabled={loading}
            title="Muat Ulang Data"
          >
            <RotateCcw size={15} className={loading ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary text-xs md:text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0"
            onClick={() => setShowTransferGuide(prev => !prev)}
            style={{
              color: showTransferGuide ? 'var(--accent)' : 'var(--text-secondary)',
              borderColor: showTransferGuide ? 'var(--accent)' : 'var(--border)'
            }}
          >
            <HelpCircle size={15} />
            <span>Panduan</span>
            <ChevronDown size={13} className={`transition-transform duration-200 ${showTransferGuide ? 'rotate-180' : ''}`} />
          </button>

          {canDispatchShipment && transferMode === 'INTER_BRANCH' && otherBranches.length > 0 ? (
            <button
              className="btn btn-primary text-xs md:text-sm flex items-center gap-2 shadow font-bold whitespace-nowrap shrink-0"
              onClick={handleOpenInterBranchModal}
            >
              <Truck size={16} />
              <span>Kirim ke Cabang</span>
            </button>
          ) : canCreateTransfer && (
            <button
              className="btn btn-primary text-xs md:text-sm flex items-center gap-2 shadow font-bold whitespace-nowrap shrink-0"
              onClick={openTransferForm}
              disabled={canRequestShipment && !canRequestForActiveBranch}
            >
              <Plus size={17} />
              <span>{transferActionLabel}</span>
            </button>
          )}
        </div>
      </div>

      {loadError && <p role="alert" className="text-sm text-red-600">{loadError}</p>}
      {canRequestShipment && !loading && !canRequestForActiveBranch && (
        <p role="status" className="text-sm">Cabang akun belum tersedia. Pilih cabang yang terdaftar pada akun Head Bar.</p>
      )}

      {/* Notifikasi Barang Masuk Antar-Cabang pada Layar Mutasi Terpadu (FT-05.1 & FT-05.2) */}
      {incomingPendingShipments.length > 0 && (
        <div className="glass-card p-4 space-y-3 border border-amber-500/30">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck size={18} className="text-amber-500 shrink-0" />
              <div>
                <h3 className="text-sm font-bold m-0 text-[var(--text-primary)]">
                  Kiriman Masuk Menunggu Diterima ({incomingPendingShipments.length})
                </h3>
                <p className="text-xs text-[var(--text-secondary)] m-0">
                  Verifikasi fisik kiriman dari cabang lain untuk menambah stok otomatis.
                </p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {incomingPendingShipments.map(s => {
              const senderName = branchById.get(s.from_branch_id)?.name || 'Cabang Pengirim';
              const itemsList = s.inter_branch_transfer_items || [];
              return (
                <div key={s.id} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]/50 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-mono text-xs font-bold">{s.transfer_number} • Dari {senderName}</div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {itemsList.map(i => `${transferItemName(i, 'Item')} (${i.qty_dispatched})`).join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenReceiveModal(s)}
                    className="btn btn-primary py-1.5 px-3 text-xs font-bold shrink-0"
                  >
                    Terima Barang
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {isBranchReceiver && shipments.some(s => s.to_branch_id === activeUser?.branch_id && s.received_at) && (
        <section className="glass-card p-4 space-y-3" aria-labelledby="branch-receipt-history">
          <h2 id="branch-receipt-history" className="text-sm font-bold">Riwayat Penerimaan Central</h2>
          <ul className="space-y-2 m-0 p-0 list-none">
            {shipments.filter(s => s.to_branch_id === activeUser?.branch_id && s.received_at).map(s => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
                <div>
                  <strong>{s.transfer_number}</strong>
                  <p className="m-0">{s.status === 'VARIANCE_FLAGGED' ? 'Diterima dengan selisih' : 'Diterima'}
                    {s.receiver_name && <> · Pengesah: {s.receiver_name}</>}
                  </p>
                </div>
                {s.receipt_photo_url && (
                  <button type="button" className="btn btn-secondary text-xs"
                    onClick={() => handleViewReceiptProof(s)}>Lihat bukti</button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {showTransferGuide && (
        <div
          className="rounded-xl border p-3.5 text-xs transition-all animate-fadeIn"
          style={{
            background: 'rgba(99, 102, 241, 0.06)',
            borderColor: 'rgba(99, 102, 241, 0.25)',
            color: 'var(--text-primary)'
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 flex-1">
              <div
                className="p-1.5 rounded-lg shrink-0 mt-0.5"
                style={{ background: 'rgba(99, 102, 241, 0.18)', color: '#4f46e5' }}
              >
                <Info size={16} />
              </div>
              <div className="flex-1 space-y-1">
                <h4 className="font-bold text-xs m-0 text-indigo-600 dark:text-indigo-400">
                  Panduan Mutasi
                </h4>
                <p className="text-xs leading-relaxed m-0" style={{ color: 'var(--text-secondary)' }}>
                  {canRequestShipment
                    ? 'Pilih bahan dan jumlah yang akan diminta dari Central untuk cabangmu.'
                    : canDispatchShipment
                      ? 'Periksa permintaan cabang, lalu pilih Kirim untuk menyiapkan penerimaan.'
                      : 'Buka kiriman masuk, hitung barang, lalu lampirkan bukti penerimaan.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowTransferGuide(false)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-md"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {transferMode === 'INTER_BRANCH' ? (
        <div data-tour="transfer-list-area" className="space-y-5">
          {/* KPI Antar Cabang */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
            <div className="glass-card p-3.5 flex items-center gap-3">
              <div className="p-2 rounded-xl bg-amber-500/10 text-amber-500 shrink-0">
                <Package size={18} />
              </div>
              <div>
                <span className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider block">
                  Menunggu Diterima
                </span>
                <div className="text-lg md:text-xl font-extrabold text-[var(--text-primary)] tabular-nums">
                  {interBranchStats.incomingWait} <span className="text-xs font-normal text-[var(--text-secondary)]">kiriman</span>
                </div>
              </div>
            </div>
            <div className="glass-card p-3.5 flex items-center gap-3">
              <div className="p-2 rounded-xl bg-blue-500/10 text-blue-500 shrink-0">
                <Truck size={18} />
              </div>
              <div>
                <span className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider block">
                  Dikirim Cabang Ini
                </span>
                <div className="text-lg md:text-xl font-extrabold text-[var(--text-primary)] tabular-nums">
                  {interBranchStats.outgoingTransit} <span className="text-xs font-normal text-[var(--text-secondary)]">kiriman</span>
                </div>
              </div>
            </div>
            <div className="glass-card p-3.5 flex items-center gap-3">
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-500 shrink-0">
                <CheckCircle2 size={18} />
              </div>
              <div>
                <span className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider block">
                  Completed
                </span>
                <div className="text-lg md:text-xl font-extrabold text-[var(--text-primary)] tabular-nums">
                  {interBranchStats.receivedCount} <span className="text-xs font-normal text-[var(--text-secondary)]">kiriman</span>
                </div>
              </div>
            </div>
            <div className="glass-card p-3.5 flex items-center gap-3">
              <div className="p-2 rounded-xl bg-rose-500/10 text-rose-500 shrink-0">
                <AlertCircle size={18} />
              </div>
              <div>
                <span className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider block">
                  Selisih Terima
                </span>
                <div className="text-lg md:text-xl font-extrabold text-[var(--text-primary)] tabular-nums">
                  {interBranchStats.varianceCount} <span className="text-xs font-normal text-[var(--text-secondary)]">kiriman</span>
                </div>
              </div>
            </div>
          </div>

          {/* Pengiriman Masuk Menunggu Konfirmasi */}
          {incomingPendingShipments.length > 0 && (
            <div className="glass-card p-4 md:p-5 space-y-3 border border-amber-500/30">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClipboardCheck size={18} className="text-amber-500 shrink-0" />
                  <div>
                    <h3 className="text-sm font-bold m-0 text-[var(--text-primary)]">
                      Barang Masuk ke {activeBranch?.name} ({incomingPendingShipments.length})
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] m-0">
                      Periksa fisik barang sebelum diterima.
                    </p>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {incomingPendingShipments.map(s => {
                  const senderName = branchById.get(s.from_branch_id)?.name || 'Cabang Asal';
                  const itemsList = s.inter_branch_transfer_items || [];
                  return (
                    <div key={s.id} className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]/50 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--bg-primary)] border border-[var(--border)]">
                            {s.transfer_number}
                          </span>
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            {s.dispatched_at ? new Date(s.dispatched_at).toLocaleDateString('id-ID') : '-'}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                          <Store size={13} className="text-[var(--accent)]" />
                          <span>Dari {senderName}</span>
                          <span className="text-[var(--text-secondary)]">• {itemsList.length} item</span>
                        </div>
                        <div className="text-xs text-[var(--text-secondary)] line-clamp-2">
                          {itemsList.map(i => `${transferItemName(i, 'Item')} (${i.qty_dispatched} ${transferItemUnit(i)})`).join(', ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenReceiveModal(s)}
                        className="btn btn-primary py-2 px-3 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 size={14} /> Terima Barang
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tabel Riwayat Pengiriman Antar Cabang */}
          <div className="glass-card p-4 md:p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" size={16} />
                <input
                  type="text"
                  placeholder="Cari no. pengiriman, cabang, atau bahan..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="form-control pl-9 text-sm"
                />
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                {[
                  { id: 'ALL', label: 'Semua' },
                  { id: 'INCOMING', label: 'Masuk' },
                  { id: 'OUTGOING', label: 'Keluar' }
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDirectionFilter(opt.id)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-all whitespace-nowrap shrink-0 ${
                      directionFilter === opt.id
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border border-[var(--border)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="table-responsive hidden md:block border rounded-xl overflow-hidden">
              <table className="table w-full">
                <thead className="bg-[var(--bg-secondary)] border-b text-xs uppercase font-bold text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-3 px-4 text-left">No. Surat Jalan</th>
                    <th className="py-3 px-4 text-left">Tanggal</th>
                    <th className="py-3 px-4 text-left">Rute Cabang</th>
                    <th className="py-3 px-4 text-left">Daftar Bahan</th>
                    <th className="py-3 px-4 text-left">Catatan</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan="7" className="text-center py-12 text-[var(--text-secondary)]">
                        <Loader2 size={24} className="animate-spin mx-auto mb-2 text-indigo-500" />
                        <span>Memuat pengiriman antar cabang...</span>
                      </td>
                    </tr>
                  ) : branchShipments.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="text-center py-12 text-[var(--text-secondary)]">
                        <Truck size={28} className="mx-auto mb-2 text-indigo-500 opacity-60" />
                        <p className="font-semibold text-sm text-[var(--text-primary)] mb-1">Belum Ada Pengiriman Cabang</p>
                        <p className="text-xs mb-3">Kirim stok dari {activeBranch?.name} ke cabang lain.</p>
                        {otherBranches.length > 0 && (
                          <button type="button" onClick={handleOpenInterBranchModal} disabled={!canDispatchShipment} className="btn btn-primary text-xs">
                            <Truck size={14} /> Kirim ke Cabang
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    branchShipments.map(s => {
                      const fromName = branchById.get(s.from_branch_id)?.name || '-';
                      const toName = branchById.get(s.to_branch_id)?.name || '-';
                      const items = s.inter_branch_transfer_items || [];
                      const canReceive = canReceiveBranchShipment(activeUser, s);
                      return (
                        <tr key={s.id} className="hover:bg-[var(--bg-secondary)]/50">
                          <td className="py-3 px-4 font-mono text-xs font-semibold whitespace-nowrap">{s.transfer_number}</td>
                          <td className="py-3 px-4 text-xs whitespace-nowrap text-[var(--text-secondary)]">
                            {s.created_at ? new Date(s.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded bg-slate-500/10 border border-slate-500/20">{fromName}</span>
                              <ArrowRight size={13} className="text-indigo-500 shrink-0" />
                              <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20">{toName}</span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-[var(--text-primary)]">
                            <div className="font-semibold tabular-nums">{items.length} bahan</div>
                            <div className="text-[11px] text-[var(--text-secondary)] truncate max-w-[260px]">
                              {items.map(i => `${transferItemName(i)} (${i.qty_dispatched})`).join(', ')}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-[var(--text-secondary)] max-w-[160px] truncate">{s.notes || '-'}</td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            {s.status === 'RECEIVED' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 size={12} /> Diterima
                              </span>
                            )}
                            {s.status === 'DISPATCHED' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-400">
                                <Truck size={12} /> Dalam Perjalanan
                              </span>
                            )}
                            {s.status === 'VARIANCE_FLAGGED' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-400">
                                <AlertCircle size={12} /> Selisih Qty
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            {s.receiver_name && <div className="text-xs">Pengesah: {s.receiver_name}</div>}
                            {s.receipt_photo_url && (
                              <button type="button" className="btn btn-secondary text-xs"
                                onClick={() => handleViewReceiptProof(s)}>Lihat bukti</button>
                            )}
                            {canReceive ? (
                              <button
                                type="button"
                                onClick={() => handleOpenReceiveModal(s)}
                                className="btn btn-primary py-1 px-2.5 text-xs font-bold whitespace-nowrap"
                              >
                                Terima Barang
                              </button>
                            ) : (
                              <span className="text-xs text-[var(--text-secondary)]">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards for Inter-Branch Shipments */}
            <div className="md:hidden space-y-3">
              {loading ? (
                <div className="text-center py-8 text-[var(--text-secondary)]">
                  <Loader2 size={24} className="animate-spin mx-auto mb-2 text-indigo-500" />
                  <span>Memuat pengiriman...</span>
                </div>
              ) : branchShipments.length === 0 ? (
                <div className="text-center py-8 text-[var(--text-secondary)] border rounded-xl p-4">
                  <Truck size={28} className="mx-auto mb-2 text-indigo-500" />
                  <p className="font-semibold text-sm">Belum Ada Pengiriman Cabang</p>
                </div>
              ) : (
                branchShipments.map(s => {
                  const fromName = branchById.get(s.from_branch_id)?.name || '-';
                  const toName = branchById.get(s.to_branch_id)?.name || '-';
                  const items = s.inter_branch_transfer_items || [];
                  const canReceive = canReceiveBranchShipment(activeUser, s);
                  return (
                    <div key={s.id} className="border rounded-xl p-3.5 bg-[var(--bg-secondary)]/30 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--bg-secondary)] border">{s.transfer_number}</span>
                        <span className="text-[11px] font-semibold">
                          {s.status === 'RECEIVED' ? 'Diterima' : s.status === 'VARIANCE_FLAGGED' ? 'Selisih' : 'Dikirim'}{s.receiver_name ? ` · ${s.receiver_name}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        <span className="px-1.5 py-0.5 rounded bg-slate-500/10">{fromName}</span>
                        <ArrowRight size={12} className="text-indigo-500" />
                        <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600">{toName}</span>
                      </div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {items.map(i => `${transferItemName(i)} (${i.qty_dispatched})`).join(', ')}
                      </div>
                      {s.receipt_photo_url && (
                        <button type="button" className="btn btn-secondary text-xs"
                          onClick={() => handleViewReceiptProof(s)}>Lihat bukti</button>
                      )}
                      {canReceive && (
                        <button
                          type="button"
                          onClick={() => handleOpenReceiveModal(s)}
                          className="btn btn-primary w-full py-2 text-xs font-bold justify-center"
                        >
                          <CheckCircle2 size={14} /> Terima Barang
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : (
        <div data-tour="transfer-list-area" className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <div className="glass-card p-3.5 flex items-center gap-3">
          <div className="p-2 rounded-xl bg-blue-500/10 text-blue-500 shrink-0">
            <ArrowRightLeft size={18} />
          </div>
          <div>
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider block">
              Total Mutasi
            </span>
            <div className="text-lg md:text-xl font-extrabold text-[var(--text-primary)]">
              {stats.totalCount} <span className="text-xs font-normal text-[var(--text-secondary)]">item</span>
            </div>
          </div>
        </div>

        <div className="glass-card p-3.5 flex items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-500 shrink-0">
            <Calendar size={18} />
          </div>
          <div>
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider block">
              Bulan Ini
            </span>
            <div className="text-lg md:text-xl font-extrabold text-[var(--text-primary)]">
              {stats.thisMonthCount} <span className="text-xs font-normal text-[var(--text-secondary)]">item</span>
            </div>
          </div>
        </div>

        <div className="glass-card p-3.5 flex items-center gap-3">
          <div className="p-2 rounded-xl bg-amber-500/10 text-amber-500 shrink-0">
            <Package size={18} />
          </div>
          <div>
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider block">
              Total Unit Dimutasi
            </span>
            <div className="text-lg md:text-xl font-extrabold text-[var(--text-primary)]">
              {stats.totalQty.toLocaleString('id-ID')} <span className="text-xs font-normal text-[var(--text-secondary)]">unit</span>
            </div>
          </div>
        </div>

        {canSeeValuation && (
        <div className="glass-card p-3.5 flex items-center gap-3">
          <div className="p-2 rounded-xl bg-purple-500/10 text-purple-500 shrink-0">
            <TrendingUp size={18} />
          </div>
          <div>
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider block">
              Estimasi Valuasi
            </span>
            <div className="text-base md:text-lg font-extrabold text-[var(--text-primary)]">
              Rp {stats.totalValuation.toLocaleString('id-ID')}
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Main Table Card */}
      <div className="glass-card p-4 md:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" size={16} />
            <input
              type="text"
              placeholder="Cari riwayat transfer, nama bahan, atau catatan..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              className="form-control pl-9 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs md:text-sm">
            <div className="flex items-center gap-1.5">
              <span className="text-[var(--text-secondary)] font-medium">Asal:</span>
              <select
                className="form-control py-1 px-2.5 text-xs font-medium"
                value={sourceFilter}
                onChange={(e) => {
                  setSourceFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="ALL">Semua Asal</option>
                {locations.filter(l => l.code !== 'ALL').map(l => (
                  <option key={l.code} value={l.name}>{l.name}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[var(--text-secondary)] font-medium">Tujuan:</span>
              <select
                className="form-control py-1 px-2.5 text-xs font-medium"
                value={targetFilter}
                onChange={(e) => {
                  setTargetFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="ALL">Semua Tujuan</option>
                {locations.filter(l => l.code !== 'ALL').map(l => (
                  <option key={l.code} value={l.name}>{l.name}</option>
                ))}
              </select>
            </div>

            {(searchTerm || sourceFilter !== 'ALL' || targetFilter !== 'ALL') && (
              <button
                className="btn btn-secondary py-1 px-2 text-xs flex items-center gap-1 text-[var(--text-secondary)] hover:text-red-500"
                onClick={() => {
                  setSearchTerm('');
                  setSourceFilter('ALL');
                  setTargetFilter('ALL');
                  setPage(1);
                }}
              >
                <X size={14} /> Reset
              </button>
            )}
          </div>
        </div>

        {dispatchFeedback && !dispatchFeedback.txId && (
          <p role="status" className="mb-3 text-sm text-emerald-700">{dispatchFeedback.message}</p>
        )}
        {requests.length > 0 && (
          <div className="mb-6">
            <h3 className="text-sm md:text-base font-bold text-amber-600 mb-3 flex items-center gap-2">
              <AlertCircle size={18} /> Permintaan Transfer Menunggu Persetujuan ({requests.length})
            </h3>
            <div className="space-y-2 md:hidden">
              {requests.map(r => {
                const match = r.notes ? r.notes.match(/Request Transfer \[([^\]]+) ➔ ([^\]]+)\](?: - (.*))?/) : null;
                const source = formatLocationDisplay(match ? match[1] : 'Central', activeBranch?.name);
                const target = formatLocationDisplay(match ? match[2] : 'Resto', branchById.get(r.branch_id)?.name || activeBranch?.name);
                const notes = match ? match[3] : r.notes;
                return (
                  <div key={r.id} className="p-3 rounded-xl border border-amber-200 bg-amber-50/40 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm">{r.materials?.name || '-'}</span>
                      <span className="font-bold text-indigo-600 text-sm">{r.qty} {r.materials?.unit || ''}</span>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] flex items-center justify-between">
                      <span>{source} ➔ <strong>{target}</strong></span>
                      <span>{new Date(r.date).toLocaleDateString('id-ID')}</span>
                    </div>
                    {notes && <div className="text-xs italic text-[var(--text-secondary)]">"{notes}"</div>}
                    {canDispatchShipment && <DispatchReadiness request={r} error={dispatchFeedback?.txId === r.id ? dispatchFeedback.message : null} />}
                    {canDispatchShipment ? (
                      <div className="flex items-center gap-2 pt-1">
                        <button onClick={() => handleApproveRequest(r.id)} disabled={loading || busyTxId === r.id} className="btn btn-primary py-1.5 px-3 text-xs flex-1 justify-center"><Check size={14}/> Kirim</button>
                        <button onClick={() => handleRejectRequest(r.id)} disabled={loading || busyTxId === r.id} className="btn btn-secondary py-1.5 px-3 text-xs flex-1 justify-center text-rose-500"><X size={14}/> Tolak</button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-xs font-bold text-amber-600 px-2 py-1 rounded bg-amber-100">Menunggu</span>
                        <button
                          type="button"
                          onClick={() => handleCancelRequest(r.id)}
                          disabled={loading || busyTxId === r.id}
                          className="btn btn-secondary py-1.5 px-3 text-xs text-rose-600 border-rose-200"
                        >
                          <X size={13}/> Batalkan
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="table-responsive hidden md:block border border-amber-200 rounded-xl overflow-hidden shadow-sm">
              <table className="table w-full">
                <thead className="bg-amber-50 border-b border-amber-200 text-xs uppercase font-bold text-amber-800">
                  <tr>
                    <th className="py-3 px-4 text-left">Tanggal</th>
                    <th className="py-3 px-4 text-left">Item / Bahan Baku</th>
                    <th className="py-3 px-4 text-left">Rute Perpindahan</th>
                    <th className="py-3 px-4 text-right">Kuantitas</th>
                    <th className="py-3 px-4 text-left">Catatan</th>
                    <th className="py-3 px-4 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-amber-100 text-sm">
                  {requests.map(r => {
                    const match = r.notes ? r.notes.match(/Request Transfer \[([^\]]+) ➔ ([^\]]+)\](?: - (.*))?/) : null;
                    const source = formatLocationDisplay(match ? match[1] : 'Central', activeBranch?.name);
                const target = formatLocationDisplay(match ? match[2] : 'Resto', branchById.get(r.branch_id)?.name || activeBranch?.name);
                    const notes = match ? match[3] : r.notes;
                    return (
                      <tr key={r.id} className="bg-white hover:bg-amber-50/50">
                        <td className="py-3 px-4 text-xs">{new Date(r.date).toLocaleDateString('id-ID')}</td>
                        <td className="py-3 px-4 font-semibold">{r.materials?.name || '-'}</td>
                        <td className="py-3 px-4 text-xs font-mono text-[var(--text-secondary)]">
                          {source} ➔ <strong className="text-[var(--text-primary)]">{target}</strong>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-indigo-600">
                          {r.qty} <span className="text-xs font-normal text-indigo-400">{r.materials?.unit || ''}</span>
                        </td>
                        <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                          <div className="italic">{notes || '-'}</div>
                          {canDispatchShipment && <DispatchReadiness request={r} error={dispatchFeedback?.txId === r.id ? dispatchFeedback.message : null} />}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {canDispatchShipment ? (
                            <div className="flex items-center justify-center gap-2">
                              <button onClick={() => handleApproveRequest(r.id)} disabled={loading} className="btn btn-primary py-1 px-2 text-xs bg-emerald-500 hover:bg-emerald-600 border-none text-white font-bold"><Check size={14}/> Kirim</button>
                              <button onClick={() => handleRejectRequest(r.id)} disabled={loading} className="btn btn-secondary py-1 px-2 text-xs text-rose-500 hover:bg-rose-50 border-rose-200"><X size={14}/> Tolak</button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center justify-center gap-2">
                              <span className="text-xs font-bold text-amber-600 px-2 py-1 rounded bg-amber-100">Menunggu</span>
                              <button
                                type="button"
                                onClick={() => handleCancelRequest(r.id)}
                                disabled={loading || busyTxId === r.id}
                                className="btn btn-secondary py-1 px-2 text-xs text-rose-600 hover:bg-rose-50 border-rose-200"
                                title="Batalkan pesanan mutasi ke Central"
                              >
                                <X size={13}/> Batalkan
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Table / Desktop */}
        <div className="table-responsive hidden md:block border rounded-xl overflow-hidden">
          <table className="table w-full">
            <thead className="bg-[var(--bg-secondary)] border-b text-xs uppercase font-bold text-[var(--text-secondary)]">
              <tr>
                <th className="py-3 px-4 text-left">No. Ref</th>
                <th className="py-3 px-4 text-left">Tanggal</th>
                <th className="py-3 px-4 text-left">Item / Bahan Baku</th>
                <th className="py-3 px-4 text-left">Rute Perpindahan</th>
                <th className="py-3 px-4 text-right">Kuantitas</th>
                {canSeeValuation && <th className="py-3 px-4 text-right">Valuasi (Rp)</th>}
                <th className="py-3 px-4 text-left">Catatan</th>
                <th className="py-3 px-4 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y text-sm">
              {loading ? (
                <tr>
                  <td colSpan={canSeeValuation ? 8 : 7} className="text-center py-12 text-[var(--text-secondary)]">
                    <Loader2 size={24} className="animate-spin mx-auto mb-2 text-indigo-500" />
                    <span>Memuat riwayat transfer...</span>
                  </td>
                </tr>
              ) : paginatedTransfers.length === 0 ? (
                <tr>
                  <td colSpan={canSeeValuation ? 8 : 7} className="text-center py-12 text-[var(--text-secondary)]">
                    <div className="max-w-md mx-auto flex flex-col items-center">
                      <div className="p-3 rounded-full bg-indigo-500/10 text-indigo-500 mb-3">
                        <ArrowRightLeft size={28} />
                      </div>
                      <p className="font-semibold text-base text-[var(--text-primary)] mb-1">
                        Belum Ada Catatan Transfer
                      </p>
                      {canCreateTransfer && (
                        <button
                          type="button"
                          className="btn btn-primary text-xs mt-2"
                          onClick={openTransferForm}
                          disabled={canRequestShipment && !canRequestForActiveBranch}
                        >
                          <Plus size={16} /> {transferActionLabel}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedTransfers.map((t) => (
                  <tr key={t.id} className="hover:bg-[var(--bg-secondary)]/50 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs font-semibold">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border)]">
                        {formatTransferRef(t.id)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap text-[var(--text-secondary)]">
                      {t.date
                        ? new Date(t.date).toLocaleDateString('id-ID', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric'
                          })
                        : '-'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[var(--text-primary)]">{t.item_name}</div>
                      <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-2">
                        {t.materials?.sku && <span>SKU: {t.materials.sku}</span>}
                        {t.materials?.category && (
                          <span className="px-1.5 py-0.2 rounded bg-slate-500/10 text-[10px]">
                            {t.materials.category}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        <span className="px-2 py-0.5 rounded-md bg-slate-500/10 text-[var(--text-primary)] border border-slate-500/20">
                          {formatLocationDisplay(t.source_branch, activeBranch?.name)}
                        </span>
                        <ArrowRight size={13} className="text-indigo-500 shrink-0" />
                        <span className="px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
                          {formatLocationDisplay(t.target_branch, activeBranch?.name)}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-[var(--text-primary)]">
                      {Number(t.qty).toLocaleString('id-ID')} <span className="text-xs font-normal text-[var(--text-secondary)]">{t.unit}</span>
                    </td>
                    {canSeeValuation && (
                      <td className="py-3 px-4 text-right text-xs font-medium text-[var(--text-secondary)]">
                        Rp {Number(t.amount).toLocaleString('id-ID')}
                      </td>
                    )}
                    <td className="py-3 px-4 text-xs text-[var(--text-secondary)] max-w-[200px] truncate" title={t.notes}>
                      {t.notes || '-'}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {t.status === 'CANCELED' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-500/15 text-slate-700 dark:text-slate-300 border border-slate-500/20">
                          <XCircle size={12} /> Canceled
                        </span>
                      ) : t.status === 'REJECTED' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/20">
                          <XCircle size={12} /> Rejected
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                          <CheckCircle2 size={12} /> Transferred
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile View: Cards */}
        <div className="md:hidden space-y-3">
          {loading ? (
            <div className="text-center py-8 text-[var(--text-secondary)]">
              <Loader2 size={24} className="animate-spin mx-auto mb-2 text-indigo-500" />
              <span>Memuat riwayat transfer...</span>
            </div>
          ) : paginatedTransfers.length === 0 ? (
            <div className="text-center py-8 text-[var(--text-secondary)] border rounded-xl p-4">
              <ArrowRightLeft size={28} className="mx-auto mb-2 text-indigo-500" />
              <p className="font-semibold text-sm">Belum Ada Catatan Transfer</p>
              {canCreateTransfer && (
                <button
                  type="button"
                  className="btn btn-primary text-xs mt-2"
                  onClick={openTransferForm}
                  disabled={canRequestShipment && !canRequestForActiveBranch}
                >
                  {transferActionLabel}
                </button>
              )}
            </div>
          ) : (
            paginatedTransfers.map((t) => (
              <div key={t.id} className="border rounded-xl p-3.5 bg-[var(--bg-secondary)]/30 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--bg-secondary)] border">
                    {formatTransferRef(t.id)}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    {t.date ? new Date(t.date).toLocaleDateString('id-ID') : '-'}
                  </span>
                </div>
                <div>
                  <div className="font-bold text-sm text-[var(--text-primary)]">{t.item_name}</div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Jumlah: <strong className="text-[var(--text-primary)]">{t.qty} {t.unit}</strong>{canSeeValuation && <> (Rp {Number(t.amount).toLocaleString('id-ID')})</>}
                  </div>
                </div>
                <div className="flex items-center gap-1 text-xs pt-1 border-t">
                  <span className="px-1.5 py-0.5 rounded bg-slate-500/10 font-medium">{t.source_branch}</span>
                  <ArrowRight size={12} className="text-indigo-500" />
                  <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 font-medium">{t.target_branch}</span>
                </div>
                {t.notes && (
                  <p className="text-xs text-[var(--text-secondary)] italic m-0 pt-1">
                    "{t.notes}"
                  </p>
                )}
              </div>
            ))
          )}
        </div>

        {/* Pagination */}
        {filteredTransfers.length > 0 && (
          <div className="pt-2 border-t">
            <Pagination
              page={page}
              pageSize={itemsPerPage}
              totalCount={filteredTransfers.length}
              onPageChange={setPage}
              itemLabel="mutasi"
            />
          </div>
        )}
      </div>

      {/* MODAL KERANJANG MUTASI MULTI-ITEM (DEBOUNCED SEARCH) */}
      {showModal && canCreateTransfer && (
        <div
          className="modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: isMobile ? '10px' : '16px'
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) {
              setShowModal(false);
            }
          }}
        >
          <div
            className="modal-card"
            style={{
              background: 'var(--bg-card, var(--bg-primary))',
              borderRadius: '20px',
              border: '1px solid var(--border)',
              maxWidth: '780px',
              width: '100%',
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
              overflow: 'hidden'
            }}
          >
            {/* Modal Header */}
            <div className="p-4 md:p-5 border-b flex items-center justify-between shrink-0 bg-[var(--bg-secondary)]/40">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                  <Send size={20} />
                </div>
                <div>
                  <h3 className="text-base md:text-lg font-bold m-0 text-[var(--text-primary)]">
                    {canRequestShipment ? 'Permintaan Barang' : 'Kirim Barang'}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] m-0">
                    Pilih rute dan daftar bahan transfer.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn-icon text-[var(--text-secondary)] hover:text-[var(--text-primary)] p-1.5 rounded-lg"
                onClick={() => !submitting && requestCloseTransferModal()}
                title="Tutup (Esc)"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleTransferSubmit} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-4 md:p-5 space-y-4 overflow-y-auto flex-1">
                <div className="glass-card" style={{ padding: '12px 18px', marginBottom: '16px', background: 'rgba(16, 185, 129, 0.07)', border: '1px solid rgba(16, 185, 129, 0.28)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ fontSize: '0.82rem', color: 'var(--text-primary)' }}>
          <strong>Aturan Barang dari Gudang:</strong> Barang yang diminta Bar/Resto dari Gudang Central dicatat dengan <strong>Biaya Belanja Cabang = Rp 0 (Internal Transfer)</strong> agar modal pembelian tidak terhitung ganda (double-counting).
        </div>
        <span style={{ fontSize: '0.74rem', fontWeight: 800, padding: '3px 10px', borderRadius: '999px', background: 'rgba(16,185,129,0.16)', color: 'var(--success)' }}>
          Harga Mutasi Central &rarr; Bar: Rp 0
        </span>
      </div>
      {error && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 text-xs flex items-center gap-2">
                    <AlertCircle size={16} className="shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Step 1: Rute Asal -> Tujuan */}
                <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]/40 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="font-bold text-xs text-[var(--text-primary)]">
                      1. Rute Gudang *
                    </label>
                    {isSourceCentral && (
                      <button
                        type="button"
                        onClick={handleAutoFillLowRestoStock}
                        className="btn btn-secondary py-1 px-2.5 text-[11px] flex items-center gap-1.5 text-indigo-600 border-indigo-500/30"
                      >
                        <Sparkles size={13} /> Isi Stok Tipis
                      </button>
                    )}
                  </div>

                  {canRequestShipment ? (
                    <dl className="grid grid-cols-2 gap-3 text-xs">
                      <div><dt>Asal</dt><dd className="font-semibold m-0">Gudang Central</dd></div>
                      <div><dt>Tujuan</dt><dd className="font-semibold m-0">{activeBranch?.name || requestTarget?.displayLabel}</dd></div>
                    </dl>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center">
                      <div className="sm:col-span-2">
                        <label className="text-[11px] text-[var(--text-secondary)] font-medium mb-1 block">
                          Dari Lokasi / Cabang (Asal)
                        </label>
                        <select
                          className="form-control text-xs font-semibold py-2 w-full"
                          value={routeHeader.source_branch}
                          onChange={(e) => {
                            const nextSource = e.target.value;
                            setRouteHeader((prev) => {
                              let nextTarget = prev.target_branch;
                              if (nextTarget === nextSource) {
                                const fallback = unifiedEndpoints.find((ep) => ep.name !== nextSource);
                                nextTarget = fallback ? fallback.name : prev.target_branch;
                              }
                              return { ...prev, source_branch: nextSource, target_branch: nextTarget };
                            });
                          }}
                        >
                          {['Gudang Pusat (Central)', `Area Internal (${activeBranch?.name || 'Cabang Aktif'})`, 'Antar Cabang'].map(grp => {
                            const grpItems = unifiedEndpoints.filter(ep => ep.group === grp);
                            if (grpItems.length === 0) return null;
                            return (
                              <optgroup key={grp} label={grp}>
                                {grpItems.map(ep => (
                                  <option key={ep.key} value={ep.name}>
                                    {ep.displayLabel}
                                  </option>
                                ))}
                              </optgroup>
                            );
                          })}
                        </select>
                      </div>

                      <div className="flex justify-center pt-1 sm:pt-4">
                        <button
                          type="button"
                          className="p-2 rounded-full border border-[var(--border)] hover:bg-[var(--bg-secondary)] text-indigo-600 transition-all"
                          onClick={handleSwapBranches}
                          title="Tukar Arah Rute"
                        >
                          <ArrowRightLeft size={15} />
                        </button>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="text-[11px] text-[var(--text-secondary)] font-medium mb-1 block">
                          Ke Lokasi / Cabang (Tujuan)
                        </label>
                        <select
                          className="form-control text-xs font-semibold py-2 w-full"
                          value={routeHeader.target_branch}
                          onChange={(e) => setRouteHeader({ ...routeHeader, target_branch: e.target.value })}
                        >
                          {['Gudang Pusat (Central)', `Area Internal (${activeBranch?.name || 'Cabang Aktif'})`, 'Antar Cabang'].map(grp => {
                            const grpItems = unifiedEndpoints.filter(
                              ep => ep.group === grp && ep.name !== routeHeader.source_branch
                            );
                            if (grpItems.length === 0) return null;
                            return (
                              <optgroup key={grp} label={grp}>
                                {grpItems.map(ep => (
                                  <option key={ep.key} value={ep.name}>
                                    {ep.displayLabel}
                                  </option>
                                ))}
                              </optgroup>
                            );
                          })}
                        </select>
                      </div>
                    </div>
                  )}

                  {targetEndpointMeta && (
                    <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-[var(--border)]/60 text-[11px]">
                      <div className="text-[var(--text-secondary)]">
                        Kategori Tujuan: <strong>{targetEndpointMeta.roleClassification || 'Semua'}</strong>
                      </div>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-indigo-600">
                        <input
                          type="checkbox"
                          checked={filterByRoleUuid}
                          onChange={e => setFilterByRoleUuid(e.target.checked)}
                        />
                        <span>Filter Bahan Sesuai Role Tujuan ({roleFilteredMaterials.length} item)</span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Step 2: Debounced Search Bar Terfilter Sesuai Role & UUID Tempat */}
                <div className="space-y-1.5">
                  <label className="font-bold text-xs text-[var(--text-primary)] block">
                    2. Pilih Bahan *
                  </label>
                  <MaterialAutocomplete
                    materials={roleFilteredMaterials}
                    onSelect={handleAddMaterialToCart}
                    clearOnSelect={true}
                    sourceLocation={canRequestShipment ? "RESTO" : routeHeader.source_branch}
                    showCentralStock={!canRequestShipment}
                    placeholder="Cari bahan atau SKU..."
                  />
                </div>

                {/* Step 3: Daftar Keranjang Mutasi */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-[var(--text-primary)]">
                      3. Daftar Bahan ({transferCart.length} item)
                    </span>
                    {transferCart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setTransferCart([])}
                        className="text-xs text-rose-500 hover:underline font-semibold"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>

                  {transferCart.length === 0 ? (
                    <div className="border border-dashed border-[var(--border)] rounded-xl p-6 text-center text-xs text-[var(--text-secondary)]">
                      <Package size={28} className="mx-auto mb-2 opacity-40" />
                      Keranjang masih kosong.
                    </div>
                  ) : !isMobile ? (
                    <div className="border border-[var(--border)] rounded-xl overflow-hidden">
                      <table className="custom-table w-full text-xs">
                        <thead>
                          <tr>
                            <th>Nama Bahan Baku</th>
                            <th style={{ textAlign: 'right' }}>Stok Central</th>
                            <th style={{ textAlign: 'right' }}>Stok Resto</th>
                            <th style={{ width: '130px', textAlign: 'right' }}>Qty Transfer *</th>
                            <th style={{ width: '65px' }}>Satuan</th>
                            <th style={{ width: '50px', textAlign: 'center' }}>Hapus</th>
                          </tr>
                        </thead>
                        <tbody>
                          {transferCart.map(item => {
                            const avail = isSourceCentral ? item.qty_central : item.qty_resto;
                            const isOver = !canRequestShipment && parseFloat(item.qty) > avail && avail > 0;
                            return (
                              <tr key={item.cart_id}>
                                <td>
                                  <div className="font-semibold text-[var(--text-primary)]">{item.name}</div>
                                  <div className="text-[10px] text-[var(--text-secondary)]">{item.category}</div>
                                </td>
                                <td style={{ textAlign: 'right', fontWeight: isSourceCentral ? 700 : 400 }}>
                                  {canRequestShipment ? "Diverifikasi Central" : item.qty_central.toLocaleString('id-ID')}
                                </td>
                                <td style={{ textAlign: 'right', fontWeight: !isSourceCentral ? 700 : 400 }}>
                                  {item.qty_resto.toLocaleString('id-ID')}
                                </td>
                                <td style={{ textAlign: 'right' }}>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0.01"
                                    required
                                    className="form-control text-right py-1 px-2 text-xs"
                                    style={{
                                      borderColor: isOver ? 'var(--danger)' : 'var(--border)'
                                    }}
                                    value={item.qty}
                                    onChange={(e) => updateCartItem(item.cart_id, 'qty', e.target.value)}
                                  />
                                </td>
                                <td>{item.unit}</td>
                                <td style={{ textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    onClick={() => removeCartItem(item.cart_id)}
                                    className="p-1 text-rose-500 hover:bg-rose-500/10 rounded"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {transferCart.map(item => {
                        const avail = isSourceCentral ? item.qty_central : item.qty_resto;
                        const isOver = !canRequestShipment && parseFloat(item.qty) > avail && avail > 0;
                        return (
                          <div
                            key={item.cart_id}
                            className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]/30 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="font-bold text-sm text-[var(--text-primary)]">{item.name}</div>
                                <div className="text-[11px] text-[var(--text-secondary)]">
                                  {!canRequestShipment && <>Central: <strong>{item.qty_central}</strong> • </>}Resto: <strong>{item.qty_resto}</strong> {item.unit}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeCartItem(item.cart_id)}
                                className="p-1 text-rose-500"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="flex-1">
                                <label className="text-[10px] text-[var(--text-secondary)] block mb-0.5">
                                  Kuantitas Transfer ({item.unit}) *
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  min="0.01"
                                  required
                                  className="form-control py-1.5 px-2.5 text-sm w-full"
                                  style={{ borderColor: isOver ? 'var(--danger)' : 'var(--border)' }}
                                  value={item.qty}
                                  onChange={(e) => updateCartItem(item.cart_id, 'qty', e.target.value)}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Step 4: Catatan Umum */}
                <div className="space-y-1">
                  <label className="font-bold text-xs text-[var(--text-primary)] block">
                    4. Catatan (Opsional)
                  </label>
                  <input
                    type="text"
                    className="form-control text-xs py-2 w-full"
                    placeholder="Catatan mutasi..."
                    value={routeHeader.notes}
                    onChange={(e) => setRouteHeader({ ...routeHeader, notes: e.target.value })}
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="p-4 border-t bg-[var(--bg-secondary)]/40 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  className="btn btn-secondary text-xs py-2 px-4"
                  onClick={() => !submitting && setShowModal(false)}
                  disabled={submitting}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn btn-primary text-xs py-2 px-5 font-bold flex items-center gap-1.5"
                  disabled={submitting || transferCart.length === 0}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={15} className="animate-spin" /> Memproses...
                    </>
                  ) : (
                    <>
                      <Check size={15} /> Simpan ({transferCart.length} Item)
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
        </div>
      )}

      {/* MODAL KIRIM STOK ANTAR CABANG */}
      {showInterBranchModal && (
        <div
          className="modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: isMobile ? '10px' : '16px'
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setShowInterBranchModal(false);
          }}
        >
          <div
            className="modal-card"
            style={{
              background: 'var(--bg-card, var(--bg-primary))',
              borderRadius: '20px',
              border: '1px solid var(--border)',
              maxWidth: '720px',
              width: '100%',
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
              overflow: 'hidden'
            }}
          >
            <div className="p-4 md:p-5 border-b flex items-center justify-between shrink-0 bg-[var(--bg-secondary)]/40">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                  <Truck size={20} />
                </div>
                <div>
                  <h3 className="text-base md:text-lg font-bold m-0 text-[var(--text-primary)]">
                    Kirim Stok ke Cabang
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] m-0">
                    Potong stok cabang ini lalu kirim.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn-icon text-[var(--text-secondary)] p-1.5 rounded-lg"
                onClick={() => !submitting && setShowInterBranchModal(false)}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleDispatchInterBranch} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-4 md:p-5 space-y-4 overflow-y-auto flex-1">
                {error && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 text-xs flex items-center gap-2">
                    <AlertCircle size={16} className="shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]/40">
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                      Dari Cabang (Pengirim)
                    </label>
                    <div className="form-control text-xs font-bold py-2 bg-[var(--bg-primary)] opacity-80 flex items-center gap-1.5">
                      <Building size={14} className="text-[var(--accent)]" />
                      <span>{activeBranch?.name || '-'}</span>
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                      Ke Cabang (Penerima) *
                    </label>
                    <select
                      className="form-control text-xs font-semibold py-2 w-full"
                      value={interBranchTargetId}
                      onChange={(e) => setInterBranchTargetId(e.target.value)}
                      required
                    >
                      {otherBranches.map(b => (
                        <option key={b.id} value={b.id}>
                          {b.name}{b.is_central ? ' (Central)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-xs text-[var(--text-primary)] block">
                    Pilih Bahan dari {activeBranch?.name} *
                  </label>
                  <MaterialAutocomplete
                    materials={stock || []}
                    onSelect={handleAddInterBranchMaterial}
                    clearOnSelect={true}
                    sourceLocation={activeBranch?.is_central ? 'Central Warehouse' : 'Resto Bar'}
                    placeholder="Cari nama bahan atau SKU..."
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-[var(--text-primary)]">
                      Daftar Item Dikirim ({interBranchCart.length})
                    </span>
                    {interBranchCart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setInterBranchCart([])}
                        className="text-xs text-rose-500 hover:underline font-semibold"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>

                  {interBranchCart.length === 0 ? (
                    <div className="border border-dashed border-[var(--border)] rounded-xl p-5 text-center text-xs text-[var(--text-secondary)]">
                      Pilih bahan baku di atas untuk ditambahkan.
                    </div>
                  ) : (
                    <div className="border border-[var(--border)] rounded-xl overflow-hidden">
                      <table className="custom-table w-full text-xs">
                        <thead>
                          <tr>
                            <th>Bahan Baku</th>
                            <th style={{ textAlign: 'right' }}>Stok Tersedia</th>
                            <th style={{ width: '120px', textAlign: 'right' }}>Qty Kirim *</th>
                            <th style={{ width: '60px' }}>Satuan</th>
                            <th style={{ width: '48px', textAlign: 'center' }}>Hapus</th>
                          </tr>
                        </thead>
                        <tbody>
                          {interBranchCart.map(item => (
                            <tr key={item.cart_id}>
                              <td className="font-semibold text-[var(--text-primary)]">{item.name}</td>
                              <td className="text-right tabular-nums text-[var(--text-secondary)]">
                                {Number(item.available).toLocaleString('id-ID')}
                              </td>
                              <td>
                                <input
                                  type="number"
                                  step="any"
                                  min="0.01"
                                  required
                                  className="form-control text-right py-1 px-2 text-xs tabular-nums"
                                  value={item.qty}
                                  onChange={(e) => setInterBranchCart(prev => prev.map(x => x.cart_id === item.cart_id ? { ...x, qty: e.target.value } : x))}
                                />
                              </td>
                              <td>{item.unit}</td>
                              <td className="text-center">
                                <button
                                  type="button"
                                  onClick={() => setInterBranchCart(prev => prev.filter(x => x.cart_id !== item.cart_id))}
                                  className="p-1 text-rose-500 hover:bg-rose-500/10 rounded"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div>
                  <label className="font-bold text-xs text-[var(--text-primary)] block mb-1">
                    Catatan Pengiriman (Opsional)
                  </label>
                  <input
                    type="text"
                    className="form-control text-xs py-2 w-full"
                    placeholder="Contoh: Kiriman mingguan, driver Budi..."
                    value={interBranchNotes}
                    onChange={(e) => setInterBranchNotes(e.target.value)}
                  />
                </div>
              </div>

              <div className="p-4 border-t bg-[var(--bg-secondary)]/40 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  className="btn btn-secondary text-xs py-2 px-4"
                  onClick={() => !submitting && setShowInterBranchModal(false)}
                  disabled={submitting}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn btn-primary text-xs py-2 px-5 font-bold flex items-center gap-1.5 whitespace-nowrap"
                  disabled={submitting || interBranchCart.length === 0}
                >
                  {submitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  <span>{submitting ? 'Mengirim...' : `Kirim (${interBranchCart.length} Item)`}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL VERIFIKASI PENERIMAAN BARANG ANTAR CABANG */}
      {receiveModalShipment && (
        <div
          className="modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: isMobile ? '10px' : '16px'
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !receivingSaving) setReceiveModalShipment(null);
          }}
        >
          <div
            className="modal-card"
            style={{
              background: 'var(--bg-card, var(--bg-primary))',
              borderRadius: '20px',
              border: '1px solid var(--border)',
              maxWidth: '640px',
              width: '100%',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
              overflow: 'hidden'
            }}
          >
            <div className="p-4 md:p-5 border-b flex items-center justify-between shrink-0 bg-[var(--bg-secondary)]/40">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <ClipboardCheck size={20} />
                </div>
                <div>
                  <h3 className="text-base md:text-lg font-bold m-0 text-[var(--text-primary)]">
                    Terima Barang ({receiveModalShipment.transfer_number})
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] m-0">
                    Cocokkan jumlah fisik sebelum masuk stok.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn-icon text-[var(--text-secondary)] p-1.5 rounded-lg"
                onClick={() => !receivingSaving && setReceiveModalShipment(null)}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleConfirmReceiveShipment} className="flex flex-col flex-1 overflow-hidden">
              <label className="block px-4 pt-3 text-sm">
                Foto bukti penerimaan
                <input type="file" accept="image/*" required className="form-control"
                  onChange={e => setReceiptProofFile(e.target.files?.[0] || null)} />
              </label>
              <div className="p-4 md:p-5 space-y-4 overflow-y-auto flex-1">
                <div className="flex items-center gap-2 text-xs font-medium p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]/40">
                  <span>{branchById.get(receiveModalShipment.from_branch_id)?.name || 'Pengirim'}</span>
                  <ArrowRight size={14} className="text-indigo-500" />
                  <strong className="text-[var(--text-primary)]">{branchById.get(receiveModalShipment.to_branch_id)?.name || 'Cabang Aktif'}</strong>
                </div>

                <div className="border border-[var(--border)] rounded-xl overflow-hidden">
                  <table className="custom-table w-full text-xs">
                    <thead>
                      <tr>
                        <th>Bahan Baku</th>
                        <th style={{ textAlign: 'right' }}>Dikirim</th>
                        <th style={{ width: '130px', textAlign: 'right' }}>Diterima *</th>
                        <th style={{ width: '60px' }}>Satuan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(receiveModalShipment.inter_branch_transfer_items || []).map(it => {
                        const dispatched = Number(it.qty_dispatched || 0);
                        const receivedVal = parseFloat(receiveQtys[it.id] ?? dispatched) || 0;
                        const hasVariance = Math.abs(receivedVal - dispatched) > 0.001;
                        return (
                          <tr key={it.id}>
                            <td className="font-semibold text-[var(--text-primary)]">{transferItemName(it)}</td>
                            <td className="text-right tabular-nums text-[var(--text-secondary)]">{dispatched.toLocaleString('id-ID')}</td>
                            <td>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                max={dispatched}
                                required
                                aria-label={`Jumlah diterima ${transferItemName(it)}`}
                                className="form-control text-right py-1 px-2 text-xs tabular-nums"
                                style={{ borderColor: isOverReceived(receivedVal, dispatched) ? 'var(--danger)' : hasVariance ? '#f59e0b' : 'var(--border)' }}
                                value={receiveQtys[it.id] ?? ''}
                                onChange={(e) => setReceiveQtys(prev => ({ ...prev, [it.id]: e.target.value }))}
                              />
                            </td>
                            <td>{transferItemUnit(it, '-')}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-4 border-t bg-[var(--bg-secondary)]/40 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  className="btn btn-secondary text-xs py-2 px-4"
                  onClick={() => !receivingSaving && setReceiveModalShipment(null)}
                  disabled={receivingSaving}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn btn-primary text-xs py-2 px-5 font-bold flex items-center gap-1.5 whitespace-nowrap"
                  disabled={receivingSaving}
                >
                  {receivingSaving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  <span>{receivingSaving ? 'Menyimpan...' : 'Konfirmasi Terima'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <UnsavedChangesModal
        open={showUnsavedConfirm}
        onStay={() => setShowUnsavedConfirm(false)}
        onLeave={() => { setShowUnsavedConfirm(false); setShowModal(false); }}
      />
    </div>
  );
}