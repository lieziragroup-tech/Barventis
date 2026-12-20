import { lazyWithRetry } from '../../utils/lazyWithRetry';
import React, { Suspense, useState } from 'react';
import { BookOpen, Settings, Database, ShieldAlert, Eye, EyeOff, Store } from 'lucide-react';
import TabContainer from '../../components/shared/TabContainer';
import { useAuth } from '../../contexts/AuthContext';

const StockLedger = lazyWithRetry(() => import('./StockLedger'));
const TenantAdminPanel = lazyWithRetry(() => import('../owner/TenantAdminPanel'));
const AuditLogs = lazyWithRetry(() => import('./AuditLogs'));
const BackupCenter = lazyWithRetry(() => import('./BackupCenter'));

const TABS = [
  { key: 'stock-ledger', label: 'Buku Stok', icon: BookOpen },
  { key: 'config', label: 'Akses & Toko', icon: Settings },
  { key: 'branches', label: 'Cabang', icon: Store },
  { key: 'audit-backup', label: 'Backup & Keamanan', icon: Database },
];

const HEAD_BAR_OR_SUPER = new Set(['head bar', 'supervisor', 'super admin', 'superadmin']);
const OWNER_ROLES = new Set(['superadmin', 'super admin', 'admin / owner', 'admin  owner', 'owner']);

const Loading = () => (
  <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
    Memuat...
  </div>
);

// McCabe-safe pure helper (V(G) <= 6)
// Tab 'branches' (kelola cabang) khusus Owner: panel penuh 'config' memuat reset data & undangan
// lama sehingga tidak dibuka untuk Owner. Peran yang sudah punya 'config' sudah memuat sub-menu Cabang.
export function resolveSystemAdminTabs(activeUser) {
  const rawRole = String(activeUser?.role || '').trim().toLowerCase();
  const subRole = String(activeUser?.sub_role || '').trim().toLowerCase();
  const canManageConfig = HEAD_BAR_OR_SUPER.has(rawRole) || subRole === 'head bar';
  const canViewAudit = OWNER_ROLES.has(rawRole) || canManageConfig;

  if (canManageConfig) return { visibleTabs: TABS.filter(t => t.key !== 'branches'), canViewAudit };
  if (canViewAudit) return { visibleTabs: TABS.filter(t => t.key !== 'config'), canViewAudit };
  return { visibleTabs: TABS.filter(t => t.key === 'stock-ledger'), canViewAudit: false };
}

function AuditTrailSection({ showAuditTrail, onToggle }) {
  return (
    <div className="glass-card" style={{ padding: '20px', border: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ padding: '8px', borderRadius: '10px', background: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }}>
            <ShieldAlert size={18} />
          </div>
          <div>
            <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Log Audit Sistem
            </h4>
            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Buka saat perlu memeriksa jejak aktivitas operasional.
            </p>
          </div>
        </div>
        <button
          type="button"
          className={`btn ${showAuditTrail ? 'btn-primary' : 'btn-secondary'}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', padding: '8px 14px' }}
          onClick={onToggle}
        >
          {showAuditTrail ? <EyeOff size={15} /> : <Eye size={15} />}
          <span>{showAuditTrail ? 'Sembunyikan Audit Trail' : 'Tampilkan Audit Trail'}</span>
        </button>
      </div>
      {showAuditTrail && (
        <div style={{ marginTop: '20px', paddingTop: '20px', borderTop: '1px solid var(--border)' }}>
          <AuditLogs />
        </div>
      )}
    </div>
  );
}

export default function SystemAdminHub() {
  const { activeUser } = useAuth();
  const [showAuditTrail, setShowAuditTrail] = useState(false);
  const { visibleTabs, canViewAudit } = resolveSystemAdminTabs(activeUser);

  return (
    <TabContainer tabs={visibleTabs}>
      {(activeTab) => (
        <Suspense fallback={<Loading />}>
          {activeTab === 'stock-ledger' && <StockLedger readOnly={String(activeUser?.role || '').trim().toLowerCase() === 'purchasing'} />}
          {activeTab === 'config' && <TenantAdminPanel />}
          {activeTab === 'branches' && <TenantAdminPanel onlyTabs={['branches']} />}
          {activeTab === 'audit-backup' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <BackupCenter />
              {canViewAudit && (
                <AuditTrailSection
                  showAuditTrail={showAuditTrail}
                  onToggle={() => setShowAuditTrail(prev => !prev)}
                />
              )}
            </div>
          )}
        </Suspense>
      )}
    </TabContainer>
  );
}
