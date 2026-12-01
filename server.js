import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { handleApi } from './lib/api.js';
import { warmUp } from './lib/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

/** Reject cross-site writes: the session cookie is SameSite=Lax, belt and braces. */
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    if (new URL(origin).host === req.headers.host) return next();
  } catch {
    /* fall through to the rejection below */
  }
  res.status(403).json({ error: 'Cross-site requests are not allowed.' });
});

app.use('/api', async (req, res) => {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  const result = await handleApi({
    method: req.method,
    pathname: req.path,
    query: req.query,
    body: req.body ?? {},
    cookieHeader: req.headers.cookie ?? '',
    ip: forwarded || req.socket.remoteAddress || '',
    secure: req.headers['x-forwarded-proto'] === 'https',
  });

  res.setHeader('Cache-Control', 'no-store');
  if (result.setCookie) res.setHeader('Set-Cookie', result.setCookie);
  res.status(result.status).json(result.body);
});

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// The embedded database takes a few seconds to start on the first run. Warm it
// up now so the first sign-up does not look like a hang.
warmUp()
  .then(() => console.log('Database ready.'))
  .catch((err) => console.error('[db]', err.message));

const server = app.listen(PORT, HOST, () => {
  console.log(`Canvas Checklist running at http://${HOST}:${PORT}`);
  if (!process.env.DATABASE_URL) console.log('Using the local database in .data/pg');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Try: PORT=3001 npm start`);
    process.exit(1);
  }
  throw err;
});
