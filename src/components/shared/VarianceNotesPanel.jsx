import React, { useEffect, useState, useCallback } from 'react';
import { MessageSquare, Plus, Trash2 } from 'lucide-react';
import { costControlAdjustmentService } from '../../services/modules/stakeholderV4Service';

// McCabe-safe pure helper (V(G) <= 3)
export function filterVarianceNotes(items = []) {
  return (Array.isArray(items) ? items : []).filter(
    (row) => String(row?.type || '').toUpperCase() === 'VARIANCE_NOTE'
  );
}

export default function VarianceNotesPanel({ period, branchId = null, canWrite = false }) {
  const [notes, setNotes] = useState([]);
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadNotes = useCallback(async () => {
    try {
      const list = await costControlAdjustmentService.listByPeriod(period, branchId);
      setNotes(filterVarianceNotes(list));
    } catch {
      setNotes([]);
    }
  }, [period, branchId]);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    setError('');
    try {
      await costControlAdjustmentService.create(
        period,
        {
          type: 'VARIANCE_NOTE',
          title: title.trim(),
          notes: detail.trim(),
          pax_or_qty: 1,
          estimated_cost: 0
        },
        branchId
      );
      setTitle('');
      setDetail('');
      await loadNotes();
    } catch (err) {
      setError(`Gagal menyimpan catatan: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await costControlAdjustmentService.remove(id);
      await loadNotes();
    } catch (err) {
      setError(`Gagal menghapus catatan: ${err.message}`);
    }
  };

  return (
    <div className="glass-card p-5 mt-5">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-[var(--text-primary)] m-0 inline-flex items-center gap-1.5">
          <MessageSquare size={15} className="text-[var(--accent)]" />
          Catatan Selisih ESB vs Aktual (Head Bar)
        </h3>
        <span className="text-xs text-[var(--text-muted)]">
          {canWrite ? 'Head Bar dapat mengisi keterangan selisih untuk Owner' : 'Mode Baca (diisi oleh Head Bar)'}
        </span>
      </div>

      {error && <div className="text-xs font-semibold text-red-600 mb-3">{error}</div>}

      {canWrite && (
        <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 mb-4">
          <input
            type="text"
            className="form-control md:col-span-4 text-xs"
            placeholder="Judul / Item selisih (mis. Susu UHT tumpah / promo event)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <input
            type="text"
            className="form-control md:col-span-6 text-xs"
            placeholder="Keterangan singkat penyebab selisih agar Owner paham..."
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
          />
          <button
            type="submit"
            disabled={saving}
            className="btn btn-primary md:col-span-2 text-xs inline-flex items-center justify-center gap-1"
          >
            <Plus size={14} /> Simpan Catatan
          </button>
        </form>
      )}

      {notes.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)] m-0 py-2">
          Belum ada catatan selisih pada periode {period}.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {notes.map((item) => (
            <div key={item.id} className="p-3 rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border)] flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  {item.title} <span className="font-normal text-[var(--text-muted)]">· {item.date}</span>
                </div>
                {item.notes && <p className="text-xs text-[var(--text-secondary)] mt-1 mb-0">{item.notes}</p>}
              </div>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => handleDelete(item.id)}
                  className="text-xs text-red-600 hover:text-red-700 bg-transparent border-0 cursor-pointer p-1"
                  title="Hapus catatan"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
