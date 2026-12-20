import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { CONFIRM_EVENT } from '../../utils/confirmDialog';

// Hasil bila dialog dibatalkan/digantikan: null untuk prompt (isian), false untuk konfirmasi biasa.
const cancelResult = (request) => (request && request.kind === 'prompt' ? null : false);

/**
 * Clean, minimalist, accessible global confirmation modal host.
 * Mounted once in App.jsx to replace all native window.confirm() and window.prompt() popups.
 */
export default function ConfirmDialogHost() {
  const [req, setReq] = useState(null);
  const [value, setValue] = useState('');
  const pending = useRef(null);
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const handler = ({ detail }) => {
      if (!detail) return;
      if (pending.current) pending.current.resolve(cancelResult(pending.current));
      pending.current = detail;
      setValue('');
      setReq(detail);
    };

    window.__bvConfirmHostMounted = true;
    window.addEventListener(CONFIRM_EVENT, handler);
    return () => {
      window.__bvConfirmHostMounted = false;
      window.removeEventListener(CONFIRM_EVENT, handler);
      if (pending.current) pending.current.resolve(cancelResult(pending.current));
      pending.current = null;
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!req || !dialog) return;
    if (!dialog.open) dialog.showModal();
    if (req.kind === 'prompt') inputRef.current?.focus();
    else cancelRef.current?.focus();
  }, [req]);

  if (!req) return null;

  const isDanger = req.tone === 'danger' || /hapus|delete|reset|batalkan/i.test(req.message || '');

  const isPrompt = req.kind === 'prompt';
  const trimmed = value.trim();
  const confirmDisabled = isPrompt && (
    (req.expected !== null && req.expected !== undefined && trimmed !== req.expected)
    || (req.required && !trimmed)
  );

  // confirmed=true: konfirmasi (prompt mengembalikan isian); false: batal (prompt mengembalikan null).
  const closeWith = (confirmed) => {
    if (pending.current !== req) return;
    if (confirmed && confirmDisabled) return;
    pending.current = null;
    dialogRef.current?.close();
    setReq(null);
    setValue('');
    req.resolve(isPrompt ? (confirmed ? trimmed : null) : confirmed);
  };

  return (
    <dialog
      ref={dialogRef}
      className="m-auto w-[calc(100%-2rem)] max-w-md max-h-[calc(100dvh-2rem)] overflow-auto rounded-xl border-0 bg-transparent p-0 backdrop:bg-slate-900/45 backdrop:backdrop-blur-[2px]"
      aria-labelledby="bv-confirm-title"
      aria-describedby="bv-confirm-message"
      onCancel={(event) => {
        event.preventDefault();
        closeWith(false);
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeWith(false);
      }}
    >
      <div
        className="glass-card w-full p-5 sm:p-6 shadow-xl"
        style={{ background: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: isDanger ? 'rgba(239, 68, 68, 0.12)' : 'rgba(245, 158, 11, 0.14)',
                color: isDanger ? '#b91c1c' : '#b45309',
              }}
              aria-hidden="true"
            >
              <AlertTriangle size={18} />
            </div>
            <h3 id="bv-confirm-title" className="text-base font-bold text-[var(--text-primary)] m-0">
              {req.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => closeWith(false)}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <p id="bv-confirm-message" className={`text-sm text-[var(--text-secondary)] leading-relaxed m-0 whitespace-pre-line ${isPrompt ? 'mb-3' : 'mb-5'}`}>
          {req.message}
        </p>

        {isPrompt && (
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                closeWith(true);
              }
            }}
            placeholder={req.placeholder || ''}
            aria-labelledby="bv-confirm-title"
            aria-describedby="bv-confirm-message"
            autoComplete="off"
            spellCheck={false}
            className="w-full mb-5 px-3 py-2.5 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg-primary)] text-[var(--text-primary)] min-h-[44px]"
          />
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button
            type="button"
            ref={cancelRef}
            onClick={() => closeWith(false)}
            className="btn btn-secondary px-4 py-2.5 text-sm font-semibold min-h-[44px]"
          >
            {req.cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => closeWith(true)}
            disabled={confirmDisabled}
            className="btn px-4 py-2.5 text-sm font-bold min-h-[44px]"
            style={{
              background: isDanger ? '#dc2626' : 'var(--accent)',
              color: '#ffffff',
              border: 'none',
              opacity: confirmDisabled ? 0.5 : 1,
              cursor: confirmDisabled ? 'not-allowed' : 'pointer',
            }}
          >
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
