import {
  computeExportColumnTotals,
  normalizeColumnsFromRows,
  parseAccountingNumber
} from './exportTotalsHelper';

function colIndexToLetter(idx) {
  let n = idx + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function buildAutoColWidths(aoa) {
  const widths = [];
  for (const row of aoa) {
    if (!Array.isArray(row)) continue;
    row.forEach((cell, idx) => {
      const len = String(cell ?? '').length;
      widths[idx] = Math.min(42, Math.max(widths[idx] || 10, len + 3));
    });
  }
  return widths.map(w => ({ wch: w }));
}

function normalizeExcelCellValue(rawVal, stat) {
  if (!stat) return rawVal ?? '';
  const parsed = parseAccountingNumber(rawVal);
  return parsed !== null ? parsed : (rawVal ?? '');
}

function appendTopSummaryRows(aoa, summaryItems) {
  if (summaryItems.length === 0) return;
  aoa.push(['RINGKASAN SUM TOTAL', 'NILAI TOTAL']);
  for (const item of summaryItems) {
    aoa.push([`SUM ${item.label}`, item.isCurrency ? item.formatted : item.sum]);
  }
  aoa.push([]);
}

function attachExcelSumFormulas(ws, columns, totalsByKey, firstRow, lastRow) {
  const totalRowExcel = lastRow + 1;
  columns.forEach((c, idx) => {
    const stat = totalsByKey[c.key];
    if (!stat || idx === 0) return;
    const colLet = colIndexToLetter(idx);
    ws[`${colLet}${totalRowExcel}`] = { t: 'n', f: `SUM(${colLet}${firstRow}:${colLet}${lastRow})`, v: stat.sum };
  });
}

function buildSheetWithTotals(XLSX, rows) {
  const columns = normalizeColumnsFromRows(rows);
  if (columns.length === 0) return XLSX.utils.aoa_to_sheet([['Tidak ada data']]);
  const { dataRows, totalsByKey, summaryItems, hasAnyTotals } = computeExportColumnTotals(columns, rows);
  const aoa = [];
  appendTopSummaryRows(aoa, summaryItems);
  const firstDataRowExcel = aoa.length + 2;
  aoa.push(columns.map(c => c.label));
  for (const r of dataRows) {
    aoa.push(columns.map(c => normalizeExcelCellValue(r?.[c.key], totalsByKey[c.key])));
  }
  const lastDataRowExcel = firstDataRowExcel + dataRows.length - 1;
  const shouldAddTotal = hasAnyTotals && dataRows.length > 0;
  if (shouldAddTotal) {
    aoa.push(columns.map((c, idx) => (idx === 0 ? 'TOTAL' : (totalsByKey[c.key]?.sum ?? ''))));
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (shouldAddTotal) attachExcelSumFormulas(ws, columns, totalsByKey, firstDataRowExcel, lastDataRowExcel);
  ws['!cols'] = buildAutoColWidths(aoa);
  return ws;
}

export async function exportToExcel(arg1, arg2) {
  const config = Array.isArray(arg1)
    ? { filename: arg2 || 'Export', sheets: [{ name: 'Data', rows: arg1 }] }
    : (arg1 || {});
  const { filename = 'Export', sheets = [] } = config;
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  sheets.forEach(({ name, rows }) => {
    const ws = buildSheetWithTotals(XLSX, rows || []);
    XLSX.utils.book_append_sheet(wb, ws, String(name || 'Data').substring(0, 31));
  });
  XLSX.writeFile(wb, `${filename}_${new Date().toISOString().split('T')[0]}.xlsx`);
}
