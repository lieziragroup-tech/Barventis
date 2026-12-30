import React, { useState, useMemo } from 'react';
import { X, CheckCircle2, AlertTriangle, ClipboardCheck, Camera, FileText } from 'lucide-react';
import { formatIDR, poItemQtyError } from '../../services/costUtils';
import PoReceiptPhoto from './PoReceiptPhoto';
import UnsavedChangesModal, { useBeforeUnloadGuard } from '../shared/UnsavedChangesModal';

function mapSingleCheckItem(it, idx, prev) {
  const poQty = Number(it.qty || 0);
  const poPrice = Number(it.unit_price || 0);
  // Database sumber kebenaran: jumlah 0 dengan angka pesanan berarti sudah dicatat tidak datang.
  const notArrived = it.ordered_qty != null && poQty === 0;
  const savedQty = prev.received_qty !== undefined && !prev.not_arrived ? Number(prev.received_qty) : poQty;
  return {
    material_id: it.material_id,
    item_name: it.item_name || `Item ${idx + 1}`,
    unit: it.unit || 'pck',
    po_qty: Number(it.ordered_qty ?? prev.po_qty ?? poQty),
    received_qty: notArrived ? 0 : savedQty,
    not_arrived: notArrived,
    po_price: Number(prev.po_price ?? poPrice),
    actual_price: prev.actual_price !== undefined ? Number(prev.actual_price) : poPrice,
    matched: !notArrived && (prev.matched !== undefined ? Boolean(prev.matched) : true),
    waste_qty: Number(prev.waste_qty || 0),
    waste_note: prev.waste_note || ''
  };
}

function buildInitialCheckItems(invoice) {
  const saved = Array.isArray(invoice?.receipt_check_items) ? invoice.receipt_check_items : [];
  const items = Array.isArray(invoice?.items) ? invoice.items : [];
  return items.map((it, idx) => mapSingleCheckItem(it, idx, saved[idx] || {}));
}

function summarizeCheckResult(rows) {
  const mismatchCount = rows.filter(r => !r.matched).length;
  const wasteRows = rows.filter(r => Number(r.waste_qty || 0) > 0 || String(r.waste_note || '').trim().length > 0);
  const wasteText = wasteRows
    .map(r => `${r.item_name}: waste ${r.waste_qty || 0} ${r.unit}${r.waste_note ? ` (${r.waste_note.trim()})` : ''}`)
    .join('; ');
  return { mismatchCount, wasteCount: wasteRows.length, wasteText };
}

function PhotoUploadBox({ label, previewUrl, existingUrl, onPickFile, icon: Icon }) {
  return (
    <div style={{ border: '1px dashed var(--border)', borderRadius: '10px', padding: '10px 12px', background: 'var(--bg-secondary)' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 700, marginBottom: '6px', cursor: 'pointer' }}>
        <Icon size={15} style={{ color: '#0f766e' }} />
        <span>{label}</span>
      </label>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={e => onPickFile(e.target.files?.[0] || null)}
        style={{ fontSize: '0.76rem', width: '100%' }}
      />
      {(previewUrl || existingUrl) && (
        <PoReceiptPhoto
          reference={previewUrl || existingUrl}
          alt={label}
          style={{ marginTop: '8px', width: '100%', maxHeight: '120px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--border)' }}
        />
      )}
    </div>
  );
}

export default function PoReceiptCheckModal({
  invoice,
  canSeePoPrices = true,
  saving = false,
  onSaveAndClose,
  onClose
}) {
  const [rows, setRows] = useState(() => buildInitialCheckItems(invoice));
  const [deliveryNoteNo, setDeliveryNoteNo] = useState(invoice?.delivery_note_no || '');
  const [generalNote, setGeneralNote] = useState(invoice?.receipt_check_note || '');
  const [goodsPhotoFile, setGoodsPhotoFile] = useState(null);
  const [goodsPhotoPreview, setGoodsPhotoPreview] = useState('');
  const [notePhotoFile, setNotePhotoFile] = useState(null);
  const [notePhotoPreview, setNotePhotoPreview] = useState('');
  const [hasCheckEdits, setHasCheckEdits] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  useBeforeUnloadGuard(Boolean(invoice && hasCheckEdits));
  const handleRequestClose = () => {
    if (saving) return;
    if (hasCheckEdits) { setConfirmExitOpen(true); return; }
    onClose();
  };

  const summary = useMemo(() => summarizeCheckResult(rows), [rows]);
  const qtyError = poItemQtyError(rows.map(r => ({ item_name: r.item_name, qty: r.received_qty, not_arrived: r.not_arrived })));
  const allNotArrived = rows.length > 0 && rows.every(r => r.not_arrived);

  const updateRow = (idx, patch) => {
    setHasCheckEdits(true);
    setRows(prev => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const toggleNotArrived = (idx, checked) => updateRow(idx, checked
    ? { not_arrived: true, received_qty: 0, matched: false, waste_qty: 0 }
    : { not_arrived: false, received_qty: rows[idx].po_qty, matched: true });

  const handlePickGoodsPhoto = (file) => {
    if (file) setHasCheckEdits(true);
    setGoodsPhotoFile(file);
    setGoodsPhotoPreview(file ? URL.createObjectURL(file) : '');
  };

  const handlePickNotePhoto = (file) => {
    if (file) setHasCheckEdits(true);
    setNotePhotoFile(file);
    setNotePhotoPreview(file ? URL.createObjectURL(file) : '');
  };

  const handleSave = () => {
    const updatedItems = (invoice?.items || []).map((it, idx) => ({
      ...it,
      qty: Number(rows[idx]?.received_qty ?? it.qty ?? 0),
      not_arrived: Boolean(rows[idx]?.not_arrived),
      unit_price: canSeePoPrices ? Number(rows[idx]?.actual_price ?? it.unit_price ?? 0) : Number(it.unit_price || 0)
    }));
    onSaveAndClose({
      invoice,
      delivery_note_no: deliveryNoteNo.trim(),
      receipt_check_items: rows,
      receipt_check_note: generalNote.trim(),
      receipt_waste_summary: summary.wasteText,
      items: updatedItems,
      goodsPhotoFile,
      notePhotoFile
    });
  };

  if (!invoice) return null;

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.65)', backdropFilter: 'blur(4px)', zIndex: 1250, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
      onClick={handleRequestClose}
    >
      <div
        className="glass-card modal-card"
        style={{ width: '960px', maxWidth: '100%', maxHeight: '92vh', display: 'flex', flexDirection: 'column', padding: '24px', overflowY: 'auto' }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ClipboardCheck size={20} style={{ color: '#0f766e' }} />
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>Checklist Penerimaan Barang (On Checked)</h3>
            </div>
            <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              PO <strong>{invoice.invoice_no}</strong> · Supplier <strong>{invoice.supplier}</strong> · Area <strong>{invoice.location || 'RESTO'}</strong>
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleRequestClose}
            style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-muted)' }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(14, 165, 233, 0.08)', border: '1px solid rgba(14, 165, 233, 0.25)', fontSize: '0.8rem', color: 'var(--text-primary)', marginBottom: '14px' }}>
          Periksa kesesuaian barang dan harga terhadap PO, lampirkan foto fisik barang dan nota supplier, serta catat jika ada barang busuk/rusak (waste). Setelah keluar dari modal ini, pilih <strong>Terima Barang (Accept)</strong> atau <strong>Reject</strong> di baris PO.
        </div>

        {/* flexShrink 0: tanpa ini tabel menyusut sampai 0 px di layar HP karena isi modal lebih tinggi dari layar. */}
        <div className="table-container" style={{ marginBottom: '16px', overflowX: 'auto', flexShrink: 0 }}>
          <table className="custom-table" style={{ fontSize: '0.8rem' }}>
            <thead>
              <tr>
                <th style={{ width: '58px', textAlign: 'center' }}>Sesuai</th>
                <th>Nama Barang</th>
                <th style={{ width: '78px', textAlign: 'center' }}>Qty PO</th>
                <th style={{ width: '116px', textAlign: 'center' }}>Qty Datang</th>
                {canSeePoPrices && <th style={{ width: '110px', textAlign: 'right' }}>Harga PO</th>}
                {canSeePoPrices && <th style={{ width: '125px', textAlign: 'right' }}>Harga Nota</th>}
                <th style={{ width: '82px', textAlign: 'center' }}>Qty Waste</th>
                <th style={{ minWidth: '175px' }}>Keterangan Waste / Kondisi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={idx} style={{ background: !r.matched || Number(r.waste_qty) > 0 ? 'rgba(245, 158, 11, 0.06)' : 'transparent' }}>
                  <td style={{ textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={r.matched}
                      disabled={r.not_arrived}
                      onChange={e => updateRow(idx, { matched: e.target.checked })}
                      style={{ width: '17px', height: '17px', cursor: 'pointer', accentColor: '#0f766e' }}
                      title="Centang jika barang dan harga sesuai PO"
                    />
                  </td>
                  <td style={{ fontWeight: 700 }}>
                    {r.item_name}
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 500 }}>{r.unit}</div>
                  </td>
                  <td style={{ textAlign: 'center', fontWeight: 600 }}>{r.po_qty}</td>
                  <td>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="form-control tabular-nums"
                      style={{ padding: '4px 6px', fontSize: '0.8rem', textAlign: 'center' }}
                      value={r.received_qty}
                      disabled={r.not_arrived}
                      onChange={e => updateRow(idx, { received_qty: parseFloat(e.target.value) || 0 })}
                    />
                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', minHeight: '32px', fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      <input
                        type="checkbox"
                        aria-label={`${r.item_name} tidak datang`}
                        checked={r.not_arrived}
                        onChange={e => toggleNotArrived(idx, e.target.checked)}
                        style={{ width: '17px', height: '17px', cursor: 'pointer', accentColor: '#b45309' }}
                      />
                      Tidak datang
                    </label>
                  </td>
                  {canSeePoPrices && (
                    <td style={{ textAlign: 'right', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                      {formatIDR(r.po_price)}
                    </td>
                  )}
                  {canSeePoPrices && (
                    <td>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        className="form-control tabular-nums"
                        style={{ padding: '4px 6px', fontSize: '0.8rem', textAlign: 'right', fontFamily: 'monospace' }}
                        value={r.actual_price}
                        onChange={e => updateRow(idx, { actual_price: parseFloat(e.target.value) || 0 })}
                      />
                    </td>
                  )}
                  <td>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="form-control tabular-nums"
                      style={{ padding: '4px 6px', fontSize: '0.8rem', textAlign: 'center' }}
                      value={r.waste_qty}
                      disabled={r.not_arrived}
                      onChange={e => updateRow(idx, { waste_qty: parseFloat(e.target.value) || 0 })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      className="form-control"
                      style={{ padding: '4px 8px', fontSize: '0.78rem' }}
                      placeholder="Mis. busuk, bocor, kemasan rusak"
                      value={r.waste_note}
                      onChange={e => updateRow(idx, { waste_note: e.target.value })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px', marginBottom: '14px' }}>
          <PhotoUploadBox
            label="Foto Fisik Barang yang Diterima"
            previewUrl={goodsPhotoPreview}
            existingUrl={invoice?.receipt_photo_url}
            onPickFile={handlePickGoodsPhoto}
            icon={Camera}
          />
          <PhotoUploadBox
            label="Foto Nota / Invoice / Surat Jalan Supplier"
            previewUrl={notePhotoPreview}
            existingUrl={invoice?.delivery_note_photo_url}
            onPickFile={handlePickNotePhoto}
            icon={FileText}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '16px' }}>
          <div>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>No. Nota / Surat Jalan Supplier</label>
            <input
              type="text"
              className="form-control"
              placeholder="Mis. INV-SUP-2026-089"
              value={deliveryNoteNo}
              onChange={e => setDeliveryNoteNo(e.target.value)}
            />
          </div>
          <div>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>Catatan Umum Pengecekan</label>
            <input
              type="text"
              className="form-control"
              placeholder="Mis. Semua barang segar / 1 item harga naik di nota"
              value={generalNote}
              onChange={e => setGeneralNote(e.target.value)}
            />
          </div>
        </div>

        {(summary.mismatchCount > 0 || summary.wasteCount > 0) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.3)', color: '#b45309', fontSize: '0.78rem', fontWeight: 600, marginBottom: '16px' }}>
            <AlertTriangle size={16} />
            <span>
              Tercatat {summary.mismatchCount} item tidak sesuai PO dan {summary.wasteCount} item dengan catatan waste/rusak. Keputusan Accept atau Reject sepenuhnya ada di Anda.
            </span>
          </div>
        )}

        {qtyError && (
          <div role="alert" style={{ padding: '10px 12px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.78rem', fontWeight: 600, marginBottom: '16px' }}>
            {qtyError}{!allNotArrived && ' Bila barang tidak datang, centang "Tidak datang".'}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: '14px', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: '#0f766e', fontWeight: 600 }}>
            <CheckCircle2 size={16} />
            <span>Status PO: On Checked (lanjut pilih Terima Barang atau Reject setelah keluar)</span>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn btn-secondary" onClick={handleRequestClose} disabled={saving}>
              Tutup
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving || Boolean(qtyError)} style={{ fontWeight: 700 }}>
              {saving ? 'Menyimpan...' : 'Simpan Checklist & Keluar'}
            </button>
          </div>
        </div>
      </div>
      <UnsavedChangesModal
        open={confirmExitOpen}
        title="Checklist Penerimaan Belum Disimpan"
        message="Hasil pengecekan barang, harga, foto, atau catatan waste belum disimpan. Tetap di sini untuk menyimpan checklist atau keluar tanpa menyimpan?"
        onStay={() => setConfirmExitOpen(false)}
        onLeave={() => { setConfirmExitOpen(false); setHasCheckEdits(false); onClose(); }}
      />
    </div>
  );
}
