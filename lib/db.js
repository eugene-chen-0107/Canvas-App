import fs from 'node:fs';
import path from 'node:path';

/**
 * One Postgres dialect for both environments:
 *   - production (Vercel): DATABASE_URL → Neon or any Postgres connection string
 *   - local (npm start):   embedded Postgres (PGlite) in .data/, no setup needed
 */

let driver = null;
let readyPromise = null;

export class ConfigError extends Error {}

const SCHEMA = `
create table if not exists users (
  id text primary key,
  email text not null unique,
  name text not null default '',
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists feeds (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  url text not null,
  name text not null default '',
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create unique index if not exists feeds_user_url_idx on feeds(user_id, url);

create table if not exists items (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  feed_id text references feeds(id) on delete cascade,
  kind text not null default 'task',
  title text not null,
  course_key text not null default 'general',
  course_name text not null default 'General',
  notes text not null default '',
  link text,
  all_day boolean not null default true,
  date_key text not null,
  start_at timestamptz,
  end_at timestamptz,
  completed boolean not null default false,
  completed_at timestamptz,
  source text not null default 'manual',
  source_uid text,
  repeats text,
  repeat_until text,
  hidden boolean not null default false,
  sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists items_user_idx on items(user_id);
create unique index if not exists items_source_idx on items(user_id, source_uid) where source_uid is not null;

create table if not exists occurrences (
  item_id text not null references items(id) on delete cascade,
  date_key text not null,
  completed boolean not null default false,
  completed_at timestamptz,
  primary key (item_id, date_key)
);
`;

async function createDriver() {
  const url = process.env.DATABASE_URL?.trim();
  if (url) {
    const { default: pg } = await import('pg');
    const needsSsl = /sslmode=(require|verify-full|prefer)/.test(url) || !/localhost|127\.0\.0\.1/.test(url);
    const pool = new pg.Pool({
      connectionString: url,
      max: 4,
      ssl: needsSsl && !/sslmode=disable/.test(url) ? { rejectUnauthorized: false } : undefined,
    });
    pool.on('error', (err) => console.error('[db] pool error', err));
    return {
      async query(text, params = []) {
        return (await pool.query(text, params)).rows;
      },
      async exec(text) {
        await pool.query(text);
      },
    };
  }

  // Hosted functions have no writable disk, so local storage cannot work there.
  if (process.env.VERCEL) {
    throw new ConfigError(
      'This deployment has no database. Add a DATABASE_URL environment variable in your Vercel project (Neon takes about a minute: https://neon.com), then redeploy.',
    );
  }

  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.LOCAL_DB_DIR
    ? path.resolve(process.env.LOCAL_DB_DIR)
    : path.join(process.cwd(), '.data', 'pg');
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const pg = new PGlite(dir);
  await pg.waitReady;
  return {
    async query(text, params = []) {
      return (await pg.query(text, params)).rows;
    },
    // exec() runs multiple statements; query() is a prepared statement.
    async exec(text) {
      await pg.exec(text);
    },
  };
}

async function init() {
  driver = await createDriver();
  await driver.exec(SCHEMA);
  return driver;
}

function ready() {
  if (!readyPromise) {
    readyPromise = init().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

export async function query(text, params = []) {
  const db = await ready();
  return db.query(text, params);
}

/** Start the connection + schema before the first request arrives. */
export function warmUp() {
  return ready();
}

export async function one(text, params = []) {
  const rows = await query(text, params);
  return rows[0] ?? null;
}

/** timestamptz columns come back as Date from pg and PGlite alike. */
export function iso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
