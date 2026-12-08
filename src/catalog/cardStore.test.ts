import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyStore, upsertCard, blankCard, type HeroCard } from './catalog';
import { handleCardStoreRequest, type CardStoreIO } from './cardStoreServer';
import { CARD_STORE_LOCAL_KEY, loadCardStore, saveCardStore } from './cardStorePersistence';

const sample = upsertCard(emptyStore(), {
  ...(blankCard('hero') as HeroCard),
  name: 'Saved Hero',
  subType: 'Infantry',
  allegiance: 'Coalition',
});

function memoryIO(initial: string | null = null): CardStoreIO & { contents: string | null } {
  const io = {
    contents: initial,
    read: async () => io.contents,
    write: async (c: string) => {
      io.contents = c;
    },
  };
  return io;
}

describe('handleCardStoreRequest', () => {
  it('GET returns an empty store when the file is missing', async () => {
    const res = await handleCardStoreRequest('GET', '', memoryIO());
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual(emptyStore());
  });

  it('PUT writes the store and GET reads it back', async () => {
    const io = memoryIO();
    expect((await handleCardStoreRequest('PUT', JSON.stringify(sample), io)).status).toBe(200);
    expect(io.contents).toContain('"Saved Hero"');
    const res = await handleCardStoreRequest('GET', '', io);
    expect(JSON.parse(res.body)).toEqual(sample);
  });

  it('rejects bad bodies and methods without writing', async () => {
    const io = memoryIO('{"version":1,"custom":[],"overrides":{},"removed":[]}');
    expect((await handleCardStoreRequest('PUT', 'not json', io)).status).toBe(400);
    expect((await handleCardStoreRequest('PUT', '{"version":9}', io)).status).toBe(400);
    expect((await handleCardStoreRequest('DELETE', '', io)).status).toBe(405);
    expect(io.contents).toBe('{"version":1,"custom":[],"overrides":{},"removed":[]}');
    expect((await handleCardStoreRequest('GET', '', memoryIO('garbage'))).status).toBe(500);
  });
});

describe('client persistence', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  const jsonResponse = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

  it('loads from the repo file endpoint when it is served', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(sample)));
    expect(await loadCardStore()).toEqual({ store: sample, backend: 'file' });
  });

  it('falls back to localStorage when the endpoint returns HTML or fails', async () => {
    localStorage.setItem(CARD_STORE_LOCAL_KEY, JSON.stringify(sample));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } })));
    expect(await loadCardStore()).toEqual({ store: sample, backend: 'browser' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect((await loadCardStore()).backend).toBe('browser');
  });

  it('saves to the file endpoint, or to localStorage when it is unavailable', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(sample));
    vi.stubGlobal('fetch', fetchMock);
    expect(await saveCardStore(sample, 'file')).toBe('file');
    expect(fetchMock).toHaveBeenCalledWith('/__card-store', expect.objectContaining({ method: 'PUT' }));
    expect(localStorage.getItem(CARD_STORE_LOCAL_KEY)).toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    expect(await saveCardStore(sample, 'file')).toBe('browser');
    expect(JSON.parse(localStorage.getItem(CARD_STORE_LOCAL_KEY)!)).toEqual(sample);
  });
});
