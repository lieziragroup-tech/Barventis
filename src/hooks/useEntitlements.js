// Hak paket tenant untuk tampilan (TP-4): satu pengambilan per akun, dibagi ke menu, banner, halaman Langganan,
// dan pra-cek undangan. Gagal terbuka: bila RPC gagal, entitlements = null dan tidak ada menu yang disembunyikan.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { hiddenFeatures as deriveHiddenFeatures } from '../services/planView';

const STALE_MS = 5 * 60 * 1000;
const EMPTY = { key: null, data: null, error: null, loading: false, fetchedAt: 0 };

let state = EMPTY;
let inflight = null;
let inflightKey = null;
const listeners = new Set();

const setState = (next) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
const getSnapshot = () => state;

// Hanya untuk tes: mengembalikan penyimpanan ke kondisi awal.
export function resetEntitlementsStore() {
  state = EMPTY;
  inflight = null;
  inflightKey = null;
  listeners.clear();
}

function load(key, { force = false } = {}) {
  if (!key) return null;
  if (state.key !== key) setState({ ...EMPTY, key });
  if (inflight && inflightKey === key) return inflight;
  if (!force && state.data && Date.now() - state.fetchedAt < STALE_MS) return null;
  setState({ ...state, loading: true });
  inflightKey = key;
  const request = api.getMyEntitlements()
    .then((data) => {
      if (state.key === key) setState({ key, data, error: null, loading: false, fetchedAt: Date.now() });
    })
    .catch((error) => {
      // Data lama (bila ada) dipertahankan: kegagalan penyegaran tidak boleh mengubah menu.
      if (state.key === key) setState({ ...state, error, loading: false });
    })
    .finally(() => {
      if (inflight === request) { inflight = null; inflightKey = null; }
    });
  inflight = request;
  return request;
}

export function useEntitlements({ enabled = true } = {}) {
  const auth = useAuth();
  const userId = enabled ? auth?.activeUser?.id || null : null;
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => { if (userId) void load(userId); }, [userId]);

  const refresh = useCallback(() => (userId ? load(userId, { force: true }) : Promise.resolve()), [userId]);
  const mine = userId && snap.key === userId;
  const entitlements = mine ? snap.data : null;
  const hiddenFeatures = useMemo(() => deriveHiddenFeatures(entitlements), [entitlements]);

  return {
    entitlements,
    hiddenFeatures,
    loading: Boolean(userId) && (!mine || snap.loading) && !entitlements,
    refreshing: Boolean(mine && snap.loading),
    error: mine ? snap.error : null,
    refresh,
  };
}
