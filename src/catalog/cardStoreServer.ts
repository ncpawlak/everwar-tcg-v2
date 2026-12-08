import { emptyStore, parseCardStore } from './catalog';

/**
 * Dev/preview-server side of card-store persistence. Pure (file IO injected) so
 * it is unit-tested; `vite.config.ts` mounts it at {@link CARD_STORE_ENDPOINT}
 * and writes {@link CARD_STORE_FILE} in the repo so authored cards survive
 * restarts and can be committed.
 */

export const CARD_STORE_ENDPOINT = '/__card-store';
export const CARD_STORE_FILE = 'data/custom-cards.json';
/** Upper bound for a PUT body — a full catalog is ~60 KB. */
export const CARD_STORE_MAX_BYTES = 2_000_000;

export interface CardStoreIO {
  /** File contents, or null when the file doesn't exist yet. */
  read(): Promise<string | null>;
  write(contents: string): Promise<void>;
}

export interface CardStoreResponse {
  status: number;
  body: string;
}

const json = (status: number, value: unknown): CardStoreResponse => ({ status, body: JSON.stringify(value) });

export async function handleCardStoreRequest(
  method: string | undefined,
  body: string,
  io: CardStoreIO,
): Promise<CardStoreResponse> {
  if (method === 'GET') {
    const text = await io.read();
    if (text === null) return json(200, emptyStore());
    try {
      return json(200, parseCardStore(JSON.parse(text)));
    } catch (e) {
      return json(500, { error: `${CARD_STORE_FILE} is unreadable: ${(e as Error).message}` });
    }
  }
  if (method === 'PUT') {
    if (body.length > CARD_STORE_MAX_BYTES) return json(413, { error: 'Card store too large' });
    let store;
    try {
      store = parseCardStore(JSON.parse(body));
    } catch (e) {
      return json(400, { error: (e as Error).message });
    }
    await io.write(`${JSON.stringify(store, null, 2)}\n`);
    return json(200, store);
  }
  return json(405, { error: 'Method not allowed' });
}
