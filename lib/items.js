import { HttpError } from './auth.js';
import { iso } from './db.js';

export const KINDS = new Set(['task', 'event']);
export const REPEATS = new Set(['daily', 'weekdays', 'weekly']);
export const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function validDateKey(value) {
  if (!DATE_KEY.test(String(value ?? ''))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function courseOf(value) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'General';
  return { name, key: name.toLowerCase() };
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

function timestamp(value, label) {
  if (value == null || value === '') return null;
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) throw new HttpError(400, `${label} is not a valid time.`);
  return parsed.toISOString();
}

/** Validate what the add/edit form sends. */
export function readItemInput(body = {}) {
  const title = String(body.title ?? '').replace(/\s+/g, ' ').trim();
  if (!title) throw new HttpError(400, 'Give the item a name.');
  if (title.length > 300) throw new HttpError(400, 'That name is too long (300 characters max).');

  const kind = KINDS.has(body.kind) ? body.kind : 'task';
  const course = courseOf(body.course);

  if (!validDateKey(body.date)) throw new HttpError(400, 'Pick a date for this item.');

  const notes = String(body.notes ?? '').slice(0, 2000);
  const repeats = REPEATS.has(body.repeats) ? body.repeats : null;

  let repeatUntil = null;
  if (repeats && body.repeatUntil) {
    if (!validDateKey(body.repeatUntil)) throw new HttpError(400, 'The repeat end date is not valid.');
    if (body.repeatUntil < body.date) throw new HttpError(400, 'The repeat cannot end before it starts.');
    repeatUntil = body.repeatUntil;
  }

  const allDay = !body.start;
  const start = allDay ? null : timestamp(body.start, 'The start time');
  const end = allDay ? null : timestamp(body.end, 'The end time');
  if (start && end && Date.parse(end) < Date.parse(start)) {
    throw new HttpError(400, 'The end time is before the start time.');
  }

  return {
    kind,
    title,
    courseKey: course.key,
    courseName: course.name,
    notes,
    link: httpUrl(body.link),
    allDay,
    dateKey: body.date,
    start,
    end,
    repeats,
    repeatUntil,
  };
}

export function mapItem(row, occurrences = []) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    courseKey: row.course_key,
    courseName: row.course_name,
    notes: row.notes ?? '',
    url: row.link,
    allDay: Boolean(row.all_day),
    date: row.date_key,
    start: iso(row.start_at),
    end: iso(row.end_at),
    completed: Boolean(row.completed),
    completedAt: iso(row.completed_at),
    repeats: row.repeats || null,
    repeatUntil: row.repeat_until || null,
    source: row.source,
    sample: Boolean(row.sample),
    occurrences: occurrences
      .filter((entry) => entry.completed)
      .map((entry) => ({ date: entry.date_key, completedAt: iso(entry.completed_at) })),
  };
}
