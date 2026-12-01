import { ConfigError } from './db.js';
import {
  HttpError,
  SESSION_COOKIE,
  clearedSessionCookie,
  parseCookies,
  sessionCookie,
  userForToken,
} from './auth.js';
import * as service from './service.js';

const json = (status, body) => ({ status, body });

function param(query, key) {
  const value = query?.[key];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Host-agnostic API used by both the local Express server and the Vercel
 * functions. Returns { status, body, setCookie? } so each host only has to
 * translate its own request/response objects.
 */
export async function handleApi({ method, pathname, query = {}, body = {}, cookieHeader = '', ip = '', secure = false }) {
  const segments = String(pathname ?? '/').replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const token = parseCookies(cookieHeader)[SESSION_COOKIE];

  try {
    const head = segments[0];
    const action = param(query, 'action');
    const id = param(query, 'id');
    const date = param(query, 'date');

    if (head === 'session') {
      if (method !== 'GET') throw new HttpError(405, 'Use GET for the session.');
      const user = await userForToken(token);
      if (!user) return json(200, { user: null, items: [], feeds: [] });
      return json(200, await service.workspace(user.id));
    }

    if (head === 'auth') {
      if (method !== 'POST') throw new HttpError(405, 'Use POST for sign in.');

      if (action === 'logout') {
        const user = await userForToken(token);
        if (user) await service.logout(token);
        return { status: 200, body: { ok: true }, setCookie: clearedSessionCookie({ secure }) };
      }

      if (action === 'signup' || action === 'login') {
        const result =
          action === 'signup'
            ? await service.signup(body)
            : await service.login(body, ip);
        return {
          status: 200,
          body: { user: result.user, ...(await service.workspace(result.user.id)) },
          setCookie: sessionCookie(result.session.token, { secure }),
        };
      }

      throw new HttpError(404, 'Unknown sign-in action.');
    }

    const user = await userForToken(token);
    if (!user) throw new HttpError(401, 'Your session expired. Please sign in again.');

    if (head === 'items') {
      if (method === 'GET') return json(200, { items: await service.listItems(user.id) });

      if (method === 'POST') {
        if (action === 'sample') return json(200, { items: await service.addSample(user.id) });
        const item = await service.createItem(user.id, body);
        return json(201, { item });
      }

      if (method === 'PATCH') {
        if (!id) throw new HttpError(400, 'Which item?');
        const item = await service.setCompleted(user.id, String(id), date ? String(date) : null, Boolean(body.completed));
        return json(200, { item });
      }

      if (method === 'DELETE') {
        if (action === 'sample') return json(200, { items: await service.clearSample(user.id) });
        if (!id) throw new HttpError(400, 'Which item?');
        return json(200, await service.deleteItem(user.id, String(id)));
      }

      throw new HttpError(405, 'Unsupported method for items.');
    }

    if (head === 'feeds') {
      if (method === 'GET') return json(200, { feeds: await service.listFeeds(user.id) });

      if (method === 'POST') {
        if (action === 'sync') return json(200, await service.syncFeeds(user.id));
        const result = await service.connectFeed(user.id, body.url);
        return json(201, result);
      }

      if (method === 'DELETE') {
        if (!id) throw new HttpError(400, 'Which calendar?');
        return json(200, await service.deleteFeed(user.id, String(id)));
      }

      throw new HttpError(405, 'Unsupported method for calendars.');
    }

    throw new HttpError(404, 'Unknown API route.');
  } catch (err) {
    if (err instanceof HttpError) return json(err.status, { error: err.message });
    if (err instanceof ConfigError) return json(503, { error: err.message });
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return json(400, { error: 'Request body was not valid JSON.' });
    }
    console.error('[api]', err);
    return json(500, { error: 'Something went wrong on the server.' });
  }
}
