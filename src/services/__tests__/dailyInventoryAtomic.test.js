import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { rpc, from }, isAdminRole: () => false }));

describe('TC-INV-029 Daily Inventory RPC', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.setSessionData('tenant-a', 'operator-a', null, null, null, false, 'branch-a', 'Bar');
  });

  const save = (closing = true) =>
    api.saveDailyInventory('2026-12-11', [{ material_id: 1 }], closing, 'operator-a', 'RESTO', 'branch-a');

  it('reports a generated-column failure without issuing table writes', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '428C9', message: 'cannot insert a non-DEFAULT value into column "terpakai_qty"' },
    });
    await expect(save()).rejects.toThrow('terpakai_qty');
    expect(rpc).toHaveBeenCalledExactlyOnceWith('save_daily_inventory_atomic_v14', expect.objectContaining({
      p_branch_id: 'branch-a',
      p_is_closing: true,
    }));
    expect(from).not.toHaveBeenCalled();
  });

  it.each([
    [null],
    [{ inventory_id: 42, branch_id: 'branch-a', status: 'draft' }],
    [{ inventory_id: 42, branch_id: 'branch-b', status: 'verified' }],
  ])('rejects an unconfirmed closing response (%j)', async (data) => {
    rpc.mockResolvedValue({ data, error: null });
    await expect(save()).rejects.toThrow('tidak dapat dikonfirmasi');
    expect(from).not.toHaveBeenCalled();
  });

  it.each([[false, 'draft'], [true, 'verified']])('accepts the committed %s / %s response', async (closing, status) => {
    const data = { inventory_id: 42, branch_id: 'branch-a', status };
    rpc.mockResolvedValue({ data, error: null });
    await expect(save(closing)).resolves.toEqual(data);
  });
});

it('menolak tanggal setelah hari ini sebelum memanggil server', async () => {
  await expect(api.saveDailyInventory('2099-01-01', [], true, 'operator-a', 'RESTO', 'branch-a'))
    .rejects.toThrow('tidak boleh melewati hari ini');
});
