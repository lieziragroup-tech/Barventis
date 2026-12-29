import { test as base, expect, type Page } from '@playwright/test';

// TP-4: tampilan paket untuk Owner, banner, dan gerbang menu. Seluruh data paket adalah fixture lokal
// (RPC get_my_entitlements_v1 dicegat); tidak ada permintaan ke database hosted dan saklar penegakan tidak disentuh.
const tenantId = '11111111-1111-4111-8111-111111111111';
const branchId = '22222222-2222-4222-8222-222222222222';
const userId = '33333333-3333-4333-8333-333333333333';
const email = 'owner@example.test';
const password = 'qa-fixture-password';
const appOrigin = 'http://127.0.0.1:3000';
const fixtureOrigin = 'http://127.0.0.1:3311';
const fixtureTime = new Date('2026-12-29T05:00:00Z');
const authUser = { id: userId, email, aud: 'authenticated', role: 'authenticated', user_metadata: {} };
const profile = { id: userId, email, name: 'Owner QA', role: 'Owner', sub_role: '', tenant_id: tenantId, branch_id: branchId };
const branch = { id: branchId, tenant_id: tenantId, name: 'BSD QA', is_active: true };
const tenant = { id: tenantId, name: 'barventis_qa', company_name: 'Barventis QA', status: 'active' };

type Ent = Record<string, unknown> | null;
const OWNER_FIELDS = ['usage', 'period_end', 'trial_ends_at', 'grace_days', 'days_left', 'over_limit'];
const umkmEnt = (over: Record<string, unknown> = {}) => ({
  has_subscription: true, plan_code: 'UMKM', plan_name: 'UMKM', state: 'ACTIVE', stored_state: 'ACTIVE',
  limits: { max_branches: 1, max_active_users: 3, max_recipes: 100, max_materials: 300, max_pos_orders_per_day: 150, pos_soft_buffer_pct: 10 },
  features: { central_ibt: false, po_flow: false }, enforcement_enabled: true,
  period_end: '2027-01-29', trial_ends_at: null, grace_days: 7, days_left: 31,
  usage: { branches: 1, users: 2, recipes: 40, materials: 120, pos_orders_today: 30 }, over_limit: [], ...over,
});
const restoEnt = (over: Record<string, unknown> = {}) => umkmEnt({
  plan_code: 'RESTO', plan_name: 'Resto',
  limits: { max_branches: 3, max_active_users: 15, max_recipes: 500, max_materials: 1500, max_pos_orders_per_day: 1500, pos_soft_buffer_pct: 10 },
  features: { central_ibt: true, po_flow: true }, ...over,
});
const customEnt = () => umkmEnt({
  plan_code: 'CUSTOM', plan_name: 'Custom', period_end: null, days_left: null,
  limits: { max_branches: null, max_active_users: null, max_recipes: null, max_materials: null, max_pos_orders_per_day: null, pos_soft_buffer_pct: 10 },
  features: { central_ibt: true, po_flow: true },
});
// Peran non-Owner tidak menerima usage, period_end, dan field Owner lain dari server.
const forStaff = (ent: Record<string, unknown>) => Object.fromEntries(Object.entries(ent).filter(([k]) => !OWNER_FIELDS.includes(k)));

const test = base.extend<{ actor: typeof profile; ent: Ent | 'ERROR'; ownerData: boolean }>({
  actor: [profile, { option: true }],
  ent: [umkmEnt(), { option: true }],
  ownerData: [true, { option: true }],
});

test.beforeEach(async ({ page, context, actor, ent }) => {
  await page.clock.setFixedTime(fixtureTime);
  await page.addInitScript((id) => {
    localStorage.setItem(`barventis_spotlight_done_${id}`, 'true');
    sessionStorage.setItem(`bv_urgent_seen_${id}`, 'true');
  }, userId);

  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === appOrigin) return route.continue();
    if (url.origin !== fixtureOrigin) return route.abort();
    if (url.pathname === '/auth/v1/token' && request.method() === 'POST') {
      return route.fulfill({ json: {
        user: authUser, access_token: 'qa-local-access-token', refresh_token: 'qa-local-refresh-token',
        token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(fixtureTime.getTime() / 1000) + 3600,
      } });
    }
    if (url.pathname === '/auth/v1/user') return route.fulfill({ json: authUser });
    if (url.pathname.endsWith('/rpc/get_expected_usage_for_range_v18')) return route.fulfill({ json: [] });
    if (url.pathname.endsWith('/rpc/get_my_entitlements_v1')) {
      if (ent === 'ERROR') return route.fulfill({ status: 500, json: { message: 'fixture: layanan paket tidak tersedia' } });
      return route.fulfill({ json: actor.role === 'Owner' ? ent : forStaff(ent as Record<string, unknown>) });
    }
    if (url.pathname.endsWith('/rpc/list_managed_staff_v19')) return route.fulfill({ json: [] });
    if (url.pathname.endsWith('/rpc/list_managed_staff_invites_v19')) return route.fulfill({ json: [] });
    if (request.method() !== 'GET') return route.fulfill({ status: 405, json: { message: 'Fixture ini hanya untuk baca.' } });
    const table = url.pathname.split('/').at(-1);
    const rows = table === 'users' ? [actor] : table === 'tenants' ? [tenant] : table === 'branches' ? [branch] : [];
    const single = request.headers().accept?.includes('pgrst.object');
    return route.fulfill({ json: single ? rows[0] ?? null : rows });
  });

  await page.goto('/login');
  await page.getByPlaceholder('nama@perusahaan.com').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: 'Masuk Sekarang' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

// Pada layar kecil menu ada di laci: dibuka dulu, dan ditutup lagi setelah dipakai.
async function withSidebar<T>(page: Page, isMobile: boolean, fn: (scope: Page | ReturnType<Page['getByRole']>) => Promise<T>) {
  if (!isMobile) return fn(page);
  await page.getByRole('button', { name: 'Buka Menu Sidebar' }).click();
  const nav = page.getByRole('navigation', { name: 'Menu Sidebar Mobile' });
  await expect(nav).toBeInViewport();
  return fn(nav);
}
const link = (scope: Page | ReturnType<Page['getByRole']>, name: string) => scope.getByRole('link', { name, exact: true });

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

// Tangkapan layar hanya untuk tinjauan visual: tunggu animasi masuk halaman selesai dan jauhkan kursor dari sidebar
// (sidebar desktop membuka saat disorot).
async function shoot(page: Page, name: string, projectName: string, pointer: { x: number; y: number } = { x: 700, y: 500 }) {
  await page.mouse.move(pointer.x, pointer.y);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${process.env.TP4_SHOTS || 'test-results/tp4-shots'}/${projectName.split(' ')[0].toLowerCase()}-${name}.png`, fullPage: true });
}

test.describe('Owner: halaman Langganan', () => {
  test.use({ actor: profile, ent: umkmEnt({ usage: { branches: 1, users: 3, recipes: 80, materials: 120, pos_orders_today: 120 } }) });

  test('menu Langganan ada, angka sama dengan fixture, tanpa overflow', async ({ page, isMobile }, testInfo) => {
    await withSidebar(page, isMobile, async (scope) => {
      await expect(link(scope, 'Langganan')).toBeVisible();
      await link(scope, 'Langganan').click();
    });
    await expect(page).toHaveURL(/\/dashboard\/langganan$/);
    await expect(page.getByRole('heading', { name: 'Paket Anda', exact: true, level: 2 })).toBeVisible();
    await expect(page.getByTestId('state-chip')).toHaveText('Aktif');
    await expect(page.getByTestId('validity')).toHaveText('Berlaku sampai 29 Januari 2027 (31 hari lagi)');
    const expected: Record<string, string> = { branches: '1 dari 1', users: '3 dari 3', recipes: '80 dari 100', materials: '120 dari 300', pos_orders: '120 dari 150' };
    for (const [key, text] of Object.entries(expected)) {
      await expect(page.getByTestId(`meter-${key}`).locator('.subscription__meter-value')).toHaveText(text);
    }
    await expect(page.getByTestId('meter-users').getByText('Penuh')).toBeVisible();
    await expect(page.getByTestId('meter-recipes').getByText('Hampir penuh')).toBeVisible();
    await expect(page.getByTestId('feature-central_ibt').getByText('Tidak termasuk')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    // Setiap meter dan kartu ringkasan harus muat di lebar layar (tidak terpotong di Pixel 7).
    const clipped = await page.evaluate(() => [...document.querySelectorAll('.subscription *')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'visible' && el.clientWidth > 0)
      .map((el) => el.className || el.tagName).slice(0, 5));
    expect(clipped).toEqual([]);
    await shoot(page, 'langganan-umkm', testInfo.project.name);
  });

  test('banner kuota kasir 80% tampil di semua halaman Owner dan bisa ditutup', async ({ page }) => {
    await expect(page.getByText('Kuota transaksi kasir hari ini hampir habis.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Lihat paket' })).toHaveAttribute('href', '/dashboard/langganan');
    await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();
    await expect(page.getByText('Kuota transaksi kasir hari ini hampir habis.')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  test('Kelola Akun: tombol undang mati saat batas akun aktif tercapai', async ({ page }) => {
    await page.goto('/dashboard/kelola-akun');
    await expect(page.getByTestId('invite-gate')).toContainText('Batas akun aktif pada paket Anda (3) sudah tercapai');
    await expect(page.getByRole('button', { name: /Undang Akun/ })).toBeDisabled();
  });
});

test.describe('Owner: tablet 768 px', () => {
  test.use({ actor: profile, ent: umkmEnt({ usage: { branches: 1, users: 3, recipes: 80, materials: 120, pos_orders_today: 120 } }), viewport: { width: 768, height: 1024 } });

  test('halaman Langganan tanpa overflow pada lebar tablet', async ({ page, isMobile }, testInfo) => {
    test.skip(isMobile, 'Viewport tablet hanya diuji pada proyek desktop; Pixel 7 sudah diuji terpisah.');
    await page.goto('/dashboard/langganan');
    await expect(page.getByTestId('meter-pos_orders').locator('.subscription__meter-value')).toHaveText('120 dari 150');
    await expectNoHorizontalOverflow(page);
    await shoot(page, 'langganan-tablet', testInfo.project.name);
  });
});

test.describe('Owner: status masa tenggang', () => {
  test.use({ actor: profile, ent: restoEnt({ state: 'GRACE', stored_state: 'ACTIVE', period_end: '2026-12-27', days_left: -2 }) });

  test('banner GRACE tampil dan halaman Langganan menamai status', async ({ page }, testInfo) => {
    await expect(page.getByText('Masa langganan sudah berakhir.')).toBeVisible();
    await page.goto('/dashboard/langganan');
    await expect(page.getByTestId('state-chip')).toHaveText('Masa tenggang');
    await expect(page.getByTestId('validity')).toHaveText('Berakhir 27 Desember 2026 (lewat 2 hari)');
    await expectNoHorizontalOverflow(page);
    await shoot(page, 'langganan-grace', testInfo.project.name);
  });
});

test.describe('Owner: tenant lama (CUSTOM tanpa batas)', () => {
  test.use({ actor: profile, ent: customEnt() });

  test('tidak ada banner, semua menu Owner tetap, halaman memuat tanpa batas', async ({ page, isMobile }) => {
    await expect(page.getByTestId('plan-banners')).toHaveCount(0);
    await page.goto('/dashboard/langganan');
    await expect(page.getByTestId('state-chip')).toHaveText('Aktif');
    await expect(page.getByTestId('validity')).toHaveText('Tanpa akhir periode (sesuai kontrak)');
    await expect(page.getByTestId('meter-recipes').locator('.subscription__meter-value')).toHaveText('40 (tanpa batas)');
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await withSidebar(page, isMobile, async (scope) => {
      for (const name of ['Dashboard', 'Cost Control', 'Kelola Akun', 'Langganan', 'Pantauan', 'Berita Acara']) {
        await expect(link(scope, name).first()).toBeVisible();
      }
    });
  });
});

const staff = [
  { name: 'Head Bar', actor: { ...profile, name: 'Head Bar QA', role: 'Bar', sub_role: 'HEAD_BAR' }, gated: ['Mutasi Gudang', 'Permintaan PO'], kept: ['Daily Inventory', 'Olah Bahan', 'Stock Ledger'] },
  { name: 'Bar', actor: { ...profile, name: 'Bar QA', role: 'Bar', sub_role: '' }, gated: ['Penerimaan Barang', 'Permintaan PO'], kept: ['Daily Inventory', 'Olah Bahan'] },
];
for (const s of staff) {
  test.describe(`${s.name}: paket UMKM (tanpa Mutasi dan PO)`, () => {
    test.use({ actor: s.actor, ent: umkmEnt() });

    test('menu fitur yang tidak ada di paket disembunyikan, menu lain tetap, Langganan tidak ada', async ({ page, isMobile }, testInfo) => {
      await withSidebar(page, isMobile, async (scope) => {
        for (const name of s.kept) await expect(link(scope, name).first()).toBeVisible();
        for (const name of s.gated) await expect(link(scope, name)).toHaveCount(0);
        await expect(link(scope, 'Langganan')).toHaveCount(0);
        await shoot(page, `menu-${s.name.replace(' ', '').toLowerCase()}-umkm`, testInfo.project.name, isMobile ? undefined : { x: 20, y: 300 });
      });
      await expect(page.getByTestId('plan-banners')).toHaveCount(0);
    });

    test('halaman Langganan menolak peran non-Owner', async ({ page }) => {
      await page.goto('/dashboard/langganan');
      await expect(page).toHaveURL(/\/unauthorized$/);
    });
  });

  test.describe(`${s.name}: paket Resto`, () => {
    test.use({ actor: s.actor, ent: restoEnt() });
    test('semua menu fitur tampil', async ({ page, isMobile }) => {
      await withSidebar(page, isMobile, async (scope) => {
        for (const name of [...s.kept, ...s.gated]) await expect(link(scope, name).first()).toBeVisible();
      });
    });
  });

  test.describe(`${s.name}: saklar penegakan mati`, () => {
    test.use({ actor: s.actor, ent: umkmEnt({ enforcement_enabled: false }) });
    test('menu tidak berkurang karena server belum menolak apa pun', async ({ page, isMobile }) => {
      await withSidebar(page, isMobile, async (scope) => {
        for (const name of [...s.kept, ...s.gated]) await expect(link(scope, name).first()).toBeVisible();
      });
    });
  });

  test.describe(`${s.name}: layanan paket gagal`, () => {
    test.use({ actor: s.actor, ent: 'ERROR' });
    test('gagal terbuka: semua menu tetap tampil', async ({ page, isMobile }) => {
      await withSidebar(page, isMobile, async (scope) => {
        for (const name of [...s.kept, ...s.gated]) await expect(link(scope, name).first()).toBeVisible();
      });
    });
  });
}
