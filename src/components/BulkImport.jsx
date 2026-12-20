import { yieldToMain } from '../utils/yieldToMain';
import { useState, useRef } from 'react';
import {
  UploadCloud, FileSpreadsheet, Download, CheckCircle,
  AlertTriangle, X, ChevronRight, Loader, Sparkles, PlusCircle
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  resolveImportDate, findHeaderRowIndex, columnLabelCandidates, normalizeHeaderText,
  inspectWorkbookSheets, pickActiveSheet, summarizeDateRange,
} from '../utils/excelImportParsing';

let _XLSX;
const getXLSX = async () => { if (!_XLSX) _XLSX = await import('xlsx'); return _XLSX; };

/**
 * BulkImport — Reusable Excel bulk import modal
 * 
 * Props:
 * - isOpen: boolean
 * - onClose: () => void
 * - onCommit: (rows: object[]) => Promise<{success: number, failed: number}>
 * - type: 'materials' | 'recipes' | 'opname' | 'invoices'
 * - title: string
 * - description: string
 * - expectedColumns: { key, label, required, type, sample, description }[]
 * - currentData: object[] (for template download, populates rows with existing data)
 * - sheetHint: RegExp | string (opsional) — pada workbook berisi banyak sheet, utamakan sheet yang namanya cocok
 * - referenceDate: 'YYYY-MM-DD' (opsional) — angka 1-31 pada kolom tanggal dibaca sebagai hari pada bulan/tahun ini
 * - sheetExclude: RegExp (opsional) — sheet yang namanya cocok tidak ditawarkan walau kolomnya cocok (mis. /marketlist/i)
 * - kolom bertipe 'date' dengan `fillDown: true`: sel kosong mewarisi tanggal baris sebelumnya
 *
 * Hasil onCommit boleh memuat `resolutions: [{ key, kind, title, detail, options: [{ value, label }], recommended? }]`:
 * baris yang butuh keputusan pengguna (mis. nama bahan mirip, satuan tidak pasti). Pilihan pengguna dikirim
 * kembali lewat onCommit(rows, { isRetry: true, resolutionChoices: { [key]: value }, newlyRegistered }).
 */
// WBS 1.6 (Cyclomatic Complexity Refactor): Pure retry row selector (V(G) <= 7)
function normalizeMaterialKey(val) {
  return String(val || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function collectRetryMissingRows(parsedRows, missingItems) {
  const missingNameSet = new Set(missingItems.map(m => normalizeMaterialKey(m.name)));
  return parsedRows
    .filter(r => r._selected && missingNameSet.has(normalizeMaterialKey(r.material_name || r['NAMA ITEM'] || r['NAMA BAHAN'])))
    .map(({ _selected, _rowIndex, _error, ...rest }) => rest);
}

function collectRetryRowsByKeys(parsedRows, keys) {
  return parsedRows
    .filter(r => r._selected && keys.has(normalizeMaterialKey(r.material_name || r['NAMA ITEM'] || r['NAMA BAHAN'])))
    .map(({ _selected, _rowIndex, _error, ...rest }) => rest);
}

export default function BulkImport({
  isOpen,
  onClose,
  onCommit,
  type,
  title,
  description,
  expectedColumns,
  currentData = [],          // New prop for Sync Export
  onRegisterMissing = null,  // Layer 2: async (items[]) => void — daftarkan item ke master data
  sheetHint = null,
  sheetExclude = null,
  referenceDate = null
}) {
  const navigate = useNavigate();
  const [step, setStep] = useState('upload'); // 'upload' | 'preview' | 'importing' | 'done'
  const [parsedRows, setParsedRows] = useState([]);
  const [errors, setErrors] = useState([]);
  const [importResult, setImportResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef(null);
  const workbookRef = useRef(null);
  const [sheetInfo, setSheetInfo] = useState(null); // { checked, matching }
  const [activeSheet, setActiveSheet] = useState('');

  // Layer 2 — Register & Retry state
  const [registerLoading, setRegisterLoading] = useState(false);
  const [registerDone, setRegisterDone] = useState(false);

  // Resolusi: pilihan pengguna di panel "Perlu keputusan" ({ [key]: value }) dan yang sudah diterapkan.
  const [choices, setChoices] = useState({});
  const [appliedChoices, setAppliedChoices] = useState({});

  const handleClose = () => {
    setStep('upload');
    setParsedRows([]);
    setErrors([]);
    setImportResult(null);
    setLoading(false);
    setRegisterLoading(false);
    setRegisterDone(false);
    setSheetInfo(null);
    setActiveSheet('');
    setChoices({});
    setAppliedChoices({});
    workbookRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = '';
    onClose();
  };

  // Generate and download template Excel in browser
  const handleDownloadTemplate = async () => {
    await yieldToMain();
    const XLSX = await getXLSX();
    const wb = XLSX.utils.book_new();
    
    // Header row
    const headers = expectedColumns.map(c => c.label);
    
    let dataRows;
    if (currentData && currentData.length > 0) {
      dataRows = currentData.map(item => {
        return expectedColumns.map(c => item[c.key] !== undefined ? item[c.key] : '');
      });
    } else {
      // Sample row
      dataRows = [expectedColumns.map(c => {
        if (c.type === 'number') return c.sample ?? 0;
        return c.sample ?? `Contoh ${c.label}`;
      })];
    }
    
    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    
    // Column widths
    ws['!cols'] = expectedColumns.map(() => ({ wch: 20 }));
    
    XLSX.utils.book_append_sheet(wb, ws, 'Data');
    
    // Instructions sheet
    const infoData = [
      ['PETUNJUK PENGISIAN'],
      [''],
      ['Kolom Wajib (*):', expectedColumns.filter(c => c.required).map(c => c.label).join(', ')],
      ['Format file:', 'Excel .xlsx atau .xls'],
      ['Baris pertama:', 'Header (jangan diubah)'],
      ['Baris berikutnya:', 'Data (satu baris = satu item)'],
      [''],
      ...expectedColumns.map(c => [
        `${c.required ? '* ' : ''}${c.label}`,
        c.description || '',
        `Tipe: ${c.type}`
      ])
    ];
    const wsInfo = XLSX.utils.aoa_to_sheet(infoData);
    wsInfo['!cols'] = [{ wch: 25 }, { wch: 40 }, { wch: 15 }];
    XLSX.utils.book_append_sheet(wb, wsInfo, 'Petunjuk');
    
    XLSX.writeFile(wb, `template_${type}.xlsx`);
  };

  // Membaca satu sheet menjadi baris pratinjau. Dipakai saat unggah dan saat pengguna
  // mengganti sheet pada workbook berisi banyak sheet (F-15).
  const parseSheet = (XLSX, wb, sheetName, info) => {
    const ws = wb.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

    // WBS 1.5 (SEC-05): Batasi dimensi sheet & sanitasi kunci prototype-pollution sebelum diproses
    const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
    if (rawRows.length > 5001) {
      setErrors([{ row: 0, message: 'Maksimal 5.000 baris per unggahan Excel demi keamanan memori browser.' }]);
      setParsedRows([]);
      return;
    }
    if (Array.isArray(rawRows[0])) {
      rawRows[0] = rawRows[0].slice(0, 60).map(h => {
        const clean = String(h ?? '').trim();
        return FORBIDDEN_KEYS.has(clean.toLowerCase()) ? `col_${clean}` : clean;
      });
    }

    if (rawRows.length < 2) {
      setErrors([{ row: 0, message: 'File kosong atau hanya berisi header.' }]);
      setParsedRows([]);
      return;
    }

    // Baris header = baris yang paling banyak cocok dengan kolom yang diharapkan (judul sheet
    // seperti nama usaha di atas header dilewati).
    const headerRowIdx = findHeaderRowIndex(rawRows, expectedColumns);
    const headers = (rawRows[headerRowIdx] || []).map(normalizeHeaderText);

    // A column can optionally declare `labels: [..]` — alternate header text that should also
    // match (e.g. "Name Of Item" untuk NAMA ITEM). Tanpa `labels`, hanya `label` yang dipakai.
    const findHeaderIdx = (col) => {
      for (const cand of columnLabelCandidates(col)) {
        const idx = headers.indexOf(normalizeHeaderText(cand));
        if (idx >= 0) return idx;
      }
      return -1;
    };

    // Check required columns exist
    const missingCols = expectedColumns
      .filter(c => c.required)
      .filter(c => findHeaderIdx(c) === -1);

    if (missingCols.length > 0) {
      const checkedNote = info && info.checked.length > 1
        ? ` (sheet diperiksa: ${info.checked.map(n => n.trim()).join(', ')})`
        : '';
      setErrors([{
        row: 0,
        message: `Kolom wajib tidak ditemukan: ${missingCols.map(c => c.label).join(', ')}${checkedNote}`
      }]);
      setParsedRows([]);
      return;
    }

    const parsed = [];
    const lastDate = {}; // tanggal terakhir yang valid per kolom, untuk kolom fillDown

    for (let i = headerRowIdx + 1; i < rawRows.length; i++) {
      const row = rawRows[i];
      // Skip truly empty rows only. Use a blank check (null/undefined/'') so a
      // legitimate row whose values are all 0 / false is NOT dropped. (LOW #22)
      if (!row || row.every(cell => cell === null || cell === undefined || String(cell).trim() === '')) continue;

      const obj = { _selected: true, _rowIndex: i + 1, _error: null }; // Default selected
      let rowErrorMsg = null;
      let dateErrorMsg = null;

      expectedColumns.forEach(col => {
        const headerIdx = findHeaderIdx(col);
        const rawVal = headerIdx >= 0 ? row[headerIdx] : undefined;

        let resolvedDate = null;
        if (col.type === 'date') {
          // F-16: angka hari 1-31 dibaca pada bulan acuan; sel kosong mewarisi tanggal di atasnya.
          resolvedDate = resolveImportDate(rawVal, {
            referenceDate,
            previousDate: lastDate[col.key] || '',
            fillDown: Boolean(col.fillDown)
          });
        }

        const isEmpty = col.type === 'date'
          ? !resolvedDate.value && !resolvedDate.error
          : (rawVal === undefined || rawVal === '' || rawVal === null);
        if (col.required && isEmpty) {
          rowErrorMsg = `Kolom "${col.label}" wajib diisi.`;
          return;
        }

        if (col.type === 'number') {
          const num = parseFloat(rawVal);
          obj[col.key] = isNaN(num) ? 0 : num;
        } else if (col.type === 'date') {
          obj[col.key] = resolvedDate.value;
          if (resolvedDate.error) dateErrorMsg = dateErrorMsg || resolvedDate.error;
          else if (resolvedDate.value && !resolvedDate.inherited) lastDate[col.key] = resolvedDate.value;
        } else {
          obj[col.key] = rawVal ? rawVal.toString().trim() : '';
        }
      });

      if (!rowErrorMsg && dateErrorMsg) rowErrorMsg = dateErrorMsg;
      if (rowErrorMsg) {
        obj._selected = false;
        obj._error = rowErrorMsg;
      }
      parsed.push(obj);
    }

    setParsedRows(parsed);
    setSheetInfo(info);
    setActiveSheet(sheetName);
    if (parsed.length > 0) setStep('preview');
  };

  // Parse uploaded Excel file
  const handleFileUpload = async (file) => {
    if (!file) return;
    const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB safety cap
    const lowerName = String(file.name || '').toLowerCase();
    const isAllowedExt = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls') || lowerName.endsWith('.csv');
    if (!isAllowedExt) {
      setErrors(['Format berkas tidak didukung. Gunakan berkas .xlsx, .xls, atau .csv.']);
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      setErrors(['Ukuran berkas melebihi batas aman 5 MB. Bagi data menjadi beberapa berkas lebih kecil.']);
      return;
    }
    const XLSX = await getXLSX();
    setLoading(true);
    setErrors([]);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(e.target.result, { type: 'array' });
        workbookRef.current = wb;
        // F-15: workbook berisi banyak sheet — pilih sheet yang memuat kolom wajib, bukan
        // otomatis sheet pertama.
        const info = inspectWorkbookSheets(XLSX, wb, expectedColumns, { exclude: sheetExclude });
        if (info.matching.length === 0 && info.excluded.length > 0) {
          setErrors([{
            row: 0,
            message: `Sheet ${info.excluded.map(n => n.trim()).join(', ')} dilewati karena bukan data yang dimaksud, dan tidak ada sheet lain yang kolomnya cocok.`
          }]);
          return;
        }
        parseSheet(XLSX, wb, pickActiveSheet(info, sheetHint), info);
      } catch (err) {
        setErrors([{ row: 0, message: 'Gagal membaca file: ' + err.message }]);
      } finally {
        setLoading(false);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleSheetChange = async (name) => {
    if (!workbookRef.current || !sheetInfo || name === activeSheet) return;
    setLoading(true);
    setErrors([]);
    try {
      const XLSX = await getXLSX();
      parseSheet(XLSX, workbookRef.current, name, sheetInfo);
    } catch (err) {
      setErrors([{ row: 0, message: 'Gagal membaca sheet: ' + err.message }]);
    } finally {
      setLoading(false);
    }
  };

  const handleCommit = async () => {
    setStep('importing');
    setLoading(true);
    try {
      const selectedRows = parsedRows.filter(r => r._selected && !r._error);
      
      // Clean up internal metadata before passing to parent
      const cleanRows = selectedRows.map(r => {
        const rest = { ...r };
        delete rest._selected;
        delete rest._rowIndex;
        delete rest._error;
        return rest;
      });

      const result = await onCommit(cleanRows);
      setImportResult(result || { success: cleanRows.length, failed: 0 });
      setStep('done');
    } catch (err) {
      setErrors([{ row: 0, message: err.message }]);
      setStep('preview');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const validCount = parsedRows.filter(r => r._selected && !r._error).length;
  const errorCount = parsedRows.filter(r => r._error).length;
  const dateColumn = expectedColumns.find(c => c.type === 'date');
  const dateSummary = dateColumn ? summarizeDateRange(parsedRows, dateColumn.key) : null;
  const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const referenceLabel = (() => {
    const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(referenceDate || '');
    return m ? `${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` : '';
  })();

  // Layer 2: Register semua missing items ke master data langsung dari modal,
  // lalu trigger retry import tanpa perlu upload ulang file.
  const handleRegisterAndRetry = async () => {
    if (!onRegisterMissing || !importResult?.missingItems?.length) return;
    setRegisterLoading(true);
    try {
      const newlyRegistered = await onRegisterMissing(importResult.missingItems);
      setRegisterDone(true);
      setStep('importing');
      setLoading(true);
      const retryMissingRows = collectRetryMissingRows(parsedRows, importResult.missingItems);
      const prevSuccess = Number(importResult?.success || 0);
      const result = await onCommit(retryMissingRows, {
        isRetry: true,
        newlyRegistered: Array.isArray(newlyRegistered) ? newlyRegistered : []
      });
      setImportResult(result
        ? { ...result, success: prevSuccess + Number(result.success || 0) }
        : { success: prevSuccess + retryMissingRows.length, failed: 0 });
      setStep('done');
    } catch (err) {
      setErrors([{ row: 0, message: 'Gagal mendaftarkan item: ' + err.message }]);
      setStep('done');
    } finally {
      setLoading(false);
      setRegisterLoading(false);
    }
  };

  // Terapkan pilihan pengguna pada baris yang butuh keputusan, lalu ulangi hanya baris itu.
  const handleApplyResolutions = async () => {
    const prev = importResult;
    const resolutions = Array.isArray(prev?.resolutions) ? prev.resolutions : [];
    const chosen = resolutions.filter(r => choices[r.key]);
    if (chosen.length === 0) return;
    // `key` = id pilihan (unik per jenis keputusan); `rowKey` = nama baris di file untuk memilih baris yang diulang.
    const chosenKeys = new Set(chosen.map(r => r.key));
    const keys = new Set(chosen.map(r => r.rowKey || r.key));
    setRegisterLoading(true);
    try {
      let newlyRegistered = [];
      const toRegister = (prev.missingItems || []).filter(m => choices[normalizeMaterialKey(m.name)] === 'new');
      if (toRegister.length > 0 && onRegisterMissing) {
        newlyRegistered = await onRegisterMissing(toRegister);
        setRegisterDone(true);
      }
      const nextApplied = { ...appliedChoices };
      chosen.forEach(r => { nextApplied[r.key] = choices[r.key]; });
      setAppliedChoices(nextApplied);

      const retryRows = collectRetryRowsByKeys(parsedRows, keys);
      setStep('importing');
      setLoading(true);
      const result = await onCommit(retryRows, {
        isRetry: true,
        newlyRegistered: Array.isArray(newlyRegistered) ? newlyRegistered : [],
        resolutionChoices: nextApplied
      }) || { success: retryRows.length, failed: 0 };

      const stillFailing = Math.max(0, Number(prev.failed || 0) - retryRows.length);
      const byKey = new Map();
      [...resolutions.filter(r => !chosenKeys.has(r.key)), ...(result.resolutions || [])].forEach(r => byKey.set(r.key, r));
      setImportResult({
        ...result,
        success: Number(prev.success || 0) + Number(result.success || 0),
        failed: stillFailing + Number(result.failed || 0),
        errors: [
          ...(prev.errors || []).filter(e => !keys.has(normalizeMaterialKey(e.row))),
          ...(result.errors || [])
        ],
        warnings: [...(prev.warnings || []), ...(result.warnings || [])],
        resolutions: [...byKey.values()],
        missingItems: [
          ...(prev.missingItems || []).filter(m => !keys.has(normalizeMaterialKey(m.name))),
          ...(result.missingItems || [])
        ]
      });
      setChoices({});
      setStep('done');
    } catch (err) {
      setErrors([{ row: 0, message: 'Gagal menerapkan pilihan: ' + err.message }]);
      setStep('done');
    } finally {
      setLoading(false);
      setRegisterLoading(false);
    }
  };

  const renderResolutionPanel = () => {
    const items = importResult?.resolutions;
    if (!Array.isArray(items) || items.length === 0) return null;
    const recommended = items.filter(r => r.recommended && !choices[r.key]);
    const registrable = onRegisterMissing
      ? items.filter(r => !choices[r.key] && r.options.some(o => o.value === 'new') && !r.options.some(o => o.value.startsWith('map:')))
      : [];
    const chosenCount = items.filter(r => choices[r.key]).length;
    const setChoice = (key, value) => setChoices(prev => ({ ...prev, [key]: value }));

    return (
      <div style={{
        textAlign: 'left', marginBottom: '20px', background: 'var(--warning-glow)',
        border: '1px solid rgba(217,119,6,0.2)', borderRadius: 'var(--radius-lg)', padding: '12px 14px'
      }}>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
          <AlertTriangle size={15} style={{ color: 'var(--warning)' }} />
          <span style={{ color: 'var(--warning-text)', fontWeight: 600, fontSize: '0.82rem' }}>Perlu keputusan Anda ({items.length})</span>
        </div>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.76rem', margin: '0 0 10px 23px', lineHeight: 1.4 }}>
          Sistem tidak menebak. Pilih yang benar untuk tiap baris, lalu ulangi hanya baris tersebut tanpa upload ulang. Baris yang tidak dipilih tetap gagal.
        </p>
        <div style={{ maxHeight: '260px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', margin: '0 0 10px 23px' }}>
          {items.map(r => (
            <div key={r.key} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                <strong>{r.title}</strong>
              </span>
              {r.detail && <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>{r.detail}</span>}
              <select
                aria-label={`Pilihan untuk ${r.title}`}
                className="form-control"
                value={choices[r.key] || ''}
                onChange={(e) => setChoice(r.key, e.target.value)}
                style={{ padding: '4px 8px', fontSize: '0.78rem' }}
              >
                <option value="">— Pilih (kosong = tetap gagal) —</option>
                {r.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          ))}
        </div>
        <div style={{ marginLeft: '23px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {recommended.length > 0 && (
            <button
              onClick={() => setChoices(prev => {
                const next = { ...prev };
                recommended.forEach(r => { next[r.key] = r.recommended; });
                return next;
              })}
              className="btn btn-secondary"
              style={{ padding: '6px 12px', fontSize: '0.76rem', borderRadius: 'var(--radius-md)' }}
            >
              Pilih rekomendasi (≥85%): {recommended.length}
            </button>
          )}
          {registrable.length > 0 && (
            <button
              onClick={() => setChoices(prev => {
                const next = { ...prev };
                registrable.forEach(r => { next[r.key] = 'new'; });
                return next;
              })}
              className="btn btn-secondary"
              style={{ padding: '6px 12px', fontSize: '0.76rem', borderRadius: 'var(--radius-md)' }}
            >
              Daftarkan yang tanpa saran sebagai bahan baru: {registrable.length}
            </button>
          )}
          <button
            onClick={handleApplyResolutions}
            disabled={chosenCount === 0 || registerLoading}
            className="btn btn-primary"
            style={{ padding: '6px 14px', fontSize: '0.76rem', borderRadius: 'var(--radius-md)', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            {registerLoading ? <><Loader size={13} style={{ animation: 'spin 1s linear infinite' }} /> Memproses...</> : <>Terapkan pilihan &amp; ulangi import ({chosenCount})</>}
          </button>
        </div>
      </div>
    );
  };

  const renderAIAnalysis = () => {
    if (!importResult || importResult.failed === 0 || !Array.isArray(importResult.errors) || importResult.errors.length === 0) return null;

    const errorMessages = importResult.errors.map(e => e.error?.toLowerCase() || '');
    const hasMissingMasterData = errorMessages.some(m => m.includes('tidak ditemukan') || m.includes('master data') || m.includes('kosong'));
    const hasFormatError = errorMessages.some(m => m.includes('format') || m.includes('valid') || m.includes('angka') || m.includes('harus'));

    // Layer 2: apakah ada missing items yang bisa di-register langsung?
    const hasResolutions = Array.isArray(importResult.resolutions) && importResult.resolutions.length > 0;
    const canRegisterInline = !hasResolutions && onRegisterMissing && Array.isArray(importResult.missingItems) && importResult.missingItems.length > 0;
    const missingNames = canRegisterInline ? importResult.missingItems.map(i => i.name) : [];

    return (
      <div style={{
        marginTop: '12px', background: 'var(--accent-glow)', border: '1px solid rgba(79, 110, 247, 0.2)',
        borderRadius: 'var(--radius-lg)', padding: '16px', textAlign: 'left'
      }}>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '10px' }}>
          <Sparkles size={16} style={{ color: 'var(--accent)' }} />
          <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '0.85rem' }}>AI Assistant Analysis</span>
        </div>

        <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', margin: '0 0 12px 24px', lineHeight: 1.5 }}>
          Ditemukan {importResult.failed} baris data yang ditolak oleh sistem. Berdasarkan analisis pola error:
        </p>

        <ul style={{ color: 'var(--text-primary)', fontSize: '0.8rem', margin: '0 0 16px 24px', paddingLeft: '16px', lineHeight: 1.6 }}>
          {hasMissingMasterData && (
            <li>
              Beberapa item belum terdaftar di <strong>Master Data</strong>.
              {canRegisterInline && (
                <span style={{ color: 'var(--accent)', fontWeight: 600 }}> ({missingNames.join(', ')})</span>
              )}
            </li>
          )}
          {hasFormatError && <li>Terdapat angka Qty atau Harga yang kosong/bernilai negatif.</li>}
          {!hasMissingMasterData && !hasFormatError && <li>Pastikan penulisan data mengikuti panduan standar.</li>}
        </ul>

        {/* Layer 2: Register & Retry inline — tidak perlu keluar modal atau upload ulang */}
        {canRegisterInline && !registerDone && (
          <div style={{
            margin: '0 0 12px 24px', padding: '10px 14px',
            background: 'rgba(79,110,247,0.06)', borderRadius: 'var(--radius-md)',
            border: '1px solid rgba(79,110,247,0.15)'
          }}>
            <p style={{ color: 'var(--text-primary)', fontSize: '0.78rem', margin: '0 0 10px 0', fontWeight: 600 }}>
              ✨ Daftarkan otomatis & ulangi import tanpa upload ulang:
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
              {missingNames.map(n => (
                <span key={n} style={{
                  padding: '3px 10px', borderRadius: '99px', fontSize: '0.72rem',
                  background: 'rgba(79,110,247,0.12)', color: 'var(--accent)', fontWeight: 500
                }}>{n}</span>
              ))}
            </div>
            <button
              onClick={handleRegisterAndRetry}
              disabled={registerLoading}
              className="btn btn-primary"
              style={{ padding: '7px 16px', fontSize: '0.78rem', borderRadius: 'var(--radius-md)', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              {registerLoading
                ? <><Loader size={13} style={{ animation: 'spin 1s linear infinite' }} /> Mendaftarkan & Mengulang...</>
                : <><PlusCircle size={13} /> Daftarkan ke Master Data & Ulangi Import</>
              }
            </button>
          </div>
        )}

        {registerDone && (
          <p style={{ margin: '0 0 12px 24px', fontSize: '0.78rem', color: 'var(--success)', fontWeight: 600 }}>
            ✅ Item berhasil didaftarkan ke Master Data. Import diulang otomatis.
          </p>
        )}

        <div style={{ marginLeft: '24px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {hasMissingMasterData && !canRegisterInline && !hasResolutions && (
            <button
              onClick={() => {
                handleClose();
                const currentPath = window.location.pathname;
                const basePath = currentPath.startsWith('/superadmin') ? '/superadmin' : currentPath.startsWith('/owner') ? '/owner' : '/staff';
                if (type === 'assets') navigate(`${basePath}/assets`);
                else navigate(`${basePath}/stock`);
              }}
              className="btn btn-primary"
              style={{ padding: '6px 14px', fontSize: '0.78rem', borderRadius: 'var(--radius-md)', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <PlusCircle size={14} /> Tambahkan ke Master Data
            </button>
          )}
          <button
            onClick={() => handleDownloadTemplate()}
            className="btn btn-secondary"
            style={{ padding: '6px 14px', fontSize: '0.78rem', borderRadius: 'var(--radius-md)' }}
          >
            Download Template Kosong
          </button>
        </div>
      </div>
    );
  };

  return (
    <div style={{
      position: 'fixed', inset: 0,
      background: 'rgba(15, 23, 42, 0.45)',
      backdropFilter: 'blur(6px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 3000, padding: '20px'
    }}>
      <div style={{
        width: '100%', maxWidth: '680px',
        padding: '28px 32px',
        background: 'var(--glass-bg)',
        borderRadius: 'var(--radius-xl)',
        border: '1px solid var(--border)',
        boxShadow: 'var(--card-shadow)',
        maxHeight: '90vh', overflowY: 'auto'
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '2px' }}>
              <FileSpreadsheet size={18} style={{ color: 'var(--accent)' }} />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>{title}</h3>
            </div>
            {description && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '2px 0 0' }}>{description}</p>}
          </div>
          <button onClick={handleClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px', borderRadius: 'var(--radius-sm)' }}>
            <X size={18} />
          </button>
        </div>

        {/* Steps indicator */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '24px' }}>
          {['Upload', 'Preview', 'Selesai'].map((s, i) => {
            const stepIdx = ['upload', 'preview', 'done'];
            const currentIdx = stepIdx.indexOf(step === 'importing' ? 'preview' : step);
            const active = i <= currentIdx;
            return (
              <div key={s} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <div style={{
                  width: '22px', height: '22px', borderRadius: '50%',
                  background: active ? 'var(--accent)' : 'var(--bg-tertiary)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '0.68rem', fontWeight: 600,
                  color: active ? '#fff' : 'var(--text-muted)',
                  transition: 'all 0.2s'
                }}>{i + 1}</div>
                <span style={{ fontSize: '0.78rem', color: active ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: active ? 600 : 400 }}>{s}</span>
                {i < 2 && <ChevronRight size={12} style={{ color: 'var(--border)' }} />}
              </div>
            );
          })}
        </div>

        {/* STEP: Upload */}
        {step === 'upload' && (
          <div>
            {/* Download template button */}
            <button
              onClick={handleDownloadTemplate}
              className="btn btn-secondary"
              style={{ width: '100%', justifyContent: 'center', marginBottom: '14px', gap: '8px', padding: '10px', borderRadius: 'var(--radius-lg)' }}
            >
              <Download size={15} /> Download Template Excel
            </button>

            {/* Upload zone */}
            <div
              onClick={() => fileInputRef.current?.click()}
              style={{
                border: '2px dashed var(--border)',
                borderRadius: 'var(--radius-lg)',
                padding: '36px 24px',
                textAlign: 'center',
                cursor: 'pointer',
                background: 'var(--bg-tertiary)',
                transition: 'all 0.2s'
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); handleFileUpload(e.dataTransfer.files[0]); }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                style={{ display: 'none' }}
                onChange={(e) => handleFileUpload(e.target.files[0])}
              />
              {loading ? (
                <div style={{ color: 'var(--accent)' }}><Loader size={28} style={{ animation: 'spin 1s linear infinite' }} /></div>
              ) : (
                <>
                  <UploadCloud size={28} style={{ color: 'var(--text-muted)', marginBottom: '10px' }} />
                  <p style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.9rem', marginBottom: '2px' }}>Drop file Excel di sini atau klik untuk browse</p>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>Format: .xlsx atau .xls</p>
                </>
              )}
            </div>

            {dateColumn && referenceLabel && (
              <p style={{ marginTop: '10px', fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Kolom {dateColumn.label} yang berisi angka 1–31 dibaca sebagai hari pada <strong>{referenceLabel}</strong> (mengikuti tanggal di form). Ubah tanggal di form lebih dulu bila bulannya berbeda.
              </p>
            )}

            {/* Errors */}
            {errors.length > 0 && (
              <div style={{ marginTop: '14px', background: 'var(--danger-glow)', border: '1px solid rgba(220,38,38,0.15)', borderRadius: 'var(--radius-lg)', padding: '12px 14px' }}>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
                  <AlertTriangle size={15} style={{ color: 'var(--danger)' }} />
                  <span style={{ color: 'var(--danger-text)', fontWeight: 600, fontSize: '0.82rem' }}>Error Validasi</span>
                </div>
                {errors.slice(0, 5).map((err, i) => (
                  <p key={i} style={{ color: 'var(--text-secondary)', fontSize: '0.78rem', margin: '2px 0 2px 23px', lineHeight: 1.4 }}>• {err.message}</p>
                ))}
                {errors.length > 5 && <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginLeft: '23px' }}>...dan {errors.length - 5} error lainnya</p>}
              </div>
            )}
          </div>
        )}

        {/* STEP: Preview */}
        {step === 'preview' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>{validCount}</strong> baris dipilih
                </span>
                {errorCount > 0 && (
                  <span style={{ fontSize: '0.78rem', color: 'var(--warning-text)', background: 'var(--warning-glow)', padding: '2px 10px', borderRadius: '20px', fontWeight: 500 }}>
                    {errorCount} error (auto-skip)
                  </span>
                )}
              </div>
              <button onClick={() => setStep('upload')} className="btn btn-secondary" style={{ padding: '6px 14px', fontSize: '0.78rem', borderRadius: 'var(--radius-md)' }}>← Ganti File</button>
            </div>

            {/* Sheet yang dibaca dan rentang tanggal: supaya tidak ada yang terjadi diam-diam */}
            {(activeSheet || dateSummary || (sheetInfo && sheetInfo.excluded && sheetInfo.excluded.length > 0)) && (
              <div style={{ marginBottom: '12px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {activeSheet && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span>Sheet dibaca: <strong style={{ color: 'var(--text-primary)' }}>{activeSheet.trim()}</strong></span>
                    {sheetInfo && sheetInfo.matching.length > 1 && (
                      <select
                        aria-label="Pilih sheet"
                        className="form-control"
                        value={activeSheet}
                        onChange={(e) => handleSheetChange(e.target.value)}
                        style={{ padding: '3px 8px', fontSize: '0.76rem', width: 'auto' }}
                      >
                        {sheetInfo.matching.map(n => <option key={n} value={n}>{n.trim()}</option>)}
                      </select>
                    )}
                  </div>
                )}
                {sheetInfo && sheetInfo.excluded && sheetInfo.excluded.length > 0 && (
                  <span>Sheet dilewati (bukan data yang dimaksud): <strong style={{ color: 'var(--text-primary)' }}>{sheetInfo.excluded.map(n => n.trim()).join(', ')}</strong></span>
                )}
                {dateSummary && (
                  <span>
                    Rentang {dateColumn.label}: <strong style={{ color: 'var(--text-primary)' }}>{dateSummary.min}</strong> s/d <strong style={{ color: 'var(--text-primary)' }}>{dateSummary.max}</strong> ({dateSummary.days} hari)
                    {dateSummary.blanks > 0 && ` · ${dateSummary.blanks} baris tanpa tanggal memakai tanggal form`}
                  </span>
                )}
              </div>
            )}

            {/* Error banner from commit failure */}
            {errors.length > 0 && (
              <div style={{ marginBottom: '12px', background: 'var(--danger-glow)', border: '1px solid rgba(220,38,38,0.15)', borderRadius: 'var(--radius-lg)', padding: '10px 14px', display: 'flex', gap: '8px', alignItems: 'center' }}>
                <AlertTriangle size={15} style={{ color: 'var(--danger)', flexShrink: 0 }} />
                <span style={{ color: 'var(--danger-text)', fontWeight: 500, fontSize: '0.82rem' }}>{errors[0]?.message}</span>
              </div>
            )}

            {/* Preview table */}
            <div style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', marginBottom: '18px' }}>
              <table className="custom-table" style={{ fontSize: '0.78rem' }}>
                <thead>
                  <tr>
                    <th style={{ width: '36px', textAlign: 'center', padding: '10px 6px', background: 'var(--bg-tertiary)', borderBottom: '1px solid var(--border)' }}>
                      <input 
                        type="checkbox" 
                        checked={(() => {
                          const valid = parsedRows.filter(r => !r._error);
                          return valid.length > 0 && valid.every(r => r._selected);
                        })()}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setParsedRows(prev => prev.map(r => r._error ? r : { ...r, _selected: checked }));
                        }}
                        style={{ cursor: 'pointer', accentColor: 'var(--accent)' }}
                      />
                    </th>
                    <th style={{ padding: '10px 8px', background: 'var(--bg-tertiary)', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontWeight: 500, width: '32px' }}>#</th>
                    {expectedColumns.map(c => (
                      <th key={c.key} style={{ padding: '10px 12px', background: 'var(--bg-tertiary)', borderBottom: '1px solid var(--border)', color: 'var(--text-secondary)', fontWeight: 600, fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.4px', whiteSpace: 'nowrap' }}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsedRows.slice(0, 50).map((row, i) => (
                    <tr key={i} style={{ 
                      background: row._error ? 'var(--danger-glow)' : 'transparent', 
                      opacity: row._error ? 0.55 : 1,
                      transition: 'background 0.15s'
                    }}>
                      <td style={{ textAlign: 'center', padding: '8px 6px' }}>
                        <input 
                          type="checkbox" 
                          checked={row._selected}
                          disabled={!!row._error}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setParsedRows(prev => prev.map((r, idx) => idx === i ? { ...r, _selected: checked } : r));
                          }}
                          style={{ cursor: row._error ? 'not-allowed' : 'pointer', accentColor: 'var(--accent)' }}
                        />
                      </td>
                      <td style={{ padding: '8px 8px', color: 'var(--text-muted)', fontSize: '0.72rem', whiteSpace: 'nowrap' }} title={row._error || ''}>
                        {row._rowIndex}
                        {row._error && <AlertTriangle size={11} style={{ color: 'var(--danger)', marginLeft: '4px', verticalAlign: 'middle' }} />}
                      </td>
                      {expectedColumns.map(c => (
                        <td key={c.key} style={{ padding: '8px 12px', maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: row._error ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                          {row[c.key] ?? '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {parsedRows.length > 50 && (
                    <tr><td colSpan={expectedColumns.length + 2} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '10px', fontSize: '0.78rem' }}>...dan {parsedRows.length - 50} baris lainnya</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', alignItems: 'center' }}>
              <button onClick={handleClose} className="btn btn-secondary" style={{ padding: '8px 20px', fontSize: '0.82rem', borderRadius: 'var(--radius-md)' }}>Batal</button>
              <button
                onClick={handleCommit}
                disabled={loading || validCount === 0}
                className="btn btn-primary"
                style={{ display: 'flex', gap: '6px', alignItems: 'center', padding: '8px 20px', fontSize: '0.82rem', borderRadius: 'var(--radius-md)' }}
              >
                {loading ? <Loader size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <UploadCloud size={13} />}
                {loading ? 'Mengimport...' : `Import ${validCount} Baris`}
              </button>
            </div>
          </div>
        )}

        {/* STEP: Importing */}
        {step === 'importing' && (
          <div style={{ textAlign: 'center', padding: '40px 20px' }}>
            <Loader size={36} style={{ color: 'var(--accent)', animation: 'spin 1s linear infinite', marginBottom: '14px' }} />
            <h4 style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '1rem', marginBottom: '6px' }}>Sedang Mengimport Data...</h4>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>Mohon tunggu, jangan tutup halaman ini.</p>
          </div>
        )}

        {/* STEP: Done */}
        {step === 'done' && (
          <div style={{ textAlign: 'center', padding: '28px 20px' }}>
            <div style={{
              width: '52px', height: '52px', borderRadius: '50%',
              background: 'var(--success-glow)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 16px', color: 'var(--success)'
            }}>
              <CheckCircle size={28} />
            </div>
            <h4 style={{ color: 'var(--text-primary)', fontSize: '1.05rem', fontWeight: 600, marginBottom: '6px' }}>Import Berhasil!</h4>
            {importResult && (
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', marginBottom: importResult.failed > 0 ? '14px' : '24px' }}>
                <strong style={{ color: 'var(--success)' }}>{importResult.success}</strong> baris berhasil diimport
                {importResult.failed > 0 && <>, <strong style={{ color: 'var(--danger)' }}>{importResult.failed}</strong> baris gagal</>}.
              </p>
            )}
            {/* Baris yang butuh keputusan pengguna (nama mirip, satuan tidak pasti): di atas karena bisa ditindaklanjuti */}
            {renderResolutionPanel()}

            {importResult && importResult.failed > 0 && Array.isArray(importResult.errors) && importResult.errors.length > 0 && (
              <div style={{
                textAlign: 'left', marginBottom: '20px', background: 'var(--danger-glow)',
                border: '1px solid rgba(220,38,38,0.15)', borderRadius: 'var(--radius-lg)',
                padding: '12px 14px', maxHeight: '220px', overflowY: 'auto'
              }}>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
                  <AlertTriangle size={15} style={{ color: 'var(--danger)' }} />
                  <span style={{ color: 'var(--danger-text)', fontWeight: 600, fontSize: '0.82rem' }}>Detail Baris Gagal (Silakan perbaiki data di bawah atau upload ulang)</span>
                </div>
                {importResult.errors.map((err, i) => (
                  <p key={i} style={{ color: 'var(--text-secondary)', fontSize: '0.78rem', margin: '2px 0 2px 23px', lineHeight: 1.4 }}>
                    • <strong>{err.row || '(tanpa nama)'}</strong>: {err.error}
                  </p>
                ))}
              </div>
            )}
            {importResult && Array.isArray(importResult.warnings) && importResult.warnings.length > 0 && (
              <div style={{
                textAlign: 'left', marginBottom: '20px', background: 'var(--warning-glow)',
                border: '1px solid rgba(217,119,6,0.2)', borderRadius: 'var(--radius-lg)',
                padding: '12px 14px', maxHeight: '220px', overflowY: 'auto'
              }}>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
                  <AlertTriangle size={15} style={{ color: 'var(--warning)' }} />
                  <span style={{ color: 'var(--warning-text)', fontWeight: 600, fontSize: '0.82rem' }}>Perlu Dicek</span>
                </div>
                {importResult.warnings.map((w, i) => (
                  <p key={i} style={{ color: 'var(--text-secondary)', fontSize: '0.78rem', margin: '2px 0 2px 23px', lineHeight: 1.4 }}>
                    • {w}
                  </p>
                ))}
              </div>
            )}

            {/* AI Analysis and Recommendations */}
            {renderAIAnalysis()}

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', marginTop: '24px' }}>
              <button onClick={handleClose} className="btn btn-secondary" style={{ padding: '9px 28px', fontSize: '0.84rem', borderRadius: 'var(--radius-md)' }}>{importResult && importResult.failed > 0 ? 'Tutup' : 'Selesai'}</button>
              {importResult && importResult.failed > 0 && (
                <button onClick={() => setStep('upload')} className="btn btn-primary" style={{ padding: '9px 28px', fontSize: '0.84rem', borderRadius: 'var(--radius-md)' }}>
                  Upload Ulang File Perbaikan
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}