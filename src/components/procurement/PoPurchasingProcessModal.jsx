import React, { useState, useMemo } from 'react';
import { X, MessageCircle, Check, AlertTriangle, Package, Clock, Ban, Scale } from 'lucide-react';
import { formatIDR, poItemQtyError } from '../../services/costUtils';
import { poStockView } from '../../services/stockLedgerView';
import UnsavedChangesModal, { useBeforeUnloadGuard } from '../shared/UnsavedChangesModal';
import {
  buildSupplierWaUrl,
  findSupportingSuppliersForPo,
  findMaterialForPoItem,
  evaluateDealPriceVariance,
  formatShortTimeWib
} from './poWorkflowHelpers';

function getStockPillStyle(totalQty, minStock) {
  if (totalQty <= 0) return { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca', label: 'Habis' };
  if (totalQty <= minStock) return { bg: '#fffbeb', color: '#b45309', border: '#fde68a', label: 'Menipis' };
  return { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0', label: 'Aman' };
}

function LiveStockCell({ mat, location }) {
  // PO Central hanya menampilkan stok gudang Central (O-a); PO Resto menampilkan Resto dan Central.
  const view = poStockView(mat, location);
  if (!view) {
    return <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Data stok belum ada</span>;
  }
  const { resto, central, total, min } = view;
  const pill = getStockPillStyle(total, min);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
      <span
        style={{
          fontSize: '0.7rem',
          fontWeight: 700,
          padding: '2px 7px',
          borderRadius: '999px',
          background: pill.bg,
          color: pill.color,
          border: `1px solid ${pill.border}`
        }}
      >
        {pill.label}
      </span>
      <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
        {resto !== null && <>Resto: <strong>{resto}</strong> · </>}Central: <strong>{central}</strong>
      </span>
    </div>
  );
}

function SupplierWaCard({ sup, waUrl, onSelect, onClickWa }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '10px',
        padding: '10px 12px',
        borderRadius: '10px',
        border: sup.isCurrent ? '1.5px solid #0f766e' : '1px solid var(--border)',
        background: sup.isCurrent ? '#f0fdfa' : 'var(--bg-primary)',
        flexWrap: 'wrap'
      }}
    >
      <div style={{ minWidth: '160px', flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--text-primary)' }}>{sup.name}</span>
          {sup.isCurrent && (
            <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 7px', borderRadius: '999px', background: '#0f766e', color: '#fff' }}>
              Terpilih
            </span>
          )}
          {sup.isCheapest && (
            <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 7px', borderRadius: '999px', background: '#dcfce7', color: '#15803d', border: '1px solid #86efac' }}>
              Termurah
            </span>
          )}
        </div>
        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
          {sup.phone ? `WA: ${sup.phone}` : 'Nomor WA belum tersimpan'}
          {sup.refTotal > 0 ? ` · Estimasi: ${formatIDR(sup.refTotal)}` : ''}
        </div>
      </div>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
        {!sup.isCurrent && (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '5px 10px', fontSize: '0.74rem', fontWeight: 600 }}
            onClick={() => onSelect(sup.name)}
          >
            <Check size={13} style={{ marginRight: '4px' }} /> Pilih
          </button>
        )}
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-secondary"
          onClick={() => onClickWa(sup.name)}
          style={{
            padding: '5px 11px',
            fontSize: '0.75rem',
            fontWeight: 700,
            color: '#047857',
            borderColor: '#10b981',
            background: '#ecfdf5',
            textDecoration: 'none',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px'
          }}
        >
          <MessageCircle size={14} /> Chat WA
        </a>
      </div>
    </div>
  );
}

export default function PoPurchasingProcessModal({
  reviewPoModal,
  setReviewPoModal,
  suppliersList = [],
  stock = [],
  tenantName = 'Tim Purchasing',
  savingReviewPo = false,
  showQuickAddSupplier = false,
  setShowQuickAddSupplier,
  quickSupForm,
  setQuickSupForm,
  savingQuickSup = false,
  onQuickCreateSupplier,
  onSaveReview,
  onOpenCompare,
  onLogWaContact,
  onRequestCancelPo,
  onClose
}) {
  const [waMode, setWaMode] = useState('INQUIRY');
  const [hasEdits, setHasEdits] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  useBeforeUnloadGuard(Boolean(reviewPoModal && hasEdits));
  const handleRequestClose = () => {
    if (savingReviewPo) return;
    if (hasEdits) { setConfirmExitOpen(true); return; }
    onClose();
  };

  const supTargets = useMemo(
    () => findSupportingSuppliersForPo(reviewPoModal, suppliersList, stock),
    [reviewPoModal, suppliersList, stock]
  );

  const hasHealthyStockItem = useMemo(() => {
    return (reviewPoModal?.items || []).some(it => {
      const view = poStockView(findMaterialForPoItem(it, stock), reviewPoModal?.location);
      return Boolean(view) && view.total > view.min;
    });
  }, [reviewPoModal, stock]);

  if (!reviewPoModal) return null;

  const totalDeal = (reviewPoModal.items || []).reduce(
    (acc, it) => acc + ((parseFloat(it.qty) || 0) * (parseFloat(it.unit_price) || 0)),
    0
  );
  const isSupplierChanged =
    String(reviewPoModal.supplier || '').trim().toLowerCase() !==
    String(reviewPoModal.original_supplier || '').trim().toLowerCase();
  const lastWaTime = formatShortTimeWib(reviewPoModal.last_wa_contacted_at);
  const qtyError = poItemQtyError(reviewPoModal.items);

  const handleUpdateItemField = (idx, field, val) => {
    setHasEdits(true);
    setReviewPoModal(prev => {
      if (!prev) return prev;
      const nextItems = [...prev.items];
      nextItems[idx] = { ...nextItems[idx], [field]: val };
      return { ...prev, items: nextItems };
    });
  };

  return (
    <div
      className="modal-overlay"
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.62)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1150, padding: '16px' }}
      onClick={handleRequestClose}
    >
      <div
        className="glass-card modal-card"
        style={{ width: '960px', maxWidth: '100%', maxHeight: '92vh', display: 'flex', flexDirection: 'column', padding: '24px', overflowY: 'auto' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800 }}>Proses Purchase Order</h3>
              <span style={{ fontSize: '0.76rem', fontWeight: 700, fontFamily: 'monospace', padding: '2px 8px', borderRadius: '6px', background: 'var(--bg-tertiary)', color: 'var(--accent)' }}>
                {reviewPoModal.invoice_no}
              </span>
              <span style={{ fontSize: '0.74rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', background: '#eff6ff', color: '#1d4ed8' }}>
                Area: {reviewPoModal.location || 'RESTO'}
              </span>
            </div>
            <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              Cek stok gudang, hubungi supplier via WhatsApp, lalu masukkan hasil deal sebelum mengirim PO.
            </p>
            {lastWaTime && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', marginTop: '6px', fontSize: '0.75rem', color: '#047857', background: '#ecfdf5', padding: '3px 9px', borderRadius: '999px', fontWeight: 600 }}>
                <Clock size={13} />
                <span>Terakhir di-WA pukul {lastWaTime} ke {reviewPoModal.last_wa_supplier || reviewPoModal.supplier}</span>
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={savingReviewPo}
            onClick={handleRequestClose}
            style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-muted)' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* ZONA 1: Model Hibrida — Perbandingan Supplier & Chat WA 1 Klik */}
        <div style={{ padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', marginBottom: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
            <div>
              <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                1. Pilih &amp; Hubungi Supplier (WhatsApp)
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Pilih jenis pesan lalu klik Chat WA langsung, atau bandingkan estimasi harga antar supplier di bawah.
              </div>
            </div>
            <div style={{ display: 'inline-flex', background: 'var(--bg-primary)', border: '1px solid var(--border)', borderRadius: '8px', padding: '3px', gap: '4px' }}>
              <button
                type="button"
                onClick={() => setWaMode('INQUIRY')}
                style={{
                  padding: '5px 10px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  cursor: 'pointer',
                  background: waMode === 'INQUIRY' ? '#0f766e' : 'transparent',
                  color: waMode === 'INQUIRY' ? '#fff' : 'var(--text-secondary)'
                }}
              >
                Tanya Stok &amp; Harga
              </button>
              <button
                type="button"
                onClick={() => setWaMode('CONFIRM_ORDER')}
                style={{
                  padding: '5px 10px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  cursor: 'pointer',
                  background: waMode === 'CONFIRM_ORDER' ? '#0f766e' : 'transparent',
                  color: waMode === 'CONFIRM_ORDER' ? '#fff' : 'var(--text-secondary)'
                }}
              >
                Kirim Konfirmasi Order
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
            {supTargets.map(sup => (
              <SupplierWaCard
                key={sup.name}
                sup={sup}
                waUrl={buildSupplierWaUrl(sup.name, sup.phone, reviewPoModal, tenantName, waMode)}
                onSelect={name => setReviewPoModal(prev => ({ ...prev, supplier: name }))}
                onClickWa={name => onLogWaContact && onLogWaContact(reviewPoModal, name)}
              />
            ))}
          </div>

          {/* Dropdown Ganti Supplier Lain & Tambah Supplier Baru */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label className="form-label" style={{ fontSize: '0.76rem', fontWeight: 700, margin: 0 }}>
                  Supplier Deal Final
                </label>
                <button
                  type="button"
                  onClick={() => setShowQuickAddSupplier(prev => !prev)}
                  style={{ fontSize: '0.72rem', fontWeight: 700, color: '#0f766e', background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
                >
                  {showQuickAddSupplier ? 'Tutup Form' : '+ Supplier Baru'}
                </button>
              </div>

              {showQuickAddSupplier ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '10px', borderRadius: '8px', background: 'var(--bg-primary)', border: '1px solid var(--accent)' }}>
                  <input
                    type="text"
                    className="form-control"
                    style={{ fontSize: '0.78rem', padding: '6px 9px' }}
                    placeholder="Nama supplier baru *"
                    value={quickSupForm.name}
                    onChange={e => setQuickSupForm(p => ({ ...p, name: e.target.value }))}
                  />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <input
                      type="text"
                      className="form-control"
                      style={{ fontSize: '0.76rem', padding: '6px 9px' }}
                      placeholder="No. WA / HP"
                      value={quickSupForm.phone}
                      onChange={e => setQuickSupForm(p => ({ ...p, phone: e.target.value }))}
                    />
                    <input
                      type="text"
                      className="form-control"
                      style={{ fontSize: '0.76rem', padding: '6px 9px' }}
                      placeholder="Nama kontak"
                      value={quickSupForm.contact_person}
                      onChange={e => setQuickSupForm(p => ({ ...p, contact_person: e.target.value }))}
                    />
                  </div>
                  <button type="button" className="btn btn-primary" style={{ padding: '6px 10px', fontSize: '0.76rem', fontWeight: 700 }} onClick={onQuickCreateSupplier} disabled={savingQuickSup}>
                    {savingQuickSup ? 'Menyimpan...' : 'Simpan & Pakai Supplier'}
                  </button>
                </div>
              ) : (
                <select
                  className="form-control"
                  value={reviewPoModal.supplier}
                  onChange={e => setReviewPoModal(prev => ({ ...prev, supplier: e.target.value }))}
                >
                  {suppliersList.map(s => (
                    <option key={s.id || s.name} value={s.name}>{s.name}</option>
                  ))}
                  {!suppliersList.some(s => s.name === reviewPoModal.supplier) && (
                    <option value={reviewPoModal.supplier}>{reviewPoModal.supplier}</option>
                  )}
                </select>
              )}
            </div>

            {isSupplierChanged && (
              <div>
                <label className="form-label" style={{ fontSize: '0.76rem', fontWeight: 700 }}>
                  Alasan Ganti Supplier (wajib diisi) *
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Mis. Harga lebih hemat atau stok supplier awal kosong"
                  value={reviewPoModal.supplier_change_note || ''}
                  onChange={e => setReviewPoModal(prev => ({ ...prev, supplier_change_note: e.target.value }))}
                />
              </div>
            )}
          </div>
        </div>

        {/* ZONA 2: Cek Stok Live & Edit Hasil Deal */}
        <div style={{ marginBottom: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Package size={16} style={{ color: '#0f766e' }} />
              <span>2. Cek Sisa Stok &amp; Isi Qty / Harga Deal</span>
            </div>
          </div>

          {hasHealthyStockItem && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 12px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: '0.78rem', marginBottom: '10px' }}>
              <AlertTriangle size={15} />
              <span>Sebagian bahan masih memiliki stok aman di Resto atau Central. Pastikan kebutuhan order sebelum mengirim PO, atau batalkan PO dengan alasan jika belum perlu belanja.</span>
            </div>
          )}

          <div className="table-container" style={{ maxHeight: '300px', overflowY: 'auto' }}>
            <table className="custom-table" style={{ fontSize: '0.82rem' }}>
              <thead>
                <tr>
                  <th>Bahan Baku</th>
                  <th style={{ width: '165px' }}>Stok Saat Ini</th>
                  <th style={{ width: '115px', textAlign: 'center' }}>Qty Deal</th>
                  <th style={{ width: '175px', textAlign: 'right' }}>Harga Deal / Unit</th>
                  <th style={{ width: '125px', textAlign: 'right' }}>Subtotal</th>
                  <th style={{ width: '105px', textAlign: 'center' }}>Riwayat</th>
                </tr>
              </thead>
              <tbody>
                {(reviewPoModal.items || []).map((it, idx) => {
                  const matObj = findMaterialForPoItem(it, stock);
                  const refPrice = Number(matObj?.new_price || matObj?.price || 0);
                  const variance = evaluateDealPriceVariance(it.unit_price, refPrice);
                  return (
                    <tr key={idx}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{it.item_name}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Satuan: {it.unit || 'pck'}</div>
                      </td>
                      <td>
                        <LiveStockCell mat={matObj} location={reviewPoModal.location} />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          className="form-control tabular-nums"
                          style={{ width: '100%', padding: '6px 8px', fontSize: '0.86rem', fontWeight: 700, textAlign: 'center' }}
                          value={it.qty}
                          onChange={e => handleUpdateItemField(idx, 'qty', parseFloat(e.target.value) || 0)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          className="form-control tabular-nums"
                          style={{ width: '100%', padding: '6px 8px', fontSize: '0.84rem', textAlign: 'right', fontFamily: 'monospace' }}
                          value={it.unit_price}
                          onChange={e => handleUpdateItemField(idx, 'unit_price', parseFloat(e.target.value) || 0)}
                        />
                        {variance.label && (
                          <div
                            style={{
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              marginTop: '3px',
                              textAlign: 'right',
                              color: variance.severity === 'HIGH' ? '#b45309' : '#15803d'
                            }}
                          >
                            {variance.label}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace' }}>
                        {formatIDR((parseFloat(it.qty) || 0) * (parseFloat(it.unit_price) || 0))}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          onClick={() => onOpenCompare(idx, matObj || { id: it.material_id, name: it.item_name, unit: it.unit || 'pck', price: it.unit_price, supplier: reviewPoModal.supplier })}
                        >
                          <Scale size={12} /> Harga
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {qtyError && (
          <div role="alert" style={{ padding: '10px 12px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.78rem', fontWeight: 600, marginBottom: '12px' }}>
            {qtyError}
          </div>
        )}

        {/* ZONA 3: Footer Aksi yang Tenang & Tegas */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: '14px', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Total Nilai Deal PO</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--accent)', fontVariantNumeric: 'tabular-nums' }}>
                {formatIDR(totalDeal)}
              </div>
            </div>
            {onRequestCancelPo && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '6px 10px', fontSize: '0.76rem', color: 'var(--danger)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                disabled={savingReviewPo}
                onClick={() => onRequestCancelPo(reviewPoModal)}
              >
                <Ban size={13} /> Batalkan PO
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={e => onSaveReview(e, false)} disabled={savingReviewPo || Boolean(qtyError)}>
              Simpan Draft
            </button>
            <button type="button" className="btn btn-primary" style={{ fontWeight: 700 }} onClick={e => onSaveReview(e, true)} disabled={savingReviewPo || Boolean(qtyError)}>
              {savingReviewPo ? 'Memproses...' : 'Proses PO (In Order)'}
            </button>
          </div>
        </div>
      </div>
      <UnsavedChangesModal
        open={confirmExitOpen}
        title="Perubahan Proses PO Belum Disimpan"
        message="Anda sudah mengubah data supplier, qty, atau harga deal. Tetap di sini untuk menyelesaikan proses PO atau keluar tanpa menyimpan?"
        onStay={() => setConfirmExitOpen(false)}
        onLeave={() => { setConfirmExitOpen(false); setHasEdits(false); onClose(); }}
      />
    </div>
  );
}
