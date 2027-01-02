// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import MultiBranchCostTable from '../MultiBranchCostTable';

afterEach(cleanup);
const ok = { branch_id: 'a', branch_name: 'BSD', is_central: false, sales: 20000, hpp: 4000, hpp_ratio: 20, hpp_status: 'ok', hpp_estimated: false, closing_stock: 1000 };
const missing = { ...ok, branch_id: 'b', branch_name: 'Kasuna', hpp: null, hpp_ratio: null, hpp_status: 'missing', closing_stock: null };
const total = () => screen.getByTestId('multi-branch-total').textContent.replace(/\s/g, ' ');

it('menjumlah bila semua cabang punya angka', () => {
  render(<MultiBranchCostTable rows={[ok, { ...ok, branch_id: 'c', hpp: 6000, hpp_ratio: 30 }]} onSelect={() => {}} />);
  expect(total()).toMatch(/40\.000.*10\.000.*25\.00%.*2\.000/);
});

it('tidak menulis total atau persentase bila ada cabang yang belum dihitung', () => {
  const onSelect = vi.fn();
  render(<MultiBranchCostTable rows={[ok, missing]} onSelect={onSelect} />);
  expect(screen.getByText('Belum bisa dihitung')).toBeTruthy();
  expect(screen.getByText('Belum dihitung')).toBeTruthy();
  expect(total()).toContain('Belum lengkap');
  expect(total()).not.toContain('%');
  fireEvent.click(screen.getByRole('button', { name: 'Kasuna' }));
  expect(onSelect).toHaveBeenCalledWith('b');
});
