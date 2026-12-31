// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ signUp: vi.fn() }));
vi.mock('../../../lib/supabase', () => ({ supabase: { auth: { signUp: h.signUp }, rpc: vi.fn() } }));

import { staffAccounts } from '../staffAccounts';

const reg = () => staffAccounts.register({ name: 'Rani', email: 'rani@example.test', password: 'x'.repeat(12), token: 't-1' });

beforeEach(() => { h.signUp.mockReset(); });

describe('TP-4 pendaftaran lewat undangan saat batas akun paket tercapai', () => {
  it('bila Auth meneruskan penolakan paket, pesan jelas ditampilkan', async () => {
    h.signUp.mockResolvedValue({ data: { user: null }, error: { message: 'PLAN_LIMIT|users|3|3' } });
    await expect(reg()).rejects.toThrow('Batas akun aktif pada paket Anda (3) sudah tercapai. Hubungi admin Barventis untuk menaikkan paket.');
  });

  it('bila Auth menyamarkan galat trigger, pesan umum menyebut kemungkinan batas akun paket', async () => {
    h.signUp.mockResolvedValue({ data: { user: null }, error: { message: 'Database error saving new user' } });
    await expect(reg()).rejects.toThrow(/Periksa email, kata sandi, dan apakah undangan masih berlaku.*batas akun pada paket mungkin sudah tercapai/);
  });

  it('pendaftaran sukses tidak berubah', async () => {
    h.signUp.mockResolvedValue({ data: { user: { id: 'u1' }, session: { access_token: 'a' } }, error: null });
    await expect(reg()).resolves.toBe(true);
    h.signUp.mockResolvedValue({ data: { user: { id: 'u1' }, session: null }, error: null });
    await expect(reg()).resolves.toBe(false);
  });
});
