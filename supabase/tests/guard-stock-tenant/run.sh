#!/usr/bin/env bash
# Menguji migrasi 20261230000001 (penjaga perusahaan pada stok, D3) pada PostgreSQL lokal sekali pakai.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/guard-stock-tenant/run.sh
# Atau sebagai root pada server lokal: PSQL="runuser -u postgres -- psql" bash .../run.sh
# Database "bvguard" DIHAPUS dan dibuat ulang; jangan arahkan ke server berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
name=20261230000001
mig="$here/../../migrations/${name}_guard_stock_tenant.sql"
back="$here/../../rollback/${name}_rollback_guard_stock_tenant.sql"
ps="${PSQL:-psql} -v ON_ERROR_STOP=1 -q"

load() { $ps -d bvguard < "$1" >/dev/null; }
check() { $ps -d bvguard -v expect="$1" < "$here/02_check.sql" 2>&1 | grep -E "NOTICE|ERROR"; }

$ps -d postgres -c "DROP DATABASE IF EXISTS bvguard" -c "CREATE DATABASE bvguard"
load "$here/00_harness.sql"; load "$here/01_seed.sql"
echo "1. sebelum migrasi"; check terbuka
echo "2. sesudah migrasi"; load "$mig"; check tertutup
echo "3. sesudah dibatalkan"; load "$back"; check terbuka
echo "4. migrasi dua kali"; load "$mig"; load "$mig"; check tertutup
$ps -d postgres -c "DROP DATABASE bvguard"
echo "SEMUA LULUS"
