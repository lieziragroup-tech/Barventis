import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('../../', import.meta.url));
const readSrc = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf-8');

describe('Barventis v4.0 White-Box Hardening Verification (DEF-01 .. DEF-10)', () => {
  it('DEF-01: Invoicing.jsx & api.js meneruskan dan menyimpan harga bon fisik saat Goods Receipt', () => {
    const inv = readSrc('src/pages/shared/Invoicing.jsx');
    const api = readSrc('src/services/api.js');
    expect(inv).toContain('priceAdjustedOnReceipt: true');
    const sql = readSrc('supabase/migrations/20261211000001_internal_roles_po_and_receipts.sql');
    expect(api).toContain("supabase.rpc('receive_purchase_order_v15'");
    expect(sql).toContain('actual_receipt_total=(SELECT sum(qty*unit_price)');
    expect(sql).toContain('price_adjusted_on_receipt=true');
    expect(sql).toContain('SET unit_price=v_price');
  });

  it('DEF-02 & DEF-04: dokumen tersimpan melalui servicenya dan posting prep memakai satu RPC', () => {
    expect(readSrc('src/pages/shared/BeritaAcaraMonthly.jsx')).toContain('beritaAcaraService.saveDocument');
    expect(readSrc('src/components/shared/CostControlDualComparison.jsx')).toContain('costControlAdjustmentService');
    expect(readSrc('src/components/shared/PurchasingMatrixAndPettyCash.jsx')).toContain('pettyCashService');
    const split = readSrc('src/components/shared/ZeroWasteSplitAndBarcode.jsx');
    const prep = readSrc('src/pages/shared/SimplePrep.jsx');
    const api = readSrc('src/services/api.js');
    const posting = api.slice(api.indexOf('  recordPrepBatch:'), api.indexOf('  getPrepSplitHistory:'));
    expect(split).toContain('api.recordPrepBatch');
    expect(split).not.toMatch(/executeAtomicSplit|api\.(?:updateMaterial|createMaterial)/);
    expect(prep).toContain('api.recordPrepBatch');
    expect(prep).not.toContain('api.recordOlahBahan');
    expect(posting).toContain("supabase.rpc('record_olah_bahan_atomic_v18'");
    expect(posting).not.toMatch(/\.from\(|updateMaterial|createMaterial/);
  });

  it('DEF-06: api.js revalidateProfile memuat kolom sub_role dan nip', () => {
    const api = readSrc('src/services/api.js');
    expect(api).toContain(".select('id, tenant_id, branch_id, name, email, role, sub_role, nip, is_active')");
  });

  it('DEF-07: Nol pemanggilan native alert() dan window.prompt() pada seluruh halaman operasional', () => {
    const pages = [
      'src/pages/shared/Invoicing.jsx',
      'src/pages/shared/StockLedger.jsx',
      'src/pages/shared/DailyInventory.jsx',
      'src/pages/shared/CostControl.jsx',
      'src/pages/shared/Purchasing.jsx',
      'src/pages/shared/Recipes.jsx'
    ];
    for (const rel of pages) {
      const txt = readSrc(rel);
      expect(txt).not.toMatch(/(?<![.\w])(?:window\.)?alert\(/);
      expect(txt).not.toMatch(/window\.prompt\(/);
    }
  });

  it('DEF-08, DEF-09, DEF-10: Modern Web Guidance & Anti-AI-Slop & Native <dialog> terpasang', () => {
    const css = readSrc('src/index.css');
    const html = readSrc('index.html');
    const dialog = readSrc('src/components/shared/ConfirmDialogHost.jsx');
    expect(css).toContain('content-visibility: auto');
    expect(css).toContain('container-type: inline-size');
    expect(css).toContain('min-height: 44px');
    expect(html).toContain('<meta name="text-scale" content="scale"');
    expect(html).toMatch(/<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin/);
    expect(dialog).toContain('<dialog');
    expect(dialog).toContain('dialog.showModal()');
  });
});
