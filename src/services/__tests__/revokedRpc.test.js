// Hak panggil fungsi ini sudah dicabut di database; panggilan baru dari aplikasi akan ditolak saat dipakai.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const migration = readFileSync(resolve(root, 'supabase/migrations/20261230000000_revoke_unused_definer_rpc.sql'), 'utf8');
const revoked = [...migration.matchAll(/^\s+'([a-z0-9_]+)',?$/gm)].map((m) => m[1]);

const walk = (path) => (statSync(path).isDirectory()
  ? readdirSync(path).filter((name) => name !== '__tests__').flatMap((name) => walk(join(path, name)))
  : [path].filter((file) => /\.(jsx?|tsx?)$/.test(file)));

describe('RPC yang haknya dicabut (D2, D4)', () => {
  it('daftarnya berisi empat fungsi', () => {
    expect(revoked).toHaveLength(4);
  });

  it('tidak dipanggil oleh aplikasi atau server', () => {
    const sources = [...walk(resolve(root, 'src')), resolve(root, 'server.ts')].map((file) => readFileSync(file, 'utf8')).join('\n');
    const called = revoked.filter((name) => new RegExp(`rpc\\(\\s*['"\`]${name}['"\`]`).test(sources));
    expect(called).toEqual([]);
  });
});
