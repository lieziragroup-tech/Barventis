import { test as base, expect, type Request } from '@playwright/test';

const tenantId = '11111111-1111-4111-8111-111111111111';
const branchId = '22222222-2222-4222-8222-222222222222';
const userId = '33333333-3333-4333-8333-333333333333';
const email = 'headbar@example.test';
const password = 'qa-fixture-password';
const appOrigin = 'http://127.0.0.1:3000';
const fixtureOrigin = 'http://127.0.0.1:3311';
const fixtureTime = new Date('2026-12-16T08:00:00Z');
const authUser = { id: userId, email, aud: 'authenticated', role: 'authenticated', user_metadata: {} };
const profile = { id: userId, email, name: 'Head Bar QA', role: 'Bar', sub_role: 'HEAD_BAR', tenant_id: tenantId, branch_id: branchId };
const branch = { id: branchId, tenant_id: tenantId, name: 'BSD QA', is_active: true };
const tenant = { id: tenantId, name: 'barventis_qa', company_name: 'Barventis QA', status: 'active' };
const test = base.extend<{ actor: typeof profile }>({ actor: [profile, { option: true }] });

const headBarMenus = [
  'Dashboard', 'Daily Inventory', 'Olah Bahan', 'Permintaan PO', 'Mutasi Gudang',
  'Stock Ledger', 'Stock Opname', 'Gelas & Alat Bar', 'COGS & Menu Pricing',
  'Upload Penjualan ESB', 'Cost Control', 'Berita Acara',
];

test.beforeEach(async ({ page, context, actor }) => {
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
      expect(request.postDataJSON()).toMatchObject({ email, password });
      return route.fulfill({ json: {
        user: authUser, access_token: 'qa-local-access-token', refresh_token: 'qa-local-refresh-token',
        token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(fixtureTime.getTime() / 1000) + 3600,
      } });
    }
    if (url.pathname === '/auth/v1/user') return route.fulfill({ json: authUser });
    if (url.pathname.endsWith('/rpc/get_expected_usage_for_range_v18')) return route.fulfill({ json: [] });
    if (request.method() !== 'GET') return route.fulfill({ status: 405, json: { message: 'Fixture ini hanya untuk baca.' } });

    const table = url.pathname.split('/').at(-1);
    const rows = table === 'users' ? [actor]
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
  await expect(page).toHaveURL(actor.role === 'Super Admin' ? /\/superadmin$/ : /\/dashboard$/);
});

const roleChecks = [
  { name: 'Owner', role: 'Owner', subRole: '', path: '/dashboard/kelola-akun', heading: 'Tim operasional', forbidden: '/superadmin' },
  { name: 'Head Bar', role: 'Bar', subRole: 'HEAD_BAR', path: '/dashboard/transfer', heading: 'Mutasi Gudang',
    forbidden: '/dashboard/kelola-akun', action: 'Minta Barang' },
  { name: 'Bar', role: 'Bar', subRole: '', path: '/dashboard/transfer', heading: 'Mutasi Gudang',
    forbidden: '/dashboard/excel-berita-acara', noTransferAction: true },
  { name: 'Central', role: 'Central', subRole: '', path: '/dashboard/transfer', heading: 'Mutasi Gudang',
    forbidden: '/dashboard/excel-berita-acara', action: 'Buat Mutasi' },
  { name: 'Purchasing', role: 'Purchasing', subRole: '', path: '/dashboard/transfer', heading: 'Mutasi Gudang',
    forbidden: '/dashboard/kelola-akun', noTransferAction: true },
  { name: 'Superadmin', role: 'Super Admin', subRole: '', path: '/superadmin', heading: 'Daftar Client Resto / Tenant',
    forbidden: '/dashboard/kelola-akun' },
];

for (const check of roleChecks) {
  test.describe(`P0 ${check.name}`, () => {
    test.use({ actor: { ...profile, name: `${check.name} QA`, role: check.role, sub_role: check.subRole } });

    test('membuka halaman sah dan menolak akses di luar role', async ({ page }) => {
      await page.goto(check.path);
      await expect(page.getByRole('heading', { name: check.heading, exact: true }).first()).toBeVisible();
      if (check.action) await expect(page.getByRole('button', { name: check.action, exact: true }).first()).toBeVisible();
      if (check.noTransferAction) await expect(page.getByRole('button', { name: /^(Minta Barang|Buat Mutasi)$/ })).toHaveCount(0);
      await page.goto(check.forbidden);
      await expect(page).toHaveURL(/\/unauthorized$/);
      await expect(page.getByRole('heading', { name: 'Akses Dibatasi' })).toBeVisible();
    });
  });
}

test.describe('Matriks akses Owner', () => {
  test.use({ actor: { ...profile, name: 'Owner QA', role: 'Owner', sub_role: '' } });

  test('dapat membuka Daily Inventory dan ditolak di Upload POS serta panel platform', async ({ page }) => {
    await page.goto('/dashboard/daily-inventory');
    await expect(page.getByRole('heading', { name: 'Daily Inventory', exact: true, level: 1 })).toBeVisible();

    for (const route of ['/dashboard/pos-upload', '/superadmin/templates', '/superadmin/logs', '/superadmin/reset-approvals']) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/unauthorized$/);
      await expect(page.getByRole('heading', { name: 'Akses Dibatasi' })).toBeVisible();
    }
  });
});

test.describe('Matriks akses Superadmin', () => {
  test.use({ actor: { ...profile, name: 'Superadmin QA', role: 'Super Admin', sub_role: '' } });

  test('dapat membuka keempat halaman platform', async ({ page }) => {
    const pages = [
      ['/superadmin', 'Daftar Client Resto / Tenant'],
      ['/superadmin/templates', 'Daftar Mapping Kolom Excel POS'],
      ['/superadmin/logs', 'Log Audit Sistem Terpusat'],
      ['/superadmin/reset-approvals', 'Persetujuan Reset Data Tenant'],
    ];
    for (const [route, heading] of pages) {
      await page.goto(route);
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    }
  });
});

test('Head Bar bisa membuka Upload POS', async ({ page }) => {
  await page.goto('/dashboard/pos-upload');
  await expect(page).toHaveURL(/\/dashboard\/pos-upload$/);
  await expect(page.locator('main input[type=file]').first()).toBeAttached();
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
  // F-25: Head Bar nyata (role=Bar, sub_role=HEAD_BAR) tidak punya akses Pengaturan; tautan buntu tidak boleh tampil.
  await expect(sidebar.getByRole('link', { name: 'Pengaturan', exact: true })).toHaveCount(0);
  await sidebar.getByRole('link', { name: 'Olah Bahan', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/olah-bahan$/);
  await expect(page.getByRole('heading', { name: 'Olah Bahan', exact: true, level: 2 })).toBeVisible();
});

const poDashboardRoles = [
  { name: 'Head Bar', role: 'Bar', subRole: 'HEAD_BAR', location: 'RESTO', endpoint: 'invoices' },
  { name: 'Central', role: 'Central', subRole: '', location: 'CENTRAL', endpoint: 'rpc/list_central_purchase_orders_v16' },
  { name: 'Purchasing', role: 'Purchasing', subRole: '', location: 'RESTO', endpoint: 'invoices' },
];

for (const actorCase of poDashboardRoles) {
  test.describe(`CX-REG-15 ${actorCase.name}`, () => {
    test.use({ actor: { ...profile, name: `${actorCase.name} QA`, role: actorCase.role, sub_role: actorCase.subRole } });

    test('status PO dan antrean tetap benar setelah dua reload', async ({ page, context }) => {
      const invoices = [
        { invoice_no: 'QA-PO-REQUESTED', status: 'DRAFT', workflow_status: 'REQUESTED' },
        { invoice_no: 'QA-PO-CHECKED', status: 'SENT', workflow_status: 'ON_CHECKED' },
        { invoice_no: 'QA-PO-ACCEPTED', status: 'RECEIVED', workflow_status: 'ACCEPTED' },
        { invoice_no: 'QA-PO-REJECTED-CLOSED', status: 'SENT', workflow_status: 'CLOSED_REJECTED' },
      ].map((invoice, index) => ({
        ...invoice,
        id: index + 1,
        date: '2026-12-16',
        branch_id: branchId,
        tenant_id: tenantId,
        location: actorCase.location,
        supplier: 'Supplier QA',
        total: 16000,
        invoice_items: [],
      }));

      await context.route(`${fixtureOrigin}/rest/v1/${actorCase.endpoint}**`, (route) => route.fulfill({ json: invoices }));
      await page.goto('/dashboard');

      for (const visit of ['muat pertama', 'reload 1', 'reload 2']) {
        await test.step(visit, async () => {
          if (visit !== 'muat pertama') await page.reload();
          await expect(page.getByRole('row', { name: /QA-PO-REJECTED-CLOSED.*Selesai \(Rejected\)/ })).toBeVisible();
          await expect(page.getByRole('row', { name: /QA-PO-ACCEPTED.*Accepted/ })).toBeVisible();
          await expect(page.getByRole('row', { name: /QA-PO-CHECKED.*On Checked/ })).toBeVisible();
          await expect(page.getByRole('row', { name: /QA-PO-REQUESTED.*Requested/ })).toBeVisible();

          if (actorCase.name === 'Head Bar') {
            await expect(page.getByRole('button', { name: 'PO aktif 2 4 PO tercatat', exact: true })).toBeVisible();
          } else if (actorCase.name === 'Central') {
            await expect(page.getByRole('heading', { name: '2 PO khusus Central sedang berjalan', exact: true })).toBeVisible();
          } else {
            await expect(page.getByRole('heading', { name: '1 permintaan PO menunggu proses Purchasing', exact: true })).toBeVisible();
          }
        });
      }
    });
  });
}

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

test('Berita Acara mengabaikan respons November yang tiba setelah Desember', async ({ page, context }) => {
  const wasteMaterial = { id: 61, name: 'Waste QA Satu Bahan', unit: 'pcs', full_pack: '1 pcs', price: 100 };
  await context.route('**/rest/v1/transactions?*', async route => {
    const query = new URL(route.request().url()).searchParams;
    const rows = query.getAll('date').includes('gte.2026-12-01') ? [1, 2].map(qty => ({
      id: 3308 + qty, date: '2026-12-16', material_id: 61, materials: wasteMaterial,
      type: 'WASTE', qty: -qty, location: 'RESTO', notes: `Waste QA ${qty}`,
      source_module: 'waste', source_record_id: `qa-${qty}`, amount: qty * 100,
    })) : [];
    await route.fulfill({ json: rows });
  });

  let releaseNovember: () => void;
  const novemberGate = new Promise<void>(resolve => { releaseNovember = resolve; });
  let holdDecember = false;
  let releaseDecember: () => void;
  const decemberGate = new Promise<void>(resolve => { releaseDecember = resolve; });
  await context.route('**/rpc/get_production_residues_v18', async route => {
    const date = route.request().postDataJSON().p_start_date;
    if (date === '2026-11-01') await novemberGate;
    if (date === '2026-12-01' && holdDecember) await decemberGate;
    await route.fulfill({ json: date === '2026-12-01' ? [{
      material_name: 'Ampas QA', residue_qty: 100, residue_unit: 'gr', production_date: '2026-12-16',
      location: 'RESTO', batch_id: 'prep-qa-december', batch_number: 'QA-PREP-DEC',
    }] : [] });
  });

  const residueRequestFor = (period: string) => (request: Request) =>
    request.url().endsWith('/rpc/get_production_residues_v18') && request.postDataJSON().p_start_date === `${period}-01`;
  const month = page.locator('input[type="month"]');
  const waste = page.locator('input[value="Waste QA Satu Bahan"]');
  const residue = page.locator('input[value*="Ampas produksi · QA-PREP-DEC"]');
  const pull = page.getByRole('button', { name: 'Tarik dari Log Harian' });
  await page.goto('/dashboard/excel-berita-acara');
  await expect(waste).toHaveCount(2);
  const novemberRequest = page.waitForRequest(residueRequestFor('2026-11'));
  await month.fill('2026-11');
  await novemberRequest;
  await month.fill('2026-12');
  await expect(pull).toBeEnabled();

  const novemberResponse = page.waitForResponse(response => residueRequestFor('2026-11')(response.request()));
  releaseNovember!();
  await (await novemberResponse).finished();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(month).toHaveValue('2026-12');
  await expect(waste).toHaveCount(2);
  await expect(residue).toHaveCount(1);

  await month.fill('2026-11');
  await expect(waste).toHaveCount(0);
  await expect(residue).toHaveCount(0);
  await month.fill('2026-12');
  await expect(waste).toHaveCount(2);
  for (let attempt = 0; attempt < 2; attempt++) {
    await pull.click();
    await expect(pull).toBeEnabled();
    await expect(waste).toHaveCount(2);
    await expect(residue).toHaveCount(1);
  }

  holdDecember = true;
  const decemberPull = page.waitForRequest(residueRequestFor('2026-12'));
  await pull.click();
  await decemberPull;
  await month.fill('2026-11');
  await expect(pull).toBeEnabled();
  await expect(waste).toHaveCount(0);
  const decemberResponse = page.waitForResponse(response => residueRequestFor('2026-12')(response.request()));
  releaseDecember!();
  await (await decemberResponse).finished();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(waste).toHaveCount(0);
  await expect(residue).toHaveCount(0);

  holdDecember = false;
  await page.reload();
  await expect(waste).toHaveCount(2);
  await expect(residue).toHaveCount(1);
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