#!/usr/bin/env bash
# Menjalankan migrasi 20261226000000 pada PostgreSQL lokal sekali pakai dengan skema minimal (bukan skema Supabase),
# lalu memeriksa asersi pelindung kolom entitlement tabel tenants dan rollback-nya.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/tenants-guard/run.sh
# Mutasi (bukti tes menggigit): MUTATION=no_super_admin | no_trigger bash .../run.sh  -> harus GAGAL pada asersi terkait.
# Database "bvtest" DIHAPUS dan dibuat ulang; jangan arahkan ke database berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mig="$here/../../migrations/20261226000000_guard_tenant_entitlement_columns.sql"
rb="$here/../../rollback/20261226000000_rollback_guard_tenant_entitlement_columns.sql"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
case "${MUTATION:-}" in
  no_super_admin) sed 's/OR public.is_super_admin()//' "$mig" > "$tmp/m.sql"; mig="$tmp/m.sql" ;;
  no_trigger)     sed '/^CREATE TRIGGER/,/;$/d' "$mig" > "$tmp/m.sql"; mig="$tmp/m.sql" ;;
  "") ;;
  *) echo "MUTATION tidak dikenal: $MUTATION" >&2; exit 2 ;;
esac
ps="psql -v ON_ERROR_STOP=1 -q"
$ps -d postgres -c "DROP DATABASE IF EXISTS bvtest" -c "CREATE DATABASE bvtest"
for f in "$here/00_harness.sql" "$here/01_seed.sql" "$mig" "$here/02_scenario.sql"; do
  echo "### $(basename "$f")"
  rc=0; out="$($ps -d bvtest -f "$f" 2>&1)" || rc=$?
  { echo "$out" | grep -E "NOTICE|ERROR" | sed 's/^psql:[^ ]* //'; } || true
  if [ "$rc" -ne 0 ]; then echo "GAGAL pada $(basename "$f") (kode $rc)"; exit 1; fi
done
if [ -z "${MUTATION:-}" ]; then
  echo "### rollback"
  $ps -d bvtest -f "$rb"
  $ps -d bvtest -Atc "SELECT 'trigger setelah rollback: '||count(*) FROM pg_trigger WHERE tgrelid='public.tenants'::regclass AND tgname='bv2_guard_tenant_entitlement_trg'" \
     -c "SELECT 'fungsi setelah rollback: '||count(*) FROM pg_proc WHERE proname='bv2_guard_tenant_entitlement'"
fi
