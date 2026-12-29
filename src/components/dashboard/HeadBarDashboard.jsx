import { ClipboardCheck, FileText, GlassWater, Scissors } from 'lucide-react';
import { isPoAwaitingWork, isPoRejected } from '../../services/modules/poWorkflowStatus';
import { StatusPill } from './DashboardPrimitives';
import { DashboardAction, DashboardMessage, DashboardMetricStrip, DashboardPanel, DashboardWorkspace } from './DashboardWorkspace';

const stockPath = '/dashboard/daily-inventory';
const transferPath = '/dashboard/transfer';
const poPath = '/dashboard/procurement?tab=invoicing';
const reportPath = '/dashboard/excel-berita-acara';
const stockQuantityFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 });

function RestockTable({ items }) {
  return (
    <div className="dashboard-table-area" role="region" tabIndex={0} aria-label="Tabel bahan di bawah stok minimum">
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
            const min = Number(item.min_stock ?? 15);
            return (
              <tr key={item.id}>
                <td className="font-semibold">{item.name}</td>
                <td className="text-right font-semibold dashboard-table-quantity">{stockQuantityFormatter.format(qty)} {item.unit}</td>
                <td className="text-right dashboard-table-quantity">{stockQuantityFormatter.format(min)} {item.unit}</td>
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
    <div className="dashboard-table-area" role="region" tabIndex={0} aria-label="Tabel PO cabang">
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
              <td className="text-right dashboard-table-quantity">{(order.items || []).length}</td>
              <td><StatusPill status={order.workflow_status || order.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function HeadBarDashboard({
  activeBranchName, branchAssigned = true, branchStockItems, branchLowStockItems, branchPos, incomingTransfers,
  loadingStock, loadingRoleData, navigate,
}) {
  if (!branchAssigned) {
    return (
      <DashboardWorkspace title="Operasional Bar" tour>
        <DashboardPanel title="Cabang belum ditetapkan">
          <DashboardMessage>Hubungi Owner untuk menetapkan cabang akun Head Bar Anda.</DashboardMessage>
        </DashboardPanel>
      </DashboardWorkspace>
    );
  }

  const lowCount = branchLowStockItems.length;
  const activePoCount = branchPos.filter(
    (order) => isPoAwaitingWork(order) && !isPoRejected(order),
  ).length;
  const pendingTransferCount = incomingTransfers.length;
  const stockValue = (count) => loadingStock ? 'Memuat…' : String(count);
  const roleValue = (count) => loadingRoleData ? 'Memuat…' : String(count);
  const metrics = [
    { label: 'Bahan stok kritis', value: stockValue(lowCount), detail: 'Di bawah batas minimum', tone: !loadingStock && lowCount ? 'negative' : 'neutral', onClick: () => navigate(stockPath) },
    { label: 'Bahan aktif', value: stockValue(branchStockItems.length), detail: 'Terdaftar di cabang' },
    { label: 'Kiriman masuk aktif', value: roleValue(pendingTransferCount), detail: 'Mutasi menuju cabang', onClick: () => navigate(transferPath) },
    { label: 'PO aktif', value: roleValue(activePoCount), detail: loadingRoleData ? undefined : `${branchPos.length} PO tercatat`, onClick: () => navigate(poPath) },
  ];

  return (
    <DashboardWorkspace
      title="Operasional Bar"
      context={activeBranchName && `Cabang ${activeBranchName}`}
      tour
      actions={
        <>
          <DashboardAction primary onClick={() => navigate(stockPath)}><ClipboardCheck size={18} aria-hidden="true" /> Input Stok Harian</DashboardAction>
          <DashboardAction onClick={() => navigate(transferPath)}>Minta Barang</DashboardAction>
        </>
      }
    >
      <DashboardMetricStrip label="Ringkasan Head Bar" metrics={metrics} tour />
      <div className="dashboard-split" data-tour="dash-role-panels">
        <DashboardPanel title="Prioritas isi ulang" action={<DashboardAction onClick={() => navigate(transferPath)}>Ajukan Mutasi</DashboardAction>}>
          {loadingStock && <DashboardMessage loading>Memuat stok cabang…</DashboardMessage>}
          {!loadingStock && lowCount === 0 && <DashboardMessage>Belum ada bahan di bawah batas minimum.</DashboardMessage>}
          {!loadingStock && lowCount > 0 && <RestockTable items={branchLowStockItems} />}
        </DashboardPanel>
        <DashboardPanel title="Purchase Order cabang" action={<DashboardAction onClick={() => navigate(poPath)}>Semua PO</DashboardAction>}>
          {loadingRoleData && <DashboardMessage loading>Memuat PO cabang…</DashboardMessage>}
          {!loadingRoleData && branchPos.length === 0 && <DashboardMessage>Belum ada PO cabang yang tercatat.</DashboardMessage>}
          {!loadingRoleData && branchPos.length > 0 && <BranchOrdersTable orders={branchPos} />}
        </DashboardPanel>
      </div>
      <DashboardPanel title="Pencatatan dan laporan Bar">
        <nav className="dashboard-shortcuts" aria-label="Pencatatan dan laporan Bar">
          <DashboardAction onClick={() => navigate('/dashboard/excel-so-glass-tool')}><GlassWater size={17} aria-hidden="true" /> Opname Gelas dan Alat</DashboardAction>
          <DashboardAction onClick={() => navigate('/dashboard/olah-bahan')}><Scissors size={17} aria-hidden="true" /> Cutting Portion</DashboardAction>
          <DashboardAction onClick={() => navigate(reportPath)}><FileText size={17} aria-hidden="true" /> Berita Acara</DashboardAction>
        </nav>
      </DashboardPanel>
    </DashboardWorkspace>
  );
}