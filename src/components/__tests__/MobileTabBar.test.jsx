// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MobileTabBar from '../MobileTabBar';
import { getSidebarGroupsForRole } from '../../config/sidebarMenuConfig';

afterEach(() => cleanup());

function renderBar(roleArgs, url = '/dashboard', props = {}) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <MobileTabBar groups={getSidebarGroupsForRole(roleArgs)} onOpenMenu={props.onOpenMenu || (() => {})} isMenuOpen={false} />
    </MemoryRouter>,
  );
  const nav = screen.getByRole('navigation', { name: 'Navigasi Cepat Mobile' });
  return { nav, link: (name) => within(nav).getByRole('link', { name }), menu: within(nav).getByRole('button', { name: 'Buka Menu Sidebar' }) };
}

const purchasing = { role: 'Purchasing' };

describe('MobileTabBar', () => {
  it('menampilkan empat tujuan dengan tautan yang sama seperti sidebar, lalu tombol Menu', () => {
    const { nav, menu } = renderBar(purchasing);
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Beranda', '/dashboard'],
      ['Daftar PO', '/dashboard/procurement?tab=invoicing'],
      ['Supplier', '/dashboard/procurement?tab=supplier'],
      ['Rekap', '/dashboard/procurement?tab=rekap'],
    ]);
    expect(menu.textContent).toBe('Menu');
  });

  it('tombol Menu membuka sidebar', () => {
    const onOpenMenu = vi.fn();
    const { menu } = renderBar(purchasing, '/dashboard', { onOpenMenu });
    fireEvent.click(menu);
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
  });

  it('hanya tujuan yang sedang dibuka yang ditandai', () => {
    const { nav, link, menu } = renderBar(purchasing, '/dashboard/procurement?tab=rekap');
    expect(within(nav).getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page')).toEqual([link('Rekap')]);
    expect(menu.getAttribute('data-active')).toBeNull();
  });

  it('halaman yang dibuka dari sidebar menandai tombol Menu', () => {
    const { nav, menu } = renderBar({ role: 'Bar', isHeadBarUser: true }, '/dashboard/opname-assets');
    expect(within(nav).queryAllByRole('link', { current: 'page' })).toEqual([]);
    expect(menu.getAttribute('data-active')).toBe('true');
  });

  it('menyediakan penanda untuk tur panduan', () => {
    const { link } = renderBar(purchasing);
    expect(link('Supplier').getAttribute('data-tour')).toBe('mob-marketlist');
    expect(link('Rekap').getAttribute('data-tour')).toBe('mob-pembelian');
    expect(link('Daftar PO').getAttribute('data-tour')).toBe('mob-invoicing');
  });
});
