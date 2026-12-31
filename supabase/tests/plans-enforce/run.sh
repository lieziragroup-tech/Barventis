#!/usr/bin/env bash
# Menguji migrasi TP-3 (20261227000200, penegakan batas dan fitur paket) pada PostgreSQL lokal sekali pakai.
# Urutan: harness TP-1 (skema minimal, bukan skema Supabase) -> seed -> TP-1 -> audit stub -> TP-2 -> PL-12 -> tambahan TP-3
# (indeks unik, invoices, transfer, auth.users) -> migrasi TP-3 (dua kali, idempotency) -> skenario 01..03 -> konkurensi dua sesi
# -> pengukuran 04 -> rollback dan pasang ulang.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/plans-enforce/run.sh
# Mutasi (bukti tes menggigit): MUTATION=<nama> bash .../run.sh harus GAGAL; bash .../run.sh --mutations menjalankan semuanya
# dan gagal bila ada satu saja yang lolos. Database "bvtest3" DIHAPUS dan dibuat ulang; jangan arahkan ke database berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mdir="$here/../../migrations"
mig1="$mdir/20261227000000_plans_catalog_and_subscriptions.sql"
mig2="$mdir/20261227000100_plans_superadmin_rpcs.sql"
mig21="$mdir/20261227000110_plan_setting_changes.sql"
mig3="$mdir/20261227000200_plans_enforce_limits.sql"
rb3="$here/../../rollback/20261227000200_rollback_plans_enforce_limits.sql"
h1="$here/../plans-schema"
rpc="$here/../plans-rpc"

MUTATIONS="ge_to_gt rows_not_names case_sensitive_names inactive_name_counts deleted_name_counts reactivate_materials reactivate_users
reactivate_recipes edit_counts users_conflict utc_day no_lock no_central_gate no_po_gate grace_blocks no_saklar_limit no_saklar_feature
null_rejects buffer_ignored buffer_ceil msg_cap no_suspended_limit suspended_after_null feature_fail_open grant_exec"

if [ "${1:-}" = "--mutations" ]; then
  caught=0; escaped=""; total=0
  for m in $MUTATIONS; do
    total=$((total + 1))
    if out="$(MUTATION="$m" bash "$0" 2>&1)"; then
      escaped="$escaped $m"; echo "LOLOS   $m"
    else
      why="$(echo "$out" | grep -m1 -E "ASSERT GAGAL|GAGAL" | sed 's/^psql:[^ ]* //' | cut -c1-140)"
      caught=$((caught + 1)); echo "TERTANGKAP $m  <- ${why:-gagal}"
    fi
  done
  echo "RINGKAS mutasi: $caught/$total tertangkap"
  [ -z "$escaped" ] || { echo "GAGAL: mutasi lolos:$escaped"; exit 1; }
  exit 0
fi

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
cp "$mig1" "$tmp/m1.sql"; cp "$mig3" "$tmp/m3.sql"
if [ -n "${MUTATION:-}" ]; then
  python3 -I - "$MUTATION" "$tmp/m1.sql" "$tmp/m3.sql" <<'PY'
import re, sys
name, f1, f3 = sys.argv[1:4]
files = {"1": f1, "3": f3}
text = {k: open(v).read() for k, v in files.items()}
def sub(which, pattern, repl, count=1):
    text[which], n = re.subn(pattern, repl, text[which], count=count, flags=re.S)
    if n == 0: sys.exit("mutasi tidak menemukan target: %s (%s)" % (name, pattern[:40]))
SUSP = r"  IF public\.bv2_tenant_effective_state\(p_tenant\) = 'SUSPENDED' THEN\n    RAISE EXCEPTION 'PLAN_SUSPENDED' USING ERRCODE = '53400';\n  END IF;\n"
SUSP_TXT = "  IF public.bv2_tenant_effective_state(p_tenant) = 'SUSPENDED' THEN\n    RAISE EXCEPTION 'PLAN_SUSPENDED' USING ERRCODE = '53400';\n  END IF;\n"
if name == "ge_to_gt": sub("3", r"IF v_used >= v_cap THEN", "IF v_used > v_cap THEN")
elif name == "rows_not_names": sub("3", r"  IF p_name IS NOT NULL THEN\n.*?\n    END IF;\n  END IF;\n", "")
elif name == "case_sensitive_names": sub("3", r"lower\(btrim\(m\.name\)\) = lower\(btrim\(p_name\)\)", "btrim(m.name) = btrim(p_name)")
elif name == "inactive_name_counts": sub("3", r"m\.is_active IS TRUE AND lower", "lower")
elif name == "deleted_name_counts": sub("3", r"r\.deleted_at IS NULL AND lower", "lower")
elif name == "reactivate_materials": sub("3", r"BEFORE INSERT OR UPDATE OF is_active ON public\.materials", "BEFORE INSERT ON public.materials")
elif name == "reactivate_users": sub("3", r"BEFORE INSERT OR UPDATE OF is_active ON public\.users", "BEFORE INSERT ON public.users")
elif name == "reactivate_recipes": sub("3", r"BEFORE INSERT OR UPDATE OF deleted_at ON public\.recipes", "BEFORE INSERT ON public.recipes")
elif name == "edit_counts": sub("3", r"IF NEW\.is_active IS NOT TRUE OR \(TG_OP = 'UPDATE' AND OLD\.is_active IS TRUE\) THEN RETURN NEW; END IF;", "IF NEW.is_active IS NOT TRUE THEN RETURN NEW; END IF;")
elif name == "users_conflict": sub("3", r"    IF TG_OP = 'INSERT' AND EXISTS \(SELECT 1 FROM public\.users u WHERE u\.id = NEW\.id\) THEN RETURN NEW; END IF;\n", "")
elif name == "utc_day": sub("1", r"v_start := \(\(now\(\) AT TIME ZONE 'Asia/Jakarta'\)::date\)::timestamp AT TIME ZONE 'Asia/Jakarta';", "v_start := ((now() AT TIME ZONE 'UTC')::date)::timestamp AT TIME ZONE 'UTC';")
elif name == "no_lock": sub("3", r"    PERFORM pg_advisory_xact_lock\(.*?\);\n", "")
elif name == "no_central_gate": sub("3", r"CREATE TRIGGER bv2_plan_feature_central_ibt_trg.*?\('central_ibt'\);\n", "")
elif name == "no_po_gate": sub("3", r"CREATE TRIGGER bv2_plan_feature_po_flow_trg.*?\('po_flow'\);\n", "")
elif name == "grace_blocks": sub("3", r"= 'SUSPENDED' THEN\n    RAISE EXCEPTION 'PLAN_SUSPENDED'", "IN ('SUSPENDED', 'GRACE') THEN\n    RAISE EXCEPTION 'PLAN_SUSPENDED'")
elif name == "no_saklar_limit":
    sub("3", r"IF p_tenant IS NULL OR NOT public\.bv2_plan_enforcement_enabled\(\) THEN\n    RETURN;\n  END IF;\n  v_key", "IF p_tenant IS NULL THEN\n    RETURN;\n  END IF;\n  v_key")
    sub("3", r"  IF NOT public\.bv2_plan_enforcement_enabled\(\) THEN\n    RETURN NEW;\n  END IF;\n\n  IF v_res = 'branches'", "  IF v_res = 'branches'")
elif name == "no_saklar_feature": sub("3", r"(public\.bv2_assert_plan_feature\(p_tenant uuid, p_feature text\).*?)IF p_tenant IS NULL OR NOT public\.bv2_plan_enforcement_enabled\(\) THEN", r"\1IF p_tenant IS NULL THEN")
elif name == "null_rejects":
    sub("3", r"  IF jsonb_typeof\(v_limits -> v_key\) IS DISTINCT FROM 'number' THEN\n    RETURN;\n  END IF;\n  v_limit := floor\(\(v_limits ->> v_key\)::numeric\)::bigint;", "  v_limit := floor(COALESCE((v_limits ->> v_key)::numeric, 0))::bigint;")
elif name == "buffer_ignored": sub("3", r"    v_cap := floor\(v_limit::numeric.*?::bigint;\n", "    v_cap := v_limit;\n")
elif name == "buffer_ceil": sub("3", r"v_cap := floor\(v_limit::numeric", "v_cap := ceil(v_limit::numeric")
elif name == "msg_cap": sub("3", r"p_resource, v_limit, v_used USING", "p_resource, v_cap, v_used USING")
elif name == "no_suspended_limit": sub("3", SUSP, "")
elif name == "suspended_after_null":
    sub("3", SUSP, "")
    sub("3", r"(  v_limit := floor\(\(v_limits ->> v_key\)::numeric\)::bigint;\n)", r"\1" + SUSP_TXT)
elif name == "feature_fail_open": sub("3", r"->> p_feature\) IS DISTINCT FROM 'true' THEN", "->> p_feature) = 'false' THEN")
elif name == "grant_exec": sub("3", r"REVOKE ALL ON FUNCTION\n  public\.bv2_assert_plan_limit.*?FROM PUBLIC, anon, authenticated;\n", "")
else: sys.exit("MUTATION tidak dikenal: " + name)
for k, v in files.items(): open(v, "w").write(text[k])
PY
fi

ps="psql -v ON_ERROR_STOP=1 -q"
$ps -d postgres -c "DROP DATABASE IF EXISTS bvtest3" -c "CREATE DATABASE bvtest3"
db=bvtest3
run_file() { # $1 = berkas; menampilkan NOTICE/ERROR, berhenti bila psql gagal
  local rc=0 out
  echo "### $(basename "$1")"
  out="$($ps -d $db -f "$1" 2>&1)" || rc=$?
  { echo "$out" | grep -E "NOTICE|ERROR" | sed 's/^psql:[^ ]* //'; } || true
  if [ "$rc" -ne 0 ]; then echo "GAGAL pada $(basename "$1") (kode $rc)"; exit 1; fi
}
q() { $ps -d $db -Atc "$1"; }
run_file "$h1/00_harness.sql"
run_file "$h1/01_seed.sql"
run_file "$tmp/m1.sql"
run_file "$rpc/00_audit.sql"
run_file "$mig2"
run_file "$mig21"
run_file "$here/00_enforce_schema.sql"
run_file "$tmp/m3.sql"
echo "### migrasi TP-3 dijalankan kedua kali (harus idempotent)"
run_file "$tmp/m3.sql"
run_file "$here/01_limits.sql"
run_file "$here/02_pos.sql"
run_file "$here/03_state_features.sql"

# Konkurensi (kriteria 4): sesi A mengambil slot terakhir lalu menahan transaksi; sesi B datang saat A belum commit.
# Tanpa kunci advisory B menghitung 4 (baris A belum terlihat) dan lolos, sehingga total melebihi batas.
echo "### konkurensi dua sesi pada slot terakhir order kasir"
tid="$(q "SELECT testh.mk('CUSTOM', 'ACTIVE', '{\"max_pos_orders_per_day\": 5, \"pos_soft_buffer_pct\": 0}'::jsonb)")"
q "SELECT testh.orders_n('$tid', 4, now()); SELECT testh.saklar(true)" >/dev/null
( $ps -d $db -Atc "BEGIN; INSERT INTO public.pos_orders (tenant_id) VALUES ('$tid'); SELECT pg_sleep(2.5); COMMIT" >"$tmp/a.out" 2>&1; echo "rc=$?" >>"$tmp/a.out" ) &
pid_a=$!
sleep 0.8
( $ps -d $db -Atc "INSERT INTO public.pos_orders (tenant_id) VALUES ('$tid')" >"$tmp/b.out" 2>&1; echo "rc=$?" >>"$tmp/b.out" ) &
pid_b=$!
wait "$pid_a" "$pid_b" || true
n_orders="$(q "SELECT count(*) FROM public.pos_orders WHERE tenant_id = '$tid'")"
q "SELECT testh.saklar(false)" >/dev/null
if [ "$n_orders" != "5" ]; then echo "GAGAL: konkurensi: $n_orders order setelah dua sesi serentak pada slot terakhir (harus 5). A: $(tr '\n' ' ' <"$tmp/a.out") B: $(tr '\n' ' ' <"$tmp/b.out")"; exit 1; fi
grep -q "PLAN_LIMIT|pos_orders|5|5" "$tmp/b.out" || { echo "GAGAL: konkurensi: sesi B tidak menerima PLAN_LIMIT: $(tr '\n' ' ' <"$tmp/b.out")"; exit 1; }
echo "OK  konkurensi: tepat 5 order; sesi B ditolak PLAN_LIMIT|pos_orders|5|5 setelah menunggu sesi A commit"

if [ -n "${MUTATION:-}" ]; then
  echo "MUTASI $MUTATION: seluruh asersi lolos (mutasi TIDAK tertangkap)"; exit 0
fi

run_file "$here/04_timing.sql"

echo "### rollback TP-3: objek hilang, data tidak berubah, pembatasan hilang"
snap() { q "SELECT (SELECT count(*) FROM public.branches)||'/'||(SELECT count(*) FROM public.users)||'/'||(SELECT count(*) FROM public.materials)||'/'||(SELECT count(*) FROM public.recipes)||'/'||(SELECT count(*) FROM public.pos_orders)||'/'||(SELECT md5(string_agg(s::text,'|' ORDER BY tenant_id)) FROM public.tenant_subscriptions s)"; }
before="$(snap)"
$ps -d $db -f "$rb3"
after="$(snap)"
gone="$(q "SELECT (SELECT count(*) FROM pg_trigger WHERE (tgname LIKE 'bv2\_plan\_limit\_%' OR tgname LIKE 'bv2\_plan\_feature\_%') AND NOT tgisinternal)||'/'||(SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('bv2_assert_plan_limit','bv2_assert_plan_feature','bv2_plan_limit_trg','bv2_plan_feature_trg'))||'/'||(SELECT count(*) FROM pg_indexes WHERE indexname='pos_orders_tenant_created_idx')")"
[ "$gone" = "0/0/0" ] || { echo "GAGAL: rollback menyisakan objek ($gone)"; exit 1; }
[ "$before" = "$after" ] || { echo "GAGAL: rollback mengubah data ($before -> $after)"; exit 1; }
echo "OK  rollback: 7 trigger, 4 fungsi, 1 indeks hilang; data utuh ($after)"
$ps -d $db -f "$rb3"
echo "OK  rollback dijalankan ulang tanpa galat"
over="$(q "SELECT testh.saklar(true); SELECT testh.try(format('INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, ''RB'', ''RB'')', testh.mk('UMKM')))" | tail -1)"
[ "$over" = "OK" ] || { echo "GAGAL: setelah rollback pembuatan cabang UMKM seharusnya lolos ($over)"; exit 1; }
q "SELECT testh.mk('UMKM')" >/dev/null
u_rb="$(q "SELECT testh.mk('UMKM')")"
q "SELECT testh.branches('$u_rb', 2)" >/dev/null
[ "$(q "SELECT testh.cnt('branches', '$u_rb')")" = "2" ] || { echo "GAGAL: setelah rollback UMKM seharusnya bisa punya 2 cabang"; exit 1; }
echo "OK  setelah rollback saklar hidup tidak menolak apa pun (2 cabang pada UMKM lolos)"
echo "### pasang ulang setelah rollback, lalu satu penolakan nyata"
run_file "$mig3"
q "SELECT testh.saklar(true)" >/dev/null
again="$(q "SELECT testh.try(format('INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, ''RB2'', ''RB2'')', '$u_rb'))")"
q "SELECT testh.saklar(false)" >/dev/null
[ "$again" = "ERR:53400:PLAN_LIMIT|branches|1|2" ] || { echo "GAGAL: setelah pasang ulang penolakan tidak kembali ($again)"; exit 1; }
echo "OK  pasang ulang: penolakan kembali ($again)"
