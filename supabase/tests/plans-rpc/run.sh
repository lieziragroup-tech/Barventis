#!/usr/bin/env bash
# Menguji migrasi TP-2 (20261227000100, RPC Superadmin paket langganan) pada PostgreSQL lokal sekali pakai.
# Urutan: harness TP-1 (skema minimal, bukan skema Supabase) -> seed -> migrasi TP-1 -> tambahan audit/T13 -> migrasi TP-2 (dua kali,
# idempotency) -> skenario 01..03 -> rollback TP-2 dan pemasangan ulang.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/plans-rpc/run.sh
# Mutasi (bukti tes menggigit): MUTATION=<nama> bash .../run.sh harus GAGAL pada asersi terkait; daftar nama ada di bawah.
# Database "bvtest" DIHAPUS dan dibuat ulang; jangan arahkan ke database berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mig1="$here/../../migrations/20261227000000_plans_catalog_and_subscriptions.sql"
mig="$here/../../migrations/20261227000100_plans_superadmin_rpcs.sql"
rb="$here/../../rollback/20261227000100_rollback_plans_superadmin_rpcs.sql"
h1="$here/../plans-schema"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
if [ -n "${MUTATION:-}" ]; then
  python3 -I - "$MUTATION" "$mig" "$tmp/m.sql" <<'PY'
import re, sys
name, src, dst = sys.argv[1:4]
t = open(src).read()
FN = {"plan": "set_tenant_plan_v1", "payment": "record_subscription_payment_v1", "void": "void_subscription_payment_v1",
      "overrides": "set_limit_overrides_v1", "setting": "set_plan_setting_v1"}
def sub_in(fn, pattern, repl):
    global t
    s = t.index("CREATE OR REPLACE FUNCTION public.%s(" % fn)
    o = t.index("AS $function$", s)
    e = t.index("$function$;", o + 13) + len("$function$;")
    seg, n = re.subn(pattern, repl, t[s:e], count=1, flags=re.S)
    if n == 0: sys.exit("mutasi tidak menemukan target: " + name)
    t = t[:s] + seg + t[e:]
def sub_all(pattern, repl):
    global t
    t, n = re.subn(pattern, repl, t, count=1, flags=re.S)
    if n == 0: sys.exit("mutasi tidak menemukan target: " + name)
GUARD = r"IF NOT public\.is_super_admin\(\) THEN.*?END IF;"
if name.startswith("no_guard_"):
    sub_in(FN[name[len("no_guard_"):]], GUARD, "")
elif name.startswith("no_audit_"):
    sub_in(FN[name[len("no_audit_"):]], r"PERFORM public\.bv2_plan_write_audit\(", "PERFORM public.bv2_plan_write_audit_off(")
    t += "\nCREATE OR REPLACE FUNCTION public.bv2_plan_write_audit_off(uuid, text, text, text, text, jsonb) RETURNS void LANGUAGE plpgsql AS $$ BEGIN NULL; END $$;\n"
elif name == "no_override_chk":
    sub_all(r"ALTER TABLE public\.tenant_subscriptions ADD CONSTRAINT.*?;", "")
elif name == "keep_overrides_on_downgrade":
    sub_in("set_tenant_plan_v1", r"CASE WHEN EXCLUDED\.plan_code = 'CUSTOM' THEN public\.tenant_subscriptions\.limit_overrides ELSE '\{\}'::jsonb END", "public.tenant_subscriptions.limit_overrides")
elif name == "void_no_recompute":
    sub_in("void_subscription_payment_v1", r"IF FOUND AND s\.period_end IS NOT NULL AND v_pay\.period_end >= s\.period_end THEN.*?END IF;", "")
elif name == "void_always_recompute":
    sub_in("void_subscription_payment_v1", r" AND v_pay\.period_end >= s\.period_end", "")
elif name == "void_empty_to_null":
    sub_in("void_subscription_payment_v1", r"v_new_end := COALESCE\(v_new_end, v_pay\.period_start\);", "")
elif name == "void_twice":
    sub_in("void_subscription_payment_v1", r"IF v_pay\.voided_at IS NOT NULL THEN.*?END IF;", "")
elif name == "payment_start_today":
    sub_in("record_subscription_payment_v1", r"v_start := GREATEST\(.*?\);", "v_start := v_today;")
elif name == "payment_no_dup_guard":
    sub_in("record_subscription_payment_v1", r"IF EXISTS \(\s*SELECT 1 FROM public\.subscription_payments.*?END IF;", "")
elif name == "payment_future_ok":
    sub_in("record_subscription_payment_v1", r" OR p_paid_at > v_today", "")
elif name == "payment_keep_trial":
    sub_in("record_subscription_payment_v1", r"state = 'ACTIVE', trial_ends_at = NULL, ", "state = 'ACTIVE', ")
elif name == "overrides_no_normalize":
    sub_in("set_limit_overrides_v1", r"jsonb_build_object\(v_key, v_num::bigint\)", "jsonb_build_object(v_key, v_val)")
elif name == "overrides_any_plan":
    sub_in("set_limit_overrides_v1", r"IF s\.plan_code <> 'CUSTOM' THEN.*?END IF;", "")
elif name == "overrides_partial_features":
    sub_in("set_limit_overrides_v1", r"OR \(SELECT array_agg\(k ORDER BY k\).*?IS DISTINCT FROM ARRAY\['central_ibt', 'po_flow'\]", "")
elif name == "setting_any_key":
    sub_in("set_plan_setting_v1", r"IF p_key IS DISTINCT FROM 'enforcement_enabled' THEN.*?END IF;", "")
elif name == "setting_any_value":
    sub_in("set_plan_setting_v1", r"IF p_value IS NULL OR jsonb_typeof\(p_value\) <> 'boolean' THEN.*?END IF;", "")
elif name == "trial_30_days":
    sub_in("set_tenant_plan_v1", r"interval '14 days'", "interval '30 days'")
elif name == "no_plan_type_sync":
    sub_in("set_tenant_plan_v1", r"UPDATE public\.tenants SET plan_type = p_plan, updated_at = now\(\) WHERE id = p_tenant;", "")
elif name == "trial_with_period":
    sub_in("set_tenant_plan_v1", r"IF p_period_end IS NOT NULL THEN\s+RAISE EXCEPTION 'Uji coba tidak memakai akhir periode\.'.*?END IF;", "")
elif name == "grant_anon":
    sub_all(r"public\.set_plan_setting_v1\(text, jsonb\)\n  TO authenticated;", "public.set_plan_setting_v1(text, jsonb)\n  TO authenticated, anon;")
elif name == "grant_audit_helper":
    sub_all(r"GRANT EXECUTE ON FUNCTION\n  public\.set_tenant_plan_v1", "GRANT EXECUTE ON FUNCTION\n  public.bv2_plan_write_audit(uuid, text, text, text, text, jsonb),\n  public.set_tenant_plan_v1")
elif name == "public_execute":
    sub_all(r"public\.set_plan_setting_v1\(text, jsonb\)\n  FROM PUBLIC, anon, authenticated;", "public.set_plan_setting_v1(text, jsonb)\n  FROM anon, authenticated;")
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
run_file "$h1/00_harness.sql"
run_file "$h1/01_seed.sql"
run_file "$mig1"
run_file "$here/00_audit.sql"
run_file "$mig"
echo "### migrasi TP-2 dijalankan kedua kali (harus idempotent)"
run_file "$mig"
run_file "$here/01_access_and_plan.sql"
run_file "$here/02_payments.sql"
run_file "$here/03_overrides_settings.sql"

if [ -z "${MUTATION:-}" ]; then
  echo "### rollback TP-2"
  before="$($ps -d bvtest -Atc "SELECT (SELECT count(*) FROM public.tenant_subscriptions)||'/'||(SELECT count(*) FROM public.subscription_payments)||'/'||(SELECT count(*) FROM public.audit_logs)||'/'||(SELECT md5(string_agg(s::text,'|' ORDER BY tenant_id)) FROM public.tenant_subscriptions s)")"
  $ps -d bvtest -f "$rb"
  gone="$($ps -d bvtest -Atc "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('set_tenant_plan_v1','record_subscription_payment_v1','void_subscription_payment_v1','set_limit_overrides_v1','set_plan_setting_v1','bv2_plan_write_audit')")"
  chk="$($ps -d bvtest -Atc "SELECT count(*) FROM pg_constraint WHERE conname='tenant_subscriptions_overrides_plan_chk'")"
  after="$($ps -d bvtest -Atc "SELECT (SELECT count(*) FROM public.tenant_subscriptions)||'/'||(SELECT count(*) FROM public.subscription_payments)||'/'||(SELECT count(*) FROM public.audit_logs)||'/'||(SELECT md5(string_agg(s::text,'|' ORDER BY tenant_id)) FROM public.tenant_subscriptions s)")"
  [ "$gone" = "0" ] && [ "$chk" = "0" ] || { echo "GAGAL: rollback menyisakan fungsi ($gone) atau CHECK ($chk)"; exit 1; }
  [ "$before" = "$after" ] || { echo "GAGAL: rollback mengubah data ($before -> $after)"; exit 1; }
  echo "OK  rollback: fungsi dan CHECK hilang, data tidak berubah ($after)"
  echo "### pasang ulang setelah rollback, lalu satu panggilan nyata"
  run_file "$mig"
  out="$($ps -d bvtest -Atc "SELECT set_config('test.uid','bbbbbbbb-0000-0000-0000-000000000099',false)" -c "SELECT public.set_plan_setting_v1('enforcement_enabled','false'::jsonb)" | tail -1)"
  echo "OK  setelah pasang ulang: $out"
fi
