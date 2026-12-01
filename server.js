import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { FeedError, loadFeed } from './lib/feed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

// Stateless: Canvas blocks browser requests (CORS), so the feed is read here
// and parsed into JSON. Nothing is stored on the server.
app.post('/api/feed', async (req, res, next) => {
  try {
    const result = await loadFeed(req.body?.url, req.body?.feedId);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.all('/api/feed', (_req, res) => {
  res.setHeader('Allow', 'POST');
  res.status(405).json({ error: 'Use POST with a JSON body: { "url": "..." }' });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Unknown API route.' });
});

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err instanceof FeedError) return res.status(400).json({ error: err.message });
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body was not valid JSON.' });
  }
  console.error('[server]', err);
  res.status(500).json({ error: 'Something went wrong while reading that calendar.' });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Canvas Checklist running at http://${HOST}:${PORT}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Try: PORT=3001 npm start`);
    process.exit(1);
  }
  throw err;
});
