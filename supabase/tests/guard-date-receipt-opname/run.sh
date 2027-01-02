#!/usr/bin/env bash
# Menguji migrasi 20270102000001 dan rollback-nya pada PostgreSQL lokal sekali pakai.
# Pakai: PGHOST=<host/socket> PGUSER=postgres bash supabase/tests/guard-date-receipt-opname/run.sh
# Atau sebagai root pada server lokal: PSQL="runuser -u postgres -- psql" bash .../run.sh
# Database "bvguard3" DIHAPUS dan dibuat ulang; jangan arahkan ke server berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mig="$here/../../migrations/20270102000001_guard_date_receipt_opname.sql"
back="$here/../../rollback/20270102000001_rollback_guard_date_receipt_opname.sql"
ps="${PSQL:-psql} -v ON_ERROR_STOP=1 -q"
load() { $ps -d bvguard3 < "$1" >/dev/null; }
check() { $ps -d bvguard3 -v expect="$1" < "$here/02_check.sql" 2>&1 >/dev/null | grep -v CONTEXT; }
$ps -d postgres -c "DROP DATABASE IF EXISTS bvguard3" -c "CREATE DATABASE bvguard3" 2>/dev/null
load "$here/00_harness.sql"
echo "1. sebelum migrasi"; check terbuka
echo "2. sesudah migrasi"; load "$mig"; check terjaga
echo "3. migrasi diulang"; load "$mig"; check terjaga
echo "4. sesudah rollback"; load "$back"; check terbuka
