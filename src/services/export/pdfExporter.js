import {
  drawPdfBrandHeaderLogo,
  drawPdfValidationFooter
} from '../pdfBrandingService';
import { computeExportColumnTotals } from './exportTotalsHelper';

function pickTopSummaryCards(summaryItems) {
  const currencyItems = summaryItems.filter(it => it.isCurrency);
  const numericItems = summaryItems.filter(it => !it.isCurrency);
  return [...currencyItems, ...numericItems].slice(0, 5);
}

function drawTopSumSummaryBox(doc, summaryItems, marginX, startY, maxTextWidth) {
  const cards = pickTopSummaryCards(summaryItems);
  if (cards.length === 0) return startY;

  const boxH = 16;
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(153, 246, 228);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, startY, maxTextWidth, boxH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(15, 118, 110);
  doc.text('RINGKASAN SUM TOTAL', marginX + 3, startY + 4.3);

  const colW = (maxTextWidth - 6) / cards.length;
  cards.forEach((item, idx) => {
    const x = marginX + 3 + idx * colW;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    const shortLabel = String(item.label || '').slice(0, 22);
    doc.text(shortLabel, x, startY + 9.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(item.formatted, x, startY + 13.8);
  });

  return startY + boxH + 4;
}

function buildPdfFooterRow(columns, totalsByKey) {
  return columns.map((c, idx) => {
    if (idx === 0) return 'TOTAL';
    const stat = totalsByKey[c.key];
    return stat ? stat.formatted : '';
  });
}

function drawPdfTitleLines(doc, title, marginX, startY, maxTextWidth) {
  const rawLines = String(title || '').split('\n').map(l => l.trim()).filter(Boolean);
  let cursorY = startY;
  rawLines.forEach((line, idx) => {
    const isMain = idx === 0;
    doc.setFont('helvetica', isMain ? 'bold' : 'normal');
    doc.setFontSize(isMain ? 11.5 : 9.5);
    const rgb = isMain ? [15, 23, 42] : [51, 65, 85];
    doc.setTextColor(rgb[0], rgb[1], rgb[2]);
    const wrapped = doc.splitTextToSize(line, maxTextWidth);
    doc.text(wrapped, marginX, cursorY);
    cursorY += wrapped.length * (isMain ? 5.5 : 4.8) + (isMain ? 1.5 : 0);
  });
  return cursorY;
}

function drawPdfHeaderAndTitle(doc, { title, tenantName, marginX, pageWidth, maxTextWidth }) {
  const brandMeta = drawPdfBrandHeaderLogo(doc, { marginX, topY: 7, maxWidthMm: 28, maxHeightMm: 18 });
  const hasLogo = Boolean(brandMeta.logoRendered);
  const officialTitle = String((hasLogo && brandMeta.validationLabel) || tenantName || 'Laporan Operasional');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(hasLogo ? 15 : 13);
  doc.setTextColor(15, 23, 42);
  doc.text(officialTitle, brandMeta.textOffsetX, hasLogo ? 14.5 : 13.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Dicetak: ${new Date().toLocaleString('id-ID')}`, pageWidth - marginX, 12.5, { align: 'right' });
  doc.text('Internal Report', pageWidth - marginX, 17, { align: 'right' });
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(marginX, brandMeta.headerBottomY, pageWidth - marginX, brandMeta.headerBottomY);
  const cursorY = drawPdfTitleLines(doc, title, marginX, brandMeta.headerBottomY + 6.5, maxTextWidth);
  return Math.max(brandMeta.headerBottomY + 12, cursorY + 3);
}

export async function exportToPDF({ filename, title, tenantName, columns, rows, orientation = 'landscape' }) {
  const { default: jsPDF } = await import('jspdf');
  const { default: autoTable } = await import('jspdf-autotable');
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const maxTextWidth = pageWidth - marginX * 2;
  let tableStartY = drawPdfHeaderAndTitle(doc, { title, tenantName, marginX, pageWidth, maxTextWidth });
  const { dataRows, totalsByKey, summaryItems, hasAnyTotals } = computeExportColumnTotals(columns, rows);
  if (hasAnyTotals) tableStartY = drawTopSumSummaryBox(doc, summaryItems, marginX, tableStartY, maxTextWidth);
  const tableFoot = hasAnyTotals && dataRows.length > 0 ? [buildPdfFooterRow(columns, totalsByKey)] : undefined;
  autoTable(doc, {
    startY: tableStartY,
    margin: { left: marginX, right: marginX, bottom: 18 },
    head: [columns.map(col => col.label)],
    body: dataRows.map(r => columns.map(col => r[col.key] ?? '')),
    foot: tableFoot,
    showFoot: 'lastPage',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 3, textColor: [30, 41, 59], lineColor: [226, 232, 240], lineWidth: 0.2 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 9 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didDrawPage: (data) => { drawPdfValidationFooter(doc, data.settings.margin.left); }
  });
  doc.save(`${filename}_${new Date().toISOString().split('T')[0]}.pdf`);
}
