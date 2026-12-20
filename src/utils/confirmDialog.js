/**
 * Global promise-based confirmation dialog dispatcher for Barventis v5.4.
 * Replaces native browser window.confirm() with a clean, minimalist, mobile-friendly modal.
 */

const CONFIRM_EVENT = 'barventis:confirm_dialog_request';

export function confirmAction(messageOrOptions) {
  const opts = typeof messageOrOptions === 'string'
    ? { message: messageOrOptions }
    : (messageOrOptions || {});

  if (typeof window === 'undefined') {
    return Promise.resolve(true);
  }
  if (!window.__bvConfirmHostMounted) {
    return Promise.resolve(window.confirm(opts.message || 'Apakah kamu yakin ingin melanjutkan tindakan ini?'));
  }

  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent(CONFIRM_EVENT, {
      detail: {
        title: opts.title || 'Konfirmasi Tindakan',
        message: opts.message || 'Apakah kamu yakin ingin melanjutkan tindakan ini?',
        confirmLabel: opts.confirmLabel || 'Lanjutkan',
        cancelLabel: opts.cancelLabel || 'Batal',
        tone: opts.tone || 'warning',
        resolve,
      },
    }));
  });
}

/**
 * Dialog dengan kolom isian (pengganti window.prompt).
 * Resolve: string yang sudah di-trim saat dikonfirmasi, atau null bila dibatalkan.
 * - expected: tombol konfirmasi baru aktif bila isian persis sama (konfirmasi ketik-nama).
 * - required: isian tidak boleh kosong.
 */
export function promptAction(options = {}) {
  const opts = options || {};

  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  if (!window.__bvConfirmHostMounted) {
    const typed = window.prompt(opts.message || '');
    return Promise.resolve(typed === null ? null : String(typed).trim());
  }

  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent(CONFIRM_EVENT, {
      detail: {
        kind: 'prompt',
        title: opts.title || 'Konfirmasi Tindakan',
        message: opts.message || '',
        confirmLabel: opts.confirmLabel || 'Lanjutkan',
        cancelLabel: opts.cancelLabel || 'Batal',
        tone: opts.tone || 'warning',
        placeholder: opts.placeholder || '',
        expected: opts.expected == null ? null : String(opts.expected),
        required: Boolean(opts.required),
        resolve,
      },
    }));
  });
}

export { CONFIRM_EVENT };
