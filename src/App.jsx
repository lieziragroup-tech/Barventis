import ConfirmDialogHost from './components/shared/ConfirmDialogHost';
import React from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { LanguageProvider } from './contexts/LanguageContext';
import './App.css';

// Components & Pages
import ErrorBoundary from './components/ErrorBoundary';
import { lazyWithRetry } from './utils/lazyWithRetry';
import AuthScreen from './pages/auth/AuthScreen';

const AppLayout = lazyWithRetry(() => import('./components/AppLayout'));
const Dashboard = lazyWithRetry(() => import('./pages/shared/Dashboard'));

// === Hub Pages (Konsolidasi 7+1 Menu SO BARISTA 2026) ===
const BeverageSalesHub = lazyWithRetry(() => import('./pages/shared/BeverageSalesHub'));
const DailyInventoryHub = lazyWithRetry(() => import('./pages/shared/DailyInventoryHub'));
const ProcurementHub = lazyWithRetry(() => import('./pages/shared/ProcurementHub'));
const PricingCogsHub = lazyWithRetry(() => import('./pages/shared/PricingCogsHub'));
const OpnameAssetsHub = lazyWithRetry(() => import('./pages/shared/OpnameAssetsHub'));
const SimplePrep = lazyWithRetry(() => import('./pages/shared/SimplePrep'));
const CostControlReportHub = lazyWithRetry(() => import('./pages/shared/CostControlReportHub'));
const SystemAdminHub = lazyWithRetry(() => import('./pages/shared/SystemAdminHub'));

// === Legacy pages (masih dipakai langsung oleh Hub atau redirect) ===
const StockLedger = lazyWithRetry(() => import('./pages/shared/StockLedger'));
const Recipes = lazyWithRetry(() => import('./pages/shared/Recipes'));
const MenuPricing = lazyWithRetry(() => import('./pages/shared/MenuPricing'));
const Marketlist = lazyWithRetry(() => import('./pages/shared/Marketlist'));
const StockOpname = lazyWithRetry(() => import('./pages/shared/StockOpname'));
const DailyInventory = lazyWithRetry(() => import('./pages/shared/DailyInventory'));
const CostControl = lazyWithRetry(() => import('./pages/shared/CostControl'));
const Invoicing = lazyWithRetry(() => import('./pages/shared/Invoicing'));
const Purchasing = lazyWithRetry(() => import('./pages/shared/Purchasing'));
const AuditLogs = lazyWithRetry(() => import('./pages/shared/AuditLogs'));
const BackupCenter = lazyWithRetry(() => import('./pages/shared/BackupCenter'));
const InterBranchTransfer = lazyWithRetry(() => import('./pages/shared/InterBranchTransfer'));
const WasteLogs = lazyWithRetry(() => import('./pages/shared/WasteLogs'));
const UsageRecap = lazyWithRetry(() => import('./pages/shared/UsageRecap'));
const BeritaAcaraMonthly = lazyWithRetry(() => import('./pages/shared/BeritaAcaraMonthly'));
const OwnerMonitorHub = lazyWithRetry(() => import('./pages/shared/OwnerMonitorHub'));
const PosUpload = lazyWithRetry(() => import('./pages/shared/PosUpload'));
const SoGlassAndTool = lazyWithRetry(() => import('./pages/shared/SoGlassAndTool'));
const ZeroWasteSplitAndBarcode = lazyWithRetry(() => import('./components/shared/ZeroWasteSplitAndBarcode'));
const SuperAdminPanel = lazyWithRetry(() => import('./pages/superadmin/SuperAdminPanel'));
const TenantAdminPanel = lazyWithRetry(() => import('./pages/owner/TenantAdminPanel'));
const PosTerminal = lazyWithRetry(() => import('./pages/pos/PosTerminal'));
const BaristaReport = lazyWithRetry(() => import('./pages/shared/BaristaReport'));
const LandingPage = lazyWithRetry(() => import('./pages/landing/NewLandingPage.tsx'));

const normalizeAppRole = (rawRole) => {
  const r = String(rawRole || '').trim();
  const rl = r.toLowerCase();
  if (rl === 'superadmin' || rl === 'super admin') return 'Super Admin';
  if (rl === 'admin  owner' || rl === 'admin / owner' || rl === 'owner' || rl.includes('owner')) return 'Admin / Owner';
  if (rl === 'barista' || rl === 'bar' || rl === 'head bar' || rl === 'rekan bar') return 'Bar';
  return r;
};

const RouteErrorBoundary = ({ children }) => {
  const location = useLocation();
  return <ErrorBoundary key={location.pathname}>{children}</ErrorBoundary>;
};

const LoadingSpinner = () => (
  <div style={{
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontFamily: 'var(--font-sans)'
  }}>
    <div style={{
      width: '36px', height: '36px', border: '3px solid var(--border)',
      borderTopColor: 'var(--accent)', borderRadius: '50%', animation: 'spin 0.8s linear infinite', marginBottom: '16px'
    }}></div>
    <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Memuat Sistem...</p>
    <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
  </div>
);

// Protected Route Component
const ProtectedRoute = ({ allowedRoles, children }) => {
  const { isAuthenticated, activeUser, loading } = useAuth();

  if (loading) return <LoadingSpinner />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;

  const role = normalizeAppRole(activeUser?.role);
  if (!activeUser || (!allowedRoles.includes(role) && !allowedRoles.includes(activeUser?.role))) {
    return <Navigate to="/unauthorized" replace />;
  }

  return children;
};

// Root Redirect Component — shows landing page for guests, redirects auth users
const RootRedirect = () => {
  const { activeUser, loading, isAuthenticated } = useAuth();
  if (loading) return <LoadingSpinner />;
  if (!isAuthenticated || !activeUser) return <LandingPage />;

  const role = normalizeAppRole(activeUser.role);
  if (role === 'Super Admin') return <Navigate to="/superadmin" replace />;

  return <Navigate to="/dashboard" replace />;
};

// Auth Guard Component — allows ?invite=<token> links to open AuthScreen even if an Owner session is active (FT-01.2 fix)
const AuthRoute = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search || '');
  const hasInviteToken = Boolean(searchParams.get('invite') || searchParams.get('token'));

  if (loading) return <LoadingSpinner />;
  if (isAuthenticated && !hasInviteToken) return <RootRedirect />;
  return children;
};

const ALL_TENANT = ['Admin / Owner', 'Admin  Owner', 'Owner', 'Supervisor', 'Head Bar', 'Barista', 'Bar', 'Barista', 'Kitchen', 'Central', 'Service', 'Kasir', 'Purchasing', 'Finance', 'Staff'];
const ADMIN_ROLES = ['Admin / Owner', 'Admin  Owner', 'Owner'];

export default function App() {
  const { activeUser } = useAuth();

  return (
    <LanguageProvider>
    <React.Suspense fallback={<LoadingSpinner />}>
      <ErrorBoundary>
        <Routes>
        <Route path="/login" element={
          <AuthRoute>
            <AuthScreen />
          </AuthRoute>
        } />

        <Route path="/register" element={
          <AuthRoute>
            <AuthScreen />
          </AuthRoute>
        } />

        <Route path="/" element={<RootRedirect />} />

        {/* SUPER ADMIN */}
        <Route path="/superadmin" element={
          <ProtectedRoute allowedRoles={['Super Admin']}>
            <AppLayout />
          </ProtectedRoute>
        }>
          <Route index element={<RouteErrorBoundary><SuperAdminPanel tab="tenants" activeUser={activeUser} /></RouteErrorBoundary>} />
          <Route path="templates" element={<RouteErrorBoundary><SuperAdminPanel tab="templates" activeUser={activeUser} /></RouteErrorBoundary>} />
        </Route>

        {/* TENANT DASHBOARD — Konsolidasi 7+1 Menu */}
        <Route path="/dashboard" element={
          <ProtectedRoute allowedRoles={ALL_TENANT}>
            <AppLayout />
          </ProtectedRoute>
        }>
          <Route index element={<RouteErrorBoundary><Dashboard /></RouteErrorBoundary>} />

          {/* ====== 7 MODUL OPERASIONAL INTI ====== */}

          {/* [1] Penjualan POS (Khusus Owner & Service/Kasir) */}
          <Route path="penjualan" element={
            <ProtectedRoute allowedRoles={['Admin / Owner', 'Admin  Owner', 'Owner', 'Supervisor', 'Service', 'Kasir']}>
              <RouteErrorBoundary><BeverageSalesHub /></RouteErrorBoundary>
            </ProtectedRoute>
          } />

          {/* [2] Daily Inventory & Waste (Owner, Bar, Kitchen, Service — terfilter per divisi) */}
          <Route path="daily-inventory" element={
            <ProtectedRoute allowedRoles={['Admin / Owner', 'Admin  Owner', 'Owner', 'Supervisor', 'Bar', 'Barista', 'Kitchen', 'Service', 'Kasir']}>
              <RouteErrorBoundary><DailyInventoryHub /></RouteErrorBoundary>
            </ProtectedRoute>
          } />

          {/* [3] Pengadaan, PO & Komparasi Supplier (Purchasing & Owner penuh; Bar/Kitchen/Service khusus Permintaan PO & Goods Receipt) */}
          <Route path="procurement" element={
            <ProtectedRoute allowedRoles={['Admin / Owner', 'Admin  Owner', 'Owner', 'Supervisor', 'Purchasing', 'Central', 'Bar', 'Barista', 'Kitchen', 'Service']}>
              <RouteErrorBoundary><ProcurementHub /></RouteErrorBoundary>
            </ProtectedRoute>
          } />

          {/* [4] Menu Pricing & COGS (Khusus Owner, Bar [Minuman], & Kitchen [Masakan]) */}
          <Route path="pricing-cogs" element={
            <ProtectedRoute allowedRoles={['Admin / Owner', 'Admin  Owner', 'Owner', 'Supervisor', 'Bar', 'Barista', 'Kitchen']}>
              <RouteErrorBoundary><PricingCogsHub /></RouteErrorBoundary>
            </ProtectedRoute>
          } />

          {/* [5] Stock Opname & Aset (Owner, Bar, Kitchen, Service — terfilter per divisi) */}
          <Route path="opname-assets" element={
            <ProtectedRoute allowedRoles={['Admin / Owner', 'Admin  Owner', 'Owner', 'Supervisor', 'Bar', 'Barista', 'Kitchen', 'Service']}>
              <RouteErrorBoundary><OpnameAssetsHub /></RouteErrorBoundary>
            </ProtectedRoute>
          } />

          {/* [7] Cost Control & Laporan (Owner / Supervisor / Finance / Head Bar) */}
          <Route path="cost-report" element={
            <ProtectedRoute allowedRoles={['Admin / Owner', 'Admin  Owner', 'Owner', 'Supervisor', 'Finance', 'Head Bar', 'Bar']}>
              <RouteErrorBoundary><CostControlReportHub /></RouteErrorBoundary>
            </ProtectedRoute>
          } />

          {/* [*] Pengaturan & Buku Stok (Owner full access; Bar/Kitchen/Service/Purchasing scoped to Buku Stok & Mutasi) */}
          <Route path="sistem" element={
            <ProtectedRoute allowedRoles={['Admin / Owner', 'Admin  Owner', 'Owner', 'Head Bar', 'Supervisor', 'Bar', 'Barista', 'Kitchen', 'Service', 'Central', 'Purchasing']}>
              <RouteErrorBoundary><SystemAdminHub /></RouteErrorBoundary>
            </ProtectedRoute>
          } />

          {/* [8] Olah Bahan & Trimming (Khusus Owner, Bar [Batch Prep], & Kitchen [Trimming & Prep]) */}
          <Route path="olah-bahan" element={
            <ProtectedRoute allowedRoles={['Admin / Owner', 'Admin  Owner', 'Owner', 'Supervisor', 'Kitchen', 'Bar', 'Barista']}>
              <RouteErrorBoundary><SimplePrep /></RouteErrorBoundary>
            </ProtectedRoute>
          } />

          <Route path="transfer" element={
            <ProtectedRoute allowedRoles={['Admin / Owner', 'Owner', 'Supervisor', 'Central', 'Purchasing', 'Bar', 'Barista', 'Kitchen', 'Service', 'Staff']}>
              <RouteErrorBoundary><InterBranchTransfer /></RouteErrorBoundary>
            </ProtectedRoute>
          } />

                    {/* ====== STANDALONE EXCEL-TAB ROUTES KHUSUS HEAD BAR (ZERO SUB-MENU) ====== */}
          <Route path="excel-marketlist" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><Marketlist /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-pembelian-harian" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><Purchasing standaloneTab="PURCHASES" /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-pemakaian-harian" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><UsageRecap /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-daily-bahan" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><DailyInventory category="NON_BEER" standaloneEodOnly={true} sheetTitle="Daily Iventory Bahan" /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-daily-beer" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><DailyInventory category="BEER_ONLY" standaloneEodOnly={true} sheetTitle="Daily Iventory Beer" /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-so-glass-tool" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><SoGlassAndTool /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-so-resto" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><StockOpname defaultLocation="RESTO" /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-so-central" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><StockOpname defaultLocation="CENTRAL" /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-proses-produksi" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><SimplePrep standaloneMode="TRIMMING" /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-menu-pricing" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><MenuPricing /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-cogs-beverage" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><Recipes /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-cost-control" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><CostControl /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-berita-acara" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><BeritaAcaraMonthly /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="pantauan" element={<ProtectedRoute allowedRoles={['Admin / Owner', 'Admin  Owner', 'Owner', 'Super Admin', 'SuperAdmin']}><RouteErrorBoundary><OwnerMonitorHub /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="pos-upload" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><PosUpload /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-split-bahan" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><ZeroWasteSplitAndBarcode mode="SPLIT" /></RouteErrorBoundary></ProtectedRoute>} />
          <Route path="excel-barcode-central" element={<Navigate to="/dashboard/olah-bahan" replace />} />
          <Route path="excel-po-bar" element={<ProtectedRoute allowedRoles={ALL_TENANT}><RouteErrorBoundary><Invoicing /></RouteErrorBoundary></ProtectedRoute>} />

          {/* ====== BACKWARD COMPATIBILITY REDIRECTS ====== */}
          <Route path="cost-control" element={<Navigate to="/dashboard/cost-report" replace />} />
          <Route path="berita-acara" element={<Navigate to="/dashboard/excel-berita-acara" replace />} />
          <Route path="so-glass-tool" element={<Navigate to="/dashboard/excel-so-glass-tool" replace />} />
          <Route path="simple-prep" element={<Navigate to="/dashboard/olah-bahan" replace />} />

        </Route>
        <Route path="/dashboard/pos-terminal" element={
          <ProtectedRoute allowedRoles={['Admin / Owner', 'Owner', 'Supervisor', 'Service', 'Kasir', 'Bar', 'Barista', 'Staff']}>
            <RouteErrorBoundary><PosTerminal /></RouteErrorBoundary>
          </ProtectedRoute>
        } />

        <Route path="/unauthorized" element={
          <div className="access-denied-wrapper" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
            <div style={{ textAlign: 'center', padding: '40px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--border)', boxShadow: 'var(--card-shadow)' }}>
              <div style={{ fontSize: '4.5rem', color: 'var(--danger)', marginBottom: '16px', fontWeight: '800', lineHeight: '1' }}>403</div>
              <h2 style={{ fontSize: '1.4rem', fontWeight: '800', marginBottom: '12px' }}>Akses Dibatasi</h2>
              <p style={{ color: 'var(--text-muted)', marginBottom: '28px' }}>Anda tidak memiliki izin ke halaman ini.</p>
              <a href="/" style={{ padding: '10px 24px', background: 'var(--accent)', color: 'var(--text-inverse)', borderRadius: 'var(--radius-md)', textDecoration: 'none' }}>Kembali ke Dashboard</a>
            </div>
          </div>
        } />

        <Route path="*" element={<RootRedirect />} />
      </Routes>
      </ErrorBoundary>
    </React.Suspense>
      <ConfirmDialogHost />
    </LanguageProvider>
  );
}
