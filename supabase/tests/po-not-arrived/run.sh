#!/usr/bin/env bash
# Menguji migrasi 20261230000009: barang PO yang tidak datang, beserta rollback-nya.
# Keadaan "sebelum migrasi" dipasang dari berkas rollback, yang memuat definisi fungsi asli.
# Pakai: PGHOST=<host/socket> PGPORT=5432 PGUSER=postgres bash supabase/tests/po-not-arrived/run.sh
# Atau sebagai root pada server lokal: PSQL="runuser -u postgres -- psql" bash .../run.sh
# Database "bvdatang" DIHAPUS dan dibuat ulang; jangan arahkan ke server berisi data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
base="$here/../purchasing-cross-branch"
replace="$here/../replace-po-items"
mig="$here/../../migrations/20261230000009_po_item_not_arrived.sql"
back="$here/../../rollback/20261230000009_rollback_po_item_not_arrived.sql"
ps="${PSQL:-psql} -v ON_ERROR_STOP=1 -q"

load() { $ps -d bvdatang < "$1" >/dev/null 2>&1 || { $ps -d bvdatang < "$1"; exit 1; }; }
check() { $ps -d bvdatang < "$1" 2>&1 | sed -n '/NOTICE\|ERROR/,$p' | grep -v CONTEXT; }
value() { echo "$1" | $ps -d bvdatang -tA; }

$ps -d postgres -c "DROP DATABASE IF EXISTS bvdatang" -c "CREATE DATABASE bvdatang" 2>/dev/null
load "$base/00_harness.sql"; load "$base/01_seed.sql"
load "$here/../../migrations/20261230000007_purchasing_cross_branch_po.sql"; load "$replace/01_seed.sql"
load "$here/../../migrations/20261230000008_replace_po_items_atomic.sql"; load "$here/01_seed.sql"
load "$back"
[ "${BEFORE_ONLY:-}" = 1 ] && { echo "sebelum migrasi (harus gagal)"; check "$here/02_check.sql"; exit 0; }
echo "1. sesudah migrasi"; load "$mig"; check "$here/02_check.sql"
echo "2. tes D25 di atas migrasi ini"; check "$replace/02_check.sql"
echo "3. rollback ditolak bila sudah ada barang tidak datang"
value "UPDATE public.invoice_items SET ordered_qty = qty, qty = 0 WHERE id = 3002" >/dev/null
if $ps -d bvdatang < "$back" >/dev/null 2>&1; then echo "GAGAL: rollback jalan padahal ada baris 0"; exit 1; fi
[ "$(value "SELECT count(*) FROM information_schema.columns WHERE table_name = 'invoice_items' AND column_name = 'ordered_qty'")" = 1 ] \
  && echo "ditolak, kolom utuh" || { echo "GAGAL: kolom hilang"; exit 1; }
value "UPDATE public.invoice_items SET qty = 2, ordered_qty = NULL WHERE id = 3002" >/dev/null
echo "4. rollback"; load "$back"
[ "$(value "SELECT count(*) FROM information_schema.columns WHERE table_name = 'invoice_items' AND column_name = 'ordered_qty'")" = 0 ] \
  && echo "kolom hilang" || { echo "GAGAL: kolom masih ada"; exit 1; }
value "UPDATE public.invoice_items SET qty = 0 WHERE id = 3002" >/dev/null 2>&1 && { echo "GAGAL: aturan jumlah tidak kembali"; exit 1; } || echo "aturan jumlah kembali"
echo "5. migrasi dua kali"; load "$mig"; load "$mig"; check "$here/02_check.sql"
$ps -d postgres -c "DROP DATABASE bvdatang"
echo "SEMUA LULUS"
