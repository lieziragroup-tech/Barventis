// Fungsi database ini tidak boleh dipanggil pengguna login lagi (migrasi 20261230000004 dan 20261230000005).
// Panggilan baru dari aplikasi akan selalu gagal, jadi tidak boleh ada rujukannya di kode aplikasi.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const REVOKED = [
  'bulk_pos_sync', 'sync_pos_batch_atomic', 'process_pos_sync_atomic', 'batch_deduct_stock_atomic',
  'atomic_deduct_fefo', 'atomic_split_material_zero_waste_v18',
];

const rootDir = fileURLToPath(new URL('../../', import.meta.url));

function appSources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '__tests__') return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return appSources(path);
    return /\.(js|jsx|ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe('RPC yang hak panggilnya sudah dicabut', () => {
  it('tidak dirujuk kode aplikasi', () => {
    const hits = appSources(join(rootDir, 'src')).flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      return REVOKED.filter((name) => source.includes(name)).map((name) => `${relative(rootDir, path)}: ${name}`);
    });
    expect(hits).toEqual([]);
  });
});
