-- TP-3 skenario 02: order kasir per hari WIB, buffer, dan pembulatan ke bawah (CX-PLAN-08).
-- Ambang tolak = floor(batas x (100 + buffer) / 100) terhadap hitungan order tenant sejak 00:00 WIB hari ini.

-- Z. Keadaan awal: saklar mati setelah TP-1 (nilai yang dipasang migrasi TP-1, TP-3 tidak mengubahnya).
DO $t$ BEGIN
  PERFORM testh.expect('Z0 saklar penegakan bernilai false setelah migrasi TP-1 dan TP-3 dipasang', public.bv2_plan_enforcement_enabled() IS FALSE);
END $t$;

-- F1. UMKM: 150 per hari, buffer 10 persen, jadi ditolak pada order ke-166 (hitungan 165).
DO $t$
DECLARE u uuid; x text; w timestamptz := testh.wib_today();
BEGIN
  PERFORM testh.saklar(false);
  u := testh.mk('UMKM');
  PERFORM testh.orders_n(u, 164, w + interval '1 minute');
  PERFORM testh.orders_n(u, 10, w - interval '1 minute');
  PERFORM testh.saklar(true);
  PERFORM testh.expect('F1 hitungan hari ini 164 (10 order kemarin 23:59 WIB tidak dihitung)', public.bv2_plan_usage(u, 'pos_orders') = 164);
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, u));
  PERFORM testh.expect('F2 order ke-165 lolos pada ambang 165 (' || x || ')', x = 'OK');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, u));
  PERFORM testh.expect('F3 order ke-166 ditolak, batas yang dilaporkan adalah batas paket (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|pos_orders|150|165');
  PERFORM testh.expect('F4 order yang ditolak tidak tertulis', public.bv2_plan_usage(u, 'pos_orders') = 165);
  PERFORM testh.saklar(false);
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, u));
  PERFORM testh.expect('F5 saklar mati: order melewati ambang lolos (' || x || ')', x = 'OK');
END $t$;

-- F2. Batas hari WIB: pergantian hari tepat 00:00 WIB (bukan UTC).
DO $t$
DECLARE yest uuid; today_start uuid; today_end uuid; tomorrow uuid; x text; w timestamptz := testh.wib_today();
BEGIN
  PERFORM testh.saklar(false);
  yest := testh.mk('UMKM');        PERFORM testh.orders_n(yest, 165, w - interval '1 second');
  today_start := testh.mk('UMKM'); PERFORM testh.orders_n(today_start, 165, w);
  today_end := testh.mk('UMKM');   PERFORM testh.orders_n(today_end, 165, w + interval '23 hours 59 minutes 59 seconds');
  tomorrow := testh.mk('UMKM');    PERFORM testh.orders_n(tomorrow, 165, w + interval '1 day');
  PERFORM testh.saklar(true);
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, yest));
  PERFORM testh.expect('F6 165 order pada 23:59:59 WIB kemarin tidak dihitung hari ini: lolos (' || x || ')', x = 'OK');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, today_start));
  PERFORM testh.expect('F7 165 order tepat 00:00:00 WIB hari ini dihitung: ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|pos_orders|150|165');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, today_end));
  PERFORM testh.expect('F8 165 order pada 23:59:59 WIB hari ini dihitung: ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|pos_orders|150|165');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, tomorrow));
  PERFORM testh.expect('F9 165 order tepat 00:00:00 WIB besok bukan hari ini: lolos (' || x || ')', x = 'OK');
  PERFORM testh.saklar(false);
END $t$;

-- F3. Buffer dan pembulatan ke bawah; RESTO 1.500 per hari dengan ambang 1.650.
DO $t$
DECLARE a uuid; b uuid; c uuid; d uuid; r uuid; x text; w timestamptz := testh.wib_today();
BEGIN
  PERFORM testh.saklar(false);
  a := testh.mk('CUSTOM', 'ACTIVE', '{"max_pos_orders_per_day": 15, "pos_soft_buffer_pct": 10}'::jsonb);  -- floor(16,5) = 16
  b := testh.mk('CUSTOM', 'ACTIVE', '{"max_pos_orders_per_day": 10, "pos_soft_buffer_pct": 0}'::jsonb);   -- 10
  c := testh.mk('CUSTOM', 'ACTIVE', '{"max_pos_orders_per_day": 10, "pos_soft_buffer_pct": 100}'::jsonb); -- 20
  d := testh.mk('CUSTOM', 'ACTIVE', '{"max_pos_orders_per_day": 0, "pos_soft_buffer_pct": 10}'::jsonb);   -- 0
  r := testh.mk('RESTO');
  PERFORM testh.orders_n(a, 15, w + interval '1 hour');
  PERFORM testh.orders_n(b, 10, w + interval '1 hour');
  PERFORM testh.orders_n(c, 19, w + interval '1 hour');
  PERFORM testh.orders_n(r, 1649, w + interval '1 hour');
  PERFORM testh.saklar(true);
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, a));
  PERFORM testh.expect('F10 batas 15 buffer 10 persen: order ke-16 lolos karena floor(16,5) = 16 (' || x || ')', x = 'OK');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, a));
  PERFORM testh.expect('F11 order ke-17 ditolak pada hitungan 16 (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|pos_orders|15|16');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, b));
  PERFORM testh.expect('F12 buffer 0: ditolak tepat di batas (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|pos_orders|10|10');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, c));
  PERFORM testh.expect('F13 buffer 100 persen: order ke-20 lolos (' || x || ')', x = 'OK');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, c));
  PERFORM testh.expect('F14 buffer 100 persen: order ke-21 ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|pos_orders|10|20');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, d));
  PERFORM testh.expect('F15 batas 0: semua order ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|pos_orders|0|0');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, r));
  PERFORM testh.expect('F16 RESTO order ke-1650 lolos (' || x || ')', x = 'OK');
  x := testh.try(format($f$INSERT INTO public.pos_orders (tenant_id) VALUES (%L)$f$, r));
  PERFORM testh.expect('F17 RESTO order ke-1651 ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|pos_orders|1500|1650');
  PERFORM testh.saklar(false);
END $t$;
