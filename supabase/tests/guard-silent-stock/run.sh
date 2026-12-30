#!/usr/bin/env bash
# Menguji migrasi 20261230000002 (jejak kartu stok), 20261230000003 (tutup jalur stok diam-diam), dan
# 20261230000004 (fungsi POS lama dan angka NaN), dan 20261230000005 (pecah bahan lama dan potong FEFO), D5 dan D21,
# pada PostgreSQL lokal sekali pakai.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/guard-silent-stock/run.sh
# Atau sebagai root pada server lokal: PSQL="runuser -u postgres -- psql" bash .../run.sh
# Database "bvsilent" DIHAPUS dan dibuat ulang; jangan arahkan ke server berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
trail=20261230000002; trail_name=audit_stock_cards
guard=20261230000003; guard_name=guard_silent_stock
legacy=20261230000004; legacy_name=close_legacy_stock_paths
unused=20261230000005; unused_name=close_unused_stock_rpcs
mig1="$here/../../migrations/${trail}_${trail_name}.sql"
mig2="$here/../../migrations/${guard}_${guard_name}.sql"
mig4="$here/../../migrations/${unused}_${unused_name}.sql"
back4="$here/../../rollback/${unused}_rollback_${unused_name}.sql"
mig3="$here/../../migrations/${legacy}_${legacy_name}.sql"
back3="$here/../../rollback/${legacy}_rollback_${legacy_name}.sql"
back1="$here/../../rollback/${trail}_rollback_${trail_name}.sql"
back2="$here/../../rollback/${guard}_rollback_${guard_name}.sql"
ps="${PSQL:-psql} -v ON_ERROR_STOP=1 -q"

load() { $ps -d bvsilent < "$1" >/dev/null; }
check() { $ps -d bvsilent -v expect="$1" < "$here/02_check.sql" 2>&1 | sed -n '/NOTICE\|ERROR/,/CONTEXT/p' | grep -v CONTEXT; }

$ps -d postgres -c "DROP DATABASE IF EXISTS bvsilent" -c "CREATE DATABASE bvsilent"
load "$here/00_harness.sql"; load "$here/01_seed.sql"
echo "1. sebelum migrasi"; check awal
echo "2. tahap 1: jejak kartu"; load "$mig1"; check jejak
echo "3. tahap 2: jalur ditutup"; load "$mig2"; check tertutup
echo "4. tahap 2 dibatalkan"; load "$back2"; check jejak
echo "5. tahap 1 dibatalkan"; load "$back1"; check awal
echo "6. keduanya dua kali"; load "$mig1"; load "$mig2"; load "$mig1"; load "$mig2"; check tertutup
echo "7. susulan: fungsi lama dan NaN"; load "$mig3"; check lama
echo "8. susulan dibatalkan"; load "$back3"; check tertutup
echo "9. susulan dua kali"; load "$mig3"; load "$mig3"; check lama
echo "10. fungsi tak terpakai ditutup"; load "$mig4"; check mati
echo "11. dibatalkan"; load "$back4"; check lama
echo "12. dua kali"; load "$mig4"; load "$mig4"; check mati
$ps -d postgres -c "DROP DATABASE bvsilent"
echo "SEMUA LULUS"
