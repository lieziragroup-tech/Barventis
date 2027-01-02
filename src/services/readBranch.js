import { supabase } from '../lib/supabase';

/**
 * Baca tabel bercabang untuk cabang tertentu. supabase.from() selalu menempelkan cabang aktif, sehingga
 * membaca cabang lain menghasilkan data kosong tanpa error. unscopedFrom() menolak pengguna non-admin.
 * Pemanggil tetap wajib menambahkan .eq('branch_id', branchId).
 */
export function readBranch(table, branchId) {
  const active = typeof window !== 'undefined' ? window.__activeBranchId : null;
  return branchId && active && branchId !== active ? supabase.unscopedFrom(table) : supabase.from(table);
}
