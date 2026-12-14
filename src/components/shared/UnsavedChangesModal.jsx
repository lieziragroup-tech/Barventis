import React, { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';

export function useBeforeUnloadGuard(isDirty) {
  useEffect(() => {
    if (!isDirty) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);
}

export default function UnsavedChangesModal({
  open,
  title = 'Data Belum Disimpan',
  message = 'Anda sudah mengisi sebagian data pada formulir ini. Jika keluar sekarang, perubahan yang belum disimpan akan hilang.',
  stayLabel = 'Tetap & Lanjutkan Input',
  leaveLabel = 'Keluar Tanpa Simpan',
  onStay,
  onLeave
}) {
  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.7)',
        backdropFilter: 'blur(4px)',
        zIndex: 1500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
      onClick={onStay}
    >
      <div
        className="glass-card modal-card"
        style={{ width: '430px', maxWidth: '100%', padding: '24px', borderRadius: '14px' }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
          <div style={{ padding: '8px', borderRadius: '10px', background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }}>
            <AlertTriangle size={20} />
          </div>
          <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            {title}
          </h3>
        </div>
        <p style={{ margin: '0 0 20px', fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          {message}
        </p>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ color: 'var(--danger)', borderColor: 'rgba(220, 38, 38, 0.35)', fontWeight: 700 }}
            onClick={onLeave}
          >
            {leaveLabel}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ fontWeight: 700 }}
            onClick={onStay}
          >
            {stayLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
