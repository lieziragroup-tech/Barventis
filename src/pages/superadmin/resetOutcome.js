/**
 * Menerjemahkan hasil RPC approve_tenant_reset ke pesan untuk Superadmin.
 *
 * Kontrak yang dipakai database saat ini: { id, status: 'COMPLETED' | 'REJECTED' } tanpa hitungan baris.
 * Kontrak lama: { status: 'executed', result: { tabel: jumlahBaris } }. Keduanya diterima.
 */
export function describeResetOutcome(result, tenantLabel) {
  const status = String(result?.status || '').toLowerCase();
  if (status !== 'executed' && status !== 'completed') {
    return {
      ok: false,
      message: `Reset untuk "${tenantLabel}" GAGAL dieksekusi: ${result?.error || 'unknown error'}`,
    };
  }

  const counts = result?.result && typeof result.result === 'object' ? result.result : null;
  if (!counts) {
    return { ok: true, message: `Reset untuk "${tenantLabel}" berhasil dieksekusi.` };
  }

  const parts = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([table, count]) => `${table}: ${count}`);
  return {
    ok: true,
    message: parts.length > 0
      ? `Reset untuk "${tenantLabel}" berhasil dieksekusi. Baris terhapus — ${parts.join(', ')}.`
      : `Reset untuk "${tenantLabel}" dieksekusi, tapi tidak ada baris yang terhapus (data mungkin sudah kosong).`,
  };
}
