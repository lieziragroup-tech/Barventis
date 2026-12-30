#!/usr/bin/env bash
# Menguji migrasi 20261230000008: baris PO diganti utuh atau tidak sama sekali.
# Memakai skema tiruan dari tes purchasing-cross-branch (termasuk policy migrasi 20261230000007).
# Pada PostgreSQL lokal sekali pakai.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/replace-po-items/run.sh
# Atau sebagai root pada server lokal: PSQL="runuser -u postgres -- psql" bash .../run.sh
# Database "bvbaris" DIHAPUS dan dibuat ulang; jangan arahkan ke server berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
base="$here/../purchasing-cross-branch"
version=20261230000008; name=replace_po_items_atomic
mig="$here/../../migrations/${version}_${name}.sql"
back="$here/../../rollback/${version}_rollback_${name}.sql"
ps="${PSQL:-psql} -v ON_ERROR_STOP=1 -q"

load() { $ps -d bvbaris < "$1" >/dev/null 2>&1 || { $ps -d bvbaris < "$1"; exit 1; }; }
check() { $ps -d bvbaris < "$here/02_check.sql" 2>&1 | sed -n '/NOTICE\|ERROR/,$p' | grep -v CONTEXT; }
gone() {
  local n
  n=$(echo "SELECT count(*) FROM pg_proc WHERE proname = 'replace_po_items_v1'" | $ps -d bvbaris -tA)
  [ "$n" = 0 ] && echo "fungsi tidak ada" || { echo "GAGAL: fungsi masih ada"; return 1; }
}

$ps -d postgres -c "DROP DATABASE IF EXISTS bvbaris" -c "CREATE DATABASE bvbaris" 2>/dev/null
load "$base/00_harness.sql"; load "$base/01_seed.sql"
load "$here/../../migrations/20261230000007_purchasing_cross_branch_po.sql"; load "$here/01_seed.sql"
echo "1. sebelum migrasi"; gone
echo "2. sesudah migrasi"; load "$mig"; check
echo "3. dibatalkan"; load "$back"; gone
echo "4. dua kali"; load "$mig"; load "$mig"; check
$ps -d postgres -c "DROP DATABASE bvbaris"
echo "SEMUA LULUS"
