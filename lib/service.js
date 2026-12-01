import crypto from 'node:crypto';
import { iso, one, query } from './db.js';
import {
  HttpError,
  clearThrottle,
  createSession,
  destroySession,
  hashPassword,
  normalizeEmail,
  throttle,
  validEmail,
  verifyPassword,
} from './auth.js';
import { courseOf, mapItem, readItemInput } from './items.js';
import { loadFeed, normalizeFeedUrl } from './feed.js';

/* ------------------------------------------------------------------ users */

function cleanName(value, email) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return name || email.split('@')[0];
}

function publicUser(row) {
  return { id: row.id, email: row.email, name: row.name };
}

export async function signup({ email, password, name } = {}) {
  const address = normalizeEmail(email);
  if (!validEmail(address)) throw new HttpError(400, 'Enter a valid email address.');
  if (typeof password !== 'string' || password.length < 8) {
    throw new HttpError(400, 'Passwords need at least 8 characters.');
  }
  if (password.length > 200) throw new HttpError(400, 'That password is too long.');

  const existing = await one('select id from users where email = $1', [address]);
  if (existing) throw new HttpError(409, 'An account with that email already exists. Try signing in.');

  const user = {
    id: crypto.randomUUID(),
    email: address,
    name: cleanName(name, address),
    hash: await hashPassword(password),
  };

  try {
    await query('insert into users (id, email, name, password_hash) values ($1, $2, $3, $4)', [
      user.id,
      user.email,
      user.name,
      user.hash,
    ]);
  } catch (err) {
    if (String(err.message).includes('duplicate key')) {
      throw new HttpError(409, 'An account with that email already exists. Try signing in.');
    }
    throw err;
  }

  const session = await createSession(user.id);
  return { user: { id: user.id, email: user.email, name: user.name }, session };
}

export async function login({ email, password } = {}, ip = 'local') {
  const address = normalizeEmail(email);
  if (!validEmail(address) || typeof password !== 'string' || !password) {
    throw new HttpError(400, 'Enter your email and password.');
  }

  throttle(`login:${ip}:${address}`);
  const row = await one('select * from users where email = $1', [address]);
  const ok = row ? await verifyPassword(password, row.password_hash) : false;
  if (!ok) throw new HttpError(401, 'Email or password is incorrect.');

  clearThrottle(`login:${ip}:${address}`);
  return { user: publicUser(row), session: await createSession(row.id) };
}

export const logout = destroySession;

/* ------------------------------------------------------------------ items */

async function occurrencesFor(userId) {
  return query(
    `select o.item_id, o.date_key, o.completed, o.completed_at
       from occurrences o
       join items i on i.id = o.item_id
      where i.user_id = $1 and o.completed = true`,
    [userId],
  );
}

function groupOccurrences(rows) {
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.item_id)) map.set(row.item_id, []);
    map.get(row.item_id).push(row);
  }
  return map;
}

export async function listItems(userId) {
  const [rows, marks] = await Promise.all([
    query('select * from items where user_id = $1 and hidden = false order by date_key, title', [userId]),
    occurrencesFor(userId),
  ]);
  const grouped = groupOccurrences(marks);
  return rows.map((row) => mapItem(row, grouped.get(row.id) ?? []));
}

async function itemResponse(userId, id) {
  const row = await one('select * from items where id = $1 and user_id = $2', [id, userId]);
  if (!row) throw new HttpError(404, 'That item no longer exists.');
  const marks = await query('select date_key, completed, completed_at from occurrences where item_id = $1', [id]);
  return mapItem(row, marks);
}

export async function createItem(userId, body) {
  const input = readItemInput(body);
  const id = crypto.randomUUID();
  const source = body.sample ? 'sample' : 'manual';

  await query(
    `insert into items (id, user_id, kind, title, course_key, course_name, notes, link,
                        all_day, date_key, start_at, end_at, repeats, repeat_until, source, sample)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      id,
      userId,
      input.kind,
      input.title,
      input.courseKey,
      input.courseName,
      input.notes,
      input.link,
      input.allDay,
      input.dateKey,
      input.start,
      input.end,
      input.repeats,
      input.repeatUntil,
      source,
      Boolean(body.sample),
    ],
  );

  return itemResponse(userId, id);
}

export async function setCompleted(userId, id, dateKey, completed) {
  const row = await one('select * from items where id = $1 and user_id = $2', [id, userId]);
  if (!row) throw new HttpError(404, 'That item no longer exists.');

  if (row.repeats) {
    if (!dateKey) throw new HttpError(400, 'Which day should be checked off?');
    await query(
      `insert into occurrences (item_id, date_key, completed, completed_at)
       values ($1, $2, $3, $4)
       on conflict (item_id, date_key)
       do update set completed = excluded.completed, completed_at = excluded.completed_at`,
      [id, dateKey, Boolean(completed), completed ? new Date().toISOString() : null],
    );
  } else {
    await query(
      'update items set completed = $2, completed_at = $3, updated_at = now() where id = $1',
      [id, Boolean(completed), completed ? new Date().toISOString() : null],
    );
  }

  return itemResponse(userId, id);
}

/**
 * Canvas items come back on the next sync, so removing one is remembered as
 * hidden instead of being deleted. Hand-added items are deleted outright.
 */
export async function deleteItem(userId, id) {
  const row = await one('select id, source from items where id = $1 and user_id = $2', [id, userId]);
  if (!row) throw new HttpError(404, 'That item no longer exists.');

  if (row.source === 'canvas') {
    await query('update items set hidden = true, updated_at = now() where id = $1', [id]);
    return { removed: true, hidden: true };
  }

  await query('delete from items where id = $1 and user_id = $2', [id, userId]);
  return { removed: true, hidden: false };
}

/* ----------------------------------------------------------- sample data */

const SAMPLE = [
  { course: 'CS 222', title: 'Problem Set 5: Dynamic Programming', offset: 0, kind: 'task' },
  { course: 'ENGL 205', title: 'Essay 2 outline', offset: 0, kind: 'task' },
  { course: 'BIO 110', title: 'Lab report: photosynthesis', offset: -2, kind: 'task' },
  { course: 'CS 222', title: 'Midterm project proposal', offset: 3, time: '17:00', kind: 'task' },
  { course: 'ENGL 205', title: 'Read Beloved, chapters 1–6', offset: 2, kind: 'task' },
  { course: 'HIST 140', title: 'Primary source analysis', offset: 5, kind: 'task' },
  { course: 'BIO 110', title: 'Review flashcards', offset: 0, repeats: 'daily', kind: 'task' },
  { course: 'HIST 140', title: 'Study group — library room 204', offset: 2, time: '18:00', duration: 120, kind: 'event' },
];

function sampleDate(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function addSample(userId) {
  const existing = await one('select count(*)::int as n from items where user_id = $1 and sample = true', [userId]);
  if (existing?.n > 0) return listItems(userId);

  for (const entry of SAMPLE) {
    const date = sampleDate(entry.offset);
    let start = null;
    let end = null;
    if (entry.time) {
      const [h, m] = entry.time.split(':').map(Number);
      const at = new Date(`${date}T00:00:00`);
      at.setHours(h, m, 0, 0);
      start = at.toISOString();
      if (entry.duration) end = new Date(at.getTime() + entry.duration * 60_000).toISOString();
    }
    await createItem(userId, {
      kind: entry.kind,
      title: entry.title,
      course: entry.course,
      date,
      start,
      end,
      repeats: entry.repeats ?? null,
      sample: true,
    });
  }

  return listItems(userId);
}

export async function clearSample(userId) {
  await query('delete from items where user_id = $1 and sample = true', [userId]);
  return listItems(userId);
}

/* ------------------------------------------------------------------ feeds */

function feedView(row) {
  let host = '';
  try {
    host = new URL(row.url).host;
  } catch {
    /* stored URL always parses, but never break the list over it */
  }
  return {
    id: row.id,
    name: row.name || host || 'Canvas calendar',
    host,
    lastSyncedAt: iso(row.last_synced_at),
    lastError: row.last_error || null,
    itemCount: Number(row.item_count ?? 0),
  };
}

export async function listFeeds(userId) {
  const rows = await query(
    `select f.*, (select count(*)::int from items i
                   where i.feed_id = f.id and i.hidden = false) as item_count
       from feeds f
      where f.user_id = $1
      order by f.created_at`,
    [userId],
  );
  return rows.map(feedView);
}

async function importFeed(userId, feedId, parsedItems) {
  const existing = await query('select id, source_uid from items where user_id = $1 and feed_id = $2', [
    userId,
    feedId,
  ]);
  const byUid = new Map(existing.map((row) => [row.source_uid, row]));
  const keep = new Set();

  for (const parsed of parsedItems) {
    keep.add(parsed.uid);
    const course = courseOf(parsed.courseName);
    const kind = parsed.isAssignment ? 'task' : 'event';
    const before = byUid.get(parsed.uid);

    if (before) {
      await query(
        `update items set kind = $2, title = $3, course_key = $4, course_name = $5, notes = $6,
                          link = $7, all_day = $8, date_key = $9, start_at = $10, end_at = $11,
                          updated_at = now()
          where id = $1`,
        [
          before.id,
          kind,
          parsed.title,
          course.key,
          course.name,
          parsed.description ?? '',
          parsed.url ?? null,
          parsed.allDay,
          parsed.date,
          parsed.start,
          parsed.end,
        ],
      );
      continue;
    }

    await query(
      `insert into items (id, user_id, feed_id, kind, title, course_key, course_name, notes, link,
                          all_day, date_key, start_at, end_at, source, source_uid)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'canvas',$14)
       on conflict do nothing`,
      [
        `${feedId}:${parsed.uid}`,
        userId,
        feedId,
        kind,
        parsed.title,
        course.key,
        course.name,
        parsed.description ?? '',
        parsed.url ?? null,
        parsed.allDay,
        parsed.date,
        parsed.start,
        parsed.end,
        parsed.uid,
      ],
    );
  }

  const stale = existing.filter((row) => !keep.has(row.source_uid)).map((row) => row.id);
  if (stale.length) {
    const placeholders = stale.map((_, index) => `$${index + 1}`).join(',');
    await query(`delete from items where id in (${placeholders})`, stale);
  }

  return parsedItems.length;
}

export async function connectFeed(userId, rawUrl) {
  const url = normalizeFeedUrl(rawUrl);
  const duplicate = await one('select id from feeds where user_id = $1 and url = $2', [userId, url]);
  if (duplicate) throw new HttpError(409, 'That calendar feed is already connected.');

  const feedId = crypto.randomUUID();
  const result = await loadFeed(url);
  const name = String(result.name ?? '').slice(0, 160);

  await query('insert into feeds (id, user_id, url, name) values ($1, $2, $3, $4)', [
    feedId,
    userId,
    url,
    name,
  ]);

  const count = await importFeed(userId, feedId, result.items);
  await query('update feeds set last_synced_at = now() where id = $1', [feedId]);

  return {
    feed: feedView({ id: feedId, url, name, last_synced_at: new Date(), last_error: null, item_count: count }),
    items: await listItems(userId),
    count,
  };
}

function shortError(message) {
  return String(message ?? 'Could not read that calendar.').slice(0, 300);
}

export async function syncFeeds(userId) {
  const feeds = await query('select * from feeds where user_id = $1', [userId]);
  const errors = [];

  for (const feed of feeds) {
    try {
      const result = await loadFeed(feed.url);
      await importFeed(userId, feed.id, result.items);
      await query('update feeds set last_synced_at = now(), last_error = null, name = $2 where id = $1', [
        feed.id,
        String(result.name ?? feed.name).slice(0, 160),
      ]);
    } catch (err) {
      await query('update feeds set last_error = $2 where id = $1', [feed.id, shortError(err.message)]);
      errors.push(shortError(err.message));
    }
  }

  return {
    items: await listItems(userId),
    feeds: await listFeeds(userId),
    errors,
    syncedAt: new Date().toISOString(),
  };
}

export async function deleteFeed(userId, id) {
  const row = await one('select id from feeds where id = $1 and user_id = $2', [id, userId]);
  if (!row) throw new HttpError(404, 'That calendar is not connected.');
  await query('delete from feeds where id = $1 and user_id = $2', [id, userId]);
  return { removed: true };
}

/* --------------------------------------------------------------- session */

export async function workspace(userId) {
  const [user, items, feeds] = await Promise.all([
    one('select id, email, name from users where id = $1', [userId]),
    listItems(userId),
    listFeeds(userId),
  ]);
  return { user: user ? publicUser(user) : null, items, feeds };
}
