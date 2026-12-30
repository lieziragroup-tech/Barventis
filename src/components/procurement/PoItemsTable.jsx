import { formatIDR } from '../../services/costUtils';

/** Daftar barang di detail PO. Sesudah PO diperiksa, angka pesanan ditulis di bawah jumlah datang bila berbeda. */
export default function PoItemsTable({ items, canSeePoPrices }) {
  const list = items || [];
  const checked = list.some((item) => item.ordered_qty != null);
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="custom-table" style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
        <thead>
          <tr>
            <th style={{ padding: '10px 12px' }}>#</th>
            <th>Nama Bahan</th>
            <th style={{ textAlign: 'right' }}>{checked ? 'Datang' : 'Qty'}</th>
            <th>Unit</th>
            {canSeePoPrices && <th style={{ textAlign: 'right' }}>Harga Satuan</th>}
            {canSeePoPrices && <th style={{ textAlign: 'right', paddingRight: '12px' }}>Subtotal</th>}
          </tr>
        </thead>
        <tbody>
          {list.map((item, i) => {
            const differs = item.ordered_qty != null && Number(item.ordered_qty) !== Number(item.qty);
            return (
              <tr key={i}>
                <td style={{ padding: '10px 12px', color: 'var(--text-muted)' }}>{i + 1}</td>
                <td style={{ fontWeight: 600 }}>{item.item_name}</td>
                <td style={{ textAlign: 'right', fontWeight: 600 }}>
                  {differs && Number(item.qty) === 0 ? 'Tidak datang' : item.qty}
                  {differs && ' '}
                  {differs && <span style={{ display: 'block', whiteSpace: 'nowrap', fontSize: '0.75rem', fontWeight: 500, color: '#b45309' }}>dipesan {item.ordered_qty}</span>}
                </td>
                <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{item.unit || 'pck'}</td>
                {canSeePoPrices && <td style={{ textAlign: 'right', fontSize: '0.85rem' }}>{formatIDR(item.unit_price)}</td>}
                {canSeePoPrices && <td style={{ textAlign: 'right', fontWeight: 700, paddingRight: '12px' }}>{formatIDR(item.qty * item.unit_price)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
