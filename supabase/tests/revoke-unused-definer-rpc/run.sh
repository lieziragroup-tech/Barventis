#!/usr/bin/env bash
# Menguji migrasi 20261230000000 (cabut hak panggil D2 dan D4) pada PostgreSQL lokal sekali pakai.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/revoke-unused-definer-rpc/run.sh
# Atau sebagai root pada server lokal: PSQL="runuser -u postgres -- psql" bash .../run.sh
# Database "bvrevoke" DIHAPUS dan dibuat ulang; jangan arahkan ke server berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
name=20261230000000
mig="$here/../../migrations/${name}_revoke_unused_definer_rpc.sql"
back="$here/../../rollback/${name}_rollback_revoke_unused_definer_rpc.sql"
ps="${PSQL:-psql} -v ON_ERROR_STOP=1 -q"

load() { $ps -d bvrevoke < "$1" >/dev/null; }
check() { $ps -d bvrevoke -v expect="$1" < "$here/02_check.sql" 2>&1 | grep -E "NOTICE|ERROR"; }

$ps -d postgres -c "DROP DATABASE IF EXISTS bvrevoke" -c "CREATE DATABASE bvrevoke"
load "$here/00_harness.sql"; load "$here/01_seed.sql"
echo "1. sebelum migrasi"; check terbuka
echo "2. sesudah migrasi"; load "$mig"; check tertutup
echo "3. sesudah dibatalkan"; load "$back"; check terbuka
echo "4. migrasi dua kali"; load "$mig"; load "$mig"; check tertutup
$ps -d postgres -c "DROP DATABASE bvrevoke"
echo "SEMUA LULUS"
