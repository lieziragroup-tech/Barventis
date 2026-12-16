const quantity = (value) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 8 }).format(Number(value));

export default function SavedPrepResult({ result, payload, showCost }) {
  if (!result) return null;

  return (
    <section role="status" className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 space-y-2">
      <h3 className="text-sm font-bold">Batch {result.batch_number} tersimpan</h3>
      <p>Bahan asal {quantity(payload.source_qty)} {payload.source_unit}. Stok keluar {quantity(result.source_stock_qty)} {result.source_stock_unit}.</p>
      <ul className="list-disc pl-5">
        {result.outputs.map(output => {
          const measured = payload.outputs.find(item => item.material_id === Number(output.material_id)
            || (item.new_material_name && item.new_material_name === output.material_name));
          return (
            <li key={output.material_id}>
              {output.material_name || `Bahan #${output.material_id}`}: {measured && `${quantity(measured.qty)} ${measured.unit} · `}
              stok masuk {quantity(output.stock_qty)} {output.stock_unit}
              {showCost && output.unit_cost != null && ` · HPP Rp ${quantity(output.unit_cost)} / ${output.stock_unit}`}
            </li>
          );
        })}
      </ul>
      <p>Ampas {quantity(result.residue_qty ?? 0)} {result.residue_unit || payload.residue_unit}.</p>
      {result.yield_pct == null
        ? <p>Rendemen tidak tersedia untuk ukuran ini.</p>
        : <p>Rendemen {quantity(result.yield_pct)}%.</p>}
    </section>
  );
}
