import { ArrowRightLeft, ClipboardCheck, ShoppingCart, Truck } from 'lucide-react';
import { isPoAwaitingWork, isPoRejected } from '../../services/modules/poWorkflowStatus';
import { CalmKpiCard, FocalActionBanner, SectionHeader, StatusPill } from './DashboardPrimitives';

const stockPath = '/dashboard/daily-inventory';
const transferPath = '/dashboard/transfer';
const poPath = '/dashboard/procurement?tab=invoicing';
const stockQuantityFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 });
const quantity = (value, unit) => `${stockQuantityFormatter.format(value)} ${unit}`;

function LoadingText({ children }) {
  return <p role="status" className="m-0 py-4 text-sm text-[var(--text-secondary)]">{children}</p>;
}

function RestockTable({ items }) {
  return (
    <div className="overflow-x-auto" role="region" tabIndex={0} aria-label="Tabel bahan yang perlu dipesan">
      <table className="custom-table w-full text-sm">
        <thead>
          <tr>
            <th scope="col">Bahan</th>
            <th scope="col" className="text-right">Sisa</th>
            <th scope="col" className="text-right">Minimum</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {items.slice(0, 8).map((item) => {
            const qty = Number(item.qty_resto || 0);
            return (
              <tr key={item.id}>
                <td className="font-semibold">{item.name}</td>
                <td className="whitespace-nowrap text-right font-semibold tabular-nums">{quantity(qty, item.unit)}</td>
                <td className="whitespace-nowrap text-right tabular-nums">{quantity(Number(item.min_stock ?? 15), item.unit)}</td>
                <td className={qty <= 0 ? 'text-[var(--danger-text)]' : 'text-[var(--warning-text)]'}>{qty <= 0 ? 'Habis' : 'Menipis'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function BranchOrdersTable({ orders }) {
  return (
    <div className="overflow-x-auto" role="region" tabIndex={0} aria-label="Tabel pesanan barang cabang">
      <table className="custom-table w-full text-sm">
        <thead>
          <tr>
            <th scope="col">No. PO</th>
            <th scope="col">Supplier</th>
            <th scope="col" className="text-right">Bahan</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {orders.slice(0, 6).map((order) => (
            <tr key={order.id}>
              <td className="font-semibold">{order.invoice_no}</td>
              <td>{order.supplier}</td>
              <td className="text-right tabular-nums">{(order.items || []).length}</td>
              <td><StatusPill status={order.workflow_status || order.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function stockHeadline(loading, lowCount) {
  if (loading) return { tone: 'neutral', title: 'Memeriksa stok…' };
  if (lowCount > 0) return { tone: 'warning', title: `${lowCount} bahan hampir habis` };
  return { tone: 'success', title: 'Stok bahan aman' };
}

export default function HeadBarDashboard({
  branchAssigned = true, branchLowStockItems, branchPos, incomingTransfers,
  loadingStock, loadingRoleData, navigate,
}) {
  if (!branchAssigned) {
    return (
      <div className="fade-in">
        <div className="glass-card p-5" data-tour="dash-role-banner">
          <SectionHeader title="Cabang belum ditetapkan" subtitle="Hubungi Owner untuk menetapkan cabang akun Head Bar Anda." />
        </div>
      </div>
    );
  }

  const lowCount = branchLowStockItems.length;
  const activePoCount = branchPos.filter((order) => isPoAwaitingWork(order) && !isPoRejected(order)).length;
  const roleValue = (count) => loadingRoleData ? 'Memuat…' : String(count);
  const showRestock = loadingStock || lowCount > 0;
  const showOrders = loadingRoleData || branchPos.length > 0;

  return (
    <div className="fade-in space-y-5">
      <div data-tour="dash-role-banner">
        <FocalActionBanner
          {...stockHeadline(loadingStock, lowCount)}
          primaryAction={{ label: 'Isi Stok Harian', icon: <ClipboardCheck size={15} aria-hidden="true" />, onClick: () => navigate(stockPath) }}
          secondaryActions={[{ label: 'Minta Barang', icon: <ArrowRightLeft size={14} aria-hidden="true" />, onClick: () => navigate(transferPath) }]}
        />
      </div>

      <div className="kpi-grid" data-tour="dash-role-kpi">
        <CalmKpiCard
          label="Kiriman di jalan"
          value={roleValue(incomingTransfers.length)}
          subtext="Dari gudang ke cabang"
          icon={<Truck size={19} />}
          onClick={() => navigate(transferPath)}
          actionHint="Lihat"
        />
        <CalmKpiCard
          label="Pesanan berjalan"
          value={roleValue(activePoCount)}
          subtext={loadingRoleData ? undefined : `${branchPos.length} pesanan tercatat`}
          icon={<ShoppingCart size={19} />}
          onClick={() => navigate(poPath)}
          actionHint="Lihat"
        />
      </div>

      {(showRestock || showOrders) && (
        <div className={`grid grid-cols-1 gap-5 ${showRestock && showOrders ? 'lg:grid-cols-2' : ''}`} data-tour="dash-role-panels">
          {showRestock && (
            <div className="glass-card p-5">
              <SectionHeader title="Perlu dipesan" />
              {loadingStock ? <LoadingText>Memuat stok cabang…</LoadingText> : <RestockTable items={branchLowStockItems} />}
            </div>
          )}
          {showOrders && (
            <div className="glass-card p-5">
              <SectionHeader title="Pesanan barang" />
              {loadingRoleData ? <LoadingText>Memuat pesanan cabang…</LoadingText> : <BranchOrdersTable orders={branchPos} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
