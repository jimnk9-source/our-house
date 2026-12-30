import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const DATA_FILE = path.resolve(process.cwd(), 'data/furniture.json');
const EMPTY_STORE = JSON.stringify({ templates: [], placed: [] }, null, 2);

function ensureDataFile() {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, EMPTY_STORE, 'utf-8');
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf-8');
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 5_000_000) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function handleFurnitureApi(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) {
  const url = (req.url ?? '').split('?')[0];
  if (url !== '/api/furniture') {
    next();
    return;
  }

  ensureDataFile();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    try {
      const content = fs.readFileSync(DATA_FILE, 'utf-8');
      res.statusCode = 200;
      res.end(content || EMPTY_STORE);
    } catch {
      res.statusCode = 200;
      res.end(EMPTY_STORE);
    }
    return;
  }

  if (req.method === 'PUT' || req.method === 'POST') {
    readBody(req)
      .then((raw) => {
        const parsed = JSON.parse(raw) as { templates?: unknown; placed?: unknown };
        if (!Array.isArray(parsed.templates) || !Array.isArray(parsed.placed)) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Invalid store format' }));
          return;
        }
        const safeJson = JSON.stringify(
          { templates: parsed.templates, placed: parsed.placed, updatedAt: Date.now() },
          null,
          2,
        );
        const tmpFile = `${DATA_FILE}.tmp`;
        fs.writeFileSync(tmpFile, safeJson, 'utf-8');
        fs.renameSync(tmpFile, DATA_FILE);
        res.statusCode = 200;
        res.end(safeJson);
      })
      .catch(() => {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Failed to save furniture data' }));
      });
    return;
  }

  res.statusCode = 405;
  res.end(JSON.stringify({ error: 'Method not allowed' }));
}

function furnitureStorePlugin(): Plugin {
  return {
    name: 'furniture-store-api',
    configureServer(server) {
      server.middlewares.use(handleFurnitureApi);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleFurnitureApi);
    },
  };
}

export default defineConfig({
  plugins: [react(), furnitureStorePlugin()],
  server: {
    host: true,
    port: 5173,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          firebase: ['firebase/app', 'firebase/firestore'],
        },
      },
    },
  },
});
