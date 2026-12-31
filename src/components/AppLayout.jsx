import { findActiveNavItem, getNavTourSlug, getSidebarGroupsForRole } from '../config/sidebarMenuConfig';
import { useState, useEffect, useRef, useMemo } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { LogOut, Bell, X, RefreshCw, Menu, Edit, BookOpen, Store, Pin, PinOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { api } from '../services/api';
import { supabase } from '../lib/supabase';
import MobileTabBar from './MobileTabBar';
import RoleSpotlightGuide from './RoleSpotlightGuide';
import UrgentRecapModal from './UrgentRecapModal';
import { buildUrgentRecap } from '../services/modules/urgentRecapUtils';
import WidgetErrorBoundary from './WidgetErrorBoundary';
import PlanBanner from './PlanBanner';
import { useEntitlements } from '../hooks/useEntitlements';
import barventisIcon from '../assets/barventis-icon.png';

const NavItem = ({ to, label, subtitle, icon: Icon, active, isHovered, onClick, dataTour }) => {
  const tooltipText = subtitle ? `${label}: ${subtitle}` : label;

  return (
    <div className="block w-full mb-0.5">
      <Link
        data-tour={dataTour}
        to={to}
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        className={`group flex items-center px-3 py-2 rounded-lg transition-colors duration-150 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 ${
          active
            ? 'bg-[var(--accent-glow)] text-[var(--accent-text)] font-semibold'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)] font-medium'
        }`}
        style={{ textDecoration: 'none' }}
        title={tooltipText}
      >
        <div className="min-w-[22px] flex items-center justify-center flex-shrink-0">
          {Icon && <Icon size={17} strokeWidth={1.9} />}
        </div>
        <span
          className="whitespace-nowrap ml-3 text-[13px] leading-tight truncate"
          style={{
            opacity: isHovered ? 1 : 0,
            transform: isHovered ? 'translateX(0)' : 'translateX(-6px)',
            transition: 'opacity 0.2s ease, transform 0.2s ease',
            pointerEvents: isHovered ? 'auto' : 'none'
          }}
        >
          {label}
        </span>
      </Link>
    </div>
  );
};

const NavGroup = ({ title, children, isFirst, isHovered }) => {
  return (
    <div className="nav-group mb-1">
      {!isFirst && (
        <div className="px-3 my-1.5">
          <div className="border-t border-[var(--border)] opacity-60"></div>
        </div>
      )}
      {title && (
        <div
          className="px-3 pt-1 pb-1 overflow-hidden whitespace-nowrap"
          style={{
            height: isHovered ? '22px' : '0px',
            opacity: isHovered ? 1 : 0,
            transition: 'height 0.2s ease, opacity 0.18s ease'
          }}
        >
          <span className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            {title}
          </span>
        </div>
      )}
      <div className="flex flex-col px-2">
        {children}
      </div>
    </div>
  );
};


export default function DashboardLayout() {
  const { activeUser, tenantName, logout } = useAuth();
  const {
    loadingData, stock, refreshData, currentTenant, showToast,
    branches, activeBranch, activeBranchId, canSwitchBranch, switchBranch
  } = useData();
  const location = useLocation();
  const navigate = useNavigate();

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  // Hanya untuk dibuka oleh pengguna: fokus pindah ke drawer. Panduan interaktif membuka drawer tanpa memindahkan fokus.
  const menuOpenerRef = useRef(null);
  const openMobileMenu = (event) => {
    menuOpenerRef.current = event.currentTarget;
    setIsSidebarOpen(true);
    requestAnimationFrame(() => document.querySelector('#mobile-sidebar button[aria-label="Tutup Menu Sidebar"]')?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (!isSidebarOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      setIsSidebarOpen(false);
      menuOpenerRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isSidebarOpen]);
  const [spotlightMode, setSpotlightMode] = useState('idle');
  const [isHovered, setIsHovered] = useState(false);
  const [isSidebarLocked, setIsSidebarLocked] = useState(() => {
    try {
      return localStorage.getItem('bv_sidebar_locked_v1') === 'true';
    } catch {
      return false;
    }
  });
  const toggleSidebarLock = () => {
    setIsSidebarLocked((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('bv_sidebar_locked_v1', next ? 'true' : 'false');
      } catch { /* Browser storage can be unavailable. */ }
      return next;
    });
  };
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    // Show onboarding for non-Super-Admin users who haven't dismissed it
    // this session and have no stock data yet (first-time setup guidance).
    // Original rar condition checked `activeUser?.role === 'owner'`
    // (lowercase) — actual role values are 'Admin / Owner' / 'Staff' / etc,
    // so that comparison never matched anything and onboarding never showed
    // for anyone. Fixed to match barventis-vercel-repo's working logic.
    // Auto-open RoleSpotlightGuide 1x saat user baru pertama kali masuk (dilacak per activeUser.id)
    if (!loadingData && activeUser?.id && activeUser?.role !== 'Super Admin' && activeUser?.role !== 'SuperAdmin') {
      try {
        const seenKey = `barventis_spotlight_done_${activeUser.id}`;
        if (localStorage.getItem(seenKey) !== 'true') {
          setSpotlightMode((prev) => (prev === 'idle' ? 'prompt' : prev));
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [loadingData, stock, activeUser]);

  const [isTabletViewport, setIsTabletViewport] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth >= 768 && window.innerWidth < 1024;
  });
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia('(min-width: 768px) and (max-width: 1023px)');
    const sync = () => setIsTabletViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const isSidebarExpanded = isHovered || isSidebarLocked || isTabletViewport || spotlightMode === 'tour';
  const [showUrgentModal, setShowUrgentModal] = useState(false);
  const [poReminders, setPoReminders] = useState([]);
  const [pendingHeadbarPos, setPendingHeadbarPos] = useState([]);
  const [pendingTransfers, setPendingTransfers] = useState([]);

  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [editProfileName, setEditProfileName] = useState('');
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  
  const [showNotifications, setShowNotifications] = useState(false);

  const userMenuRef = useRef(null);
  const notifRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setShowUserMenu(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setIsSidebarOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Role-check logic merged from barventis-vercel-repo (exact match, not
  // substring match). rar's original `.includes('admin')` check made every
  // Super Admin ALSO match isOwner (since 'superadmin' contains 'admin'),
  // bleeding Owner-only nav items into the Super Admin sidebar. The actual
  // invite flow (TenantAdminPanel.jsx, AuthScreen.jsx) only ever assigns
  // 'Staff', 'Admin / Owner', or 'Super Admin' / 'SuperAdmin' — so exact
  // match here is not a behavior regression, it's the bug fix.
  const rawRole = String(activeUser?.role || '').trim();
  const rawRoleLower = rawRole.toLowerCase();
  const subRoleUpper = String(activeUser?.sub_role || '').trim().toUpperCase();
  const isRekanBarExplicit = rawRoleLower === 'rekan bar' || subRoleUpper === 'REKAN_BAR';
  const isHeadBarUser = !isRekanBarExplicit && (subRoleUpper === 'HEAD_BAR' || rawRoleLower === 'head bar');
  const role = (rawRole === 'SuperAdmin' || rawRoleLower === 'super admin')
    ? 'Super Admin'
    : (rawRole === 'Admin  Owner' || ['owner', 'admin', 'admin / owner'].includes(rawRoleLower))
      ? 'Admin / Owner'
      : (rawRoleLower === 'barista' || rawRoleLower === 'bar' || rawRoleLower === 'head bar' || rawRoleLower === 'rekan bar')
        ? 'Bar'
        : rawRole;
  const isSuperAdmin = role === 'Super Admin';
  const isTenant = Boolean(role && role !== 'Super Admin' && role !== 'SuperAdmin');
  const basePath = isSuperAdmin ? '/superadmin' : '/dashboard';

  const hasAccess = (allowedRoles) => allowedRoles.includes(role) || allowedRoles.includes(rawRole);

  // Paket (TP-4): menu fitur yang tidak ada di paket disembunyikan. Gagal terbuka: tanpa data paket semua menu tampil.
  const { hiddenFeatures: planHiddenFeatures } = useEntitlements({ enabled: isTenant });
  const hiddenFeatureKey = planHiddenFeatures.join(',');

  const sidebarGroups = useMemo(() => getSidebarGroupsForRole({
    role,
    isHeadBarUser,
    isSuperAdmin,
    isTenant,
    basePath,
    canAccessSettings: hasAccess(['Admin / Owner', 'Owner']),
    hiddenFeatures: hiddenFeatureKey ? hiddenFeatureKey.split(',') : []
  }), [role, isHeadBarUser, isSuperAdmin, isTenant, basePath, rawRole, hiddenFeatureKey]);

  // Satu penentu menu aktif untuk judul halaman, sidebar, dan drawer ponsel.
  const flatItems = sidebarGroups.flatMap((g) => g.items || []);
  const activeNavItem = findActiveNavItem(flatItems, location.pathname, location.search);

  const activePageTitle = (() => {
    const pathname = location.pathname;
    if (activeNavItem) return activeNavItem.label;

    // Tab di dalam hub yang tidak punya menu sendiri memakai nama menu dengan path yang sama.
    const pathMatch = flatItems.find((item) => String(item.to || '').split('?')[0] === pathname);
    if (pathMatch) return pathMatch.label;

    // Rute langsung atau rute standalone /excel-*
    if (isSuperAdmin) {
      if (pathname === '/superadmin/templates') return 'Template POS';
      if (pathname === '/superadmin/logs') return 'Log Audit Sistem';
      return 'Kelola Tenant';
    }

    const fallbackTitles = {
      [basePath]: 'Beranda',
      [`${basePath}/daily-inventory`]: 'Stok Harian',
      [`${basePath}/olah-bahan`]: 'Olah Bahan',
      [`${basePath}/procurement`]: 'Pengadaan & PO',
      [`${basePath}/transfer`]: 'Barang dari Gudang',
      [`${basePath}/pricing-cogs`]: 'Menu & Resep',
      [`${basePath}/opname-assets`]: 'Hitung Stok',
      [`${basePath}/cost-report`]: 'Biaya Bahan',
      [`${basePath}/excel-cost-control`]: 'Biaya Bahan',
      [`${basePath}/excel-berita-acara`]: 'Berita Acara',
      [`${basePath}/excel-so-glass-tool`]: 'Gelas & Alat Bar',
      [`${basePath}/excel-so-resto`]: 'Opname Resto',
      [`${basePath}/excel-so-central`]: 'Opname Central',
      [`${basePath}/excel-daily-bahan`]: 'Stok Harian',
      [`${basePath}/excel-daily-beer`]: 'Stok Harian Beer',
      [`${basePath}/excel-pemakaian-harian`]: 'Rekap Pemakaian',
      [`${basePath}/excel-marketlist`]: 'Supplier',
      [`${basePath}/excel-pembelian-harian`]: 'Rekap',
      [`${basePath}/excel-proses-produksi`]: 'Olah Bahan',
      [`${basePath}/excel-menu-pricing`]: 'Menu & Resep',
      [`${basePath}/excel-cogs-beverage`]: 'Menu & Resep',
      [`${basePath}/excel-split-bahan`]: 'Olah Bahan',
      [`${basePath}/excel-po-bar`]: 'Pesanan',
      [`${basePath}/sistem`]: role === 'Central' ? 'Stok Gudang' : 'Pengaturan',
      [`${basePath}/penjualan`]: 'Penjualan POS',
    };

    return fallbackTitles[pathname] || 'Beranda';
  })();

  useEffect(() => {
    const readReminders = () => {
      try {
        const remKey = `bv_po_reminders_v5_${activeBranchId || 'default'}`;
        const raw = localStorage.getItem(remKey);
        const parsed = raw ? JSON.parse(raw) : [];
        const scoped = Array.isArray(parsed)
          ? parsed.filter((r) => !activeBranchId || !r.branch_id || String(r.branch_id) === String(activeBranchId))
          : [];
        setPoReminders(scoped);
      } catch {
        setPoReminders([]);
      }
    };
    readReminders();
    window.addEventListener('barventis:po_reminders_updated', readReminders);
    return () => window.removeEventListener('barventis:po_reminders_updated', readReminders);
  }, [activeBranchId]);

  useEffect(() => {
    const tenantId = activeUser?.tenant_id;
    if (!tenantId || isSuperAdmin) return;
    let active = true;
    const fetchLiveUrgentQueues = async () => {
      try {
        let poQ = supabase
          .from('invoices')
          .select('id, invoice_no, supplier, branch_id')
          .eq('tenant_id', tenantId)
          .eq('status', 'DRAFT')
          .eq('workflow_status', 'PENDING_HEADBAR')
          .limit(20);
        if (activeBranchId && role === 'Bar') poQ = poQ.eq('branch_id', activeBranchId);

        let trQ = supabase
          .from('inter_branch_transfers')
          .select('id, transfer_number, from_branch_id, to_branch_id')
          .eq('tenant_id', tenantId)
          .eq('status', 'DISPATCHED')
          .limit(20);
        if (activeBranchId && role !== 'Admin / Owner' && role !== 'Central') {
          trQ = trQ.eq('to_branch_id', activeBranchId);
        }

        const [poRes, trRes] = await Promise.all([
          poQ.then((r) => r.data || []).catch(() => []),
          trQ.then((r) => r.data || []).catch(() => [])
        ]);
        if (active) {
          setPendingHeadbarPos(poRes);
          setPendingTransfers(trRes);
        }
      } catch {
        // ignore transient network errors
      }
    };
    fetchLiveUrgentQueues();
    return () => { active = false; };
  }, [activeUser?.tenant_id, activeBranchId, isSuperAdmin, role]);

  const urgentRecap = buildUrgentRecap({
    poReminders,
    pendingHeadbarPos,
    pendingTransfers,
    stockItems: stock || [],
    role,
    isHeadBarUser,
    basePath
  });

  // Auto-open Modal Rekap Urgent 1x saat login (wajib tunggu Panduan Spotlight selesai agar tidak pernah bertumpuk)
  useEffect(() => {
    if (loadingData || !activeUser?.id || isSuperAdmin) return;
    if (spotlightMode !== 'idle') return;
    if (urgentRecap.totalCount === 0) return;
    try {
      const spotlightDoneKey = `barventis_spotlight_done_${activeUser.id}`;
      if (localStorage.getItem(spotlightDoneKey) !== 'true') return;
      const seenUrgentKey = `bv_urgent_seen_${activeUser.id}`;
      if (sessionStorage.getItem(seenUrgentKey) !== 'true') {
        sessionStorage.setItem(seenUrgentKey, 'true');
        setShowUrgentModal(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [loadingData, activeUser?.id, isSuperAdmin, spotlightMode, urgentRecap.totalCount]);

  // ==========================================
  // SUPERADMIN NOTIFICATIONS (Reset Requests)
  // ==========================================
  const [adminNotifs, setAdminNotifs] = useState([]);

  useEffect(() => {
    let mounted = true;

    async function fetchAdminNotifs() {
      if (!isSuperAdmin) return;
      try {
        const data = await api.getAllResetRequests();
        const pending = (data || []).filter(req => req.status?.toLowerCase() === 'pending');
        if (mounted) setAdminNotifs(pending);
      } catch (err) {
        console.error('Failed to fetch admin notifications:', err);
      }
    }

    fetchAdminNotifs();

    // Polling setiap 30 detik untuk superadmin
    let interval;
    if (isSuperAdmin) {
      interval = setInterval(fetchAdminNotifs, 30000);
    }

    return () => {
      mounted = false;
      if (interval) clearInterval(interval);
    };
  }, [isSuperAdmin]);

  // Fallback kept as '/staff' (rar's original behavior) rather than vercel's
  // '' for any unrecognized role value, so navigation links never silently
  // break if a role string doesn't match any of the three above.

  const userAvatar = activeUser?.name ? activeUser.name.charAt(0).toUpperCase() : 'U';

  // ==========================================
  // TENANT NOTIFICATIONS (Low Stock)
  // ==========================================
  const lowStockItems = stock?.filter(item => {
    const totalQty = (item.qty_resto || 0) + (item.qty_central || 0);
    return totalQty <= (item.min_stock || 5);
  }) || [];

  const notifCount = isSuperAdmin ? adminNotifs.length : urgentRecap.totalCount;

  const openProfileModal = () => {
    setEditProfileName(activeUser?.name || '');
    setShowProfileModal(true);
    setShowUserMenu(false);
  };

  const handleUpdateProfile = async () => {
    if (!editProfileName.trim()) return;
    setIsUpdatingProfile(true);
    try {
      await api.updateProfileName(editProfileName);
      showToast('Profil berhasil diperbarui', 'success');
      setShowProfileModal(false);
      setTimeout(() => window.location.reload(), 1000);
    } catch (error) {
      console.error(error);
      showToast('Gagal memperbarui profil: ' + error.message, 'error');
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  return (
    <div className="flex h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden font-sans relative">
      {/* Desktop Sidebar Container (Auto-expand saat Panduan atau saat di-Lock) */}
      <div 
        data-tour="sidebar-nav"
        className="hidden md:block relative z-50 flex-shrink-0"
        style={{ width: (isSidebarLocked || isTabletViewport || spotlightMode === 'tour') ? '244px' : '72px', transition: 'width 0.28s ease' }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {/* Clipping Mask (Absolute) */}
        <motion.div 
          initial={false}
          animate={{ 
            width: isSidebarExpanded ? 244 : 72,
            boxShadow: (isHovered && !isSidebarLocked && !isTabletViewport && spotlightMode !== 'tour')
              ? "0 16px 24px -6px rgba(0, 0, 0, 0.08), 0 6px 10px -4px rgba(0, 0, 0, 0.03)"
              : "none"
          }}
          transition={{ type: "spring", bounce: 0, duration: 0.32 }}
          className="absolute top-0 left-0 h-screen bg-[var(--bg-secondary)] border-r border-[var(--border)] overflow-hidden z-50"
        >
          {/* Static Content Container */}
          <div className="flex flex-col h-full w-[244px]">
            <div className="flex items-center justify-between py-4 pl-5 pr-3 mb-1">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <img src={barventisIcon} alt="Barventis" className="w-7 h-7 flex-shrink-0" />
                <span 
                  className="font-bold text-[15px] tracking-wide whitespace-nowrap overflow-hidden"
                  style={{ 
                    opacity: isSidebarExpanded ? 1 : 0,
                    transition: 'opacity 0.2s ease',
                    width: '108px'
                  }}
                >
                  BARVENTIS
                </span>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto overflow-x-hidden px-2 scrollbar-hide">
              <div className="flex flex-col gap-0.5">
                {sidebarGroups.map((group, gIdx) => (
                  <NavGroup key={group.id} title={group.title || undefined} isHovered={isSidebarExpanded} isFirst={gIdx === 0}>
                    {group.items.map((item) => (
                      <NavItem
                        key={`${group.id}-${item.label}`}
                        to={item.to}
                        label={item.label}
                        subtitle={item.subtitle}
                        icon={item.icon}
                        active={item === activeNavItem}
                        isHovered={isSidebarExpanded}
                        dataTour={`nav-${getNavTourSlug(item.to)}`}
                      />
                    ))}
                  </NavGroup>
                ))}
              </div>
            </div>

            <div 
              className="mt-auto border-t border-[var(--border)] p-4 cursor-pointer relative"
              ref={userMenuRef}
              onClick={() => setShowUserMenu(!showUserMenu)}
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-[var(--bg-tertiary)] flex items-center justify-center font-bold text-sm flex-shrink-0">
                  {userAvatar}
                </div>
                <div 
                  className="overflow-hidden whitespace-nowrap flex-1"
                  style={{
                    opacity: isSidebarExpanded ? 1 : 0,
                    transition: 'opacity 0.3s ease'
                  }}
                >
                  <div className="text-sm font-bold text-[var(--text-primary)] mb-0.5">{activeUser?.name || 'User'}</div>
                  <div className="text-xs text-[var(--text-muted)] font-medium">{tenantName || 'Tenant'}</div>
                </div>
              </div>

              <AnimatePresence>
                {showUserMenu && isSidebarExpanded && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.95 }}
                    transition={{ duration: 0.15 }}
                    className="absolute bottom-full left-4 right-4 mb-2 bg-[var(--bg-primary)] border border-[var(--border)] rounded-lg shadow-lg overflow-hidden z-50"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div 
                      className="px-4 py-3 flex items-center gap-3 cursor-pointer border-b border-[var(--border)] hover:bg-[var(--bg-secondary)] transition-colors"
                      onClick={openProfileModal}
                    >
                      <Edit size={14} className="text-[var(--text-secondary)]" />
                      <span className="text-sm font-medium">Edit Profil</span>
                    </div>
                    <div 
                      className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-[var(--bg-secondary)] transition-colors text-red-500"
                      onClick={logout}
                    >
                      <LogOut size={14} />
                      <span className="text-sm font-medium">Keluar</span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Lock Sidebar Toggle — Di bawah Profile */}
            <div className="border-t border-[var(--border)] px-3 py-2.5">
              <button
                type="button"
                data-tour="sidebar-lock-btn"
                onClick={toggleSidebarLock}
                title={isSidebarLocked ? 'Buka kunci sidebar (auto-lipat)' : 'Kunci sidebar agar tetap terbuka'}
                aria-label={isSidebarLocked ? 'Buka kunci sidebar' : 'Kunci sidebar'}
                className="w-full flex items-center gap-3 px-2.5 py-2 rounded-lg cursor-pointer transition-colors"
                style={{
                  background: isSidebarLocked ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
                  color: isSidebarLocked ? 'var(--accent)' : 'var(--text-secondary)',
                  border: isSidebarLocked ? '1px solid rgba(16, 185, 129, 0.32)' : '1px solid transparent'
                }}
              >
                <span className="w-5 h-5 flex items-center justify-center flex-shrink-0">
                  {isSidebarLocked ? <PinOff size={15} /> : <Pin size={15} />}
                </span>
                <span
                  className="text-xs font-semibold whitespace-nowrap overflow-hidden"
                  style={{
                    opacity: isSidebarExpanded ? 1 : 0,
                    transition: 'opacity 0.2s ease'
                  }}
                >
                  {isSidebarLocked ? 'Lepas Kunci Sidebar' : 'Kunci Sidebar'}
                </span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>
      {/* Invisible Touch Catch Zone (True Edge Bezel 24px) for Mobile & Tablet */}
      <div 
        className="fixed inset-y-0 left-0 w-6 z-30 pointer-events-none lg:hidden"
        aria-hidden="true" 
      />

      {/* Mobile Sidebar Backdrop */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}
      </AnimatePresence>
      {/* Mobile Sidebar (Slide-over) */}
      <motion.nav
        id="mobile-sidebar"
        aria-label="Menu Sidebar Mobile"
        inert={!isSidebarOpen}
        className="fixed inset-y-0 left-0 w-[285px] max-w-[85vw] bg-[var(--bg-secondary)] shadow-2xl z-50 lg:hidden flex flex-col will-change-transform"
        drag="x"
        dragConstraints={{ left: -285, right: 0 }}
        dragElastic={0.05}
        onDragEnd={(e, info) => { if (info.offset.x < -50 || info.velocity.x < -450) setIsSidebarOpen(false); }}
        initial={{ x: '-100%' }}
        animate={{ x: isSidebarOpen ? 0 : '-100%' }}
        transition={{ type: 'spring', damping: 26, stiffness: 320, mass: 0.6 }}
      >
        <div className="flex items-center justify-between p-5 mb-2">
          <div className="flex items-center gap-3">
            <img src={barventisIcon} alt="Barventis" className="w-8 h-8" />
            <span className="font-bold text-lg tracking-wide">BARVENTIS</span>
          </div>
          <button type="button" aria-label="Tutup Menu Sidebar" onClick={() => setIsSidebarOpen(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1">
            <X size={20} />
          </button>
        </div>

        {isTenant && activeBranch && (
          <div className="mx-4 mb-3 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-primary)] flex items-center gap-2">
            <Store size={14} className="text-[var(--accent)] shrink-0" />
            <span className="text-[11px] font-medium text-[var(--text-muted)] shrink-0">
              {currentTenant?.company_name || 'Barventis'} •
            </span>
            {canSwitchBranch ? (
              <select
                aria-label="Pilih Cabang Mobile"
                value={activeBranchId || ''}
                onChange={(e) => {
                  switchBranch(e.target.value);
                  setIsSidebarOpen(false);
                }}
                disabled={loadingData}
                className="bg-transparent text-xs font-semibold text-[var(--text-primary)] outline-none flex-1 min-w-0 truncate"
              >
                {branches.filter(b => b.is_active !== false).map(b => (
                  <option key={b.id} value={b.id} className="bg-[var(--bg-secondary)] text-[var(--text-primary)]">
                    {b.name}{b.is_central ? ' (Central)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs font-semibold text-[var(--text-secondary)] truncate">
                {String(activeUser?.role || '').toLowerCase() === 'central'
                  ? 'Gudang Central'
                  : String(activeUser?.role || '').toLowerCase() === 'purchasing'
                    ? 'Purchasing'
                    : activeBranch.name}
              </span>
            )}
          </div>
        )}
        
        <div className="flex-1 overflow-y-auto px-2">
          <div className="flex flex-col gap-0.5">
            {sidebarGroups.map((group, gIdx) => (
              <NavGroup key={`m-${group.id}`} title={group.title || undefined} isHovered={true} isFirst={gIdx === 0}>
                {group.items.map((item) => (
                  <NavItem
                    key={`m-${group.id}-${item.label}`}
                    onClick={() => setIsSidebarOpen(false)}
                    to={item.to}
                    label={item.label}
                    subtitle={item.subtitle}
                    icon={item.icon}
                    active={item === activeNavItem}
                    isHovered={true}
                    dataTour={`mob-${getNavTourSlug(item.to)}`}
                  />
                ))}
              </NavGroup>
            ))}
          </div>
        </div>

        <div className="mt-auto border-t border-[var(--border)] p-4">
          <div className="flex items-center gap-3 cursor-pointer" onClick={openProfileModal}>
            <div className="w-8 h-8 rounded-full bg-[var(--bg-tertiary)] flex items-center justify-center font-bold text-sm">
              {userAvatar}
            </div>
            <div className="flex-1 overflow-hidden">
              <div className="text-sm font-bold truncate">{activeUser?.name || 'User'}</div>
              <div className="text-xs text-[var(--text-muted)] truncate">{activeUser?.role || 'Role'}</div>
            </div>
          </div>
          <button onClick={logout} className="mt-4 w-full flex items-center justify-center gap-2 py-2 rounded-md border border-red-500/20 text-red-400 hover:bg-red-500/10 transition-colors">
            <LogOut size={16} />
            <span className="text-sm font-semibold">Keluar</span>
          </button>
        </div>
      </motion.nav>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden bg-[var(--bg-primary)]">
        <header data-tour="header-bar" className="flex flex-col border-b border-[var(--border)] bg-[var(--bg-primary)]/90 backdrop-blur-md z-30 shrink-0 px-3.5 py-2.5 sm:px-6 sm:py-3 md:px-7 md:py-3.5">
          {/* BARIS 1: Judul halaman (kiri) & aksi primer (kanan). Di ponsel menu dibuka dari footer. */}
          <div className="flex flex-row items-center justify-between gap-2.5 w-full min-h-[38px]">
            <div className="header-title-sec flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
              <button
                className={`btn btn-secondary mobile-menu-btn flex lg:hidden items-center justify-center shrink-0 ${isTenant ? 'max-md:!hidden' : ''}`}
                style={{ width: '36px', height: '36px', minHeight: '36px', padding: 0, borderRadius: '10px' }}
                onClick={openMobileMenu}
                aria-label="Buka Menu Sidebar"
                aria-expanded={isSidebarOpen}
                aria-controls="mobile-sidebar"
              >
                <Menu size={17} />
              </button>
              <div className="min-w-0 flex-1 flex items-center">
                <h1
                  title={activePageTitle}
                  className="text-[16px] md:text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] whitespace-nowrap truncate m-0 leading-snug"
                >
                  {activePageTitle}
                </h1>
              </div>
            </div>

            <div className="header-actions flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Pemilih Cabang Desktop/Tablet (>= 640px) */}
              {isTenant && activeBranch && (
                canSwitchBranch ? (
                  <div
                    className="hidden sm:flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 py-1.5 shrink-0 shadow-2xs"
                    title="Pilih cabang aktif"
                  >
                    <Store size={14} className="text-[var(--accent)] shrink-0" />
                    <span className="hidden lg:inline text-[11px] font-semibold text-[var(--text-muted)] whitespace-nowrap">
                      {currentTenant?.company_name || 'Barventis'} • Cabang:
                    </span>
                    <select
                      aria-label="Pilih Cabang"
                      value={activeBranchId || ''}
                      onChange={(e) => switchBranch(e.target.value)}
                      disabled={loadingData}
                      className="bg-transparent text-xs font-bold text-[var(--text-primary)] outline-none cursor-pointer max-w-[140px] md:max-w-[180px] truncate"
                    >
                      {branches.filter(b => b.is_active !== false).map(b => (
                        <option key={b.id} value={b.id} className="bg-[var(--bg-secondary)] text-[var(--text-primary)]">
                          {b.name}{b.is_central ? ' (Central)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div
                    className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap shrink-0"
                    title="Cabang tugas aktif"
                  >
                    <Store size={14} className="text-[var(--accent)] shrink-0" />
                    <span className="max-w-[150px] truncate">
                      {String(activeUser?.role || '').toLowerCase() === 'central'
                        ? 'Gudang Central'
                        : String(activeUser?.role || '').toLowerCase() === 'purchasing'
                          ? 'Purchasing'
                          : activeBranch.name}
                    </span>
                  </div>
                )
              )}


              {/* Tombol Panduan Desktop/Tablet (>= 640px) */}
              <button
                className="hidden sm:flex btn hover:opacity-85 transition-opacity items-center justify-center gap-1.5"
                onClick={() => { setShowUrgentModal(false); setSpotlightMode('prompt'); }}
                title="Buku Panduan Sistem"
                style={{
                  background: 'var(--accent-glow)', border: '1px solid var(--accent)', borderRadius: '10px',
                  padding: '6px 10px', color: 'var(--accent)', minHeight: '38px',
                  fontSize: '0.8rem', fontWeight: 600,
                  flexShrink: 0
                }}
              >
                <BookOpen size={16} /> <span className="hidden md:inline">Panduan</span>
              </button>

              {isTenant && (
                <button
                  className="btn hover:bg-[var(--bg-tertiary)] transition-colors flex items-center justify-center"
                  onClick={refreshData}
                  disabled={loadingData}
                  title="Sinkronisasi ulang data"
                  aria-label="Sinkronisasi ulang data"
                  style={{
                    background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '10px',
                    width: '38px', height: '38px', minHeight: '38px', padding: 0, color: 'var(--text-secondary)',
                    flexShrink: 0
                  }}
                >
                  <RefreshCw size={16} style={{ animation: loadingData ? 'spin 0.8s linear infinite' : 'none' }} />
                </button>
              )}

              {/* Tombol Notifikasi dengan Popover Aman-Viewport di Mobile */}
              <div className="relative" ref={notifRef}>
                <button
                  className="btn hover:bg-[var(--bg-tertiary)] transition-colors flex items-center justify-center relative"
                  onClick={() => {
                    if (isSuperAdmin) { setShowNotifications(!showNotifications); } else { setShowUrgentModal(true); }
                  }}
                  title="Notifikasi Sistem"
                  aria-label="Notifikasi Sistem"
                  style={{
                    background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '10px',
                    width: '38px', height: '38px', minHeight: '38px', padding: 0, color: 'var(--text-secondary)',
                    flexShrink: 0
                  }}
                >
                  <Bell size={16} />
                  {notifCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full border-2 border-[var(--bg-primary)]"></span>
                  )}
                </button>
                <AnimatePresence>
                  {showNotifications && (
                    <>
                      <div
                        className="fixed inset-0 bg-black/25 backdrop-blur-[1px] z-40 sm:hidden"
                        onClick={() => setShowNotifications(false)}
                      />
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.96 }}
                        transition={{ duration: 0.15 }}
                        className="fixed left-3 right-3 top-[66px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 max-w-[calc(100vw-24px)] bg-[var(--bg-secondary)] rounded-2xl shadow-2xl border border-[var(--border)] z-50 overflow-hidden"
                      >
                        <div className="px-4 py-3 bg-[var(--bg-tertiary)] border-b border-[var(--border)] flex justify-between items-center">
                          <h3 className="text-sm font-bold text-[var(--text-primary)] m-0">Notifikasi</h3>
                          <div className="flex items-center gap-2">
                            {notifCount > 0 && (
                              <span className="text-xs font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                                {notifCount} Baru
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setShowNotifications(false)}
                              aria-label="Tutup Notifikasi"
                              className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                              <X size={15} />
                            </button>
                          </div>
                        </div>

                        <div className="max-h-[55vh] sm:max-h-[300px] overflow-y-auto">
                          {isSuperAdmin ? (
                            adminNotifs.length > 0 ? (
                              <ul className="divide-y divide-[var(--border)]">
                                {adminNotifs.map((req) => (
                                  <li key={req.id} className="px-4 py-3 hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer" onClick={() => {
                                    setShowNotifications(false);
                                    navigate('/superadmin/reset-approvals');
                                  }}>
                                    <div className="flex items-start gap-3">
                                      <div className="mt-0.5 text-amber-500">
                                        <Bell size={16} />
                                      </div>
                                      <div>
                                        <p className="text-sm text-[var(--text-primary)] font-medium m-0">Permintaan Reset Data</p>
                                        <p className="text-xs text-[var(--text-secondary)] mt-1 m-0">
                                          Dari resto: <span className="font-semibold">{req.tenants?.company_name || 'Resto Terdaftar'}</span>
                                        </p>
                                      </div>
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <div className="px-4 py-8 text-center">
                                <Bell size={32} className="mx-auto text-[var(--text-muted)] opacity-40 mb-2" />
                                <p className="text-sm text-[var(--text-secondary)] m-0">Tidak ada permintaan baru</p>
                              </div>
                            )
                          ) : (
                            lowStockItems && lowStockItems.length > 0 ? (
                              <ul className="divide-y divide-[var(--border)]">
                                {lowStockItems.map((item) => (
                                  <li key={item.id} className="px-4 py-3 hover:bg-[var(--bg-tertiary)] transition-colors">
                                    <div className="flex items-start gap-3">
                                      <div className="mt-0.5 text-red-500">
                                        <Bell size={16} />
                                      </div>
                                      <div>
                                        <p className="text-sm text-[var(--text-primary)] font-semibold m-0">Stok Menipis: {item.name}</p>
                                        <p className="text-xs text-red-600 mt-1 m-0">
                                          Sisa {item.qty_resto} {item.unit} (Min: {item.min_stock})
                                        </p>
                                      </div>
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <div className="px-4 py-8 text-center">
                                <Bell size={32} className="mx-auto text-[var(--text-muted)] opacity-40 mb-2" />
                                <p className="text-sm text-[var(--text-secondary)] m-0">Tidak ada notifikasi baru</p>
                              </div>
                            )
                          )}
                        </div>
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>

          {/* BARIS 2 KHUSUS MOBILE (< 640px): Context Strip Nyaman untuk Cabang Aktif, POS & Panduan */}
          {isTenant && (
            <div className="flex sm:hidden items-center justify-between gap-2 pt-2 mt-2 border-t border-[var(--border)]/70">
              {activeBranch ? (
                canSwitchBranch ? (
                  <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 py-1 min-w-0 flex-1">
                    <Store size={13} className="text-[var(--accent)] shrink-0" />
                    <span className="text-[11px] font-medium text-[var(--text-muted)] shrink-0">
                      {currentTenant?.company_name || 'Barventis'} •
                    </span>
                    <select
                      aria-label="Pilih Cabang Mobile Header"
                      value={activeBranchId || ''}
                      onChange={(e) => switchBranch(e.target.value)}
                      disabled={loadingData}
                      className="bg-transparent text-xs font-bold text-[var(--text-primary)] outline-none cursor-pointer flex-1 min-w-0 truncate"
                    >
                      {branches.filter(b => b.is_active !== false).map(b => (
                        <option key={b.id} value={b.id} className="bg-[var(--bg-secondary)] text-[var(--text-primary)]">
                          Cabang {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)] truncate">
                    <Store size={13} className="text-[var(--accent)] shrink-0" />
                    <span className="truncate">{currentTenant?.company_name || 'Barventis'} • Cabang {activeBranch.name}</span>
                  </div>
                )
              ) : <div />}

              <div className="flex items-center gap-1.5 shrink-0">
                
              </div>
            </div>
          )}
        </header>

        {isTenant && <PlanBanner basePath={basePath} enabled={isTenant} />}

        <section data-tour="main-workspace" className="flex-1 overflow-y-auto pb-24 lg:pb-6 relative p-3 md:p-8 pb-32 md:pb-16">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
              className="min-h-full"
            >
              <WidgetErrorBoundary>
                <Outlet />
              </WidgetErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </section>
      </main>

      {isTenant && (
        <MobileTabBar groups={sidebarGroups} onOpenMenu={openMobileMenu} isMenuOpen={isSidebarOpen} />
      )}

      {loadingData && (
        <div style={{
          position: 'fixed',
          bottom: '24px',
          right: '24px',
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          padding: '12px 20px',
          color: 'var(--text-primary)',
          fontSize: '0.8rem',
          fontWeight: '600',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          boxShadow: 'var(--card-shadow)',
          zIndex: 9999
        }}>
          <div style={{
            width: '14px',
            height: '14px',
            border: '2px solid var(--border)',
            borderTopColor: 'var(--accent)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite'
          }}></div>
          Sinkronisasi Database...
        </div>
      )}

      {/* Floating AI Assistant */}
            <UrgentRecapModal
        isOpen={showUrgentModal && spotlightMode === 'idle'}
        urgentActions={urgentRecap.urgentActions}
        urgentMaterials={urgentRecap.urgentMaterials}
        onNavigate={(route) => navigate(route)}
        onClose={() => setShowUrgentModal(false)}
      />
      <RoleSpotlightGuide
        mode={spotlightMode}
        role={role}
        isHeadBarUser={isHeadBarUser}
        basePath={basePath}
        currentLocation={`${location.pathname}${location.search}`}
        onNavigateRoute={(route) => navigate(route)}
        onMobileSidebarVisibility={(open) => {
          if (isMobile) setIsSidebarOpen(Boolean(open));
        }}
        onAcceptTour={() => setSpotlightMode('tour')}
        onDismiss={() => {
          setSpotlightMode('idle');
          if (isMobile) setIsSidebarOpen(false);
          try {
            if (activeUser?.id) localStorage.setItem(`barventis_spotlight_done_${activeUser.id}`, 'true');
          } catch { /* Browser storage can be unavailable. */ }
        }}
        onComplete={() => {
          setSpotlightMode('idle');
          if (isMobile) setIsSidebarOpen(false);
          try {
            if (activeUser?.id) localStorage.setItem(`barventis_spotlight_done_${activeUser.id}`, 'true');
          } catch { /* Browser storage can be unavailable. */ }
        }}
      />

      {/* Edit Profile Modal */}
      <AnimatePresence>
        {showProfileModal && (
          <div style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(26,25,23,0.35)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px'
          }}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              style={{
                background: 'var(--bg-primary)',
                width: '100%',
                maxWidth: '400px',
                maxHeight: '90vh',
                overflowY: 'auto',
                padding: '24px',
                borderRadius: 'var(--radius-lg)',
                boxShadow: '0 8px 32px rgba(0,0,0,0.1)',
                border: '1px solid var(--border)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>Edit Profil</h4>
                <button onClick={() => setShowProfileModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Peran</label>
                <div style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border)',
                  background: 'var(--bg-tertiary)',
                  color: 'var(--text-muted)',
                  fontSize: '0.9rem',
                  fontWeight: 500,
                  cursor: 'not-allowed'
                }}>
                  {activeUser?.role || 'User'}
                </div>
              </div>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Email</label>
                <div style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border)',
                  background: 'var(--bg-tertiary)',
                  color: 'var(--text-muted)',
                  fontSize: '0.9rem',
                  cursor: 'not-allowed'
                }}>
                  {activeUser?.email || '-'}
                </div>
              </div>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Nama Tampilan</label>
                <input
                  type="text"
                  value={editProfileName}
                  onChange={(e) => setEditProfileName(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-secondary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.9rem'
                  }}
                  placeholder="Masukkan nama..."
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '24px' }}>
                <button
                  onClick={() => setShowProfileModal(false)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                    fontSize: '0.9rem',
                    fontWeight: 500
                  }}
                >
                  Batal
                </button>
                <button
                  onClick={handleUpdateProfile}
                  disabled={isUpdatingProfile || !editProfileName.trim()}
                  style={{
                    padding: '8px 16px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--accent)',
                    border: 'none',
                    color: 'white',
                    cursor: (isUpdatingProfile || !editProfileName.trim()) ? 'not-allowed' : 'pointer',
                    fontSize: '0.9rem',
                    fontWeight: 600,
                    opacity: (isUpdatingProfile || !editProfileName.trim()) ? 0.7 : 1
                  }}
                >
                  {isUpdatingProfile ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}