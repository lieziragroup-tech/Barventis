import React, { useEffect, useMemo, useState } from 'react';
import { Package, ShoppingBag, Truck, ClipboardCheck, Search, Eye } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { api } from '../../services/api';

const MONITOR_TABS = [
  { key: 'stok', label: 'Daily Inventory & Stok', icon: Package },
  { key: 'po', label: 'Pengadaan & PO', icon: ShoppingBag },
  { key: 'mutasi', label: 'Barang dari Gudang', icon: Truck },
  { key: 'opname', label: 'Hitung Stok', icon: ClipboardCheck }
];

// McCabe-safe pure helpers (V(G) <= 10)
export function formatRp(val) {
  return `Rp ${Math.round(Number(val) || 0).toLocaleString('id-ID')}`;
}

export function maskTransferRef(id) {
  const raw = String(id || '').replace(/[^a-zA-Z0-9]/g, '');
  return raw ? `TRF-${raw.slice(0, 6).toUpperCase()}` : 'TRF-000000';
}

export function summarizeMonitorStock(stockList = []) {
  let totalItems = 0;
  let lowStockCount = 0;
  let totalValuation = 0;
  for (const m of stockList) {
    totalItems++;
    const resto = Number(m.qty_resto) || 0;
    const central = Number(m.qty_central) || 0;
    const min = Number(m.min_stock) || 0;
    const price = Number(m.new_price) > 0 ? Number(m.new_price) : (Number(m.price) || 0);
    if (resto <= min) lowStockCount++;
    totalValuation += (resto + central) * price;
  }
  return { totalItems, lowStockCount, totalValuation };
}

export function filterReadOnlyStock(stockList = [], query = '', onlyLow = false) {
  const q = String(query || '').trim().toLowerCase();
  return stockList.filter((m) => {
    const matchText = !q || String(m.name || '').toLowerCase().includes(q) || String(m.category || '').toLowerCase().includes(q);
    const matchLow = !onlyLow || (Number(m.qty_resto) || 0) <= (Number(m.min_stock) || 0);
    return matchText && matchLow;
  });
}

function StockReadOnlyRow({ item }) {
  const resto = Number(item.qty_resto) || 0;
  const central = Number(item.qty_central) || 0;
  const isLow = resto <= (Number(item.min_stock) || 0);
  const price = Number(item.new_price) > 0 ? Number(item.new_price) : (Number(item.price) || 0);
  return (
    <tr className="border-b border-[var(--border)]/60">
      <td className="py-3 pr-4 font-semibold text-[var(--text-primary)]">{item.name}</td>
      <td className="py-3 pr-4 text-[var(--text-secondary)]">{item.category || '-'}</td>
      <td className="py-3 pr-4 text-right tabular-nums">{resto} {item.unit}</td>
      <td className="py-3 pr-4 text-right tabular-nums">{central} {item.unit}</td>
      <td className="py-3 pr-4">
        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${isLow ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
          {isLow ? 'Menipis' : 'Aman'}
        </span>
      </td>
      <td className="py-3 text-right font-semibold tabular-nums">{formatRp((resto + central) * price)}</td>
    </tr>
  );
}

function StockReadOnlyView({ stock }) {
  const [query, setQuery] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const summary = useMemo(() => summarizeMonitorStock(stock), [stock]);
  const rows = useMemo(() => filterReadOnlyStock(stock, query, onlyLow).slice(0, 50), [stock, query, onlyLow]);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="glass-card p-5">
          <div className="text-sm text-[var(--text-muted)] font-semibold">Total Bahan Aktif</div>
          <div className="text-2xl font-extrabold text-[var(--text-primary)] mt-1.5 tabular-nums">{summary.totalItems} item</div>
        </div>
        <div className="glass-card p-5">
          <div className="text-sm text-[var(--text-muted)] font-semibold">Stok Menipis (Resto)</div>
          <div className="text-2xl font-extrabold text-amber-700 mt-1.5 tabular-nums">{summary.lowStockCount} item</div>
        </div>
        <div className="glass-card p-5">
          <div className="text-sm text-[var(--text-muted)] font-semibold">Estimasi Valuasi Stok</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1.5 tabular-nums">{formatRp(summary.totalValuation)}</div>
        </div>
      </div>

      <div className="glass-card p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              className="form-control text-sm pl-10"
              style={{ minHeight: '42px' }}
              placeholder="Cari nama bahan atau kategori..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyLow(prev => !prev)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold border cursor-pointer min-h-[42px] ${
              onlyLow ? 'bg-amber-50 border-amber-300 text-amber-800' : 'bg-white border-[var(--border)] text-[var(--text-secondary)]'
            }`}
          >
            {onlyLow ? 'Menampilkan Stok Menipis' : 'Filter: Stok Menipis Saja'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] text-left text-[var(--text-muted)]">
                <th className="py-3 pr-4">Bahan Baku</th>
                <th className="py-3 pr-4">Kategori</th>
                <th className="py-3 pr-4 text-right">Stok Resto</th>
                <th className="py-3 pr-4 text-right">Stok Central</th>
                <th className="py-3 pr-4">Status</th>
                <th className="py-3 text-right">Valuasi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => <StockReadOnlyRow key={m.id} item={m} />)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function PoReadOnlyView({ invoices }) {
  const list = invoices.slice(0, 40);
  const totalSpend = list.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0);
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="glass-card p-5">
          <div className="text-sm text-[var(--text-muted)] font-semibold">Total PO Tercatat</div>
          <div className="text-2xl font-extrabold text-[var(--text-primary)] mt-1.5 tabular-nums">{invoices.length} PO</div>
        </div>
        <div className="glass-card p-5">
          <div className="text-sm text-[var(--text-muted)] font-semibold">Akumulasi Nilai PO (40 Terbaru)</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1.5 tabular-nums">{formatRp(totalSpend)}</div>
        </div>
      </div>
      <div className="glass-card p-5 overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-left text-[var(--text-muted)]">
              <th className="py-3 pr-4">No. PO</th>
              <th className="py-3 pr-4">Tanggal</th>
              <th className="py-3 pr-4">Supplier</th>
              <th className="py-3 pr-4">Tujuan</th>
              <th className="py-3 pr-4">Status</th>
              <th className="py-3 text-right">Total Nilai</th>
            </tr>
          </thead>
          <tbody>
            {list.map((inv) => (
              <tr key={inv.id} className="border-b border-[var(--border)]/60">
                <td className="py-3 pr-4 font-semibold text-[var(--text-primary)]">{inv.invoice_no || `#${inv.id}`}</td>
                <td className="py-3 pr-4 text-[var(--text-secondary)]">{inv.date || '-'}</td>
                <td className="py-3 pr-4">{inv.supplier || '-'}</td>
                <td className="py-3 pr-4">{inv.location || 'RESTO'}</td>
                <td className="py-3 pr-4 font-semibold">{inv.workflow_status || inv.status || '-'}</td>
                <td className="py-3 text-right font-semibold tabular-nums">{formatRp(inv.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TransferReadOnlyView({ transfers }) {
  const list = transfers.slice(0, 40);
  return (
    <div className="glass-card p-5 overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-[var(--border)] text-left text-[var(--text-muted)]">
            <th className="py-3 pr-4">No. Ref</th>
            <th className="py-3 pr-4">Tanggal</th>
            <th className="py-3 pr-4">Bahan Baku</th>
            <th className="py-3 pr-4">Kuantitas</th>
            <th className="py-3">Catatan</th>
          </tr>
        </thead>
        <tbody>
          {list.length === 0 ? (
            <tr><td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">Belum ada riwayat Barang dari Gudang.</td></tr>
          ) : list.map((t) => (
            <tr key={t.id} className="border-b border-[var(--border)]/60">
              <td className="py-3 pr-4 font-mono text-xs">{maskTransferRef(t.id)}</td>
              <td className="py-3 pr-4 text-[var(--text-secondary)]">{t.date || '-'}</td>
              <td className="py-3 pr-4 font-semibold">{t.material_name || t.materials?.name || '-'}</td>
              <td className="py-3 pr-4 tabular-nums">{Math.abs(Number(t.qty) || 0)} {t.unit || t.materials?.unit || ''}</td>
              <td className="py-3 text-[var(--text-secondary)]">{t.notes || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OpnameReadOnlyView({ opnames }) {
  const list = opnames.slice(0, 20);
  return (
    <div className="glass-card p-5 overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-[var(--border)] text-left text-[var(--text-muted)]">
            <th className="py-3 pr-4">Periode</th>
            <th className="py-3 pr-4">Lokasi</th>
            <th className="py-3 pr-4">Status</th>
            <th className="py-3">Terakhir Diperbarui</th>
          </tr>
        </thead>
        <tbody>
          {list.length === 0 ? (
            <tr><td colSpan={4} className="py-8 text-center text-[var(--text-muted)]">Belum ada hasil Hitung Stok tercatat.</td></tr>
          ) : list.map((op) => (
            <tr key={op.id} className="border-b border-[var(--border)]/60">
              <td className="py-3 pr-4 font-semibold">{op.period_year}-{String(op.period_month || '').padStart(2, '0')}</td>
              <td className="py-3 pr-4">{op.location || 'RESTO'}</td>
              <td className="py-3 pr-4 font-semibold">{op.status || '-'}</td>
              <td className="py-3 text-[var(--text-secondary)]">{String(op.updated_at || op.created_at || '-').slice(0, 10)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function fetchOwnerMonitorSnapshot() {
  const opnameCall = typeof api.getStockOpnames === 'function' ? api.getStockOpnames() : Promise.resolve([]);
  const [invs, trfs, ops] = await Promise.all([
    api.getInvoices().catch(() => []),
    api.getTransfers().catch(() => []),
    opnameCall.catch(() => [])
  ]);
  return {
    invoices: Array.isArray(invs) ? invs : [],
    transfers: Array.isArray(trfs) ? trfs : [],
    opnames: Array.isArray(ops) ? ops : []
  };
}

export default function OwnerMonitorHub() {
  const { stock } = useData();
  const [activeTab, setActiveTab] = useState('stok');
  const [invoices, setInvoices] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [opnames, setOpnames] = useState([]);

  useEffect(() => {
    let mounted = true;
    fetchOwnerMonitorSnapshot().then((snap) => {
      if (!mounted) return;
      setInvoices(snap.invoices);
      setTransfers(snap.transfers);
      setOpnames(snap.opnames);
    });
    return () => { mounted = false; };
  }, []);

  return (
    <div className="fade-in flex flex-col gap-5">
      <div className="glass-card px-5 py-3.5 flex items-center gap-2.5 text-sm font-semibold text-[var(--text-secondary)]">
        <Eye size={17} className="text-[var(--accent)] shrink-0" />
        <span>Mode Pantau Owner (Baca Saja) — bila ada koreksi stok atau setup, cukup instruksikan Head Bar.</span>
      </div>

      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border)] w-fit max-w-full overflow-x-auto">
        {MONITOR_TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-4 py-2.5 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer border-0 whitespace-nowrap ${
                active ? 'bg-white text-[var(--accent)] shadow-xs' : 'bg-transparent text-[var(--text-secondary)]'
              }`}
            >
              <Icon size={16} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'stok' && <StockReadOnlyView stock={stock || []} />}
      {activeTab === 'po' && <PoReadOnlyView invoices={invoices} />}
      {activeTab === 'mutasi' && <TransferReadOnlyView transfers={transfers} />}
      {activeTab === 'opname' && <OpnameReadOnlyView opnames={opnames} />}
    </div>
  );
}
