-- Skenario TP-2, bagian 2: record_subscription_payment_v1 dan void_subscription_payment_v1 (kriteria 2 dan 3).
-- Akhir periode dinyatakan relatif terhadap hari ini WIB agar tes stabil kapan pun dijalankan.

-- C. Mencatat pembayaran ---------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  t1 constant text := 'aaaaaaaa-0000-0000-0000-000000000001';
  t2 constant text := 'aaaaaaaa-0000-0000-0000-000000000002';
  t3 constant text := 'aaaaaaaa-0000-0000-0000-000000000003';
  t4 constant text := 'aaaaaaaa-0000-0000-0000-000000000004';
  t5 constant text := 'aaaaaaaa-0000-0000-0000-000000000005';
  t6 constant text := 'aaaaaaaa-0000-0000-0000-000000000006';
  sa constant uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  today date := testh.today();
  d date := testh.d15();
  r jsonb; n bigint; p record; s record;
BEGIN
  -- C1 tenant aktif sampai D: periode baru mulai di D dan panjang 1 bulan (kriteria 2).
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','RESTO','ACTIVE',NULL,'%s'::date)$q$, t2, d));
  n := testh.audit_n();
  r := testh.rpc(format($q$public.record_subscription_payment_v1('%s',199000,'%s'::date,1,'TRANSFER','  TRX-1  ')$q$, t2, today));
  SELECT * INTO p FROM public.subscription_payments WHERE id = (r ->> 'payment_id')::uuid;
  PERFORM testh.expect('C1a periode mulai di akhir periode lama dan berakhir 1 bulan sesudahnya',
    p.period_start = d AND p.period_end = (d + interval '1 month')::date AND r ->> 'period_end' = p.period_end::text AND r ->> 'effective_state' = 'ACTIVE');
  PERFORM testh.expect('C1b langganan mengikuti pembayaran', (SELECT period_end FROM public.tenant_subscriptions WHERE tenant_id = t2::uuid) = p.period_end
    AND (SELECT period_start FROM public.tenant_subscriptions WHERE tenant_id = t2::uuid) = d AND (SELECT state FROM public.tenant_subscriptions WHERE tenant_id = t2::uuid) = 'ACTIVE');
  PERFORM testh.expect('C1c baris buku: nominal, metode, referensi dipangkas, pencatat, belum void',
    p.amount_idr = 199000 AND p.method = 'TRANSFER' AND p.reference_note = 'TRX-1' AND p.recorded_by = sa AND p.paid_at = today AND p.voided_at IS NULL);
  PERFORM testh.expect('C1d tepat satu baris audit RECORD_SUBSCRIPTION_PAYMENT dengan rincian periode',
    testh.audit_n() = n + 1 AND (SELECT count(*) FROM public.audit_logs WHERE action = 'RECORD_SUBSCRIPTION_PAYMENT' AND tenant_id = t2::uuid
      AND target_id = p.id::text AND user_id = sa AND (details ->> 'period_start')::date = d AND (details ->> 'previous_period_end')::date = d) = 1);

  -- C2 tenant kedaluwarsa: periode mulai hari ini (bukan akhir periode lama).
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','UMKM','ACTIVE',NULL,'%s'::date)$q$, t6, today - 30));
  PERFORM testh.expect('C2a sebelum bayar: lewat masa tenggang 7 hari = SUSPENDED', public.bv2_tenant_effective_state(t6::uuid) = 'SUSPENDED');
  r := testh.rpc(format($q$public.record_subscription_payment_v1('%s',50000,'%s'::date,1,'QRIS')$q$, t6, today));
  SELECT * INTO p FROM public.subscription_payments WHERE id = (r ->> 'payment_id')::uuid;
  PERFORM testh.expect('C2b periode today .. today + 1 bulan, status efektif ACTIVE, referensi kosong menjadi NULL',
    p.period_start = today AND p.period_end = (today + interval '1 month')::date AND r ->> 'effective_state' = 'ACTIVE' AND p.reference_note IS NULL);

  -- C3 TRIAL menjadi ACTIVE; akhir uji coba dikosongkan.
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','RESTO','TRIAL')$q$, t1));
  r := testh.rpc(format($q$public.record_subscription_payment_v1('%s',597000,'%s'::date,3,'CASH')$q$, t1, today));
  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid;
  PERFORM testh.expect('C3 TRIAL ke ACTIVE: trial kosong, periode today .. today + 3 bulan',
    s.state = 'ACTIVE' AND s.trial_ends_at IS NULL AND s.period_start = today AND s.period_end = (today + interval '3 months')::date AND r ->> 'effective_state' = 'ACTIVE');

  -- C4 CUSTOM tanpa akhir periode (hasil backfill) menjadi berperiode saat dibayar.
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','CUSTOM','ACTIVE')$q$, t4));
  r := testh.rpc(format($q$public.record_subscription_payment_v1('%s',399000,'%s'::date,1,'TRANSFER','kontrak')$q$, t4, today));
  PERFORM testh.expect('C4 CUSTOM tanpa akhir: periode mulai hari ini', (r ->> 'period_start')::date = today AND (r ->> 'period_end')::date = (today + interval '1 month')::date);

  -- C5 akhir bulan dipangkas ke hari terakhir bulan tujuan (tahun bukan kabisat).
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','UMKM','ACTIVE',NULL,'2031-01-31'::date)$q$, t5));
  r := testh.rpc(format($q$public.record_subscription_payment_v1('%s',50000,'%s'::date,1,'CASH')$q$, t5, today));
  PERFORM testh.expect('C5 31 Jan 2031 + 1 bulan = 28 Feb 2031', r ->> 'period_end' = '2031-02-28');

  -- C6 t3 berstatus tenants.status = suspended: pembayaran tercatat, tetapi pemulihan akses tetap lewat tombol Aktifkan.
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','UMKM','ACTIVE',NULL,'%s'::date)$q$, t3, today + 5));
  r := testh.rpc(format($q$public.record_subscription_payment_v1('%s',50000,'%s'::date,1,'CASH')$q$, t3, today));
  PERFORM testh.expect('C6 status tenant suspended tidak dibuka oleh pembayaran', r ->> 'effective_state' = 'SUSPENDED'
    AND (SELECT status FROM public.tenants WHERE id = t3::uuid) = 'suspended');

  -- C7 validasi: tepat kode yang diharapkan, tanpa baris buku dan tanpa audit baru.
  n := testh.audit_n();
  PERFORM testh.expect('C7a nominal 0', testh.sa_err(format($q$public.record_subscription_payment_v1('%s',0,'%s'::date,1,'CASH')$q$, t2, today)) = 'ERR:22023');
  PERFORM testh.expect('C7b nominal negatif', testh.sa_err(format($q$public.record_subscription_payment_v1('%s',-5,'%s'::date,1,'CASH')$q$, t2, today)) = 'ERR:22023');
  PERFORM testh.expect('C7c nominal NULL', testh.sa_err(format($q$public.record_subscription_payment_v1('%s',NULL,'%s'::date,1,'CASH')$q$, t2, today)) = 'ERR:22023');
  PERFORM testh.expect('C7d bulan 0', testh.sa_err(format($q$public.record_subscription_payment_v1('%s',10,'%s'::date,0,'CASH')$q$, t2, today)) = 'ERR:22023');
  PERFORM testh.expect('C7e bulan 37', testh.sa_err(format($q$public.record_subscription_payment_v1('%s',10,'%s'::date,37,'CASH')$q$, t2, today)) = 'ERR:22023');
  PERFORM testh.expect('C7f metode tak dikenal', testh.sa_err(format($q$public.record_subscription_payment_v1('%s',10,'%s'::date,1,'BITCOIN')$q$, t2, today)) = 'ERR:22023');
  PERFORM testh.expect('C7g tanggal bayar besok', testh.sa_err(format($q$public.record_subscription_payment_v1('%s',10,'%s'::date,1,'CASH')$q$, t2, today + 1)) = 'ERR:22023');
  PERFORM testh.expect('C7h tanggal bayar NULL', testh.sa_err(format($q$public.record_subscription_payment_v1('%s',10,NULL,1,'CASH')$q$, t2)) = 'ERR:22023');
  PERFORM testh.expect('C7i tenant tidak ada', testh.sa_err(format($q$public.record_subscription_payment_v1(gen_random_uuid(),10,'%s'::date,1,'CASH')$q$, today)) = 'ERR:P0002');
  INSERT INTO public.tenants(id, name, company_name) VALUES ('aaaaaaaa-0000-0000-0000-000000000007', 't7', 'Tenant Tujuh');
  PERFORM testh.expect('C7j tenant tanpa langganan ditolak 55000 (setel paket dulu)', testh.sa_err($q$public.record_subscription_payment_v1('aaaaaaaa-0000-0000-0000-000000000007',10,current_date - 1,1,'CASH')$q$) = 'ERR:55000');
  DELETE FROM public.tenants WHERE id = 'aaaaaaaa-0000-0000-0000-000000000007';
  PERFORM testh.expect('C7k pembayaran identik dalam 2 menit ditolak 23505 (klik ganda)',
    testh.sa_err(format($q$public.record_subscription_payment_v1('%s',199000,'%s'::date,1,'TRANSFER','TRX-1')$q$, t2, today)) = 'ERR:23505');
  PERFORM testh.expect('C7l penolakan tidak menambah audit maupun baris buku', testh.audit_n() = n AND (SELECT count(*) FROM public.subscription_payments) = 6);
  r := testh.rpc(format($q$public.record_subscription_payment_v1('%s',199000,'%s'::date,1,'TRANSFER','TRX-2')$q$, t2, today));
  PERFORM testh.expect('C7m referensi berbeda lolos dan berantai: mulai di akhir periode sebelumnya',
    (r ->> 'period_start')::date = (d + interval '1 month')::date AND (r ->> 'period_end')::date = (d + interval '2 months')::date);
END $$;

-- D. Void ----------------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  t2 constant text := 'aaaaaaaa-0000-0000-0000-000000000002';
  t4 constant text := 'aaaaaaaa-0000-0000-0000-000000000004';
  t6 constant text := 'aaaaaaaa-0000-0000-0000-000000000006';
  sa constant uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  today date := testh.today();
  d date := testh.d15();
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; pt6 uuid; pt4 uuid;
  r jsonb; n bigint; a record;
BEGIN
  SELECT id INTO p1 FROM public.subscription_payments WHERE tenant_id = t2::uuid AND reference_note = 'TRX-1';
  SELECT id INTO p2 FROM public.subscription_payments WHERE tenant_id = t2::uuid AND reference_note = 'TRX-2';

  -- D1 void pembayaran terakhir mengembalikan akhir periode ke akhir pembayaran sebelumnya (kriteria 2).
  n := testh.audit_n();
  r := testh.rpc(format($q$public.void_subscription_payment_v1('%s','salah catat tenant')$q$, p2));
  PERFORM testh.expect('D1a akhir periode kembali ke akhir pembayaran pertama', (r ->> 'period_end')::date = (d + interval '1 month')::date
    AND (SELECT period_end FROM public.tenant_subscriptions WHERE tenant_id = t2::uuid) = (d + interval '1 month')::date);
  PERFORM testh.expect('D1b pembayaran ditandai void dengan alasan', (SELECT voided_at IS NOT NULL AND void_reason = 'salah catat tenant' FROM public.subscription_payments WHERE id = p2));
  SELECT * INTO a FROM public.audit_logs WHERE action = 'VOID_SUBSCRIPTION_PAYMENT' AND tenant_id = t2::uuid;
  PERFORM testh.expect('D1c tepat satu baris audit VOID dengan periode sebelum dan sesudah',
    testh.audit_n() = n + 1 AND testh.audit_n('VOID_SUBSCRIPTION_PAYMENT') = 1 AND a.user_id = sa AND a.target_id = p2::text
    AND (a.details ->> 'period_end_before')::date = (d + interval '2 months')::date AND (a.details ->> 'period_end_after')::date = (d + interval '1 month')::date
    AND a.details ->> 'reason' = 'salah catat tenant');
  PERFORM testh.expect('D1d void kedua ditolak 55000 dan tidak menambah audit', testh.sa_err(format($q$public.void_subscription_payment_v1('%s','lagi')$q$, p2)) = 'ERR:55000'
    AND testh.audit_n('VOID_SUBSCRIPTION_PAYMENT') = 1);
  PERFORM testh.expect('D1e alasan kosong ditolak 22023 dan pembayaran tetap berlaku',
    testh.sa_err(format($q$public.void_subscription_payment_v1('%s','   ')$q$, p1)) = 'ERR:22023' AND testh.sa_err(format($q$public.void_subscription_payment_v1('%s',NULL)$q$, p1)) = 'ERR:22023'
    AND (SELECT voided_at IS NULL FROM public.subscription_payments WHERE id = p1));
  PERFORM testh.expect('D1f id tidak dikenal P0002 dan id NULL 22023', testh.sa_err($q$public.void_subscription_payment_v1(gen_random_uuid(),'x')$q$) = 'ERR:P0002'
    AND testh.sa_err($q$public.void_subscription_payment_v1(NULL,'x')$q$) = 'ERR:22023');
  PERFORM testh.expect('D1g buku tetap append-only: ubah nominal pembayaran void tetap 42501',
    testh.run_as('postgres', NULL, format($q$UPDATE public.subscription_payments SET amount_idr = 1 WHERE id = '%s'$q$, p2)) = 'ERR:42501');

  -- D2 void pembayaran lama saat ada pembayaran yang lebih baru tidak menggeser periode berjalan.
  r := testh.rpc(format($q$public.record_subscription_payment_v1('%s',199001,'%s'::date,1,'TRANSFER','TRX-3')$q$, t2, today));
  p3 := (r ->> 'payment_id')::uuid;
  PERFORM testh.expect('D2a pembayaran ketiga mulai di akhir periode pertama', (r ->> 'period_start')::date = (d + interval '1 month')::date);
  r := testh.rpc(format($q$public.void_subscription_payment_v1('%s','koreksi pembayaran lama')$q$, p1));
  PERFORM testh.expect('D2b void pembayaran lama: akhir periode tidak berubah', (r ->> 'period_end')::date = (d + interval '2 months')::date
    AND (SELECT period_end FROM public.tenant_subscriptions WHERE tenant_id = t2::uuid) = (d + interval '2 months')::date);
  -- D2c void pembayaran penentu saat pembayaran lain yang masih berlaku berakhir lebih awal: ikuti akhir terbesar yang tersisa.
  r := testh.rpc(format($q$public.void_subscription_payment_v1('%s','koreksi terakhir')$q$, p3));
  PERFORM testh.expect('D2c tidak ada pembayaran tersisa: akhir periode = awal pembayaran yang dibatalkan', (r ->> 'period_end')::date = (d + interval '1 month')::date);

  -- D3 satu-satunya pembayaran tenant kedaluwarsa: void kembali ke hari pembayaran (awal periode pembayaran itu).
  SELECT id INTO pt6 FROM public.subscription_payments WHERE tenant_id = t6::uuid;
  r := testh.rpc(format($q$public.void_subscription_payment_v1('%s','pembayaran bukan milik tenant ini')$q$, pt6));
  PERFORM testh.expect('D3 akhir periode kembali ke awal pembayaran (hari ini)', (r ->> 'period_end')::date = today
    AND (SELECT period_start <= period_end FROM public.tenant_subscriptions WHERE tenant_id = t6::uuid));

  -- D4 akhir periode yang diperpanjang manual melebihi pembayaran tidak disentuh void.
  SELECT id INTO pt4 FROM public.subscription_payments WHERE tenant_id = t4::uuid;
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','CUSTOM','ACTIVE',NULL,'%s'::date)$q$, t4, today + 90));
  r := testh.rpc(format($q$public.void_subscription_payment_v1('%s','uji perpanjangan manual')$q$, pt4));
  PERFORM testh.expect('D4 perpanjangan manual lebih panjang tetap utuh', (r ->> 'period_end')::date = today + 90);

  -- D5 pembayaran void tidak ikut dihitung saat pembayaran berikutnya: periode berantai dari akhir yang berlaku.
  r := testh.rpc(format($q$public.record_subscription_payment_v1('%s',199002,'%s'::date,1,'CASH','TRX-4')$q$, t2, today));
  p4 := (r ->> 'payment_id')::uuid;
  PERFORM testh.expect('D5 pembayaran baru berantai dari akhir periode saat ini (void tidak dihitung)', (r ->> 'period_start')::date = (d + interval '1 month')::date);
END $$;
