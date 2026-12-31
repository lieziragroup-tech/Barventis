#!/usr/bin/env bash
# Menjalankan migrasi 20261227000000 (TP-1) pada PostgreSQL lokal sekali pakai dengan skema minimal (bukan skema Supabase),
# memeriksa asersi skenario, lalu menguji rollback beserta dua pengamannya.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/plans-schema/run.sh
# Mutasi (bukti tes menggigit): MUTATION=<nama> bash .../run.sh  -> harus GAGAL pada asersi terkait. Nama: lihat daftar di bawah.
# Database "bvtest" DIHAPUS dan dibuat ulang; jangan arahkan ke database berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mig="$here/../../migrations/20261227000000_plans_catalog_and_subscriptions.sql"
rb="$here/../../rollback/20261227000000_rollback_plans_catalog_and_subscriptions.sql"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
if [ -n "${MUTATION:-}" ]; then
  python3 -I - "$MUTATION" "$mig" "$tmp/m.sql" <<'PY'
import re, sys
name, src, dst = sys.argv[1:4]
t = open(src).read()
def sub(pattern, repl, flags=re.S, count=1):
    global t
    new, n = re.subn(pattern, repl, t, count=count, flags=flags)
    if n == 0: sys.exit("mutasi tidak menemukan target: " + name)
    t = new
if name == "no_revoke_tables":
    sub(r"REVOKE ALL ON public\.subscription_plans.*?;", "")
elif name == "count_rows_materials":
    sub(r"count\(DISTINCT lower\(btrim\(name\)\)\)", "count(*)")
elif name == "utc_day":
    sub(r"v_start := \(\(now\(\) AT TIME ZONE 'Asia/Jakarta'\)::date\)::timestamp AT TIME ZONE 'Asia/Jakarta';",
        "v_start := ((now() AT TIME ZONE 'UTC')::date)::timestamp AT TIME ZONE 'UTC';")
elif name == "no_grace":
    sub(r"IF v_today <= s\.period_end \+ s\.grace_days THEN RETURN 'GRACE'; END IF;", "")
elif name == "no_owner_gate":
    sub(r"IF v_owner OR v_super THEN", "IF true THEN")
elif name == "backfill_umkm":
    sub(r"SELECT t\.id, 'CUSTOM', 'ACTIVE'", "SELECT t.id, 'UMKM', 'ACTIVE'")
elif name == "touch_plan_type":
    t += "\nUPDATE public.tenants SET plan_type = 'CUSTOM';\n"
elif name == "no_payment_guard":
    sub(r"CREATE TRIGGER bv2_subscription_payments_guard_trg.*?;", "")
elif name == "no_overrides_check":
    sub(r"AND \(limit_overrides - ARRAY\[.*?\]\) = '\{\}'::jsonb", "")
elif name == "grant_authenticated_write":
    sub(r"GRANT SELECT ON public\.subscription_plans", "GRANT SELECT, UPDATE ON public.subscription_plans")
elif name == "block_payment_delete":
    sub(r"BEFORE UPDATE ON public\.subscription_payments", "BEFORE UPDATE OR DELETE ON public.subscription_payments")
elif name == "helpers_public":
    sub(r"public\.bv2_tenant_limits\(uuid\),\n  public\.get_my_entitlements_v1\(\)\n  FROM PUBLIC, anon, authenticated;", "public.get_my_entitlements_v1()\n  FROM PUBLIC, anon, authenticated;")
else:
    sys.exit("MUTATION tidak dikenal: " + name)
open(dst, "w").write(t)
PY
  mig="$tmp/m.sql"
fi
ps="psql -v ON_ERROR_STOP=1 -q"
$ps -d postgres -c "DROP DATABASE IF EXISTS bvtest" -c "CREATE DATABASE bvtest"
run_file() { # $1 = berkas; menampilkan NOTICE/ERROR, berhenti bila psql gagal
  local rc=0 out
  echo "### $(basename "$1")"
  out="$($ps -d bvtest -f "$1" 2>&1)" || rc=$?
  { echo "$out" | grep -E "NOTICE|ERROR" | sed 's/^psql:[^ ]* //'; } || true
  if [ "$rc" -ne 0 ]; then echo "GAGAL pada $(basename "$1") (kode $rc)"; exit 1; fi
}
run_file "$here/00_harness.sql"
run_file "$here/01_seed.sql"
run_file "$mig"
echo "### migrasi dijalankan kedua kali (harus idempotent)"
run_file "$mig"
run_file "$here/02_scenario.sql"

if [ -z "${MUTATION:-}" ]; then
  expect_fail() { # $1 = berkas, $2 = potongan pesan yang diharapkan
    local rc=0 out
    out="$($ps -d bvtest -f "$1" 2>&1)" || rc=$?
    if [ "$rc" -eq 0 ]; then echo "GAGAL: rollback seharusnya berhenti ($2)"; exit 1; fi
    echo "$out" | grep -q "$2" || { echo "GAGAL: pesan rollback tidak memuat '$2':"; echo "$out"; exit 1; }
    echo "OK  rollback berhenti: $2"
  }
  echo "### pengaman rollback"
  expect_fail "$rb" "subscription_payments berisi data pembayaran"
  $ps -d bvtest -c "DELETE FROM public.subscription_payments"
  $ps -d bvtest -c "UPDATE public.tenant_subscriptions SET plan_code='UMKM' WHERE tenant_id='aaaaaaaa-0000-0000-0000-000000000001'"
  expect_fail "$rb" "sudah berbeda dari hasil backfill"
  $ps -d bvtest -c "UPDATE public.tenant_subscriptions SET plan_code='CUSTOM' WHERE tenant_id='aaaaaaaa-0000-0000-0000-000000000001'"
  echo "### rollback"
  $ps -d bvtest -f "$rb"
  $ps -d bvtest -Atc "SELECT 'tabel baru tersisa: '||count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('subscription_plans','tenant_subscriptions','subscription_payments','plan_settings')" \
     -c "SELECT 'fungsi baru tersisa: '||count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('bv2_plan_enforcement_enabled','bv2_plan_usage','bv2_tenant_effective_state','bv2_tenant_limits','get_my_entitlements_v1','bv2_subscription_payments_guard')" \
     -c "SELECT 'tenants.plan_type utuh: '||string_agg(plan_type, ',' ORDER BY name) FROM public.tenants"
fi
