import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { api } from '../../services/api';
import { translateDbError } from '../../utils/dbMessageHelper';
import { useData } from '../../contexts/DataContext';
import {
  Users, Building, Link as LinkIcon, Trash2, Copy, Clock, CheckCircle, XCircle, Store, MapPin, Plus, RotateCcw, AlertCircle
} from 'lucide-react';
import { locationService } from '../../services/locationService';
import { hydrateBrandingFromTenantRecord, savePdfBranding, compressBrandImageFile } from '../../services/pdfBrandingService';
import { Image as ImageIcon, Upload, ShieldCheck } from 'lucide-react';

export default function TenantAdminPanel() {
  const { currentTenant, sessionUser, showToast: displayToast, refreshBranches, refreshData } = useData();
  const [tab, setTab] = useState('users');
  const [loading, setLoading] = useState(false);
  const [tenantUsers, setTenantUsers] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [companyName, setCompanyName] = useState('');
  const [isPosEnabled, setIsPosEnabled] = useState(false);
  const [overheadPct, setOverheadPct] = useState('5');
  const [isSaving, setIsSaving] = useState(false);

  // Foto / Logo Validasi Umatis untuk semua Export PDF
  const [pdfBrandEnabled, setPdfBrandEnabled] = useState(true);
  const [pdfBrandLogo, setPdfBrandLogo] = useState('');
  const [pdfBrandLabel, setPdfBrandLabel] = useState(currentTenant?.company_name || 'Perusahaan');
  const [pdfBrandMeta, setPdfBrandMeta] = useState({ width: 0, height: 0 });
  const [savingPdfBrand, setSavingPdfBrand] = useState(false);

  const [showResetModal, setShowResetModal] = useState(false);
  const [resetOptions, setResetOptions] = useState({
    resetPos: true,
    resetStockHistory: true,
    resetPurchasing: true,
    resetRecipes: false,
    resetMaterials: false
  });
  const [resetRequests, setResetRequests] = useState([]);
  const [loadingResetRequests, setLoadingResetRequests] = useState(false);

  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmActionState, setConfirmActionState] = useState(null);

  // Locations & Branches management
  const [locations, setLocations] = useState([]);
  const [branchesList, setBranchesList] = useState([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [showAddLocationModal, setShowAddLocationModal] = useState(false);
  const [newLocName, setNewLocName] = useState('');
  const [newLocCode, setNewLocCode] = useState('');
  const [newLocDesc, setNewLocDesc] = useState('');

  // Invite branch selection
  const [inviteRole, setInviteRole] = useState('Bar');
  const [inviteBranchId, setInviteBranchId] = useState('');

  // Branch create/edit/clone modals
  const [showBranchModal, setShowBranchModal] = useState(false);
  const [editingBranch, setEditingBranch] = useState(null);
  const [branchForm, setBranchForm] = useState({
    name: '',
    code: '',
    address: '',
    is_central: false,
    setup_mode: 'EMPTY',
    clone_from_branch_id: '',
    copy_materials: true,
    copy_suppliers: true,
    copy_recipes: true
  });
  const [showCloneModal, setShowCloneModal] = useState(false);
  const [cloneTargetBranch, setCloneTargetBranch] = useState(null);
  const [cloneForm, setCloneForm] = useState({
    sourceBranchId: '',
    copyMaterials: true,
    copySuppliers: true,
    copyRecipes: true,
    conflictMode: 'SKIP'
  });
  const [deleteBranchModal, setDeleteBranchModal] = useState({
    open: false,
    branch: null,
    summary: null,
    loadingSummary: false,
    deleting: false,
    confirmChecked: false,
    confirmCode: ''
  });

  const openDeleteBranchModal = async (branch) => {
    if (branchesList.length <= 1) {
      displayToast('Tidak dapat menghapus satu-satunya cabang aktif di sistem.', 'error');
      return;
    }
    setDeleteBranchModal({
      open: true,
      branch,
      summary: null,
      loadingSummary: true,
      deleting: false,
      confirmChecked: false,
      confirmCode: ''
    });
    try {
      const summary = await api.getBranchDeletionSummary(branch.id);
      setDeleteBranchModal(prev => ({ ...prev, summary, loadingSummary: false }));
    } catch {
      setDeleteBranchModal(prev => ({
        ...prev,
        summary: { materials: 0, recipes: 0, transactions: 0, daily_inventories: 0, users: 0 },
        loadingSummary: false
      }));
    }
  };

  const handleConfirmDeleteBranch = async (e) => {
    e.preventDefault();
    const target = deleteBranchModal.branch;
    if (!target) return;
    const expectedCode = String(target.code || target.name || '').trim().toUpperCase();
    if (!deleteBranchModal.confirmChecked) {
      displayToast('Centang persetujuan penghapusan data cabang terlebih dahulu.', 'error');
      return;
    }
    if (String(deleteBranchModal.confirmCode || '').trim().toUpperCase() !== expectedCode) {
      displayToast(`Ketik kode/nama cabang "${expectedCode}" dengan benar untuk konfirmasi.`, 'error');
      return;
    }
    setDeleteBranchModal(prev => ({ ...prev, deleting: true }));
    try {
      await api.deleteBranchCascade(target.id);
      displayToast(`Cabang "${target.name}" beserta seluruh data terkait berhasil dihapus.`, 'success');
      setDeleteBranchModal({
        open: false,
        branch: null,
        summary: null,
        loadingSummary: false,
        deleting: false,
        confirmChecked: false,
        confirmCode: ''
      });
      await fetchBranches();
      if (refreshBranches) await refreshBranches();
      if (refreshData) await refreshData();
    } catch (err) {
      displayToast(translateDbError(err, 'Gagal menghapus cabang.'), 'error');
      setDeleteBranchModal(prev => ({ ...prev, deleting: false }));
    }
  };

  // Helper for Double Confirmation
  const requestConfirmation = (title, message, onConfirm) => {
    setConfirmActionState({ title, message, onConfirm });
    setShowConfirmModal(true);
  };

  useEffect(() => {
    if (currentTenant) {
      const update = () => setLocations(locationService.getLocations(currentTenant.id));
      update();
      return locationService.subscribe(update);
    }
  }, [currentTenant]);

  useEffect(() => {
    if (currentTenant) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCompanyName(currentTenant.company_name || '');
      const hydrated = hydrateBrandingFromTenantRecord(currentTenant);
      setPdfBrandEnabled(hydrated.enabled !== false);
      setPdfBrandLogo(hydrated.logoDataUrl || '');
      setPdfBrandLabel(hydrated.validationLabel || currentTenant.company_name || currentTenant?.company_name || 'Perusahaan');
      setPdfBrandMeta({ width: hydrated.logoWidth || 0, height: hydrated.logoHeight || 0 });
      setIsPosEnabled(!!currentTenant.is_pos_enabled);
      const initialOverhead = Number.isFinite(parseFloat(currentTenant.overhead_pct))
        ? parseFloat(currentTenant.overhead_pct)
        : api.getOverheadPct();
      setOverheadPct(String(Number((initialOverhead * 100).toFixed(2))));
    }
    fetchUsers();
    fetchInvitations();
    fetchResetRequests();
    fetchBranches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    if (tab === 'profile' && currentTenant) {
      api.getTenantSettings()
        .then((s) => {
          if (Number.isFinite(parseFloat(s?.overhead_pct))) {
            setOverheadPct(String(Number((parseFloat(s.overhead_pct) * 100).toFixed(2))));
          }
        })
        .catch(() => {});
    }
  }, [tab, currentTenant]);


  async function fetchBranches() {
    if (!currentTenant) return;
    try {
      setLoadingBranches(true);
      const data = await api.getBranches();
      setBranchesList(data || []);
      if (data?.length > 0 && !inviteBranchId) {
        const defaultB = data.find(b => b.is_active !== false) || data[0];
        setInviteBranchId(defaultB.id);
      }
    } catch (err) {
      console.error('Error fetching branches:', err);
    } finally {
      setLoadingBranches(false);
    }
  }

  async function fetchUsers() {
    if (!currentTenant) return;
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('tenant_id', currentTenant.id)
        .order('created_at', { ascending: false });
        
      if (error) throw error;
      setTenantUsers(data || []);
    } catch (err) {
      console.error(err);
      displayToast('Gagal memuat daftar pengguna', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function fetchInvitations() {
    if (!currentTenant) return;
    try {
      const { data, error } = await supabase
        .from('invitations')
        .select('*')
        .eq('tenant_id', currentTenant.id)
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      setInvitations(data || []);
    } catch (err) {
      console.error(err);
    }
  }

  async function fetchResetRequests() {
    if (!currentTenant) return;
    try {
      setLoadingResetRequests(true);
      const data = await api.getTenantResetRequests(currentTenant.id);
      setResetRequests(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingResetRequests(false);
    }
  }

  const handleGenerateInvite = async (role, branchIdParam = null) => {
    if (!currentTenant) return;
    try {
      setIsSaving(true);
      const isOwnerRole = role === 'Admin / Owner' || role === 'Owner';
      const targetBranchId = isOwnerRole ? null : (branchIdParam || inviteBranchId || branchesList[0]?.id || null);
      const inviteUrl = await api.generateTenantInvite(currentTenant.id, role, targetBranchId);
      
      try {
        await navigator.clipboard.writeText(inviteUrl);
        displayToast(`Link undangan ${role} disalin.`, 'success');
      } catch {
        displayToast(`Salin link undangan secara manual: ${inviteUrl}`, 'info');
      }
      fetchInvitations();
    } catch (err) {
      displayToast(err.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAssignUserBranch = async (user, nextBranchId) => {
    try {
      setIsSaving(true);
      await api.assignUserBranch(user.id, nextBranchId || null);
      displayToast(`Cabang ${user.name} diperbarui.`, 'success');
      fetchUsers();
    } catch (err) {
      displayToast(err.message || 'Gagal mengubah cabang staf.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const openAddBranchModal = () => {
    const firstActive = branchesList.find(b => b.is_active !== false) || branchesList[0];
    setEditingBranch(null);
    setBranchForm({
      name: '',
      code: '',
      address: '',
      is_central: false,
      setup_mode: 'EMPTY',
      clone_from_branch_id: firstActive?.id || '',
      copy_materials: true,
      copy_suppliers: true,
      copy_recipes: true
    });
    setShowBranchModal(true);
  };

  const openEditBranchModal = (b) => {
    setEditingBranch(b);
    setBranchForm({
      name: b.name || '',
      code: b.code || '',
      address: b.address || '',
      is_central: !!b.is_central,
      setup_mode: 'EMPTY',
      clone_from_branch_id: '',
      copy_materials: false,
      copy_suppliers: false,
      copy_recipes: false
    });
    setShowBranchModal(true);
  };

  const handleSaveBranch = async (e) => {
    e.preventDefault();
    if (!branchForm.name.trim()) {
      displayToast('Nama cabang wajib diisi.', 'error');
      return;
    }
    try {
      setIsSaving(true);
      if (editingBranch) {
        await api.updateBranch(editingBranch.id, {
          name: branchForm.name,
          code: branchForm.code,
          address: branchForm.address,
          is_central: branchForm.is_central
        });
        displayToast('Cabang diperbarui.', 'success');
      } else {
        const res = await api.createBranch({
          name: branchForm.name,
          code: branchForm.code,
          address: branchForm.address,
          is_central: branchForm.is_central,
          clone_from_branch_id: branchForm.setup_mode === 'CLONE' ? branchForm.clone_from_branch_id : null,
          clone_options: branchForm.setup_mode === 'CLONE' ? {
            materials: branchForm.copy_materials,
            suppliers: branchForm.copy_suppliers,
            recipes: branchForm.copy_recipes
          } : {}
        });
        const c = res?.cloneSummary;
        const msg = c
          ? `Cabang dibuat (${c.recipes_copied || 0} menu, ${c.materials_copied || 0} bahan disalin).`
          : 'Cabang baru ditambahkan.';
        displayToast(msg, 'success');
      }
      setShowBranchModal(false);
      await fetchBranches();
      if (refreshBranches) await refreshBranches();
    } catch (err) {
      displayToast(err.message || 'Gagal menyimpan cabang.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleBranchStatus = (branch) => {
    const nextActive = branch.is_active === false;
    requestConfirmation(
      nextActive ? 'Aktifkan Cabang' : 'Nonaktifkan Cabang',
      `${nextActive ? 'Aktifkan kembali' : 'Nonaktifkan'} cabang "${branch.name}"?`,
      async () => {
        try {
          setIsSaving(true);
          await api.updateBranch(branch.id, { is_active: nextActive });
          displayToast(`Cabang ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`, 'success');
          await fetchBranches();
          if (refreshBranches) await refreshBranches();
        } catch (err) {
          displayToast(err.message, 'error');
        } finally {
          setIsSaving(false);
        }
      }
    );
  };

  const openCloneToBranchModal = (targetBranch) => {
    const otherBranches = branchesList.filter(b => b.id !== targetBranch.id);
    if (otherBranches.length === 0) {
      displayToast('Butuh minimal 2 cabang untuk menyalin data.', 'info');
      return;
    }
    setCloneTargetBranch(targetBranch);
    setCloneForm({
      sourceBranchId: otherBranches[0].id,
      copyMaterials: true,
      copySuppliers: true,
      copyRecipes: true,
      conflictMode: 'SKIP'
    });
    setShowCloneModal(true);
  };

  const handleExecuteCloneBranch = async (e) => {
    e.preventDefault();
    if (!cloneTargetBranch || !cloneForm.sourceBranchId) return;
    try {
      setIsSaving(true);
      const res = await api.cloneBranchData({
        sourceBranchId: cloneForm.sourceBranchId,
        targetBranchId: cloneTargetBranch.id,
        copyMaterials: cloneForm.copyMaterials,
        copySuppliers: cloneForm.copySuppliers,
        copyRecipes: cloneForm.copyRecipes,
        conflictMode: cloneForm.conflictMode
      });
      displayToast(
        `Berhasil disalin: ${res.recipes_copied || 0} menu baru, ${res.recipes_updated || 0} diperbarui, ${res.materials_copied || 0} bahan.`,
        'success'
      );
      setShowCloneModal(false);
      if (refreshData) await refreshData();
    } catch (err) {
      displayToast(err.message || 'Gagal menyalin data cabang.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteInvite = async (id) => {
    try {
      const { error } = await supabase.from('invitations').delete().eq('id', id);
      if (error) throw error;
      displayToast('Link undangan dihapus.', 'success');
      fetchInvitations();
    } catch {
      displayToast('Gagal menghapus link', 'error');
    }
  };

  const handleDeleteUser = async (user) => {
    if (user.id === sessionUser.id) {
      displayToast('Tidak bisa menghapus akun sendiri.', 'error');
      return;
    }
    
    requestConfirmation(
      'Hapus Pengguna',
      `Hapus akses staf ${user.name} (${user.email})?`,
      async () => {
        try {
          setLoading(true);
          const { error } = await supabase
            .from('users')
            .delete()
            .eq('id', user.id);

          if (error) {
            if (error.code === '23503') {
              throw new Error('Tidak bisa menghapus pengguna yang memiliki riwayat aktivitas.');
            }
            throw error;
          }
          displayToast('Pengguna dihapus.', 'success');
          fetchUsers();
        } catch (err) {
          displayToast('Gagal menghapus pengguna: ' + translateDbError(err), 'error');
          setLoading(false);
        }
      }
    );
  };

  const handleCancelReset = (requestId) => {
    requestConfirmation(
      'Batalkan Permintaan Reset',
      'Batalkan permintaan reset yang sedang menunggu persetujuan?',
      async () => {
        try {
          setIsSaving(true);
          await api.cancelTenantResetRequest(requestId);
          displayToast('Permintaan reset dibatalkan.', 'success');
          fetchResetRequests();
        } catch (err) {
          displayToast('Gagal membatalkan: ' + err.message, 'error');
        } finally {
          setIsSaving(false);
        }
      }
    );
  };

  const executeFactoryReset = async () => {
    setShowResetModal(false);
    requestConfirmation(
      'Reset Data Permanen',
      `Data terpilih untuk "${currentTenant?.company_name}" akan dihapus permanen sekarang.`,
      async () => {
        try {
          setIsSaving(true);
          await api.executeTenantResetImmediate(currentTenant.id, resetOptions);
          displayToast('Data berhasil direset.', 'success');
          fetchResetRequests();
        } catch (err) {
          displayToast('Gagal menghapus data: ' + translateDbError(err), 'error');
        } finally {
          setIsSaving(false);
        }
      }
    );
  };

  const handleUploadPdfBrandPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setSavingPdfBrand(true);
      const { dataUrl, width, height } = await compressBrandImageFile(file, 480);
      setPdfBrandLogo(dataUrl);
      setPdfBrandMeta({ width, height });
      setPdfBrandEnabled(true);
      await savePdfBranding(currentTenant?.id, {
        enabled: true,
        logoDataUrl: dataUrl,
        logoWidth: width,
        logoHeight: height,
        validationLabel: pdfBrandLabel || currentTenant?.company_name || currentTenant?.company_name || 'Perusahaan'
      });
      displayToast('Logo kop dokumen resmi tersimpan dan langsung aktif di semua Export PDF.', 'success');
    } catch (err) {
      displayToast(err.message || 'Gagal memproses foto validasi.', 'error');
    } finally {
      setSavingPdfBrand(false);
      e.target.value = '';
    }
  };

  const handleSavePdfBrandingSettings = async () => {
    try {
      setSavingPdfBrand(true);
      await savePdfBranding(currentTenant?.id, {
        enabled: pdfBrandEnabled,
        logoDataUrl: pdfBrandLogo,
        logoWidth: pdfBrandMeta.width,
        logoHeight: pdfBrandMeta.height,
        validationLabel: pdfBrandLabel || currentTenant?.company_name || currentTenant?.company_name || 'Perusahaan'
      });
      displayToast('Setelan foto validasi Export PDF berhasil disimpan.', 'success');
    } catch (err) {
      displayToast('Gagal menyimpan setelan PDF: ' + err.message, 'error');
    } finally {
      setSavingPdfBrand(false);
    }
  };

  const handleRemovePdfBrandPhoto = async () => {
    try {
      setSavingPdfBrand(true);
      setPdfBrandLogo('');
      setPdfBrandMeta({ width: 0, height: 0 });
      await savePdfBranding(currentTenant?.id, {
        enabled: false,
        logoDataUrl: '',
        logoWidth: 0,
        logoHeight: 0,
        validationLabel: pdfBrandLabel || currentTenant?.company_name || currentTenant?.company_name || 'Perusahaan'
      });
      setPdfBrandEnabled(false);
      displayToast('Foto validasi PDF dihapus.', 'info');
    } finally {
      setSavingPdfBrand(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    requestConfirmation(
      'Simpan Profil',
      'Simpan perubahan pengaturan resto ini?',
      async () => {
        try {
          setIsSaving(true);
          const parsedPct = parseFloat(overheadPct);
          const normalizedOverhead = Number.isFinite(parsedPct)
            ? Math.min(Math.max(parsedPct / 100, 0), 1)
            : undefined;
          const updated = await api.updateTenantSettings({
            company_name: companyName,
            is_pos_enabled: isPosEnabled,
            ...(normalizedOverhead !== undefined ? { overhead_pct: normalizedOverhead } : {})
          });
          if (typeof sessionStorage !== 'undefined') {
            try {
              const cached = JSON.parse(sessionStorage.getItem('bv_cached_profile') || 'null');
              if (cached) {
                cached.company_name = updated?.company_name || companyName;
                cached.is_pos_enabled = isPosEnabled;
                if (updated?.overhead_pct !== undefined) cached.overhead_pct = updated.overhead_pct;
                sessionStorage.setItem('bv_cached_profile', JSON.stringify(cached));
              }
            } catch {
              // ignore cache sync errors
            }
          }
          displayToast('Profil resto berhasil diperbarui.', 'success');
          window.location.reload();
        } catch (err) {
          displayToast('Gagal memperbarui profil: ' + err.message, 'error');
        } finally {
          setIsSaving(false);
        }
      }
    );
  };

  const handleAddLocation = (e) => {
    e.preventDefault();
    if (!newLocName.trim()) {
      displayToast('Nama lokasi wajib diisi.', 'error');
      return;
    }
    try {
      locationService.addLocation(currentTenant?.id, {
        name: newLocName.trim(),
        code: newLocCode.trim(),
        description: newLocDesc.trim()
      });
      setLocations(locationService.getLocations(currentTenant?.id));
      setShowAddLocationModal(false);
      setNewLocName('');
      setNewLocCode('');
      setNewLocDesc('');
      displayToast('Lokasi baru berhasil ditambahkan!', 'success');
    } catch (err) {
      displayToast(err.message, 'error');
    }
  };

  const handleDeleteLocation = (loc) => {
    if (loc.isSystem) {
      displayToast('Lokasi bawaan tidak dapat dihapus.', 'error');
      return;
    }
    requestConfirmation(
      'Hapus Lokasi',
      `Hapus lokasi "${loc.name}" (${loc.code})?`,
      () => {
        try {
          locationService.deleteLocation(currentTenant?.id, loc.id);
          setLocations(locationService.getLocations(currentTenant?.id));
          displayToast(`Lokasi "${loc.name}" dihapus.`, 'success');
        } catch (err) {
          displayToast(err.message, 'error');
        }
      }
    );
  };

  const handleResetLocations = () => {
    requestConfirmation(
      'Reset Lokasi',
      'Kembalikan daftar lokasi ke standar sistem?',
      () => {
        const defs = locationService.resetToDefault(currentTenant?.id);
        setLocations(defs);
        displayToast('Lokasi dikembalikan ke default.', 'success');
      }
    );
  };

  return (
    <div style={{ paddingBottom: '30px' }}>
      <div style={{ marginBottom: '18px' }}>
        <h2 style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 4px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Store size={20} style={{ color: 'var(--accent)' }} /> Pengaturan Resto
        </h2>
        <p style={{ color: 'var(--text-secondary)', margin: 0, fontSize: '0.8rem' }}>
          Kelola profil resto dan akses staf.
        </p>
      </div>

      {/* Sleek Sub Menu Capsule Navigation Bar */}
      <div className="flex items-center gap-1.5 p-1.5 bg-[var(--bg-tertiary)]/70 border border-[var(--border)] rounded-2xl mb-4 overflow-x-auto scrollbar-hide shrink-0">
        {[
          { id: 'users', label: 'Pengguna', icon: Users },
          { id: 'invites', label: 'Undangan', icon: LinkIcon },
          { id: 'profile', label: 'Profil Resto', icon: Building },
          { id: 'addons', label: 'Add-Ons', icon: Store },
          { id: 'locations', label: 'Lokasi Gudang', icon: MapPin },
          { id: 'branches', label: 'Cabang', icon: Store },
        ].map((item) => {
          const isActive = tab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                isActive
                  ? 'bg-[var(--accent)] text-white shadow-sm font-bold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]'
              }`}
            >
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="glass-card" style={{ padding: '16px 20px', minHeight: '350px' }}>
        {tab === 'users' && (
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm md:text-base font-bold text-[var(--text-primary)] m-0">Daftar Pengguna</h3>
                <p className="text-xs text-[var(--text-secondary)] m-0 mt-0.5">
                  Kelola staf yang mengakses sistem.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <select
                  id={`inviteRoleSelect-${tab}`}
                  className="form-control text-xs py-1.5 px-2.5 flex-1 sm:flex-initial"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                >
                  <option value="Admin / Owner">Owner</option>
                  <option value="Head Bar">Head Bar (Pimpinan Bar Cabang)</option>
                      <option value="Barista">Barista (Staf Harian Bar)</option>
                      <option value="Bar">Bar</option>
                  <option value="Kitchen">Kitchen</option>
                  <option value="Central">Central</option>
                  <option value="Service">Service</option>
                  <option value="Purchasing">Purchasing</option>
                  <option value="Staff">Staff (General)</option>
                </select>
                {inviteRole !== 'Admin / Owner' && branchesList.length > 0 && (
                  <select
                    className="form-control text-xs py-1.5 px-2.5 flex-1 sm:flex-initial"
                    value={inviteBranchId}
                    onChange={(e) => setInviteBranchId(e.target.value)}
                    title="Cabang Penugasan Staf"
                  >
                    {branchesList.filter(b => b.is_active !== false).map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                )}
                <button
                  className="btn btn-primary text-xs py-1.5 px-3 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  onClick={() => handleGenerateInvite(inviteRole, inviteBranchId)}
                  disabled={isSaving}
                >
                  <LinkIcon size={13} />
                  <span>Buat Undangan</span>
                </button>
              </div>
            </div>

            {loading ? (
              <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)', fontSize: '0.8rem' }}>Memuat data pengguna...</div>
            ) : tenantUsers.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)', fontSize: '0.8rem' }}>Belum ada pengguna terdaftar.</div>
            ) : (
              <>
                {/* MOBILE USER CARDS (< 640px) */}
                <div className="block sm:hidden space-y-2.5">
                  {tenantUsers.map((u) => {
                    const isSelf = u.id === sessionUser?.id;
                    const isUserOwner = u.role === 'Admin / Owner' || u.role === 'Owner';
                    return (
                      <div
                        key={u.id}
                        className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]/50 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] font-bold text-xs flex items-center justify-center shrink-0">
                              {(u.name || 'U').charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-xs text-[var(--text-primary)] truncate">{u.name}</div>
                              <div className="text-[11px] text-[var(--text-secondary)] truncate">{u.email}</div>
                            </div>
                          </div>
                          <span className="text-[10px] font-semibold text-[var(--accent)] whitespace-nowrap shrink-0">
                            {u.role.toUpperCase()}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-[var(--text-muted)]">Cabang:</span>
                          {isUserOwner ? (
                            <span className="font-medium text-[var(--text-primary)]">Semua Cabang</span>
                          ) : (
                            <select
                              className="form-control text-xs py-1 px-2 max-w-[170px]"
                              value={u.branch_id || ''}
                              onChange={(e) => handleAssignUserBranch(u, e.target.value)}
                              disabled={isSaving}
                            >
                              <option value="">Pilih Cabang</option>
                              {branchesList.map(b => (
                                <option key={b.id} value={b.id}>{b.name}</option>
                              ))}
                            </select>
                          )}
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pt-2 border-t border-[var(--border)]/60">
                          <span>Bergabung: {new Date(u.created_at).toLocaleDateString('id-ID')}</span>
                          <button
                            onClick={() => handleDeleteUser(u)}
                            className="btn text-xs py-1 px-2.5 text-red-500 hover:text-red-600 bg-red-500/10 rounded-lg flex items-center gap-1"
                            disabled={isSelf}
                            style={{ opacity: isSelf ? 0.3 : 1, cursor: isSelf ? 'not-allowed' : 'pointer' }}
                            title="Hapus Akses Pengguna"
                          >
                            <Trash2 size={12} /> Hapus
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* DESKTOP TABLE (>= 640px) */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="custom-table w-full text-xs">
                    <thead>
                      <tr>
                        <th className="whitespace-nowrap">Nama Pengguna</th>
                        <th className="whitespace-nowrap">Email</th>
                        <th className="whitespace-nowrap">Role</th>
                        <th className="whitespace-nowrap">Cabang Tugas</th>
                        <th className="whitespace-nowrap">Bergabung Pada</th>
                        <th className="whitespace-nowrap text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tenantUsers.map((u) => {
                        const isSelf = u.id === sessionUser?.id;
                        const isUserOwner = u.role === 'Admin / Owner' || u.role === 'Owner';
                        return (
                          <tr key={u.id}>
                            <td className="whitespace-nowrap font-bold text-[var(--text-primary)]">{u.name}</td>
                            <td className="whitespace-nowrap text-[var(--text-secondary)]">{u.email}</td>
                            <td className="whitespace-nowrap text-[var(--text-primary)] font-semibold">
                              {u.role}
                            </td>
                            <td className="whitespace-nowrap">
                              {isUserOwner ? (
                                <span className="text-xs text-[var(--text-secondary)] font-medium">Semua Cabang</span>
                              ) : (
                                <select
                                  className="form-control text-xs py-1 px-2 max-w-[180px]"
                                  value={u.branch_id || ''}
                                  onChange={(e) => handleAssignUserBranch(u, e.target.value)}
                                  disabled={isSaving}
                                >
                                  <option value="">Belum ditetapkan</option>
                                  {branchesList.map(b => (
                                    <option key={b.id} value={b.id}>{b.name}</option>
                                  ))}
                                </select>
                              )}
                            </td>
                            <td className="whitespace-nowrap">{new Date(u.created_at).toLocaleDateString('id-ID')}</td>
                            <td className="whitespace-nowrap text-right">
                              <button
                                onClick={() => handleDeleteUser(u)}
                                className="btn text-xs py-1 px-2 text-red-500 hover:text-red-600 bg-red-500/10 rounded-lg inline-flex items-center gap-1"
                                disabled={isSelf}
                                style={{ opacity: isSelf ? 0.3 : 1, cursor: isSelf ? 'not-allowed' : 'pointer' }}
                                title="Hapus Akses Pengguna"
                              >
                                <Trash2 size={12} /> Hapus
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'invites' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0, color: 'var(--text-primary)', fontSize: '1rem', fontWeight: 700 }}>Link Undangan</h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Buat tautan undangan staf baru.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  id={`inviteRoleSelect-${tab}`}
                  className="input-field"
                  style={{ padding: '6px 10px', fontSize: '0.78rem', height: '32px' }}
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                >
                  <option value="Admin / Owner">Owner</option>
                  <option value="Bar">Bar</option>
                  <option value="Kitchen">Kitchen</option>
                  <option value="Central">Central</option>
                  <option value="Service">Service</option>
                  <option value="Purchasing">Purchasing</option>
                  <option value="Staff">Staff (General)</option>
                </select>
                {inviteRole !== 'Admin / Owner' && branchesList.length > 0 && (
                  <select
                    className="input-field"
                    style={{ padding: '6px 10px', fontSize: '0.78rem', height: '32px' }}
                    value={inviteBranchId}
                    onChange={(e) => setInviteBranchId(e.target.value)}
                  >
                    {branchesList.filter(b => b.is_active !== false).map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                )}
                <button
                  className="btn btn-primary"
                  onClick={() => handleGenerateInvite(inviteRole, inviteBranchId)}
                  disabled={isSaving}
                  style={{ display: 'flex', gap: '4px', alignItems: 'center', fontSize: '0.78rem', padding: '6px 10px', height: '32px' }}
                >
                  <LinkIcon size={12} /> Buat Undangan
                </button>
              </div>
            </div>

            {invitations.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)', fontSize: '0.8rem' }}>Belum ada link undangan yang dibuat.</div>
            ) : (
              <div style={{ display: 'grid', gap: '10px' }}>
                {invitations.map(inv => {
                  const isExpired = new Date(inv.expires_at) < new Date();
                  const isActive = !inv.is_used && !isExpired;
                  // SEC-FIX 2026-08: role is now resolved server-side from
                  // invitations.invite_role (see api.js registerWithToken),
                  // so this link no longer needs (or should carry) a &role=
                  // query param — it was previously hardcoded to 'Staff'
                  // regardless of what role the invite was actually for.
                  const linkUrl = `${window.location.origin}/login?token=${inv.token}`;
                  
                  return (
                    <div key={inv.id} style={{
                      background: 'rgba(15, 23, 42, 0.4)',
                      border: `1px solid ${isActive ? 'rgba(59, 130, 246, 0.25)' : 'rgba(255, 255, 255, 0.08)'}`,
                      borderRadius: 'var(--radius-md)', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      opacity: isActive ? 1 : 0.6, gap: '12px', flexWrap: 'wrap'
                    }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                          <span style={{ 
                            fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px', fontWeight: 700,
                            background: inv.is_used ? 'rgba(34, 197, 94, 0.1)' : isExpired ? 'rgba(239, 68, 68, 0.1)' : 'rgba(59, 130, 246, 0.1)',
                            color: inv.is_used ? 'var(--success)' : isExpired ? 'var(--danger)' : 'var(--accent)',
                            display: 'flex', alignItems: 'center', gap: '3px'
                          }}>
                            {inv.is_used ? <CheckCircle size={10} /> : isExpired ? <XCircle size={10} /> : <Clock size={10} />}
                            {inv.is_used ? 'Sudah Dipakai' : isExpired ? 'Kadaluarsa' : 'Aktif'}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-primary)', fontWeight: 600 }}>Link Undangan Outlet</span>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'monospace', marginBottom: '2px', wordBreak: 'break-all' }}>
                          {linkUrl}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                          Dibuat: {new Date(inv.created_at).toLocaleString('id-ID')}
                        </div>
                      </div>
                      
                      <div style={{ display: 'flex', gap: '6px' }}>
                        {isActive && (
                          <button 
                            className="btn btn-secondary" 
                            style={{ padding: '4px 8px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                            onClick={() => {
                              navigator.clipboard.writeText(linkUrl);
                              displayToast('Link disalin ke clipboard!', 'success');
                            }}
                          >
                            <Copy size={12} /> Salin
                          </button>
                        )}
                        <button 
                          className="btn" 
                          style={{ padding: '4px 8px', color: 'var(--danger)', background: 'var(--danger-glow)', border: 'none', borderRadius: 'var(--radius-sm)' }}
                          onClick={() => handleDeleteInvite(inv.id)}
                          title="Hapus Link"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'profile' && (
          <div style={{ maxWidth: '580px' }}>
            <h3 style={{ margin: '0 0 16px 0', color: 'var(--text-primary)', fontSize: '1rem', fontWeight: 700 }}>Profil Restoran</h3>
            <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label className="form-label" style={{ display: 'block', marginBottom: '4px', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>ID Subdomain Resto</label>
                <input
                  type="text"
                  className="form-control"
                  value={currentTenant?.name || ''}
                  disabled
                  style={{
                    width: '100%', padding: '8px 12px',
                    cursor: 'not-allowed', fontSize: '0.8rem'
                  }}
                />
                <small style={{ color: 'var(--text-muted)', fontSize: '0.7rem', marginTop: '2px', display: 'block' }}>ID Subdomain tidak dapat diubah.</small>
              </div>

              <div>
                <label className="form-label" style={{ display: 'block', marginBottom: '4px', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Nama Bisnis / Perusahaan</label>
                <input
                  type="text"
                  className="form-control"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  required
                  style={{
                    width: '100%', padding: '8px 12px', fontSize: '0.8rem'
                  }}
                />
              </div>

              <div>
                <label className="form-label" style={{ display: 'block', marginBottom: '4px', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                  Overhead HPP / Fix Cost Default (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  className="form-control"
                  value={overheadPct}
                  onChange={(e) => setOverheadPct(e.target.value)}
                  required
                  style={{
                    width: '100%', padding: '8px 12px', fontSize: '16px'
                  }}
                />
                <small style={{ color: 'var(--text-muted)', fontSize: '0.7rem', marginTop: '2px', display: 'block' }}>
                  Standar 5% (= 0.05). Digunakan otomatis sebagai overhead HPP pada resep baru.
                </small>
              </div>

              <div style={{ marginTop: '8px', padding: '16px', background: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.2)', borderRadius: 'var(--radius-md)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <h4 style={{ margin: '0 0 4px 0', fontSize: '0.9rem', color: 'var(--text-primary)' }}>Integrasi POS Internal</h4>
                    <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Aktifkan modul Point of Sale (Kasir) bawaan Barventis.</p>
                  </div>
                  <label className="toggle-switch" style={{ position: 'relative', display: 'inline-block', width: '44px', height: '24px' }}>
                    <input 
                      type="checkbox" 
                      checked={isPosEnabled} 
                      onChange={async (e) => {
                        const newValue = e.target.checked;
                        setIsPosEnabled(newValue);
                        try {
                          setIsSaving(true);
                          await api.updateTenantSettings({
                            is_pos_enabled: newValue
                          });
                          displayToast(`Integrasi POS Internal ${newValue ? 'Diaktifkan' : 'Dinonaktifkan'}.`, 'success');
                          setTimeout(() => window.location.reload(), 800);
                        } catch (err) {
                          displayToast('Gagal mengubah pengaturan POS: ' + err.message, 'error');
                          setIsPosEnabled(!newValue);
                        } finally {
                          setIsSaving(false);
                        }
                      }}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: isPosEnabled ? 'var(--accent)' : 'var(--surface-active)', border: '1px solid ' + (isPosEnabled ? 'var(--accent)' : 'var(--border)'), transition: '.4s', borderRadius: '34px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '18px', width: '18px', left: '2px', bottom: '2px',
                        backgroundColor: isPosEnabled ? '#ffffff' : 'var(--text-muted)', transition: '.4s', borderRadius: '50%', boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                        transform: isPosEnabled ? 'translateX(20px)' : 'translateX(0)'
                      }}></span>
                    </span>
                  </label>
                </div>
              </div>

              <div style={{ marginTop: '4px', padding: '16px', background: 'rgba(13, 148, 136, 0.05)', border: '1px solid rgba(13, 148, 136, 0.25)', borderRadius: 'var(--radius-md)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '12px' }}>
                  <div>
                    <h4 style={{ margin: '0 0 4px 0', fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <ShieldCheck size={16} style={{ color: '#0d9488' }} /> Logo & Kop Dokumen PDF
                    </h4>
                    <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      Pasang logo resmi perusahaan agar otomatis tampil di kop setiap Export PDF (PO, Berita Acara, dan Laporan).
                    </p>
                  </div>
                  <label className="toggle-switch" style={{ position: 'relative', display: 'inline-block', width: '44px', height: '24px', flexShrink: 0 }}>
                    <input
                      type="checkbox"
                      checked={pdfBrandEnabled}
                      onChange={async (e) => {
                        const nextVal = e.target.checked;
                        setPdfBrandEnabled(nextVal);
                        await savePdfBranding(currentTenant?.id, {
                          enabled: nextVal,
                          logoDataUrl: pdfBrandLogo,
                          logoWidth: pdfBrandMeta.width,
                          logoHeight: pdfBrandMeta.height,
                          validationLabel: pdfBrandLabel
                        });
                        displayToast(`Foto validasi PDF ${nextVal ? 'diaktifkan' : 'dimatikan'}.`, 'info');
                      }}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: pdfBrandEnabled ? '#0d9488' : 'var(--surface-active)', border: '1px solid ' + (pdfBrandEnabled ? '#0d9488' : 'var(--border)'), transition: '.3s', borderRadius: '34px'
                    }}>
                      <span style={{
                        position: 'absolute', height: '18px', width: '18px', left: '2px', bottom: '2px',
                        backgroundColor: pdfBrandEnabled ? '#ffffff' : 'var(--text-muted)', transition: '.3s', borderRadius: '50%', boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                        transform: pdfBrandEnabled ? 'translateX(20px)' : 'translateX(0)'
                      }}></span>
                    </span>
                  </label>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', marginBottom: '12px' }}>
                  <div style={{
                    width: '76px', height: '76px', borderRadius: '10px',
                    border: '1px dashed var(--border)', background: '#ffffff',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0
                  }}>
                    {pdfBrandLogo ? (
                      <img src={pdfBrandLogo} alt="Logo Perusahaan" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', padding: '4px' }} />
                    ) : (
                      <ImageIcon size={24} style={{ color: 'var(--text-muted)' }} />
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: '200px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <label className="btn btn-primary" style={{ padding: '6px 12px', fontSize: '0.78rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', margin: 0 }}>
                        <Upload size={13} /> {pdfBrandLogo ? 'Ganti Logo' : 'Upload Logo Perusahaan'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleUploadPdfBrandPhoto}
                          disabled={savingPdfBrand}
                          style={{ display: 'none' }}
                        />
                      </label>
                      {pdfBrandLogo && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={handleRemovePdfBrandPhoto}
                          disabled={savingPdfBrand}
                          style={{ padding: '6px 10px', fontSize: '0.76rem', color: 'var(--danger-text)', borderColor: 'var(--danger)' }}
                        >
                          <Trash2 size={12} style={{ marginRight: '4px' }} /> Hapus
                        </button>
                      )}
                    </div>
                    <small style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>
                      Format PNG/JPG/WebP (maks 5 MB). Disarankan logo berlatar bersih/transparan agar tajam saat dicetak.
                    </small>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: '200px' }}>
                    <label className="form-label" style={{ display: 'block', marginBottom: '4px', color: 'var(--text-secondary)', fontSize: '0.74rem' }}>
                      Nama Validasi di Stempel PDF
                    </label>
                    <input
                      type="text"
                      className="form-control"
                      value={pdfBrandLabel}
                      onChange={(e) => setPdfBrandLabel(e.target.value)}
                      placeholder="Contoh: Nama Resto / Perusahaan Anda"
                      style={{ width: '100%', padding: '7px 10px', fontSize: '0.8rem' }}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleSavePdfBrandingSettings}
                    disabled={savingPdfBrand}
                    style={{ padding: '7px 12px', fontSize: '0.78rem', fontWeight: 600 }}
                  >
                    {savingPdfBrand ? 'Menyimpan...' : 'Simpan Label'}
                  </button>
                </div>
              </div>

              <div style={{ background: 'rgba(245, 158, 11, 0.05)', padding: '12px', borderRadius: 'var(--radius-sm)', border: '1px solid rgba(245, 158, 11, 0.1)', marginBottom: '16px' }}>
                <h4 style={{ margin: '0 0 4px 0', color: 'var(--warning)', fontSize: '0.82rem', fontWeight: '700' }}>Status Kunci Pembukuan</h4>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  {currentTenant?.locked_until_month && currentTenant?.locked_until_year 
                    ? `Transaksi sebelum bulan ${currentTenant.locked_until_month}/${currentTenant.locked_until_year} telah dikunci dan tidak dapat diubah.` 
                    : 'Belum ada periode yang dikunci. Data masih bebas diubah.'}
                </p>
              </div>

              <div style={{ background: 'rgba(239, 68, 68, 0.05)', padding: '12px', borderRadius: 'var(--radius-sm)', border: '1px solid rgba(239, 68, 68, 0.1)', marginBottom: '16px' }}>
                <h4 style={{ margin: '0 0 4px 0', color: 'var(--danger)', fontSize: '0.82rem', fontWeight: '700' }}>Reset Transaksi</h4>
                <p style={{ margin: '0 0 12px 0', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Hapus data transaksi. Bahan dan resep tetap aman.
                </p>
                <button
                  type="button"
                  onClick={() => setShowResetModal(true)}
                  disabled={isSaving}
                  className="btn btn-secondary"
                  style={{ padding: '6px 12px', fontSize: '0.75rem', color: 'var(--danger-text)', borderColor: 'var(--danger)' }}
                >
                  <Trash2 size={12} style={{ marginRight: 4 }} /> Reset Transaksi
                </button>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={isSaving}
                style={{
                  padding: '8px 12px', borderRadius: 'var(--radius-sm)', fontWeight: 600,
                  marginTop: '8px', display: 'flex', justifyContent: 'center', fontSize: '0.8rem'
                }}
              >
                {isSaving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </form>
          </div>
        )}
        
        {tab === 'addons' && (
          <div>
            <h3 style={{ margin: '0 0 4px 0', color: 'var(--text-primary)', fontSize: '1.2rem', fontWeight: 700 }}>Add-Ons & Paket</h3>
            <p style={{ margin: '0 0 20px 0', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              Tingkatkan kuota transaksi dan resep.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
              
              {/* Addon 1 */}
              <div style={{ 
                background: 'rgba(15, 23, 42, 0.4)', 
                border: '1px solid rgba(255, 255, 255, 0.08)', 
                borderRadius: 'var(--radius-md)', padding: '20px', 
                display: 'flex', flexDirection: 'column' 
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                  <div>
                    <h4 style={{ margin: '0 0 4px 0', color: 'var(--text-primary)', fontSize: '1rem' }}>+ 500 Kuota Transaksi POS</h4>
                    <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>Tambahan kuota transaksi per hari.</p>
                  </div>
                  <span style={{ 
                    background: 'rgba(59, 130, 246, 0.1)', color: 'var(--accent)', 
                    padding: '4px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold' 
                  }}>
                    Rp 15.000 / bln
                  </span>
                </div>
                <button className="btn btn-primary" style={{ marginTop: 'auto', padding: '8px', fontSize: '0.8rem', justifyContent: 'center' }}>
                  Beli Add-On Ini
                </button>
              </div>

              {/* Addon 2 */}
              <div style={{ 
                background: 'rgba(15, 23, 42, 0.4)', 
                border: '1px solid rgba(255, 255, 255, 0.08)', 
                borderRadius: 'var(--radius-md)', padding: '20px', 
                display: 'flex', flexDirection: 'column' 
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                  <div>
                    <h4 style={{ margin: '0 0 4px 0', color: 'var(--text-primary)', fontSize: '1rem' }}>+ 20 Slot Resep Menu</h4>
                    <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>Tambahkan lebih banyak variasi menu.</p>
                  </div>
                  <span style={{ 
                    background: 'rgba(59, 130, 246, 0.1)', color: 'var(--accent)', 
                    padding: '4px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold' 
                  }}>
                    Rp 10.000 / bln
                  </span>
                </div>
                <button className="btn btn-primary" style={{ marginTop: 'auto', padding: '8px', fontSize: '0.8rem', justifyContent: 'center' }}>
                  Beli Add-On Ini
                </button>
              </div>

              {/* Upgrade Plan */}
              <div style={{ 
                background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.1) 0%, rgba(245, 158, 11, 0.02) 100%)', 
                border: '1px solid rgba(245, 158, 11, 0.3)', 
                borderRadius: 'var(--radius-md)', padding: '20px', 
                display: 'flex', flexDirection: 'column' 
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                  <div>
                    <h4 style={{ margin: '0 0 4px 0', color: 'var(--warning)', fontSize: '1rem' }}>Upgrade Paket Pro</h4>
                    <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>Unlimited POS, unlimited resep, multi-cabang.</p>
                  </div>
                  <span style={{ 
                    background: 'rgba(245, 158, 11, 0.2)', color: 'var(--warning)', 
                    padding: '4px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold' 
                  }}>
                    Rp 149.000 / bln
                  </span>
                </div>
                <button className="btn" style={{ 
                  marginTop: 'auto', padding: '8px', fontSize: '0.8rem', justifyContent: 'center',
                  background: 'var(--warning)', color: '#000', fontWeight: 'bold', border: 'none'
                }}>
                  Upgrade Sekarang
                </button>
              </div>

            </div>
          </div>
        )}

        {tab === 'locations' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0, color: 'var(--text-primary)', fontSize: '1rem', fontWeight: 700 }}>Lokasi & Gudang</h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Kelola area gudang dan filter stok.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  className="btn btn-secondary"
                  onClick={handleResetLocations}
                  style={{ padding: '6px 12px', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '6px' }}
                  title="Kembalikan ke konfigurasi default sistem"
                >
                  <RotateCcw size={13} /> Reset Default
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() => setShowAddLocationModal(true)}
                  style={{ padding: '6px 14px', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Plus size={14} /> Tambah Lokasi
                </button>
              </div>
            </div>

            <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
              <table className="table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                    <th style={{ padding: '10px 14px' }}>Kode Lokasi</th>
                    <th style={{ padding: '10px 14px' }}>Nama Lokasi & Role</th>
                    <th style={{ padding: '10px 14px' }}>Tipe</th>
                    <th style={{ padding: '10px 14px' }}>Filter Kategori Bahan (Role)</th>
                    <th style={{ padding: '10px 14px', textAlign: 'center', width: '100px' }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {locations.map((loc) => (
                    <tr key={loc.id || loc.code} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <span style={{ 
                            fontFamily: 'monospace', 
                            fontWeight: 700, 
                            padding: '2px 8px', 
                            borderRadius: '4px', 
                            background: 'var(--bg-secondary)', 
                            border: '1px solid var(--border)',
                            color: 'var(--accent)',
                            fontSize: '0.75rem',
                            width: 'fit-content'
                          }}>
                            {loc.code}
                          </span>
                          <span style={{ fontFamily: 'monospace', fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                            
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        <div>{loc.name}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--accent)', fontWeight: 700, marginTop: '2px' }}>
                          Role: {loc.roleClassification || 'Bar'}
                        </div>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {loc.isSystem ? (
                          <span style={{ 
                            fontSize: '0.68rem', 
                            padding: '2px 8px', 
                            borderRadius: '12px', 
                            background: 'rgba(59, 130, 246, 0.12)', 
                            color: 'var(--accent)',
                            fontWeight: 600 
                          }}>
                            Bawaan Sistem
                          </span>
                        ) : (
                          <span style={{ 
                            fontSize: '0.68rem', 
                            padding: '2px 8px', 
                            borderRadius: '12px', 
                            background: 'rgba(16, 185, 129, 0.12)', 
                            color: 'var(--success)',
                            fontWeight: 600 
                          }}>
                            Kustom Resto
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--text-secondary)' }}>
                        <div>{loc.description || '-'}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                          Kategori: {(loc.allowedCategories && loc.allowedCategories.length > 0) ? loc.allowedCategories.join(', ') : 'Semua Kategori Bahan'}
                        </div>
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        {loc.isSystem ? (
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Terkunci</span>
                        ) : (
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '4px 8px', color: 'var(--danger)', borderRadius: 'var(--radius-sm)' }}
                            onClick={() => handleDeleteLocation(loc)}
                            title="Hapus Lokasi Kustom"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '0.75rem' }}>
              <AlertCircle size={14} />
              <span>Lokasi yang aktif langsung muncul di filter Buku Stok.</span>
            </div>
          </div>
        )}

        {tab === 'branches' && (
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm md:text-base font-bold text-[var(--text-primary)] m-0">Daftar Cabang Resto</h3>
                <p className="text-xs text-[var(--text-secondary)] m-0 mt-0.5">
                  Tambah dan kelola outlet cabang.
                </p>
              </div>
              <button
                className="btn btn-primary text-xs py-2 px-3.5 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                onClick={openAddBranchModal}
              >
                <Plus size={14} /> Tambah Cabang
              </button>
            </div>

            {loadingBranches ? (
              <div className="text-center py-8 text-xs text-[var(--text-muted)]">Memuat daftar cabang...</div>
            ) : branchesList.length === 0 ? (
              <div className="text-center py-10 border border-dashed border-[var(--border)] rounded-xl">
                <p className="text-sm font-semibold text-[var(--text-primary)] mb-1">Belum ada cabang</p>
                <p className="text-xs text-[var(--text-secondary)] mb-4">Tambahkan cabang pertama untuk mulai mengelola stok terpisah.</p>
                <button className="btn btn-primary text-xs py-2 px-4" onClick={openAddBranchModal}>
                  Tambah Cabang
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto border border-[var(--border)] rounded-lg">
                <table className="custom-table w-full text-xs">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap">Kode</th>
                      <th className="whitespace-nowrap">Nama Cabang</th>
                      <th className="whitespace-nowrap">Tipe</th>
                      <th className="whitespace-nowrap">Status</th>
                      <th className="whitespace-nowrap">Alamat</th>
                      <th className="whitespace-nowrap text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {branchesList.map(b => {
                      const active = b.is_active !== false;
                      return (
                        <tr key={b.id}>
                          <td className="font-mono font-bold text-[var(--accent)] whitespace-nowrap">{b.code || '-'}</td>
                          <td className="font-bold text-[var(--text-primary)] whitespace-nowrap">{b.name}</td>
                          <td className="whitespace-nowrap text-[var(--text-secondary)]">
                            {b.is_central ? 'Central' : 'Outlet'}
                          </td>
                          <td className="whitespace-nowrap font-semibold" style={{ color: active ? 'var(--success)' : 'var(--text-muted)' }}>
                            {active ? 'Aktif' : 'Nonaktif'}
                          </td>
                          <td className="text-[var(--text-secondary)] max-w-[220px] truncate">{b.address || '-'}</td>
                          <td className="whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                className="btn btn-secondary text-xs py-1 px-2.5"
                                onClick={() => openEditBranchModal(b)}
                              >
                                Edit
                              </button>
                              {branchesList.length > 1 && (
                                <button
                                  className="btn btn-secondary text-xs py-1 px-2.5 flex items-center gap-1"
                                  onClick={() => openCloneToBranchModal(b)}
                                  title="Tarik menu, bahan, atau supplier dari cabang lain"
                                >
                                  <Copy size={12} /> Salin Data
                                </button>
                              )}
                              <button
                                className="btn btn-secondary text-xs py-1 px-2.5"
                                onClick={() => handleToggleBranchStatus(b)}
                                style={{ color: active ? 'var(--warning)' : 'var(--success)' }}
                              >
                                {active ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                              {branchesList.length > 1 && (
                                <button
                                  className="btn btn-secondary text-xs py-1 px-2.5 flex items-center gap-1"
                                  onClick={() => openDeleteBranchModal(b)}
                                  style={{ color: 'var(--danger)', borderColor: 'rgba(239, 68, 68, 0.35)' }}
                                  title="Hapus cabang beserta seluruh data terkait"
                                >
                                  <Trash2 size={12} /> Hapus
                                </button>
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
        )}
      </div>

      {/* Delete Branch Cascade Confirmation Modal */}
      {deleteBranchModal.open && deleteBranchModal.branch && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--bg-secondary)] border border-red-500/40 rounded-xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="p-5">
              <div className="flex items-start gap-3 mb-3">
                <div className="w-9 h-9 rounded-lg bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-500 shrink-0">
                  <AlertCircle size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)] m-0">
                    Konfirmasi Hapus Cabang &ldquo;{deleteBranchModal.branch.name}&rdquo;
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 m-0">
                    Tindakan ini bersifat permanen dan akan menghapus seluruh data operasional yang terikat pada cabang <strong>{deleteBranchModal.branch.code || deleteBranchModal.branch.name}</strong>.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-[var(--bg-primary)]/70 border border-[var(--border)] mb-4 space-y-2 text-xs">
                <div className="font-bold text-[var(--text-primary)] mb-1">
                  Ringkasan Data Terkait yang Akan Dihapus:
                </div>
                {deleteBranchModal.loadingSummary ? (
                  <div className="text-[var(--text-muted)] py-2">Menghitung keterkaitan data cabang...</div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2 rounded bg-[var(--bg-secondary)] border border-[var(--border)] flex justify-between">
                      <span className="text-[var(--text-secondary)]">Materials &amp; Stok:</span>
                      <strong className="text-[var(--text-primary)]">{deleteBranchModal.summary?.materials ?? 0} item</strong>
                    </div>
                    <div className="p-2 rounded bg-[var(--bg-secondary)] border border-[var(--border)] flex justify-between">
                      <span className="text-[var(--text-secondary)]">Resep &amp; HPP:</span>
                      <strong className="text-[var(--text-primary)]">{deleteBranchModal.summary?.recipes ?? 0} menu</strong>
                    </div>
                    <div className="p-2 rounded bg-[var(--bg-secondary)] border border-[var(--border)] flex justify-between">
                      <span className="text-[var(--text-secondary)]">Mutasi &amp; Pembelian:</span>
                      <strong className="text-[var(--text-primary)]">{deleteBranchModal.summary?.transactions ?? 0} log</strong>
                    </div>
                    <div className="p-2 rounded bg-[var(--bg-secondary)] border border-[var(--border)] flex justify-between">
                      <span className="text-[var(--text-secondary)]">EOD &amp; Stock Opname:</span>
                      <strong className="text-[var(--text-primary)]">{deleteBranchModal.summary?.daily_inventories ?? 0} sesi</strong>
                    </div>
                    <div className="col-span-2 p-2 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700">
                      Staf terdaftar di cabang ini (<strong>{deleteBranchModal.summary?.users ?? 0} akun</strong>) tidak akan dihapus, melainkan dipindahkan otomatis ke cabang aktif utama agar akun login tetap aman.
                    </div>
                  </div>
                )}
              </div>

              <form onSubmit={handleConfirmDeleteBranch} className="space-y-3">
                <label className="flex items-start gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={deleteBranchModal.confirmChecked}
                    onChange={(e) => setDeleteBranchModal(prev => ({ ...prev, confirmChecked: e.target.checked }))}
                  />
                  <span>
                    Saya memahami bahwa seluruh Materials, Resep, Riwayat Mutasi, Daily Inventory, dan Stock Opname pada cabang <strong>{deleteBranchModal.branch.name}</strong> akan dihapus permanen.
                  </span>
                </label>

                <div>
                  <label className="form-label block mb-1 text-xs font-semibold">
                    Ketik kode cabang <span className="font-mono text-red-500">{String(deleteBranchModal.branch.code || deleteBranchModal.branch.name).toUpperCase()}</span> untuk konfirmasi:
                  </label>
                  <input
                    type="text"
                    className="form-control w-full text-xs py-2 px-2.5 font-mono uppercase"
                    placeholder={String(deleteBranchModal.branch.code || deleteBranchModal.branch.name).toUpperCase()}
                    value={deleteBranchModal.confirmCode}
                    onChange={(e) => setDeleteBranchModal(prev => ({ ...prev, confirmCode: e.target.value }))}
                    required
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    className="btn btn-secondary text-xs py-2 px-3.5"
                    onClick={() => setDeleteBranchModal({ open: false, branch: null, summary: null, loadingSummary: false, deleting: false, confirmChecked: false, confirmCode: '' })}
                    disabled={deleteBranchModal.deleting}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="btn text-xs py-2 px-4 font-bold text-white"
                    style={{ background: 'var(--danger)', opacity: (!deleteBranchModal.confirmChecked || deleteBranchModal.deleting) ? 0.6 : 1 }}
                    disabled={!deleteBranchModal.confirmChecked || deleteBranchModal.deleting}
                  >
                    {deleteBranchModal.deleting ? 'Menghapus Cabang...' : 'Hapus Cabang & Data Terkait'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Branch Modal */}
      {showBranchModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="p-5">
              <h3 className="text-base font-bold text-[var(--text-primary)] mb-1">
                {editingBranch ? 'Edit Cabang' : 'Tambah Cabang Baru'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mb-4">
                {editingBranch ? 'Perbarui profil outlet cabang.' : 'Buat outlet baru atau salin katalog cabang lain.'}
              </p>

              <form onSubmit={handleSaveBranch} className="space-y-3.5">
                <div>
                  <label className="form-label block mb-1 text-xs font-semibold">Nama Cabang *</label>
                  <input
                    type="text"
                    className="form-control w-full text-xs py-2 px-2.5"
                    placeholder="Contoh: Outlet Kemang"
                    value={branchForm.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBranchForm(prev => ({
                        ...prev,
                        name: val,
                        code: editingBranch ? prev.code : (prev.code === '' || prev.code === prev.name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
                          ? val.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
                          : prev.code)
                      }));
                    }}
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="form-label block mb-1 text-xs font-semibold">Kode Cabang *</label>
                    <input
                      type="text"
                      className="form-control w-full text-xs py-2 px-2.5 font-mono uppercase"
                      placeholder="KEMANG"
                      value={branchForm.code}
                      onChange={(e) => setBranchForm(prev => ({ ...prev, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') }))}
                      required
                    />
                  </div>
                  <div className="flex items-end pb-2">
                    <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={branchForm.is_central}
                        onChange={(e) => setBranchForm(prev => ({ ...prev, is_central: e.target.checked }))}
                      />
                      <span>Gudang Central</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="form-label block mb-1 text-xs font-semibold">Alamat (Opsional)</label>
                  <input
                    type="text"
                    className="form-control w-full text-xs py-2 px-2.5"
                    placeholder="Jalan / kota cabang..."
                    value={branchForm.address}
                    onChange={(e) => setBranchForm(prev => ({ ...prev, address: e.target.value }))}
                  />
                </div>

                {!editingBranch && branchesList.length > 0 && (
                  <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--bg-primary)]/40 space-y-2.5">
                    <div className="text-xs font-bold text-[var(--text-primary)]">Data Awal Cabang</div>
                    <div className="flex gap-4 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="branchSetupMode"
                          checked={branchForm.setup_mode === 'EMPTY'}
                          onChange={() => setBranchForm(prev => ({ ...prev, setup_mode: 'EMPTY' }))}
                        />
                        <span>Isi Manual (Kosong)</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="branchSetupMode"
                          checked={branchForm.setup_mode === 'CLONE'}
                          onChange={() => setBranchForm(prev => ({ ...prev, setup_mode: 'CLONE' }))}
                        />
                        <span>Tarik dari Cabang Lain</span>
                      </label>
                    </div>

                    {branchForm.setup_mode === 'CLONE' && (
                      <div className="space-y-2 pt-1">
                        <select
                          className="form-control w-full text-xs py-1.5 px-2"
                          value={branchForm.clone_from_branch_id}
                          onChange={(e) => setBranchForm(prev => ({ ...prev, clone_from_branch_id: e.target.value }))}
                        >
                          {branchesList.map(b => (
                            <option key={b.id} value={b.id}>Sumber: {b.name}</option>
                          ))}
                        </select>
                        <div className="flex flex-wrap gap-3 text-xs text-[var(--text-secondary)]">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={branchForm.copy_recipes}
                              onChange={(e) => setBranchForm(prev => ({ ...prev, copy_recipes: e.target.checked }))}
                            />
                            <span>Menu & Harga</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={branchForm.copy_materials}
                              onChange={(e) => setBranchForm(prev => ({ ...prev, copy_materials: e.target.checked }))}
                            />
                            <span>Katalog Bahan</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={branchForm.copy_suppliers}
                              onChange={(e) => setBranchForm(prev => ({ ...prev, copy_suppliers: e.target.checked }))}
                            />
                            <span>Supplier</span>
                          </label>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] m-0">Stok awal cabang baru dimulai dari 0.</p>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    className="btn btn-secondary text-xs px-3.5 py-2"
                    onClick={() => setShowBranchModal(false)}
                    disabled={isSaving}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary text-xs px-4 py-2"
                    disabled={isSaving}
                  >
                    {isSaving ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Clone Data Between Branches Modal */}
      {showCloneModal && cloneTargetBranch && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="p-5">
              <h3 className="text-base font-bold text-[var(--text-primary)] mb-1">
                Salin Data ke {cloneTargetBranch.name}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mb-4">
                Tarik katalog atau menu dari cabang lain.
              </p>

              <form onSubmit={handleExecuteCloneBranch} className="space-y-3.5">
                <div>
                  <label className="form-label block mb-1 text-xs font-semibold">Ambil dari Cabang</label>
                  <select
                    className="form-control w-full text-xs py-2 px-2.5"
                    value={cloneForm.sourceBranchId}
                    onChange={(e) => setCloneForm(prev => ({ ...prev, sourceBranchId: e.target.value }))}
                  >
                    {branchesList.filter(b => b.id !== cloneTargetBranch.id).map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="font-semibold text-[var(--text-primary)]">Data yang Disalin</div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cloneForm.copyRecipes}
                      onChange={(e) => setCloneForm(prev => ({ ...prev, copyRecipes: e.target.checked }))}
                    />
                    <span>Menu, Resep & Harga Jual</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cloneForm.copyMaterials}
                      onChange={(e) => setCloneForm(prev => ({ ...prev, copyMaterials: e.target.checked }))}
                    />
                    <span>Katalog Bahan Baku (Stok 0)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cloneForm.copySuppliers}
                      onChange={(e) => setCloneForm(prev => ({ ...prev, copySuppliers: e.target.checked }))}
                    />
                    <span>Master Supplier</span>
                  </label>
                </div>

                <div>
                  <label className="form-label block mb-1 text-xs font-semibold">Jika Nama Menu Sudah Ada</label>
                  <select
                    className="form-control w-full text-xs py-2 px-2.5"
                    value={cloneForm.conflictMode}
                    onChange={(e) => setCloneForm(prev => ({ ...prev, conflictMode: e.target.value }))}
                  >
                    <option value="SKIP">Lewati menu yang sama</option>
                    <option value="OVERWRITE">Perbarui harga dan resep</option>
                  </select>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    className="btn btn-secondary text-xs px-3.5 py-2"
                    onClick={() => setShowCloneModal(false)}
                    disabled={isSaving}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary text-xs px-4 py-2"
                    disabled={isSaving || (!cloneForm.copyRecipes && !cloneForm.copyMaterials && !cloneForm.copySuppliers)}
                  >
                    {isSaving ? 'Menyalin...' : 'Salin Data'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Add Location Modal */}
      {showAddLocationModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="p-5">
              <h3 className="text-base font-bold text-[var(--text-primary)] mb-1 flex items-center gap-2">
                <MapPin size={18} className="text-[var(--accent)]" /> Tambah Lokasi
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mb-4">
                Tambah area gudang atau dapur baru.
              </p>

              <form onSubmit={handleAddLocation} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label className="form-label" style={{ display: 'block', marginBottom: '4px', fontSize: '0.75rem', fontWeight: 600 }}>
                    Nama Lokasi / Area *
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Contoh: Dapur Pastry, Cold Storage, Bar Lt 2"
                    value={newLocName}
                    onChange={(e) => {
                      setNewLocName(e.target.value);
                      if (!newLocCode || newLocCode === newLocName.toUpperCase().replace(/[^a-zA-Z0-9]/g, '_')) {
                        setNewLocCode(e.target.value.toUpperCase().replace(/[^a-zA-Z0-9]/g, '_').slice(0, 15));
                      }
                    }}
                    required
                    style={{ width: '100%', fontSize: '0.8rem', padding: '8px 10px' }}
                  />
                </div>

                <div>
                  <label className="form-label" style={{ display: 'block', marginBottom: '4px', fontSize: '0.75rem', fontWeight: 600 }}>
                    Kode Singkatan (Filter ID) *
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Contoh: PASTRY, CHILLER, BAR_2"
                    value={newLocCode}
                    onChange={(e) => setNewLocCode(e.target.value.toUpperCase().replace(/[^a-zA-Z0-9_]/g, ''))}
                    required
                    style={{ width: '100%', fontSize: '0.8rem', fontFamily: 'monospace', padding: '8px 10px' }}
                  />
                  <small style={{ color: 'var(--text-muted)', fontSize: '0.68rem', marginTop: '2px', display: 'block' }}>
                    Kode unik huruf kapital untuk filter tab Stock Ledger (maksimal 15 karakter).
                  </small>
                </div>

                <div>
                  <label className="form-label" style={{ display: 'block', marginBottom: '4px', fontSize: '0.75rem', fontWeight: 600 }}>
                    Deskripsi / Peruntukan (Opsional)
                  </label>
                  <textarea
                    className="form-control"
                    rows={2}
                    placeholder="Keterangan area penyimpanan atau staf yang bertanggung jawab..."
                    value={newLocDesc}
                    onChange={(e) => setNewLocDesc(e.target.value)}
                    style={{ width: '100%', fontSize: '0.8rem', padding: '8px 10px' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setShowAddLocationModal(false);
                      setNewLocName('');
                      setNewLocCode('');
                      setNewLocDesc('');
                    }}
                    style={{ padding: '6px 14px', fontSize: '0.8rem' }}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    style={{ padding: '6px 16px', fontSize: '0.8rem' }}
                  >
                    Simpan Lokasi
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal (Generic) — z-[60], intentionally higher than every
          other modal in this file (all z-50). This dialog is a generic
          double-confirmation that can be triggered FROM INSIDE another modal
          (e.g. handleCancelReset fires it while the Reset Modal is still
          open). With equal z-index, whichever modal is later in the JSX wins
          the paint order regardless of which one opened more recently — here
          that was the Reset Modal, so this dialog rendered hidden behind it
          and users had to close the Reset Modal first to reach it. A higher
          z-index makes stacking explicit instead of accidental DOM order. */}
      {showConfirmModal && confirmActionState && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl w-full max-w-sm overflow-hidden shadow-2xl">
            <div className="p-5">
              <h3 className="text-lg font-bold text-[var(--text-primary)] mb-2 flex items-center gap-2">
                <Trash2 size={20} className="text-[var(--danger)]" /> {confirmActionState.title}
              </h3>
              <p className="text-[var(--text-secondary)] text-sm mb-6 leading-relaxed">
                {confirmActionState.message}
              </p>
              <div className="flex gap-3 justify-end">
                <button
                  className="btn btn-secondary px-4 py-2"
                  onClick={() => setShowConfirmModal(false)}
                  disabled={isSaving}
                >
                  Batal
                </button>
                <button
                  className="btn premium-btn-danger px-4 py-2"
                  onClick={async () => {
                    await confirmActionState.onConfirm();
                    setShowConfirmModal(false);
                  }}
                  disabled={isSaving}
                >
                  {isSaving ? 'Memproses...' : 'Ya, Lanjutkan'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reset Modal */}
      {showResetModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl w-full max-w-md overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-[var(--border)] flex justify-between items-center bg-[rgba(239,68,68,0.05)]">
              <h3 className="text-lg font-bold text-[var(--danger)] flex items-center gap-2 m-0">
                <Trash2 size={20} /> Reset Data
              </h3>
              <button onClick={() => setShowResetModal(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors">
                <XCircle size={20} />
              </button>
            </div>
            
            <div className="p-5 overflow-y-auto">
              <p className="text-sm text-[var(--text-secondary)] mb-4">
                Pilih kategori data yang akan dihapus permanen.
              </p>

              {resetRequests.some(r => r.status?.toLowerCase() === 'pending') && (
                <div className="mb-4 p-3 rounded-lg border border-[var(--warning)] bg-[rgba(217,119,6,0.08)] flex items-start gap-2">
                  <Clock size={16} className="text-[var(--warning)] mt-0.5 flex-shrink-0" />
                  <div className="flex-1">
                    <p className="text-xs text-[var(--text-primary)] m-0">
                      Sudah ada permintaan reset yang masih <strong>menunggu persetujuan Super Admin</strong>. Anda perlu menunggu itu diproses (disetujui/ditolak) sebelum bisa mengajukan permintaan baru.
                    </p>
                    <button
                      onClick={() => handleCancelReset(resetRequests.find(r => r.status?.toLowerCase() === 'pending')?.id)}
                      className="text-xs font-bold text-[var(--danger)] mt-2 hover:underline"
                    >
                      Batalkan permintaan ini
                    </button>
                  </div>
                </div>
              )}

              {resetRequests.length > 0 && (
                <div className="mb-4">
                  <h5 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wide mb-2">
                    Riwayat Permintaan Terakhir{loadingResetRequests ? ' (memuat...)' : ''}
                  </h5>
                  <div className="flex flex-col gap-2">
                    {resetRequests.slice(0, 5).map(r => (
                      <div key={r.id} className="flex items-center justify-between p-2 rounded-lg border border-[var(--border)] text-xs">
                        <span className="text-[var(--text-secondary)]">
                          {new Date(r.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
                        </span>
                        <span className={
                          r.status?.toLowerCase() === 'pending' ? 'text-[var(--warning)] font-bold' :
                          (r.status?.toLowerCase() === 'approved' || r.status?.toLowerCase() === 'executed') ? 'text-[var(--success)] font-bold' :
                          r.status?.toLowerCase() === 'rejected' ? 'text-[var(--danger)] font-bold' :
                          r.status?.toLowerCase() === 'failed' ? 'text-[var(--danger)] font-bold' :
                          'text-[var(--text-muted)]'
                        } title={r.status?.toLowerCase() === 'failed' ? r.error_message : undefined}>
                          {{ pending: 'Menunggu Persetujuan', approved: 'Disetujui & Dieksekusi', executed: 'Disetujui & Dieksekusi', rejected: 'Ditolak', failed: 'Gagal Dieksekusi' }[r.status?.toLowerCase()] || r.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-3">
                <label className="flex items-start gap-3 p-3 rounded-lg border border-[var(--border)] cursor-pointer hover:bg-[var(--bg-tertiary)] transition-colors">
                  <input type="checkbox" checked={resetOptions.resetPos} onChange={(e) => setResetOptions({...resetOptions, resetPos: e.target.checked})} className="mt-1" />
                  <div>
                    <h5 className="font-bold text-sm text-[var(--text-primary)] m-0">Data Kasir (POS)</h5>
                    <p className="text-xs text-[var(--text-secondary)] m-0">Log Upload POS, Riwayat Transaksi Penjualan, Expected Usage.</p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-lg border border-[var(--border)] cursor-pointer hover:bg-[var(--bg-tertiary)] transition-colors">
                  <input type="checkbox" checked={resetOptions.resetStockHistory} onChange={(e) => setResetOptions({...resetOptions, resetStockHistory: e.target.checked})} className="mt-1" />
                  <div>
                    <h5 className="font-bold text-sm text-[var(--text-primary)] m-0">Riwayat Penyesuaian Stok</h5>
                    <p className="text-xs text-[var(--text-secondary)] m-0">Stock Opname, Daily Inventory, Kartu Stok.</p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-lg border border-[var(--border)] cursor-pointer hover:bg-[var(--bg-tertiary)] transition-colors">
                  <input type="checkbox" checked={resetOptions.resetPurchasing} onChange={(e) => setResetOptions({...resetOptions, resetPurchasing: e.target.checked})} className="mt-1" />
                  <div>
                    <h5 className="font-bold text-sm text-[var(--text-primary)] m-0">Pembelian & Supplier</h5>
                    <p className="text-xs text-[var(--text-secondary)] m-0">Invoices, Purchase Orders, Riwayat Pembelian.</p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-lg border border-[var(--border)] cursor-pointer hover:bg-[var(--bg-tertiary)] transition-colors">
                  <input type="checkbox" checked={resetOptions.resetRecipes} onChange={(e) => setResetOptions({...resetOptions, resetRecipes: e.target.checked})} className="mt-1" />
                  <div>
                    <h5 className="font-bold text-sm text-[var(--text-primary)] m-0">F&B Recipes (HPP)</h5>
                    <p className="text-xs text-[var(--text-secondary)] m-0 text-[var(--warning)] font-medium">Peringatan: Menghapus semua racikan resep yang sudah Anda buat.</p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-lg border border-[var(--border)] cursor-pointer hover:bg-[var(--bg-tertiary)] transition-colors">
                  <input type="checkbox" checked={resetOptions.resetMaterials} onChange={(e) => setResetOptions({...resetOptions, resetMaterials: e.target.checked})} className="mt-1" />
                  <div>
                    <h5 className="font-bold text-sm text-[var(--text-primary)] m-0">Master Bahan Baku</h5>
                    <p className="text-xs text-[var(--text-secondary)] m-0 text-[var(--danger)] font-medium">Hati-hati: Menghapus seluruh nama bahan baku (Stock Ledger).</p>
                  </div>
                </label>
              </div>
            </div>

            <div className="p-4 border-t border-[var(--border)] bg-[var(--bg-tertiary)] flex justify-end gap-3">
              <button 
                type="button" 
                className="btn btn-secondary px-4"
                onClick={() => setShowResetModal(false)}
              >
                Batal
              </button>
              <button 
                type="button" 
                className="btn premium-btn-danger px-4"
                onClick={executeFactoryReset}
                disabled={!Object.values(resetOptions).some(v => v) || resetRequests.some(r => r.status?.toLowerCase() === 'pending')}
                title={resetRequests.some(r => r.status?.toLowerCase() === 'pending') ? 'Masih ada permintaan menunggu persetujuan' : undefined}
              >
                Reset Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}