import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const migration = read('supabase/migrations/20261222000001_preserve_master_price_on_purchase.sql');
const rollback = read('supabase/rollback/20261222000001_rollback_preserve_master_price_on_purchase.sql');
const manifest = JSON.parse(read('scripts/barventis-release.json'));

const materialUpdates = (sql) => sql.match(/UPDATE public\.materials SET[\s\S]*?WHERE/g) || [];

describe('F-23: pembelian tidak menimpa harga master (20261222000001)', () => {
  it('UPDATE stok RESTO dan CENTRAL tidak lagi mengisi price/new_price dari harga nota', () => {
    const stockUpdates = materialUpdates(migration).filter((u) => /qty_(resto|central) = COALESCE/.test(u));
    expect(stockUpdates).toHaveLength(2);
    stockUpdates.forEach((u) => {
      expect(u).not.toMatch(/\bprice\s*=/);
      expect(u).not.toMatch(/new_price\s*=/);
    });
  });

  it('harga nota dan harga sebelumnya tetap tersimpan sebagai riwayat pembelian', () => {
    expect(migration).toMatch(/INSERT INTO public\.purchase_entries[\s\S]*unit_price[\s\S]*prev_unit_price/);
    expect(migration).toMatch(/COALESCE\(NULLIF\(v_material\.new_price, 0\), v_material\.price, 0\)/);
  });

  it('idempotensi, penjaga tenant, dan WAC per lokasi tidak berubah', () => {
    expect(migration).toMatch(/get_auth_tenant_id\(\) IS DISTINCT FROM p_tenant_id/);
    expect(migration).toMatch(/idempotency_key = 'purchase:' \|\| p_request_key/);
    expect(migration).toMatch(/INSERT INTO public\.material_location_costs/);
    expect(migration).toMatch(/SET search_path TO 'public', 'pg_temp'/);
  });

  it('rollback mengembalikan penimpaan harga master pada kedua lokasi', () => {
    const stockUpdates = materialUpdates(rollback).filter((u) => /qty_(resto|central) = COALESCE/.test(u));
    expect(stockUpdates).toHaveLength(2);
    stockUpdates.forEach((u) => expect(u).toMatch(/price = p_unit_price, new_price = p_unit_price/));
  });

  it('manifest rilis mewajibkan migrasi ini', () => {
    expect(manifest.required_application_migrations).toContain('20261222000001');
  });
});
