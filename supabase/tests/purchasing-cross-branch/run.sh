#!/usr/bin/env bash
# Menguji migrasi 20261230000007: Purchasing membaca dan memproses PO semua cabang di tenant-nya.
# Pada PostgreSQL lokal sekali pakai.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/purchasing-cross-branch/run.sh
# Atau sebagai root pada server lokal: PSQL="runuser -u postgres -- psql" bash .../run.sh
# Database "bvbeli" DIHAPUS dan dibuat ulang; jangan arahkan ke server berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
version=20261230000007; name=purchasing_cross_branch_po
mig="$here/../../migrations/${version}_${name}.sql"
back="$here/../../rollback/${version}_rollback_${name}.sql"
ps="${PSQL:-psql} -v ON_ERROR_STOP=1 -q"

load() { $ps -d bvbeli < "$1" >/dev/null 2>&1 || { $ps -d bvbeli < "$1"; exit 1; }; }
check() { $ps -d bvbeli -v expect="$1" < "$here/02_check.sql" 2>&1 | sed -n '/NOTICE\|ERROR/,$p' | grep -v CONTEXT; }

$ps -d postgres -c "DROP DATABASE IF EXISTS bvbeli" -c "CREATE DATABASE bvbeli" 2>/dev/null
load "$here/00_harness.sql"; load "$here/01_seed.sql"
echo "1. sebelum migrasi"; check lama
echo "2. sesudah migrasi"; load "$mig"; check baru
echo "3. dibatalkan"; load "$back"; check lama
echo "4. dua kali"; load "$mig"; load "$mig"; check baru
$ps -d postgres -c "DROP DATABASE bvbeli"
echo "SEMUA LULUS"
