#!/usr/bin/env bash
# Menjalankan migrasi 20261219 pada PostgreSQL lokal sekali pakai dengan skema minimal (bukan skema Supabase),
# lalu memeriksa 26 asersi: audit, WAC, snapshot, idempotensi, dan laporan Owner.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/retest-p0-ibt/run.sh
# Database "bvtest" DIHAPUS dan dibuat ulang; jangan arahkan ke database berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mig="$here/../../migrations/20261219000000_fix_retest_p0_ibt_audit_wac_owner_expense.sql"
ps="psql -v ON_ERROR_STOP=1 -q"
$ps -d postgres -c "DROP DATABASE IF EXISTS bvtest" -c "CREATE DATABASE bvtest"
for f in "$here/00_harness.sql" "$here/01_seed.sql" "$mig" "$here/02_scenario.sql"; do
  echo "### $(basename "$f")"; $ps -d bvtest -f "$f" 2>&1 | grep -E "NOTICE|ERROR" | sed 's/^psql:[^ ]* //' || true
done
