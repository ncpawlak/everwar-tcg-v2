import { create } from 'zustand';
import {
  emptyStore,
  removeCard,
  restoreCard,
  revertCard,
  upsertCard,
  type CardStore,
  type CatalogCard,
} from './catalog';
import { loadCardStore, saveCardStore, type StoreBackend } from './cardStorePersistence';

/**
 * Configure-screen state for authored cards. Gameplay never reads this store —
 * custom cards and edits to built-ins stay "pending" until the engine is
 * taught about them.
 */
export interface CatalogState {
  store: CardStore;
  backend: StoreBackend | null;
  status: 'idle' | 'loading' | 'ready';
  saving: boolean;
  /** Set when a save fell back to the browser after the repo file failed. */
  warning: string | null;
  load: () => Promise<void>;
  save: (card: CatalogCard) => Promise<void>;
  remove: (id: string) => Promise<void>;
  restore: (id: string) => Promise<void>;
  revert: (id: string) => Promise<void>;
}

let saveChain: Promise<void> = Promise.resolve();

export const useCatalogStore = create<CatalogState>((set, get) => {
  const commit = (next: CardStore) => {
    set({ store: next, saving: true });
    saveChain = saveChain.then(async () => {
      const wanted = get().backend ?? 'browser';
      const landed = await saveCardStore(get().store, wanted);
      set({
        saving: false,
        backend: landed,
        ...(landed !== wanted
          ? { warning: 'Could not write data/custom-cards.json — saved in this browser instead.' }
          : {}),
      });
    });
    return saveChain;
  };
  return {
    store: emptyStore(),
    backend: null,
    status: 'idle',
    saving: false,
    warning: null,
    load: async () => {
      set({ status: 'loading' });
      const { store, backend } = await loadCardStore();
      set({ store, backend, status: 'ready' });
    },
    save: (card) => commit(upsertCard(get().store, card)),
    remove: (id) => commit(removeCard(get().store, id)),
    restore: (id) => commit(restoreCard(get().store, id)),
    revert: (id) => commit(revertCard(get().store, id)),
  };
});
