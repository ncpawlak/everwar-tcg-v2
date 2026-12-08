import { defineConfig } from 'vitest/config';
import type { Connect, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  CARD_STORE_ENDPOINT,
  CARD_STORE_FILE,
  CARD_STORE_MAX_BYTES,
  handleCardStoreRequest,
  type CardStoreIO,
} from './src/catalog/cardStoreServer';

/** Serves the Configure screen's card store from data/custom-cards.json (dev + preview only). */
function cardStorePlugin(): Plugin {
  const file = resolve(__dirname, CARD_STORE_FILE);
  const io: CardStoreIO = {
    read: () => readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : Promise.reject(e))),
    write: async (contents) => {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, contents, 'utf8');
    },
  };
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    if (req.url?.split('?')[0] !== CARD_STORE_ENDPOINT) return next();
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      body += chunk;
      if (body.length > CARD_STORE_MAX_BYTES) req.destroy();
    });
    req.on('end', () => {
      handleCardStoreRequest(req.method, body, io)
        .then((r) => {
          res.statusCode = r.status;
          res.setHeader('content-type', 'application/json');
          res.end(r.body);
        })
        .catch(next);
    });
  };
  return {
    name: 'everwar-card-store',
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
  };
}

export default defineConfig({
  plugins: [react(), cardStorePlugin()],
  server: { watch: { ignored: ['**/data/**'] } },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
