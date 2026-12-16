import { test, expect } from '@playwright/test';

const tenantId = '11111111-1111-4111-8111-111111111111';
const branchId = '22222222-2222-4222-8222-222222222222';
const userId = '33333333-3333-4333-8333-333333333333';
const email = 'headbar@example.test';
const password = 'qa-fixture-password';
const appOrigin = 'http://127.0.0.1:3000';
const fixtureOrigin = 'http://127.0.0.1:3311';
const authUser = { id: userId, email, aud: 'authenticated', role: 'authenticated', user_metadata: {} };
const profile = { id: userId, email, name: 'Head Bar QA', role: 'Bar', sub_role: 'HEAD_BAR', tenant_id: tenantId, branch_id: branchId };
const branch = { id: branchId, tenant_id: tenantId, name: 'BSD QA', is_active: true };
const tenant = { id: tenantId, name: 'barventis_qa', company_name: 'Barventis QA', status: 'active' };

const headBarMenus = [
  'Dashboard', 'Daily Inventory', 'Olah Bahan', 'Permintaan PO', 'Mutasi Gudang',
  'Stock Ledger', 'Stock Opname', 'Gelas & Alat Bar', 'COGS & Menu Pricing',
  'Upload Penjualan ESB', 'Cost Control', 'Berita Acara', 'Pengaturan',
];

test.beforeEach(async ({ page, context }) => {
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
      expect(request.postDataJSON()).toMatchObject({ email, password });
      return route.fulfill({ json: {
        user: authUser, access_token: 'qa-local-access-token', refresh_token: 'qa-local-refresh-token',
        token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      } });
    }
    if (url.pathname === '/auth/v1/user') return route.fulfill({ json: authUser });
    if (request.method() !== 'GET') return route.fulfill({ status: 405, json: { message: 'Fixture ini hanya untuk baca.' } });

    const table = url.pathname.split('/').at(-1);
    const rows = table === 'users' ? [profile]
      : table === 'tenants' ? [tenant]
        : table === 'branches' ? [branch]
          : [];
    const single = request.headers().accept?.includes('pgrst.object');
    return route.fulfill({ json: single ? rows[0] ?? null : rows });
  });

  await page.goto('/login');
  await expect(page.getByText('Shortcut Beta Testing', { exact: true })).toHaveCount(0);
  await page.getByPlaceholder('nama@perusahaan.com').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: 'Masuk Sekarang' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('Head Bar melihat menu operasional yang ditetapkan', async ({ page, isMobile }) => {
  const sidebar = isMobile ? page.getByRole('navigation', { name: 'Menu Sidebar Mobile' }) : page;
  if (isMobile) {
    await expect(sidebar).toHaveCount(0);
    await page.getByRole('button', { name: 'Buka Menu Sidebar' }).click();
    await expect(sidebar).toBeInViewport();
  }
  for (const label of headBarMenus) {
    await expect(sidebar.getByRole('link', { name: label, exact: true }).first()).toBeVisible();
  }
  await sidebar.getByRole('link', { name: 'Olah Bahan', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/olah-bahan$/);
  await expect(page.getByRole('heading', { name: 'Olah Bahan', exact: true, level: 2 })).toBeVisible();
});

test('Berita Acara menampilkan bagian waste, gelas pecah, dan mode cetak', async ({ page }) => {
  await page.goto('/dashboard/excel-berita-acara');
  await expect(page.getByRole('heading', { name: 'BERITA ACARA BARANG KADALUARSA/WASTE' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'BERITA ACARA GELAS PECAH' })).toBeVisible();
  const compact = page.getByRole('button', { name: /Mode Cetak 1 Lembar/i });
  await expect(compact).toBeVisible();
  await compact.click();
  await expect(page.getByRole('button', { name: /Mode PDF Lengkap/i })).toBeVisible();
});

test('Berita Acara memuat dua ampas satu bahan berdasarkan batch dan bisa ditarik ulang', async ({ page, context }) => {
  await context.route('**/rpc/get_production_residues_v18', async route => {
    const request = route.request().postDataJSON();
    expect(request).toMatchObject({ p_tenant_id: tenantId, p_branch_id: branchId });
    const row = { material_name: 'Jeruk QA', residue_qty: 120, residue_unit: 'gr', production_date: request.p_start_date, location: 'RESTO' };
    await route.fulfill({ json: [
      { ...row, batch_id: 'prep-qa-a', batch_number: 'QA-PREP-A' },
      { ...row, batch_id: 'prep-qa-b', batch_number: 'QA-PREP-B' },
    ] });
  });
  await page.goto('/dashboard/excel-berita-acara');
  const pull = page.getByRole('button', { name: 'Tarik dari Log Harian' });
  const rows = page.locator('tr').filter({ has: page.locator('input[value="Jeruk QA"]') });
  await expect(rows).toHaveCount(2);
  for (let attempt = 0; attempt < 2; attempt++) {
    await pull.click();
    await expect(pull).toBeEnabled();
    await expect(rows).toHaveCount(2);
  }
  await expect(rows.locator('input[value*="QA-PREP-A"]')).toHaveCount(1);
  await expect(rows.locator('input[value*="QA-PREP-B"]')).toHaveCount(1);
});

test('Preset olah bahan dan perbandingan Cost Control bekerja tanpa dialog native', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await page.goto('/dashboard/excel-split-bahan');
  await expect(page.getByRole('heading', { name: 'Urgent Cutting Portion', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Muat Contoh Riil: Kelapa Urgent/i }).click();
  await expect(page.getByRole('spinbutton').first()).toHaveValue('10');

  await page.goto('/dashboard/excel-cost-control');
  await expect(page.getByRole('heading', { name: /Komparasi 2 Metode Pemakaian/i })).toBeVisible();
  await expect(page.getByText('Pemakaian By Input Harian (Daily Inventory)', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Pemakaian By Data Stokan/).first()).toBeVisible();
  expect(dialogs).toEqual([]);
});
