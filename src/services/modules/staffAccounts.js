import { supabase } from '../../lib/supabase';
import { parsePlanError, planErrorMessage } from '../planErrors';

export const OPERATIONAL_ROLES = ['Head Bar', 'Bar', 'Central', 'Purchasing'];

export function eligibleBranches(branches, role) {
  return branches.filter(branch => branch.is_active === true && (
    role === 'Purchasing' || Boolean(branch.is_central) === (role === 'Central')
  ));
}

async function staffRpc(name, params) {
  const { data, error } = await supabase.rpc(name, params);
  if (error) {
    const message = error.code === 'PGRST202'
      ? 'Fitur Kelola Akun belum tersedia. Terapkan migrasi akun terlebih dahulu.'
      : error.message;
    throw new Error(message || 'Aksi pengelolaan akun gagal.');
  }
  return data;
}

export const staffAccounts = {
  list: () => staffRpc('list_managed_staff_v19'),
  listInvites: () => staffRpc('list_managed_staff_invites_v19'),
  invite: ({ email, role, branchId }) => staffRpc('create_managed_staff_invite_v19', {
    p_email: email, p_role: role, p_branch_id: branchId,
  }),
  save: ({ id, role, branchId, isActive }) => staffRpc('update_managed_staff_v19', {
    p_user_id: id, p_role: role, p_branch_id: branchId, p_is_active: isActive,
  }),
  inspectInvite: token => staffRpc('inspect_managed_staff_invite_v19', { p_token: token }),
  async register({ name, email, password, token }) {
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: {
        data: { name, managed_staff_invite_token: token },
        emailRedirectTo: new URL('/login', window.location.origin).href,
      },
    });
    if (error || !data?.user) {
      // Bila Auth meneruskan penolakan paket, tampilkan penjelasannya. Auth sering menyamarkan galat trigger sebagai
      // "Database error saving new user"; karena itu pesan umum menyebut kemungkinan batas akun paket (UNKNOWN penyebab pastinya).
      const plan = parsePlanError(error);
      if (plan) throw new Error(planErrorMessage(plan));
      throw new Error('Pendaftaran gagal. Periksa email, kata sandi, dan apakah undangan masih berlaku. Bila semuanya sudah benar, hubungi pemilik restoran: batas akun pada paket mungkin sudah tercapai.');
    }
    return Boolean(data.session);
  },
};
