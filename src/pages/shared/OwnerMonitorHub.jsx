import React, { Suspense } from 'react';
import { ClipboardCheck, ShoppingBag, Truck, Scissors, PackageCheck, GlassWater, Eye } from 'lucide-react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import TabContainer from '../../components/shared/TabContainer';

const DailyInventory = lazyWithRetry(() => import('./DailyInventory'));
const Invoicing = lazyWithRetry(() => import('./Invoicing'));
const InterBranchTransfer = lazyWithRetry(() => import('./InterBranchTransfer'));
const SimplePrep = lazyWithRetry(() => import('./SimplePrep'));
const StockOpname = lazyWithRetry(() => import('./StockOpname'));
const SoGlassAndTool = lazyWithRetry(() => import('./SoGlassAndTool'));

const MONITOR_TABS = [
  { key: 'stok', label: 'Stok Harian', icon: ClipboardCheck },
  { key: 'po', label: 'Pengadaan & PO', icon: ShoppingBag },
  { key: 'mutasi', label: 'Mutasi Gudang', icon: Truck },
  { key: 'olah', label: 'Olah Bahan', icon: Scissors },
  { key: 'opname', label: 'Opname Bahan', icon: PackageCheck },
  { key: 'aset', label: 'Gelas & Alat Bar', icon: GlassWater }
];

const Loading = () => (
  <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
    Memuat data pantauan...
  </div>
);

export default function OwnerMonitorHub() {
  return (
    <div className="flex flex-col gap-3">
      <div className="glass-card px-4 py-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
        <Eye size={15} className="text-[var(--accent)] shrink-0" />
        <span>Mode Pantau Owner (Baca Saja) — seluruh input operasional dikelola oleh Head Bar, Purchasing, Central, dan Barista.</span>
      </div>
      <div className="owner-readonly-scope">
        <TabContainer tabs={MONITOR_TABS}>
          {(activeTab) => (
            <Suspense fallback={<Loading />}>
              {activeTab === 'stok' && <DailyInventory standaloneEodOnly={true} />}
              {activeTab === 'po' && <Invoicing />}
              {activeTab === 'mutasi' && <InterBranchTransfer />}
              {activeTab === 'olah' && <SimplePrep />}
              {activeTab === 'opname' && <StockOpname defaultLocation="RESTO" />}
              {activeTab === 'aset' && <SoGlassAndTool />}
            </Suspense>
          )}
        </TabContainer>
      </div>
    </div>
  );
}
