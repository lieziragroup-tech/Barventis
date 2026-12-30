// Server memotong setiap respons di 1.000 baris (max rows PostgREST) TANPA error.
// Setiap pembacaan yang dijumlahkan atau harus lengkap wajib lewat fungsi ini.
export const SERVER_PAGE_SIZE = 1000;

/**
 * @param query query supabase (select atau rpc) tanpa range/limit; dijalankan ulang per halaman
 * @param orderBy kolom yang bersama-sama unik; ditambahkan sebagai urutan terakhir agar halaman stabil
 * @returns {{ data: any[] | null, error: any }} bentuk yang sama dengan respons supabase
 */
export async function fetchAllRows(query, orderBy = ['id']) {
  let ordered = query;
  for (const column of orderBy) ordered = ordered.order(column, { ascending: true });
  const rows = [];
  for (let from = 0; ; from += SERVER_PAGE_SIZE) {
    const { data, error } = await ordered.range(from, from + SERVER_PAGE_SIZE - 1);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < SERVER_PAGE_SIZE) return { data: rows, error: null };
  }
}
