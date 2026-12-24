import { expect, test } from '@playwright/test';

test('landing publik memperlihatkan alur produk dan membawa pengguna ke login', async ({ page }) => {
  const aiRequests: string[] = [];
  page.on('request', request => {
    if (/\/api.*(?:costing|analy[sz]e|gemini|sandbox)/i.test(request.url())) aiRequests.push(request.url());
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /Stok tercatat/ })).toBeVisible();
  await expect(page.getByText(/Kalkulator ROI|AI Sandbox/i)).toHaveCount(0);
  await page.getByRole('link', { name: 'Lihat cara kerja', exact: true }).click();
  await expect(page).toHaveURL(/#cara-kerja$/);
  await expect(page.getByRole('heading', { name: 'Buku stok' })).toBeVisible();
  await page.getByRole('button', { name: /Mutasi cabang/ }).click();
  await expect(page.getByRole('heading', { name: 'Mutasi gudang' })).toBeVisible();
  await page.getByRole('button', { name: /HPP per resep/ }).click();
  await expect(page.getByRole('button', { name: /HPP per resep/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('HPP bahan Rp6.800')).toBeVisible();
  expect(aiRequests).toEqual([]);
  await page.getByRole('link', { name: 'Masuk ke workspace', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Masuk ke Barventis', exact: true })).toBeVisible();
});

test('login dan akses undangan cocok di 320 piksel dengan reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const heading = page.getByRole('heading', { level: 1, name: /Stok tercatat/ });
  await expect(heading).toBeVisible();
  expect(await heading.evaluate(el => Number.parseFloat(getComputedStyle(el.parentElement!).animationDuration))).toBeLessThan(.01);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.goto('/superadmin');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('Alamat email')).toBeVisible();
  await page.getByRole('button', { name: 'Lihat kata sandi', exact: true }).click();
  await expect(page.locator('#login-password')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Sembunyikan kata sandi', exact: true }).click();
  await expect(page.locator('#login-password')).toHaveAttribute('type', 'password');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole('link', { name: 'Lihat cara mendapat akses', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Pendaftaran melalui Superadmin', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Selesaikan Pendaftaran', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Kembali ke Halaman Login', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/login?invite=legacy-fixture');
  await expect(page.getByRole('heading', { name: 'Terima undangan', exact: true })).toBeVisible();
  await page.goto('/login?token=legacy-fixture');
  await expect(page.getByRole('heading', { name: 'Terima undangan', exact: true })).toBeVisible();
});
