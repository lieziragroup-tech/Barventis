#!/usr/bin/env bash
# Menguji migrasi 20261230000006: penjaga cabang juga menolak akun non-admin tanpa cabang aktif.
# Pada PostgreSQL lokal sekali pakai.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/guard-branchless/run.sh
# Atau sebagai root pada server lokal: PSQL="runuser -u postgres -- psql" bash .../run.sh
# Database "bvbranch" DIHAPUS dan dibuat ulang; jangan arahkan ke server berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
version=20261230000006; name=guard_branchless_accounts
mig="$here/../../migrations/${version}_${name}.sql"
back="$here/../../rollback/${version}_rollback_${name}.sql"
ps="${PSQL:-psql} -v ON_ERROR_STOP=1 -q"

load() { $ps -d bvbranch < "$1" >/dev/null; }
check() { $ps -d bvbranch -v expect="$1" < "$here/02_check.sql" 2>&1 | sed -n '/NOTICE\|ERROR/,/CONTEXT/p' | grep -v CONTEXT; }

$ps -d postgres -c "DROP DATABASE IF EXISTS bvbranch" -c "CREATE DATABASE bvbranch"
load "$here/00_harness.sql"; load "$back"; load "$here/01_seed.sql"
echo "1. sebelum migrasi"; check lama
echo "2. sesudah migrasi"; load "$mig"; check tutup
echo "3. dibatalkan"; load "$back"; check lama
echo "4. dua kali"; load "$mig"; load "$mig"; check tutup
$ps -d postgres -c "DROP DATABASE bvbranch"
echo "SEMUA LULUS"
