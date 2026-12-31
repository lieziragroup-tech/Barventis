-- TP-3 pengukuran (kriteria 10): impor 1.500 bahan pada tenant 3 cabang = 4.500 baris (1.500 nama unik di tiap cabang).
-- Hanya angka waktu dinding pada PostgreSQL lokal sekali pakai, BUKAN jaminan untuk Supabase hosted. Dicetak sebagai NOTICE "UKUR".
CREATE FUNCTION testh.import_ms(p_tenant uuid, p_branches uuid[]) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE t0 timestamptz; b uuid;
BEGIN
  t0 := clock_timestamp();
  FOREACH b IN ARRAY p_branches LOOP
    INSERT INTO public.materials (tenant_id, branch_id, name) SELECT p_tenant, b, 'Impor ' || g FROM generate_series(1, 1500) g;
  END LOOP;
  RETURN round(extract(epoch FROM clock_timestamp() - t0) * 1000, 0);
END $$;

DO $t$
DECLARE r uuid; c uuid; base numeric; off numeric; on_ numeric; unl numeric; bs uuid[];
BEGIN
  bs := ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];

  PERFORM testh.saklar(false);
  r := testh.mk('RESTO');
  ALTER TABLE public.materials DISABLE TRIGGER bv2_plan_limit_materials_trg;
  base := testh.import_ms(r, bs);
  ALTER TABLE public.materials ENABLE TRIGGER bv2_plan_limit_materials_trg;
  RAISE NOTICE 'UKUR garis dasar (trigger dimatikan), 4.500 baris: % ms', base;

  r := testh.mk('RESTO');
  off := testh.import_ms(r, bs);
  RAISE NOTICE 'UKUR trigger terpasang, saklar mati, 4.500 baris: % ms', off;

  PERFORM testh.saklar(true);
  r := testh.mk('RESTO');
  on_ := testh.import_ms(r, bs);
  RAISE NOTICE 'UKUR saklar hidup, RESTO (batas 1.500 nama), 4.500 baris: % ms', on_;
  PERFORM testh.expect('M1 impor RESTO 1.500 nama x 3 cabang lolos penuh tanpa penolakan', testh.cnt('materials', r) = 4500 AND public.bv2_plan_usage(r, 'materials') = 1500);

  c := testh.mk('CUSTOM');
  unl := testh.import_ms(c, bs);
  RAISE NOTICE 'UKUR saklar hidup, CUSTOM tanpa batas, 4.500 baris: % ms', unl;
  PERFORM testh.expect('M2 impor CUSTOM tanpa batas lolos penuh', testh.cnt('materials', c) = 4500);

  -- Satu baris ke-1.501 pada RESTO yang penuh ditolak, sebagai penutup bahwa angka di atas diukur pada jalur penegakan nyata.
  PERFORM testh.expect('M3 nama unik ke-1.501 pada RESTO yang penuh ditolak',
    testh.try(format($f$INSERT INTO public.materials (tenant_id, branch_id, name) VALUES (%L, %L, 'Impor 1501')$f$, r, bs[1])) = 'ERR:53400:PLAN_LIMIT|materials|1500|1500');
  PERFORM testh.saklar(false);
END $t$;
