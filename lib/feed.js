import ical from 'node-ical';

const MAX_FEED_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
const BRACKET_SUFFIX = /\s*\[([^\]]{1,160})\]\s*$/;
const FEED_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export class FeedError extends Error {}

/** Accepts what a student copies out of Canvas and normalizes obvious mistakes. */
export function normalizeFeedUrl(input) {
  const raw = String(input ?? '').trim();
  if (!raw) throw new FeedError('Paste the calendar feed link from Canvas first.');

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new FeedError('That does not look like a link. It should start with https:// and end in .ics.');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new FeedError('The feed link must start with https:// (or http:// for a local Canvas server).');
  }

  // The feed token lives in the URL, so keep the query string exactly as pasted.
  url.hash = '';
  return url.toString();
}

/**
 * The hosted app is a public URL fetcher, so refuse internal addresses there.
 * Locally (npm start) private/self-hosted Canvas servers are allowed.
 */
function assertFetchableHost(urlString) {
  if (!process.env.VERCEL) return;
  const host = new URL(urlString).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const blocked =
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host.startsWith('::ffff:');
  if (blocked) {
    throw new FeedError('That link points to a private address. Use your Canvas calendar feed URL instead.');
  }
}

/** Fetch + parse a feed in one call; the client owns storage and completion state. */
export async function loadFeed(inputUrl, feedId) {
  const url = normalizeFeedUrl(inputUrl);
  assertFetchableHost(url);
  const text = await fetchFeedText(url);
  const safeId = FEED_ID_PATTERN.test(String(feedId ?? '')) ? String(feedId) : 'f_remote';

  return {
    url,
    name: feedNameFrom(text),
    items: parseFeed(text, safeId),
  };
}

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 4;

/** Fetch the .ics file server-side (Canvas feeds do not allow browser CORS requests). */
export async function fetchFeedText(inputUrl) {
  let current = inputUrl;
  let res;
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);

  // Follow redirects manually so every hop is checked against the SSRF guard.
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    try {
      res = await fetch(current, {
        redirect: 'manual',
        headers: {
          accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5',
          'user-agent': 'CanvasChecklist/1.0 (personal calendar reader)',
        },
        signal,
      });
    } catch (err) {
      const detail =
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? 'the request timed out'
          : err?.cause?.code || err?.message || 'network error';
      throw new FeedError(`Could not reach that link (${detail}). Check the URL and your connection.`);
    }

    if (!REDIRECT_CODES.has(res.status)) break;

    const location = res.headers.get('location');
    if (!location) throw new FeedError('That link redirected to an invalid address.');

    let next;
    try {
      next = new URL(location, current);
    } catch {
      throw new FeedError('That link redirected to an invalid address.');
    }
    if (next.protocol !== 'https:' && next.protocol !== 'http:') {
      throw new FeedError('That link redirected to an unsupported address.');
    }

    assertFetchableHost(next.toString());
    current = next.toString();
  }

  if (REDIRECT_CODES.has(res.status)) {
    throw new FeedError('That link redirected too many times. Check the Canvas feed link.');
  }

  if (!res.ok) {
    const hint =
      res.status === 401 || res.status === 403
        ? ' The feed link may have been reset in Canvas (Calendar → Calendar Feed).'
        : res.status === 404
          ? ' Double-check that you copied the whole link.'
          : '';
    throw new FeedError(`Canvas returned ${res.status} ${res.statusText}.${hint}`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_FEED_BYTES) {
    throw new FeedError('That calendar file is too large (over 8 MB).');
  }

  const text = buffer.toString('utf8');
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw new FeedError(
      'That link did not return a calendar. In Canvas open Calendar → Calendar Feed and copy the link shown there (it ends in .ics).',
    );
  }
  return text;
}

export function feedNameFrom(icsText) {
  const name = icsText.match(/^X-WR-CALNAME:(.+)$/im)?.[1]?.trim();
  return name ? name.slice(0, 120) : null;
}

/**
 * Convert an iCalendar document into checklist items.
 * Completion state is owned by the caller and merged on sync.
 */
export function parseFeed(icsText, feedId) {
  let parsed;
  try {
    parsed = ical.parseICS(icsText);
  } catch {
    throw new FeedError('That feed could not be parsed as an iCalendar file.');
  }

  const items = [];
  const seen = new Set();

  for (const [key, event] of Object.entries(parsed)) {
    if (!event || event.type !== 'VEVENT') continue;
    if (String(event.status ?? '').toUpperCase() === 'CANCELLED') continue;
    if (!(event.start instanceof Date) || Number.isNaN(event.start.getTime())) continue;

    const rawSummary = cleanText(textValue(event.summary)) || 'Untitled';
    const bracket = rawSummary.match(BRACKET_SUFFIX)?.[1]?.trim() ?? '';

    let title = rawSummary.replace(BRACKET_SUFFIX, '').trim();
    if (!title || title === rawSummary) title = bracket || rawSummary || 'Untitled';

    const categories = categoriesOf(event).filter(
      (c) => !/^(canvas|calendar|assignment|event|assignments|events)$/i.test(c),
    );
    const courseLabel = categories[0] || bracket || 'General';
    const courseName = prettyCourse(courseLabel);

    const url = httpUrl(textValue(event.url));
    const uid = textValue(event.uid) || key;
    const id = `${feedId}:${uid}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const allDay = event.datetype === 'date';
    const start = allDay ? null : event.start.toISOString();
    const end =
      !allDay && event.end instanceof Date && !Number.isNaN(event.end.getTime())
        ? event.end.toISOString()
        : null;

    items.push({
      id,
      uid,
      feedId,
      title: title.slice(0, 500),
      courseKey: courseName.toLowerCase(),
      courseName,
      allDay,
      date: localDateKey(event.start),
      start,
      end,
      description: cleanHtml(textValue(event.description)).slice(0, 500),
      url,
      isAssignment: isAssignmentEvent(uid, url, title),
      completed: false,
      completedAt: null,
    });
  }

  return items;
}

/** Canvas marks assignments as event-assignment-<id>; title/URL checks cover other feeds. */
function isAssignmentEvent(uid, url, title) {
  if (/^event-assignment-/i.test(uid)) return true;
  if (/\/assignments\/\d+/i.test(url)) return true;
  if (/\b(assignment|quiz|discussion|essay|homework|lab report)\b/i.test(title)) return true;
  return false;
}

function prettyCourse(label) {
  const spaced = String(label ?? '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return 'General';

  // Canvas SIS ids look like "cs 222 120268 264493"; keep the department + number.
  const sis = spaced.match(/^([A-Za-z]{2,10})\s+(\d{1,4})(?:\s+\d{3,10})+$/);
  if (sis) return `${sis[1].toUpperCase()} ${sis[2]}`;

  return spaced.slice(0, 120);
}

function categoriesOf(event) {
  const value = event.categories;
  if (!value) return [];
  if (typeof value === 'string') return splitCategories(value);
  if (Array.isArray(value)) return value.flatMap((v) => splitCategories(textValue(v)));
  if (typeof value === 'object') return Object.values(value).flatMap((v) => splitCategories(textValue(v)));
  return [];
}

function splitCategories(value) {
  return String(value)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function textValue(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(textValue).join(', ');
  if (typeof value === 'object' && 'val' in value) return textValue(value.val);
  return '';
}

function httpUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function localDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** iCalendar text can arrive escaped and double-escaped from Canvas. */
function cleanText(value) {
  return String(value ?? '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function cleanHtml(value) {
  return cleanText(value)
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
