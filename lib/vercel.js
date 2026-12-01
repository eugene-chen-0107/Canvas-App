import { handleApi } from './api.js';

function safeJson(value) {
  try {
    return JSON.parse(value || '{}');
  } catch {
    throw Object.assign(new SyntaxError('Invalid JSON'), { type: 'entity.parse.failed' });
  }
}

/** Adapter for Vercel's Node runtime (req, res) handler signature. */
export async function runNode(req, res) {
  const url = new URL(req.url ?? '/', `http://${req.headers?.host ?? 'localhost'}`);
  const body = typeof req.body === 'string' ? safeJson(req.body) : (req.body ?? {});
  const forwarded = String(req.headers?.['x-forwarded-for'] ?? '');
  const secure = String(req.headers?.['x-forwarded-proto'] ?? '').split(',')[0] === 'https';

  const result = await handleApi({
    method: req.method,
    pathname: url.pathname,
    query: Object.fromEntries(url.searchParams),
    body,
    cookieHeader: req.headers?.cookie ?? '',
    ip: forwarded.split(',')[0].trim() || req.socket?.remoteAddress || '',
    secure,
  });

  res.setHeader('Cache-Control', 'no-store');
  if (result.setCookie) res.setHeader('Set-Cookie', result.setCookie);
  res.status(result.status).json(result.body);
}
