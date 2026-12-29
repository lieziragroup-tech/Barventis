import { Link, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { findActiveNavItem, getNavTourSlug, getTabBarItems } from '../config/sidebarMenuConfig';

// Footer ponsel (< 768 px): tinggi 56 px, ikon 22 px, satu warna aksen untuk yang aktif.
// Aktif ditandai bidang di balik ikon dan warna, jadi tidak bergantung pada warna saja. Tebal huruf sengaja
// sama supaya lebar label tidak berubah saat aktif (versi tebal memotong "Stok Gudang" di layar 360 px).
// Ukuran ditulis dalam px karena font dasar di ponsel 15 px, sehingga satuan rem menyusut.
const itemClass = 'flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 text-[12px] max-[359px]:text-[11px] font-medium leading-4 no-underline outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]';
const toneClass = (active) => (active ? 'text-[var(--accent-text)]' : 'text-[var(--text-secondary)]');

function TabContent({ icon: Icon, label, active }) {
  return (
    <>
      <span className={`flex h-[28px] w-[48px] items-center justify-center rounded-full ${active ? 'bg-[var(--accent)]/12' : ''}`}>
        <Icon size={22} strokeWidth={1.9} aria-hidden="true" />
      </span>
      <span className="max-w-full truncate">{label}</span>
    </>
  );
}

export default function MobileTabBar({ groups, onOpenMenu, isMenuOpen }) {
  const { pathname, search } = useLocation();
  const tabs = getTabBarItems(groups);
  const activeItem = findActiveNavItem(groups.flatMap((group) => group.items), pathname, search);
  // Halaman yang dibuka dari sidebar tetap punya penanda posisi: tombol Menu.
  const menuActive = Boolean(activeItem) && !tabs.includes(activeItem);

  return (
    <nav
      aria-label="Navigasi Cepat Mobile"
      className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--bg-secondary)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid max-w-md auto-cols-fr grid-flow-col">
        {tabs.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            data-tour={`mob-${getNavTourSlug(item.to)}`}
            aria-current={item === activeItem ? 'page' : undefined}
            className={`${itemClass} ${toneClass(item === activeItem)}`}
          >
            <TabContent icon={item.icon} label={item.label} active={item === activeItem} />
          </Link>
        ))}
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Buka Menu Sidebar"
          aria-expanded={isMenuOpen}
          aria-controls="mobile-sidebar"
          data-active={menuActive ? 'true' : undefined}
          className={`${itemClass} ${toneClass(menuActive)} cursor-pointer border-0 bg-transparent`}
        >
          <TabContent icon={Menu} label="Menu" active={menuActive} />
        </button>
      </div>
    </nav>
  );
}
