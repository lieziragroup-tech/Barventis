import React, { useState } from 'react';
import { Check, Pencil, X, Printer, FileCheck2 } from 'lucide-react';

// McCabe-safe pure helpers (V(G) <= 4)
export function sumBaItems(items = []) {
  return items.reduce((s, r) => s + (Number(r.total_harga) || 0), 0);
}

export function formatBaRp(n) {
  return `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
}

function getBaStatusBadge(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'APPROVED') return { label: 'Disetujui', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  if (s === 'REJECTED') return { label: 'Ditolak', cls: 'bg-red-50 text-red-800 border-red-200' };
  return { label: 'Menunggu Konfirmasi', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
}

function BaEditableRow({ row, idx, onChangeItem }) {
  return (
    <tr className="border-b border-[var(--border)]/60">
      <td className="py-2.5 pr-3">
        <input type="text" className="form-control text-sm" value={row.nama_barang || ''} onChange={(e) => onChangeItem(idx, 'nama_barang', e.target.value)} />
      </td>
      <td className="py-2.5 pr-3">
        <input type="text" className="form-control text-sm" style={{ maxWidth: '120px' }} value={row.jumlah || ''} onChange={(e) => onChangeItem(idx, 'jumlah', e.target.value)} />
      </td>
      <td className="py-2.5 pr-3">
        <input type="text" className="form-control text-sm" value={row.masa_expired || row.keterangan || ''} onChange={(e) => onChangeItem(idx, 'masa_expired', e.target.value)} />
      </td>
      <td className="py-2.5 text-right">
        <input type="number" className="form-control text-sm text-right" style={{ maxWidth: '150px', marginLeft: 'auto' }} value={Number(row.total_harga) || 0} onChange={(e) => onChangeItem(idx, 'total_harga', Number(e.target.value) || 0)} />
      </td>
    </tr>
  );
}

function BaReadOnlyRow({ row }) {
  return (
    <tr className="border-b border-[var(--border)]/60">
      <td className="py-3 pr-4 font-semibold text-[var(--text-primary)]">{row.nama_barang || '-'}</td>
      <td className="py-3 pr-4 text-[var(--text-secondary)]">{row.jumlah || '-'}</td>
      <td className="py-3 pr-4 text-[var(--text-secondary)]">{row.masa_expired || row.keterangan || '-'}</td>
      <td className="py-3 text-right font-semibold tabular-nums">{formatBaRp(row.total_harga)}</td>
    </tr>
  );
}

function BaItemsTable({ title, items, editing, onChangeItem }) {
  if (items.length === 0) return null;
  return (
    <div className="glass-card p-5">
      <h3 className="text-base font-bold text-[var(--text-primary)] m-0 mb-3">{title} ({items.length} item)</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-left text-[var(--text-muted)]">
              <th className="py-2.5 pr-4">Nama Barang</th>
              <th className="py-2.5 pr-4">Jumlah</th>
              <th className="py-2.5 pr-4">Keterangan</th>
              <th className="py-2.5 text-right">Nominal Kerugian</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row, idx) => (
              editing
                ? <BaEditableRow key={row.id || idx} row={row} idx={idx} onChangeItem={onChangeItem} />
                : <BaReadOnlyRow key={row.id || idx} row={row} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function OwnerBeritaAcaraView({
  periodMonth,
  setPeriodMonth,
  hasSubmittedDoc = false,
  status = 'SUBMITTED',
  submitterName = '-',
  locationDivision = 'Bar / Resto',
  wasteItems = [],
  breakageItems = [],
  dispositionStatement = '',
  saving = false,
  onApprove,
  onEditApprove,
  onReject,
  onPrint
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftWaste, setDraftWaste] = useState(wasteItems);
  const [draftBreakage, setDraftBreakage] = useState(breakageItems);
  const [ownerNote, setOwnerNote] = useState(dispositionStatement || '');

  const activeWaste = isEditing ? draftWaste : wasteItems;
  const activeBreakage = isEditing ? draftBreakage : breakageItems;
  const totalWaste = sumBaItems(activeWaste);
  const totalBreakage = sumBaItems(activeBreakage);
  const badge = getBaStatusBadge(status);

  const startEditMode = () => {
    setDraftWaste(wasteItems.map(item => ({ ...item })));
    setDraftBreakage(breakageItems.map(item => ({ ...item })));
    setIsEditing(true);
  };

  const updateDraftRow = (setter) => (idx, field, val) => {
    setter(prev => prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row)));
  };

  const submitEditedApproval = async () => {
    await onEditApprove({ wasteItems: draftWaste, breakageItems: draftBreakage, ownerNote });
    setIsEditing(false);
  };

  return (
    <div className="fade-in flex flex-col gap-5 max-w-5xl mx-auto">
      <div className="glass-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-xl font-extrabold text-[var(--text-primary)] m-0 inline-flex items-center gap-2">
              <FileCheck2 size={20} className="text-[var(--accent)]" /> Berita Acara
            </h2>
            {hasSubmittedDoc && (
              <span className={`px-3 py-1 rounded-full text-xs font-bold border ${badge.cls}`}>{badge.label}</span>
            )}
          </div>
          <p className="text-sm text-[var(--text-secondary)] mt-1.5 mb-0">
            Dibuat &amp; diajukan oleh Head Bar ({submitterName}) · Divisi {locationDivision}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <input
            type="month"
            className="form-control text-sm font-semibold"
            style={{ width: '170px', minHeight: '42px' }}
            value={periodMonth}
            onChange={(e) => { setIsEditing(false); setPeriodMonth(e.target.value); }}
          />
          {hasSubmittedDoc && (
            <button type="button" onClick={onPrint} className="btn btn-secondary text-sm px-4 min-h-[42px] inline-flex items-center gap-1.5">
              <Printer size={16} /> Cetak PDF
            </button>
          )}
        </div>
      </div>

      {!hasSubmittedDoc ? (
        <div className="glass-card p-8 text-center">
          <p className="text-base font-semibold text-[var(--text-primary)] m-0">
            Belum ada Berita Acara yang diajukan Head Bar untuk periode {periodMonth}.
          </p>
          <p className="text-sm text-[var(--text-secondary)] mt-2 mb-0">
            Dokumen Berita Acara dibuat oleh Head Bar dan akan muncul otomatis di sini untuk persetujuan Anda.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="glass-card p-5">
              <div className="text-sm font-semibold text-[var(--text-muted)]">Total Waste ({activeWaste.length} item)</div>
              <div className="text-2xl font-extrabold text-amber-700 mt-1.5 tabular-nums">{formatBaRp(totalWaste)}</div>
            </div>
            <div className="glass-card p-5">
              <div className="text-sm font-semibold text-[var(--text-muted)]">Total Breakage ({activeBreakage.length} item)</div>
              <div className="text-2xl font-extrabold text-red-700 mt-1.5 tabular-nums">{formatBaRp(totalBreakage)}</div>
            </div>
            <div className="glass-card p-5">
              <div className="text-sm font-semibold text-[var(--text-muted)]">Total Nilai Kerugian</div>
              <div className="text-2xl font-extrabold text-[var(--text-primary)] mt-1.5 tabular-nums">{formatBaRp(totalWaste + totalBreakage)}</div>
            </div>
          </div>

          <BaItemsTable
            title="Daftar Item Waste"
            items={activeWaste}
            editing={isEditing}
            onChangeItem={updateDraftRow(setDraftWaste)}
          />
          <BaItemsTable
            title="Daftar Item Breakage (Gelas / Alat Pecah)"
            items={activeBreakage}
            editing={isEditing}
            onChangeItem={updateDraftRow(setDraftBreakage)}
          />

          <div className="glass-card p-5 flex flex-col gap-3.5">
            <label className="text-sm font-bold text-[var(--text-primary)]">
              Catatan &amp; Keputusan Owner
            </label>
            <textarea
              rows={2}
              className="form-control text-sm"
              placeholder="Tambahkan catatan disposisi atau alasan penolakan untuk Head Bar..."
              value={ownerNote}
              onChange={(e) => setOwnerNote(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {isEditing ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={submitEditedApproval}
                    className="btn btn-primary text-sm px-5 min-h-[44px] inline-flex items-center gap-1.5"
                  >
                    <Check size={16} /> Simpan &amp; Setujui
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setIsEditing(false)}
                    className="btn btn-secondary text-sm px-4 min-h-[44px]"
                  >
                    Batal Edit
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => onApprove(ownerNote)}
                    className="btn btn-primary text-sm px-5 min-h-[44px] inline-flex items-center gap-1.5"
                  >
                    <Check size={16} /> Setujui
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={startEditMode}
                    className="btn btn-secondary text-sm px-5 min-h-[44px] inline-flex items-center gap-1.5"
                  >
                    <Pencil size={15} /> Edit
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => onReject(ownerNote)}
                    className="btn btn-secondary text-sm px-5 min-h-[44px] inline-flex items-center gap-1.5 text-red-700"
                  >
                    <X size={16} /> Tolak
                  </button>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
