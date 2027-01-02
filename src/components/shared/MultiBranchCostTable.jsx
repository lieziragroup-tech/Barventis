import { formatIDR } from '../../services/costUtils';

const MUTED = { color: 'var(--text-secondary)' };
const ratioColor = (ratio, backcalculated) => {
  if (ratio === null) return 'var(--text-secondary)';
  if (ratio > 30) return 'var(--danger)';
  return ratio > 27 || backcalculated ? 'var(--warning-text)' : 'var(--success)';
};
const hppText = (row) => {
  if (row.hpp_status === 'failed') return 'Gagal dimuat';
  return row.hpp === null ? 'Belum bisa dihitung' : formatIDR(row.hpp);
};
const ratioText = (row) => {
  if (row.hpp_ratio !== null) return `${row.hpp_ratio.toFixed(2)}%`;
  return row.hpp_status === 'ok' ? 'Belum ada penjualan' : '-';
};
// Jumlah hanya ditulis bila semua cabang punya angka; jumlah sebagian akan terbaca sebagai total.
const sumAll = (rows, key) => (rows.some(row => row[key] === null) ? null : rows.reduce((sum, row) => sum + row[key], 0));

export default function MultiBranchCostTable({ rows, loading, onSelect }) {
  const totals = { sales: sumAll(rows, 'sales'), hpp: sumAll(rows, 'hpp'), stock: sumAll(rows, 'closing_stock') };
  const totalRatio = totals.hpp !== null && totals.sales > 0 ? (totals.hpp / totals.sales) * 100 : null;
  const estimated = rows.some(row => row.hpp !== null && row.hpp_estimated);

  return (
    <div className="glass-card p-5 mb-6">
      <h3 className="text-base font-bold text-[var(--text-primary)] m-0">Perbandingan Biaya Bahan Cabang</h3>
      <p className="text-xs text-[var(--text-secondary)] m-0 mt-0.5 mb-3">Rumusnya sama dengan halaman tiap cabang. Pilih nama cabang untuk melihat rinciannya.</p>
      {loading ? (
        <div className="py-8 text-center text-xs text-[var(--text-muted)]">Memuat ringkasan cabang...</div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-xs text-[var(--text-secondary)]">Ringkasan cabang belum bisa dimuat. Muat ulang halaman untuk mencoba lagi.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="custom-table w-full text-xs" data-testid="multi-branch-cost">
            <thead>
              <tr>
                <th>Cabang</th>
                <th>Tipe</th>
                <th className="text-right">Penjualan POS</th>
                <th className="text-right">HPP Aktual</th>
                <th className="text-right">Rasio Biaya %</th>
                <th className="text-right">Stok Akhir</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.branch_id}>
                  <td>
                    <button
                      type="button"
                      onClick={() => onSelect(row.branch_id)}
                      style={{ background: 'none', border: 0, padding: '4px 0', font: 'inherit', fontWeight: 700, color: 'var(--accent)', cursor: 'pointer', textAlign: 'left' }}
                    >
                      {row.branch_name}
                    </button>
                  </td>
                  <td style={MUTED}>{row.is_central ? 'Central' : 'Outlet'}</td>
                  <td className="text-right tabular-nums">{row.sales === null ? '-' : formatIDR(row.sales)}</td>
                  <td className="text-right tabular-nums" style={row.hpp === null ? MUTED : undefined}>
                    {hppText(row)}{row.hpp !== null && row.hpp_estimated && <span style={{ color: 'var(--warning-text)' }}> (perkiraan)</span>}
                  </td>
                  <td className="text-right tabular-nums font-bold" style={{ color: ratioColor(row.hpp_ratio, row.opening_backcalculated) }}>{ratioText(row)}</td>
                  <td className="text-right tabular-nums">{row.closing_stock === null ? <span style={MUTED}>{row.hpp_status === 'failed' ? '-' : 'Belum dihitung'}</span> : formatIDR(row.closing_stock)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold bg-[var(--bg-secondary)] border-t-2 border-[var(--border)]" data-testid="multi-branch-total">
                <td colSpan={2}>Total {rows.length} cabang</td>
                <td className="text-right tabular-nums">{totals.sales === null ? '-' : formatIDR(totals.sales)}</td>
                <td className="text-right tabular-nums">{totals.hpp === null ? 'Belum lengkap' : formatIDR(totals.hpp)}{totals.hpp !== null && estimated && ' (perkiraan)'}</td>
                <td className="text-right tabular-nums" style={{ color: ratioColor(totalRatio, rows.some(row => row.opening_backcalculated)) }}>{totalRatio === null ? '-' : `${totalRatio.toFixed(2)}%`}</td>
                <td className="text-right tabular-nums">{totals.stock === null ? 'Belum lengkap' : formatIDR(totals.stock)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
