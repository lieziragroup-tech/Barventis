// Impor berulang bisa meninggalkan beberapa opname untuk periode dan lokasi yang sama, sebagian tanpa item.
// Daftar yang masuk sudah urut dari yang terbaru.

/** Cost Control: opname berisi yang terbaru per lokasi. Opname tanpa item dilewati. */
export function latestFilledPerLocation(opnames, items) {
  const filled = new Set((items || []).map(item => item.opname_id));
  const picked = {};
  for (const opname of opnames || []) {
    const location = opname.location || 'RESTO';
    if (filled.has(opname.id) && !picked[location]) picked[location] = opname;
  }
  return Object.values(picked);
}

/** Laporan Barista: APPROVED yang berisi, lalu yang berisi, lalu baris terbaru apa adanya. */
export function pickOpnameForReport(opnames) {
  const filled = (opnames || []).filter(opname => opname.stock_opname_items?.length);
  return filled.find(opname => opname.status === 'APPROVED') || filled[0] || opnames?.[0] || null;
}
