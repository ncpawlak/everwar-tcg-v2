import { emptyStore, parseCardStore, type CardStore } from './catalog';
import { CARD_STORE_ENDPOINT } from './cardStoreServer';

/**
 * Client-side card-store persistence. Prefers the repo file served by the
 * dev/preview server ({@link CARD_STORE_ENDPOINT}); when that endpoint isn't
 * available (static build) it falls back to this browser's localStorage.
 */

export type StoreBackend = 'file' | 'browser';

export const CARD_STORE_LOCAL_KEY = 'everwar.cardStore.v1';

export interface LoadResult {
  store: CardStore;
  backend: StoreBackend;
}

function readLocal(): CardStore {
  try {
    const raw = globalThis.localStorage?.getItem(CARD_STORE_LOCAL_KEY);
    return raw ? parseCardStore(JSON.parse(raw)) : emptyStore();
  } catch {
    return emptyStore();
  }
}

function writeLocal(store: CardStore): void {
  globalThis.localStorage?.setItem(CARD_STORE_LOCAL_KEY, JSON.stringify(store));
}

/** Fetch JSON from the endpoint; null when it isn't there (e.g. SPA fallback HTML, network error). */
async function fetchEndpoint(init?: RequestInit): Promise<unknown | null> {
  try {
    const res = await fetch(CARD_STORE_ENDPOINT, init);
    if (!res.ok) return null;
    if (!(res.headers.get('content-type') ?? '').includes('application/json')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function loadCardStore(): Promise<LoadResult> {
  const data = await fetchEndpoint({ headers: { accept: 'application/json' } });
  if (data !== null) {
    try {
      return { store: parseCardStore(data), backend: 'file' };
    } catch {
      // fall through to the browser copy
    }
  }
  return { store: readLocal(), backend: 'browser' };
}

/** Persist `store`; returns the backend it actually landed in. */
export async function saveCardStore(store: CardStore, backend: StoreBackend): Promise<StoreBackend> {
  if (backend === 'file') {
    const ok = await fetchEndpoint({
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(store),
    });
    if (ok !== null) return 'file';
  }
  writeLocal(store);
  return 'browser';
}
