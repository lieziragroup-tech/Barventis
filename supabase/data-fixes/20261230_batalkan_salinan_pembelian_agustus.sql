-- Perbaikan data (bukan migrasi skema). Disetujui pemilik pada 30 Desember 2026.
-- Pembelian Agustus 2026 diimpor 6 kali; 690 salinan yang tidak lagi terhubung ke bahan
-- ditandai dibatalkan. Hanya berjalan bila kumpulan barisnya persis sama dengan yang diperiksa.
with calon as (
  select t.id, t.amount from public.transactions t
  where t.type = 'PURCHASE_IN' and not t.is_reversed and t.material_id is null
    and t.date between date '2026-08-01' and date '2026-08-31'
    and exists (
      select 1 from public.transactions s
      where s.material_id is not null and not s.is_reversed and s.type = t.type
        and s.tenant_id = t.tenant_id and s.branch_id is not distinct from t.branch_id
        and s.date = t.date and s.qty = t.qty and s.amount = t.amount and s.notes is not distinct from t.notes)
), penjaga as (
  select count(*) n, round(sum(abs(amount))) s, md5(string_agg(id::text, ',' order by id)) m from calon
), ubah as (
  update public.transactions t set is_reversed = true, updated_at = now()
  from calon, penjaga
  where t.id = calon.id and penjaga.n = 690 and penjaga.s = 167232390
    and penjaga.m = '74e58706c54fc0009650b12575cd5223'
  returning t.id
)
select count(*) as diubah, md5(string_agg(id::text, ',' order by id)) as sidik from ubah;
