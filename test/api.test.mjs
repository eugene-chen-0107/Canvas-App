import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 4597;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = path.join(process.cwd(), 'test', '.tmp');

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function jar() {
  let cookie = '';
  return {
    get header() {
      return cookie;
    },
    store(res) {
      const raw = res.headers.getSetCookie?.() ?? [];
      const match = raw.map((line) => line.split(';')[0]).find((pair) => pair.startsWith('cc_session='));
      if (match) cookie = match;
    },
    clear() {
      cookie = '';
    },
  };
}

async function call(method, url, { body, cookies } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookies?.header ? { cookie: cookies.header } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (cookies) cookies.store(res);
  const data = await res.json().catch(() => null);
  return { status: res.status, data, headers: res.headers };
}

const today = new Date();
const key = (offset) => {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Instructure//Canvas//EN
X-WR-CALNAME:My Classes
BEGIN:VEVENT
UID:event-assignment-9001
DTSTART;VALUE=DATE:${key(4).replace(/-/g, '')}
SUMMARY:Problem Set 5 [CS 222]
CATEGORIES:CS 222
URL:https://school.instructure.com/courses/1/assignments/9001
DESCRIPTION:Submit as one PDF.
END:VEVENT
BEGIN:VEVENT
UID:event-assignment-9002
DTSTART;VALUE=DATE:${key(5).replace(/-/g, '')}
SUMMARY:Lab Report [BIO 110]
CATEGORIES:BIO 110
URL:https://school.instructure.com/courses/2/assignments/9002
END:VEVENT
BEGIN:VEVENT
UID:event-777000
DTSTART:${key(2).replace(/-/g, '')}T170000Z
DTEND:${key(2).replace(/-/g, '')}T183000Z
SUMMARY:Office hours [CS 222]
CATEGORIES:CS 222
END:VEVENT
END:VCALENDAR`;

async function waitForServer() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/session`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server did not start');
}

async function main() {
  fs.rmSync(path.join(TMP, 'pg'), { recursive: true, force: true });

  const feedServer = http.createServer((req, res) => {
    if (req.url.startsWith('/feed.ics')) {
      res.writeHead(200, { 'content-type': 'text/calendar' });
      res.end(ICS);
      return;
    }
    res.writeHead(404).end('no');
  });
  await new Promise((resolve) => feedServer.listen(4598, '127.0.0.1', resolve));

  const server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', LOCAL_DB_DIR: path.join(TMP, 'pg'), VERCEL: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', (chunk) => process.stderr.write(`[server] ${chunk}`));

  try {
    await waitForServer();
    const alice = jar();
    const other = jar();

    console.log('\nAccounts');
    let res = await call('GET', '/api/session');
    check('anonymous session is empty', res.status === 200 && res.data.user === null);

    res = await call('GET', '/api/items');
    check('items require a session', res.status === 401);

    res = await call('POST', '/api/auth?action=signup', {
      body: { email: 'Alice@Example.com', password: 'short', name: 'Alice' },
    });
    check('short password is rejected', res.status === 400);

    res = await call('POST', '/api/auth?action=signup', {
      body: { email: 'Alice@Example.com', password: 'correct horse', name: 'Alice' },
      cookies: alice,
    });
    check('signup succeeds', res.status === 200 && res.data.user.email === 'alice@example.com');
    check('signup sets a session cookie', alice.header.startsWith('cc_session='));
    check('cookie is HttpOnly + Lax', /HttpOnly/i.test(res.headers.getSetCookie()[0]) && /SameSite=Lax/i.test(res.headers.getSetCookie()[0]));

    res = await call('POST', '/api/auth?action=signup', {
      body: { email: 'alice@example.com', password: 'correct horse' },
    });
    check('duplicate email is rejected', res.status === 409);

    res = await call('POST', '/api/auth?action=login', {
      body: { email: 'alice@example.com', password: 'wrong password' },
    });
    check('wrong password is rejected', res.status === 401);

    res = await call('GET', '/api/session', { cookies: alice });
    check('session returns the signed-in user', res.data.user?.name === 'Alice');
    check('workspace starts empty', Array.isArray(res.data.items) && res.data.items.length === 0);

    console.log('\nItems and repetition');
    res = await call('POST', '/api/items', {
      body: { title: 'Read chapter 4', course: 'BIO 110', date: key(0), repeats: 'daily' },
      cookies: alice,
    });
    const daily = res.data.item;
    check('creates a daily task', res.status === 201 && daily.repeats === 'daily');
    check('task defaults to all-day', daily.allDay === true && daily.start === null);
    check('class is normalized', daily.courseName === 'BIO 110' && daily.courseKey === 'bio 110');

    res = await call('POST', '/api/items', {
      body: { title: 'Office hours', kind: 'event', date: key(1), start: new Date(`${key(1)}T15:00:00`).toISOString() },
      cookies: alice,
    });
    const event = res.data.item;
    check('creates a timed event', res.status === 201 && event.kind === 'event' && event.allDay === false);

    res = await call('POST', '/api/items', {
      body: { title: 'Essay draft', course: 'ENGL 205', date: key(3) },
      cookies: alice,
    });
    const essay = res.data.item;
    check('creates a one-off task', res.status === 201 && essay.repeats === null);

    res = await call('POST', '/api/items', {
      body: { title: 'No date', date: 'tomorrow' },
      cookies: alice,
    });
    check('rejects a malformed date', res.status === 400);

    res = await call('POST', '/api/items', { body: { title: '   ', date: key(0) }, cookies: alice });
    check('rejects a blank title', res.status === 400);

    res = await call('PATCH', `/api/items?id=${daily.id}&date=${key(0)}`, {
      body: { completed: true },
      cookies: alice,
    });
    check('checks off one day of a repeating task', res.status === 200 && res.data.item.completed === false);
    check('the completion is stored on that date', res.data.item.occurrences.some((entry) => entry.date === key(0)));

    res = await call('PATCH', `/api/items?id=${daily.id}&date=${key(1)}`, {
      body: { completed: true },
      cookies: alice,
    });
    check('a second day is tracked separately', res.data.item.occurrences.length === 2);

    res = await call('PATCH', `/api/items?id=${daily.id}&date=${key(1)}`, {
      body: { completed: false },
      cookies: alice,
    });
    check('unchecking removes only that day', res.data.item.occurrences.length === 1);

    res = await call('PATCH', `/api/items?id=${essay.id}`, { body: { completed: true }, cookies: alice });
    check('checks off a one-off task', res.data.item.completed === true && Boolean(res.data.item.completedAt));

    res = await call('PATCH', `/api/items?id=${daily.id}`, { body: { completed: true }, cookies: alice });
    check('repeating task needs a date to check off', res.status === 400);

    console.log('\nCross-device');
    res = await call('POST', '/api/auth?action=login', {
      body: { email: 'alice@example.com', password: 'correct horse' },
      cookies: other,
    });
    check('signs in from a second device', res.status === 200);
    res = await call('GET', '/api/items', { cookies: other });
    check('second device sees the same checklist', res.data.items.length === 3);
    const dailyOnOther = res.data.items.find((item) => item.id === daily.id);
    check('cross-device checkmarks come along', dailyOnOther.occurrences.length === 1);

    console.log('\nCanvas feed');
    res = await call('POST', '/api/feeds', { body: { url: 'http://127.0.0.1:4598/feed.ics' }, cookies: alice });
    check('connects a Canvas feed', res.status === 201, JSON.stringify(res.data));
    check('parses assignments and events', res.data.items.some((item) => item.title === 'Problem Set 5')
      && res.data.items.some((item) => item.title === 'Office hours'));
    check('keeps the class from the title suffix', res.data.items.some((item) => item.courseName === 'CS 222'));
    check('marks Canvas assignments as tasks', res.data.items.find((item) => item.title === 'Problem Set 5')?.kind === 'task');
    check('marks class events as events', res.data.items.find((item) => item.title === 'Office hours')?.kind === 'event');
    check('feed URL is never echoed back', JSON.stringify(res.data.feeds ?? res.data.feed).includes('feed.ics') === false);

    res = await call('POST', '/api/feeds', { body: { url: 'http://127.0.0.1:4598/feed.ics' }, cookies: alice });
    check('duplicate feed is rejected', res.status === 409);

    let items = (await call('GET', '/api/items', { cookies: alice })).data.items;
    const problemSet = items.find((item) => item.title === 'Problem Set 5');

    res = await call('PATCH', `/api/items?id=${problemSet.id}`, { body: { completed: true }, cookies: alice });
    check('Canvas task can be checked off', res.data.item.completed === true);

    res = await call('POST', '/api/feeds?action=sync', { cookies: alice });
    check('sync reports no errors', res.status === 200 && res.data.errors.length === 0);
    const afterSync = res.data.items.find((item) => item.id === problemSet.id);
    check('sync preserves the Canvas checkmark', afterSync.completed === true);

    const bioTask = res.data.items.find((item) => item.title === 'Lab Report');
    res = await call('DELETE', `/api/items?id=${bioTask.id}`, { cookies: alice });
    check('deleting a Canvas item hides it', res.status === 200 && res.data.hidden === true);

    res = await call('POST', '/api/feeds?action=sync', { cookies: alice });
    check('hidden Canvas items stay hidden after sync', !res.data.items.some((item) => item.title === 'Lab Report'));

    res = await call('GET', '/api/feeds', { cookies: alice });
    check('feed list shows a host and item count', res.data.feeds.length === 1 && res.data.feeds[0].host.includes('127.0.0.1'));
    check('feed list hides the secret URL', res.data.feeds[0].url === undefined);

    res = await call('DELETE', `/api/items?id=${essay.id}`, { cookies: alice });
    check('deleting a manual item removes it', res.status === 200 && res.data.hidden === false);
    items = (await call('GET', '/api/items', { cookies: alice })).data.items;
    check('manual item is gone', !items.some((item) => item.id === essay.id));

    res = await call('GET', '/api/feeds', { cookies: other });
    check('second device sees the connected Canvas feed', res.data.feeds.length === 1);

    console.log('\nSamples and sign-out');
    res = await call('POST', '/api/items?action=sample', { cookies: alice });
    check('adds sample tasks', res.status === 200 && res.data.items.some((item) => item.sample));
    res = await call('POST', '/api/items?action=sample', { cookies: alice });
    const sampleCount = res.data.items.filter((item) => item.sample).length;
    check('sample data is not duplicated', sampleCount === 8, `${sampleCount} sample items`);
    res = await call('DELETE', '/api/items?action=sample', { cookies: alice });
    check('clears sample tasks', res.data.items.every((item) => !item.sample));

    res = await call('DELETE', `/api/feeds?id=${(await call('GET', '/api/feeds', { cookies: alice })).data.feeds[0].id}`, {
      cookies: alice,
    });
    check('removes a feed', res.status === 200 && res.data.removed === true);

    res = await call('POST', '/api/auth?action=logout', { cookies: alice });
    check('sign out clears the cookie', /Max-Age=0/.test(res.headers.getSetCookie()[0]));
    res = await call('GET', '/api/session', { cookies: alice });
    check('session ends after sign out', res.data.user === null);

    res = await call('GET', '/api/items', { cookies: other });
    check('other device is still signed in', res.status === 200 && res.data.items.length > 0);

    console.log('\nUnmatched paths');
    res = await call('GET', '/api/nope', { cookies: other });
    check('unknown API routes 404', res.status === 404);

    console.log(`\n${passed} passed, ${failures.length} failed`);
    if (failures.length) {
      console.log(failures.map((name) => ` - ${name}`).join('\n'));
      process.exitCode = 1;
    }
  } finally {
    server.kill();
    feedServer.close();
    fs.rmSync(path.join(TMP, 'pg'), { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
