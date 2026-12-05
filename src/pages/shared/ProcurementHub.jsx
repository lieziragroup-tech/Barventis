import { lazyWithRetry } from '../../utils/lazyWithRetry';
import React, { Suspense, useMemo } from 'react';
import { FileText, Receipt, Building2 } from 'lucide-react';
import TabContainer from '../../components/shared/TabContainer';
import { useAuth } from '../../contexts/AuthContext';
import { resolveDashboardRole, DASHBOARD_ROLES } from '../../services/modules/roleBoundaryUtils';

const Invoicing = lazyWithRetry(() => import('./Invoicing'));
const Purchasing = lazyWithRetry(() => import('./Purchasing'));
const Marketlist = lazyWithRetry(() => import('./Marketlist'));

const ALL_TABS = [
  { key: 'invoicing', label: 'PO & Penerimaan', icon: FileText },
  { key: 'rekap', label: 'Rekap Belanja & Tempo', icon: Receipt },
  { key: 'supplier', label: 'Supplier & Harga Bahan', icon: Building2 },
];

const CENTRAL_TABS = [
  { key: 'invoicing', label: 'PO Central & Penerimaan Barang', icon: FileText },
];

const BRANCH_DIVISION_TABS = [
  { key: 'invoicing', label: 'Permintaan PO Cabang & Penerimaan Barang', icon: FileText },
];

const Loading = () => (
  <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
    Memuat...
  </div>
);

// McCabe-safe pure helper (V(G) <= 4)
export function resolveProcurementHubMode(dashboardRole) {
  const isPurchasing = dashboardRole === DASHBOARD_ROLES.PURCHASING;
  const isCentral = dashboardRole === DASHBOARD_ROLES.CENTRAL;
  const isBranch = dashboardRole === DASHBOARD_ROLES.HEAD_BAR || dashboardRole === DASHBOARD_ROLES.REKAN_BAR;
  return {
    isSingleInvoicingView: isCentral || isBranch,
    hideTabs: isPurchasing || isCentral || isBranch,
    tabs: isCentral ? CENTRAL_TABS : isBranch ? BRANCH_DIVISION_TABS : ALL_TABS
  };
}

export default function ProcurementHub() {
  const { activeUser } = useAuth();
  const dashboardRole = resolveDashboardRole(activeUser);
  const { isSingleInvoicingView, hideTabs, tabs } = useMemo(
    () => resolveProcurementHubMode(dashboardRole),
    [dashboardRole]
  );

  return (
    <TabContainer tabs={tabs} hideTabs={hideTabs} defaultTab="invoicing">
      {(activeTab) => (
        <Suspense fallback={<Loading />}>
          {activeTab === 'rekap' && !isSingleInvoicingView && (
            <Purchasing standaloneTab="MONTHLY_MATRIX" allowedSubTabs={['MONTHLY_MATRIX', 'PETTY_CASH_ACCURATE', 'PURCHASES']} />
          )}
          {activeTab === 'supplier' && !isSingleInvoicingView && (
            <div className="flex flex-col gap-6">
              <Purchasing standaloneTab="SUPPLIERS" allowedSubTabs={['SUPPLIERS', 'MONTHLY_AVG']} />
              <Marketlist />
            </div>
          )}
          {(activeTab === 'invoicing' || isSingleInvoicingView) && <Invoicing />}
        </Suspense>
      )}
    </TabContainer>
  );
}
