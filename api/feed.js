import { FeedError, loadFeed } from '../lib/feed.js';

export const config = { maxDuration: 30 };

/**
 * Vercel serverless function: POST /api/feed { url, feedId }
 * Returns parsed items. The browser keeps the feed URL and completion state,
 * so this function stays stateless and needs no database or environment vars.
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST with a JSON body: { "url": "..." }' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {});
    const result = await loadFeed(body.url, body.feedId);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof FeedError) return res.status(400).json({ error: err.message });
    if (err instanceof SyntaxError) return res.status(400).json({ error: 'Request body was not valid JSON.' });
    console.error('[api/feed]', err);
    return res.status(500).json({ error: 'Something went wrong while reading that calendar.' });
  }
}
