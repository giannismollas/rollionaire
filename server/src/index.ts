import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { BRAND } from '@shared/brand';
import { UPLOAD_DIR } from './db';
import { seedCatalog } from './catalog';
import { backfillPublicIds } from './users';
import { createApi } from './http';
import { createAdminApi } from './admin';
import { accessConfigured, createPanelApi, hasPanelSession, sendGate } from './panel';
import { handleStripeWebhook } from './payments';
import { setIO, onlineCount, type IO } from './hub';
import { registerSockets } from './sockets';
import { roomCount } from './rooms';

// `--dev` (npm run dev): API on SERVER_PORT (default 3001) behind the Vite proxy.
// Production: PORT (default 3000) serves both the API and the built client.
const DEV = process.argv.includes('--dev');
const PORT = DEV ? Number(process.env.SERVER_PORT ?? 3001) : Number(process.env.PORT ?? 3000);
// The Vite proxy rewrites Host to the API port, so links in dev emails must point at the Vite origin explicitly.
if (DEV && !process.env.PUBLIC_URL) process.env.PUBLIC_URL = 'http://localhost:5173';
const here = path.dirname(fileURLToPath(import.meta.url));
// In production the bundle lives in dist/server and the client in dist/client.
const CLIENT_DIR = process.env.CLIENT_DIR ?? path.resolve(here, '../client');
const ADMIN_DIR = process.env.ADMIN_DIR ?? path.resolve(here, '../admin');

seedCatalog();
const idsAssigned = backfillPublicIds();
if (idsAssigned) console.log(`  Gave ${idsAssigned} existing account(s) a player ID`);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Stripe needs the raw body to verify signatures, so this route comes before any JSON parsing.
app.post('/api/payments/stripe/webhook', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  const result = handleStripeWebhook(req.body as Buffer, req.header('stripe-signature'));
  res.status(result.status).send(result.body);
});

app.use('/api/panel', createPanelApi());
app.use('/api/admin', createAdminApi());
app.use('/api', createApi());
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Uploaded skins (models/images). Served as inert files: no scripts, no sniffing.
app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    index: false,
    dotfiles: 'deny',
    setHeaders(res) {
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }),
);

// The admin panel is a separate build (dist/admin) that only reaches a browser after the access code
// was accepted: without a panel session, /admin is a bare code prompt and /panel-assets is a 404.
// (In `npm run dev`, Vite serves the panel instead and the app asks for the code itself.)
if (existsSync(path.join(ADMIN_DIR, 'admin.html'))) {
  const panelHeaders = (res: express.Response) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');
  };
  app.use(
    '/panel-assets',
    (req, res, next) => (hasPanelSession(req) ? next() : res.status(404).end()),
    express.static(ADMIN_DIR, { index: false, setHeaders: (res) => res.setHeader('X-Robots-Tag', 'noindex, nofollow') }),
  );
  app.get(/^\/admin(\/.*)?$/, (req, res) => {
    panelHeaders(res);
    if (hasPanelSession(req)) res.sendFile(path.join(ADMIN_DIR, 'admin.html'));
    else sendGate(res);
  });
}

if (existsSync(path.join(CLIENT_DIR, 'index.html'))) {
  app.use(
    express.static(CLIENT_DIR, {
      index: false,
      setHeaders(res, file) {
        if (file.includes(`${path.sep}assets${path.sep}`) && /\.[A-Za-z0-9_-]{8}\./.test(file)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );
  // SPA fallback (invite links /r/ABCDE, …)
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/socket.io') || req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(CLIENT_DIR, 'index.html'));
  });
}

const server = createServer(app);
const io: IO = new Server(server, {
  cors: { origin: true, credentials: true },
  pingInterval: 10_000,
  pingTimeout: 15_000,
  maxHttpBufferSize: 64 * 1024,
});
setIO(io);
registerSockets(io);

server.listen(PORT, () => {
  console.log(`\n  ${BRAND.name} server listening on http://localhost:${PORT}\n`);
  if (!accessConfigured()) console.log('  The admin panel has no access code yet — run: npm run admin -- set-code\n');
});

setInterval(() => {
  if (process.env.LOG_STATS) console.log(`[stats] online=${onlineCount()} rooms=${roomCount()}`);
}, 60_000).unref();

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    io.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
