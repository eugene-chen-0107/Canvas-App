# Canvas Checklist

Turns a Canvas course calendar feed (`.ics`) into a per-class assignment checklist and a month
calendar — plus your own tasks and repeating events. Sign in from any computer and the whole
checklist comes with you.

## What it does

- **Accounts.** Email + password, a 30-day session cookie. Your checklist lives in Postgres, so a
  laptop, a phone and a library computer all show the same thing.
- **Reads the Canvas iCal feed for you.** Canvas feeds cannot be fetched by a browser (CORS), so the
  server fetches and parses the `.ics` file. The feed URL is stored with your account so syncing works
  from every device.
- **Checklist instead of a calendar.** Tasks are grouped into Overdue, Today, Tomorrow, Next 7 days,
  Later, and Completed.
- **Per-class checklists.** The sidebar lists every class with open counts and a progress bar. Pick
  one class or view all classes together.
- **Month calendar.** Canvas assignments and events plus your own items, on a month grid. Click any
  day to see its list (and add something to that day).
- **Add anything.** The ＋ Add button creates a task or an event with a class, date, optional time,
  notes, and a repeat rule: **every day**, **every weekday**, or **every week**.
- **Delete anything.** Hand-added items are deleted; Canvas items are hidden and stay hidden through
  later syncs.
- **Checkmarks survive syncing.** Canvas state is merged by assignment UID, and each repeating task
  keeps its own completion record per day, so checking off today does not tick tomorrow.
- **Syncs.** Feeds refresh automatically when the app opens if the last sync is over 10 minutes old,
  when a tab regains focus, and whenever you press **Sync now**.

## Run locally

```bash
npm install
npm start          # http://127.0.0.1:3000
```

No database setup needed: without `DATABASE_URL` the app runs an embedded Postgres in `.data/`
(delete that folder to reset). Start by creating an account — credentials are stored there too.

To point local development at a real Postgres instead, copy `.env.example` to `.env` and set
`DATABASE_URL`. Node 20+ is required (`node --env-file=.env server.js` if you want to load it).

## Deploy to Vercel

Vercel functions have no disk, so the hosted app needs a Postgres database.

1. **Create the database.** [Neon](https://neon.com) has a free tier and takes about a minute: create
   a project and copy its connection string (`postgresql://…?sslmode=require`).
2. **Import or link the project.** Either import the repo at
   [vercel.com/new](https://vercel.com/new), or run:
   ```bash
   npx vercel
   ```
3. **Add the environment variable.** In the Vercel project → Settings → Environment Variables, add
   `DATABASE_URL` with that connection string (for Production, Preview and Development), or:
   ```bash
   npx vercel env add DATABASE_URL
   ```
4. **Redeploy** (`npx vercel --prod`) so the function picks up the variable.

Tables are created automatically on first request. `vercel.json` serves `public/` and builds
`api/{auth,feeds,items,session}.js`; those four functions share one router in `lib/api.js`.

Without `DATABASE_URL` the hosted app returns a clear error telling you to add it — it does not fall
back to the local embedded database.

## Notes on accounts and privacy

- Passwords are hashed with scrypt and a per-user salt; the session cookie is `HttpOnly`,
  `SameSite=Lax`, and `Secure` over HTTPS.
- Login attempts are throttled in memory (10 per 10 minutes per IP + email). On serverless this is
  per instance, not global.
- There is **no email verification and no password reset yet** — that needs an email provider. If you
  forget a password, the account cannot currently be recovered.
- The Canvas feed URL works like a password (anyone with it can read that calendar). It is stored in
  your `feeds` row so every device can sync, and only returned to the browser as a host name.
- Canvas items you remove are kept as hidden rows so the next sync does not bring them back.

## Tests

```bash
npm test           # 51 API checks: accounts, items, repetition, deletion, Canvas sync
```

## Files

```
lib/db.js        Postgres connection (Neon via pg, or embedded PGlite locally) + schema
lib/auth.js      scrypt hashing, sessions, cookies, throttling
lib/items.js     input validation and JSON shape for items
lib/feed.js      fetches + parses the Canvas .ics (with SSRF guard for the hosted app)
lib/service.js   accounts, items, sample data, feed sync
lib/api.js       shared router used by Express and Vercel
lib/vercel.js    Vercel (req, res) adapter
server.js        local Express server
api/*.js         Vercel functions
public/          the app (static HTML/CSS/JS)
test/api.test.mjs  API-level end-to-end test (uses a throwaway embedded database)
```
