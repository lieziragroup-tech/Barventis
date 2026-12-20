// Logika murni untuk impor Excel (BulkImport): deteksi baris header, pemilihan sheet
// pada workbook berisi banyak sheet, dan penyelesaian kolom tanggal.
//
// Dipisah dari komponen agar bisa diuji tanpa DOM. Latar belakang temuan F-15/F-16/F-17
// (uji Head Bar dengan workbook SO BARISTA Oktober 2026):
//   - importer hanya membaca sheet pertama, sehingga workbook utuh ditolak;
//   - kolom TANGGAL berisi angka hari 1-31 (hanya di baris pertama tiap hari) dan dibaca
//     sebagai nomor seri tanggal Excel, lalu diganti diam-diam dengan tanggal form;
//   - header "Name Of Item" / "Sisa Stok" tidak dikenali.

const pad2 = (n) => String(n).padStart(2, '0');

// Menormalkan nilai tanggal dari Excel ke YYYY-MM-DD: angka serial, objek Date, atau
// string dengan format umum (YYYY-MM-DD, DD/MM/YYYY, dst.). Kosong atau tidak valid -> ''.
export const normalizeDateValue = (raw) => {
  if (raw === undefined || raw === null || raw === '') return '';

  if (typeof raw === 'number' && !isNaN(raw)) {
    const d = new Date(Math.round((raw - 25569) * 86400 * 1000));
    return isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0];
  }

  if (raw instanceof Date) {
    return isNaN(raw.getTime()) ? '' : raw.toISOString().split('T')[0];
  }

  const s = raw.toString().trim();
  if (!s) return '';

  if (s.includes('/') || s.includes('-')) {
    const parts = s.split(/[/-]/);
    if (parts.length === 3) {
      if (parts[2].length === 4) {
        // DD/MM/YYYY atau DD-MM-YYYY (bagian terakhir 4 digit = tahun)
        const d = new Date(`${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`);
        return isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0];
      }
      // YYYY-MM-DD atau YYYY/MM/DD (bagian pertama 4 digit = tahun)
      const d = new Date(s);
      return isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0];
    }
  }

  const d = new Date(s);
  return isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0];
};

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';

// Angka bulat 1-31 (angka, atau teks berisi 1-2 digit) dianggap "hari dalam bulan".
const asDayOfMonth = (raw) => {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= 1 && raw <= 31 ? raw : null;
  const s = String(raw ?? '').trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 31 ? n : null;
};

/**
 * Menyelesaikan satu sel tanggal.
 * - referenceDate (YYYY-MM-DD): bila ada, angka 1-31 dibaca sebagai hari pada bulan dan tahun
 *   acuan. Nomor seri tanggal Excel sebenarnya (puluhan ribu) tidak terpengaruh.
 * - fillDown: sel kosong mewarisi previousDate (format sheet yang hanya menulis tanggal
 *   pada baris pertama tiap hari).
 * Mengembalikan { value, error, inherited }. Hari yang tidak ada pada bulan acuan menghasilkan
 * error, bukan tanggal pengganti.
 */
export function resolveImportDate(raw, { referenceDate = null, previousDate = '', fillDown = false } = {}) {
  if (isBlank(raw)) {
    const inherited = fillDown && previousDate ? previousDate : '';
    return { value: inherited, error: null, inherited: Boolean(inherited) };
  }

  const day = referenceDate ? asDayOfMonth(raw) : null;
  if (day !== null) {
    const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(referenceDate);
    if (m) {
      const year = Number(m[1]);
      const month = Number(m[2]);
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      if (day > lastDay) {
        return { value: '', error: `Tanggal ${day} tidak ada pada bulan ${pad2(month)}/${year}.`, inherited: false };
      }
      return { value: `${year}-${pad2(month)}-${pad2(day)}`, error: null, inherited: false };
    }
  }

  return { value: normalizeDateValue(raw), error: null, inherited: false };
}

export const normalizeHeaderText = (h) => String(h ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// Kolom boleh mendeklarasikan `labels` (teks header alternatif). Tanpa itu, hanya `label`.
export const columnLabelCandidates = (col) => (col.labels && col.labels.length ? col.labels : [col.label]);

const matchedColumnCount = (row, expectedColumns) => {
  const headers = (row || []).map(normalizeHeaderText);
  return expectedColumns.filter((col) =>
    columnLabelCandidates(col).some((cand) => headers.includes(normalizeHeaderText(cand)))
  ).length;
};

/**
 * Baris header = baris (dalam scanLimit baris pertama) yang paling banyak cocok dengan kolom
 * yang diharapkan; seri dimenangkan baris paling atas. Tanpa kecocokan sama sekali, kembali ke
 * aturan lama: baris pertama (dalam 10 baris) dengan lebih dari dua sel terisi, atau baris 0.
 */
export function findHeaderRowIndex(rawRows, expectedColumns, scanLimit = 15) {
  let bestIdx = -1;
  let bestScore = 0;
  const limit = Math.min(scanLimit, rawRows.length);
  for (let r = 0; r < limit; r++) {
    const score = matchedColumnCount(rawRows[r], expectedColumns);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }
  if (bestIdx >= 0) return bestIdx;

  for (let r = 0; r < Math.min(10, rawRows.length); r++) {
    if (rawRows[r] && rawRows[r].filter((c) => c && String(c).trim()).length > 2) return r;
  }
  return 0;
}

export function missingRequiredColumns(rawRows, expectedColumns, headerRowIdx = findHeaderRowIndex(rawRows, expectedColumns)) {
  const headers = (rawRows[headerRowIdx] || []).map(normalizeHeaderText);
  return expectedColumns
    .filter((c) => c.required)
    .filter((c) => !columnLabelCandidates(c).some((cand) => headers.includes(normalizeHeaderText(cand))));
}

const HEAD_ROWS = 15;

// Membaca hanya beberapa baris awal tiap sheet supaya memeriksa workbook besar tetap murah.
const readHeadRows = (XLSX, ws) => {
  if (!ws) return [];
  const ref = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  ref.e.r = Math.min(ref.e.r, HEAD_ROWS - 1);
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', range: ref });
};

/**
 * Memeriksa semua sheet: mana yang memuat seluruh kolom wajib.
 * Mengembalikan { checked, matching, missingByFirstSheet }.
 */
export function inspectWorkbookSheets(XLSX, wb, expectedColumns, { exclude = null } = {}) {
  const checked = [...wb.SheetNames];
  const isExcluded = (name) => (exclude instanceof RegExp ? exclude.test(name) : false);
  const matching = [];
  const excluded = [];
  let missingByFirstSheet = [];
  checked.forEach((name, i) => {
    const rows = readHeadRows(XLSX, wb.Sheets[name]);
    const missing = missingRequiredColumns(rows, expectedColumns);
    if (i === 0) missingByFirstSheet = missing;
    if (missing.length === 0 && rows.length > 0) {
      // Sheet yang kolomnya cocok tetapi bukan data yang dimaksud (mis. MARKETLIST = daftar belanja,
      // bukan hasil hitung stok) tidak ditawarkan.
      if (isExcluded(name)) excluded.push(name);
      else matching.push(name);
    }
  });
  return { checked, matching, excluded, missingByFirstSheet };
}

/**
 * Sheet yang dibaca: dari sheet yang cocok, yang namanya memenuhi `hint` (RegExp atau teks)
 * lebih dulu, lalu yang pertama. Bila tidak ada yang cocok, sheet pertama (perilaku lama).
 */
export function pickActiveSheet(info, hint = null) {
  if (info.matching.length === 0) return info.checked[0];
  if (hint) {
    const test = hint instanceof RegExp ? (n) => hint.test(n) : (n) => n.toLowerCase().includes(String(hint).toLowerCase());
    const hit = info.matching.find(test);
    if (hit) return hit;
  }
  return info.matching[0];
}

/** Ringkasan kolom tanggal pada baris terpilih: rentang, jumlah hari berbeda, sel kosong. */
export function summarizeDateRange(rows, key) {
  const selected = rows.filter((r) => r._selected && !r._error);
  const dates = selected.map((r) => r[key]).filter(Boolean).sort();
  if (dates.length === 0) return null;
  return {
    min: dates[0],
    max: dates[dates.length - 1],
    days: new Set(dates).size,
    blanks: selected.length - dates.length,
  };
}
