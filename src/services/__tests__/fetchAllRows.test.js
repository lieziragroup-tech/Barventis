import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { fetchAllRows } from '../fetchAllRows';

// Klien supabase ASLI dengan fetch tiruan yang memotong di 1.000 baris seperti server.
function clientWith(total, { failFromOffset = Infinity } = {}) {
  const requests = [];
  const fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Math.min(Number(url.searchParams.get('limit') || 1000), 1000);
    if (offset >= failFromOffset) return new Response(JSON.stringify({ message: 'putus' }), { status: 500 });
    const rows = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, i) => ({ id: offset + i + 1 }));
    return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { client: createClient('https://contoh.supabase.co', 'kunci-tiruan', { global: { fetch } }), requests };
}

describe('fetchAllRows', () => {
  it('mengambil semua halaman dengan urutan unik setelah urutan milik pemanggil', async () => {
    const { client, requests } = clientWith(2500);
    const { data, error } = await fetchAllRows(client.from('transactions').select('id').order('date', { ascending: false }));

    expect(error).toBeNull();
    expect(new Set(data.map(row => row.id)).size).toBe(2500);
    expect(requests.map(url => url.searchParams.get('offset'))).toEqual(['0', '1000', '2000']);
    for (const url of requests) expect(url.searchParams.get('order')).toBe('date.desc,id.asc');
  });

  it('juga untuk rpc', async () => {
    const { client } = clientWith(1200);
    const { data } = await fetchAllRows(client.rpc('get_expected_usage_for_range_v18', {}), ['material_id']);
    expect(data).toHaveLength(1200);
  });

  it('cukup satu permintaan bila baris kurang dari satu halaman', async () => {
    const { client, requests } = clientWith(7);
    await fetchAllRows(client.from('materials').select('id'));
    expect(requests).toHaveLength(1);
  });

  it('gagal di halaman kedua mengembalikan error, bukan data sebagian', async () => {
    const { client } = clientWith(2500, { failFromOffset: 1000 });
    const { data, error } = await fetchAllRows(client.from('transactions').select('id'));
    expect(data).toBeNull();
    expect(error).toBeTruthy();
  });
});
