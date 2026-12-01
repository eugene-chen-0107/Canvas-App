# Canvas Checklist

Turns a Canvas course calendar feed (`.ics`) into a per-class assignment checklist and a month
calendar. No Canvas password, API token, or database — just the private **Calendar Feed** link from
Canvas.

## What it does

- **Reads the iCal feed for you.** Canvas feeds cannot be fetched by a browser (CORS), so a small
  server route fetches and parses the `.ics` file.
- **Checklist instead of a calendar.** Assignments are grouped into Overdue, Today, Tomorrow,
  Next 7 days, Later, and Completed.
- **Per-class checklists.** The sidebar lists every class found in the feed with open counts and a
  progress bar. Pick one class or view all classes together.
- **Month calendar.** Assignments and class events appear on a month grid. Click any day to get its
  checklist and check things off there too.
- **Checkmarks survive syncing.** Completion state is merged by Canvas assignment UID, so refreshing
  the feed never resets your work. Feeds auto-refresh when the app loads if the last sync is over
  10 minutes old, and there is a manual **Sync now** button.

## Run locally

```bash
npm install
npm start
```

Open <http://127.0.0.1:3000>. Requires Node 20+. Use `PORT=3001 npm start` if the port is busy.

## Find your Canvas feed link

1. Open Canvas and click **Calendar**.
2. In the sidebar, click **Calendar Feed**.
3. Copy the link (it ends in `.ics`).
4. In this app, click **Calendar feed**, paste the link, and press **Connect**.

The linked feed includes assignments and class events from every course you are enrolled in.

## Deploy to Vercel

No environment variables or database are needed.

```bash
npm i -g vercel
vercel
```

Or import the repository at [vercel.com/new](https://vercel.com/new) and deploy with the detected
**Other** framework settings. `vercel.json` serves `public/` as the site and builds `api/feed.js` as a
Node serverless function.

How the hosted version stores data:

- The feed URL, synced assignments, and checkmarks live in the browser's **localStorage**.
- The serverless function only fetches and parses the feed on request. It keeps no copy, so the
  Canvas feed link is never stored server-side.
- Because state is per-browser, the same deployed site on a different browser starts empty; connect
  the feed there too. Clearing site data also clears checkmarks.

## Notes and limits

- The Canvas feed link works like a password. Anyone with it can read your Canvas calendar, so do not
  share it or commit it.
- Canvas feeds include up to 1,000 items: roughly 30 days in the past and 366 days ahead.
- Canvas does not expose submission state in the feed, so checkmarks are managed by this app.
- On Vercel, the feed reader refuses private/local addresses; locally it allows them, which is handy
  for a self-hosted Canvas test server.

## Project layout

```
server.js          local Express host + feed proxy
api/feed.js        Vercel serverless version of the feed proxy
lib/feed.js        URL validation, fetching, and Canvas iCal normalization
public/            static app (index.html, styles.css, app.js)
```
