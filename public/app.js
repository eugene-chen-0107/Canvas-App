const PALETTE = ['#8b8cff', '#52d6a3', '#f3a4c6', '#f5c26b', '#6fb7ff', '#c49bff', '#ffa07a', '#5fd6cf'];
const DAY_MS = 86_400_000;
const AUTO_SYNC_AFTER_MS = 10 * 60 * 1000;
const REFRESH_AFTER_MS = 60 * 1000;
const EVENT_LENGTH_MS = 60 * 60 * 1000;

const GROUP_ORDER = ['overdue', 'today', 'tomorrow', 'week', 'later', 'none', 'done'];
const GROUP_LABELS = {
  overdue: 'Overdue',
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'Next 7 days',
  later: 'Later',
  none: 'No due date',
  done: 'Completed',
};
const REPEAT_LABELS = { daily: 'Daily', weekdays: 'Weekdays', weekly: 'Weekly' };

/* ------------------------------------------------------------------ utils */

const pad = (n) => String(n).padStart(2, '0');

const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

function parseKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d);
}

const dayNumber = (key) => Math.round(Date.parse(`${key}T00:00:00Z`) / DAY_MS);

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

function addDays(key, count) {
  const date = parseKey(key);
  date.setDate(date.getDate() + count);
  return dateKey(date);
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

const fmtMonth = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const fmtDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const fmtDayYear = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const fmtLongDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const fmtTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const fmtWeekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const fmtMonthDay = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' });
const fmtMonthDayYear = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

function fmtDate(date) {
  return date.getFullYear() === new Date().getFullYear() ? fmtDay.format(date) : fmtDayYear.format(date);
}

function relativeTime(iso) {
  if (!iso) return 'never';
  const diff = Date.now() - Date.parse(iso);
  if (Number.isNaN(diff)) return 'never';
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} hr ago`;
  return `on ${fmtDate(new Date(iso))}`;
}

/* ------------------------------------------------------------------- els */

const els = {
  statusDot: document.querySelector('#status-dot'),
  syncStatus: document.querySelector('#sync-status'),
  topbarActions: document.querySelector('#topbar-actions'),
  syncBtn: document.querySelector('#sync-btn'),
  feedsBtn: document.querySelector('#feeds-btn'),
  addBtn: document.querySelector('#add-btn'),
  account: document.querySelector('#account'),
  accountInitial: document.querySelector('#account-initial'),
  accountEmail: document.querySelector('#account-email'),
  signoutBtn: document.querySelector('#signout-btn'),
  shell: document.querySelector('#shell'),
  sidebar: document.querySelector('#sidebar'),
  navItems: [...document.querySelectorAll('.nav-item')],
  navOpenCount: document.querySelector('#nav-open-count'),
  classList: document.querySelector('#class-list'),
  sidebarSummary: document.querySelector('#sidebar-summary'),
  authView: document.querySelector('#auth-view'),
  authMode: document.querySelector('#auth-mode'),
  authForm: document.querySelector('#auth-form'),
  authEmail: document.querySelector('#auth-email'),
  authName: document.querySelector('#auth-name'),
  authNameField: document.querySelector('#auth-name-field'),
  authPassword: document.querySelector('#auth-password'),
  authError: document.querySelector('#auth-error'),
  authSubmit: document.querySelector('#auth-submit'),
  welcome: document.querySelector('#welcome-view'),
  welcomeEmail: document.querySelector('#welcome-email'),
  welcomeAdd: document.querySelector('#welcome-add'),
  checklistView: document.querySelector('#checklist-view'),
  checklistEyebrow: document.querySelector('#checklist-eyebrow'),
  checklistTitle: document.querySelector('#checklist-title'),
  checklistSubline: document.querySelector('#checklist-subline'),
  progressCard: document.querySelector('#progress-card'),
  search: document.querySelector('#search-input'),
  filters: [...document.querySelectorAll('#filter-group button')],
  checklist: document.querySelector('#checklist'),
  calendarView: document.querySelector('#calendar-view'),
  calendar: document.querySelector('#calendar'),
  calendarEyebrow: document.querySelector('#calendar-eyebrow'),
  monthTitle: document.querySelector('#month-title'),
  dayPanel: document.querySelector('#day-panel'),
  prevMonth: document.querySelector('#prev-month'),
  nextMonth: document.querySelector('#next-month'),
  todayBtn: document.querySelector('#today-btn'),
  feedsDialog: document.querySelector('#feeds-dialog'),
  addFeedForm: document.querySelector('#add-feed-form'),
  feedUrl: document.querySelector('#feed-url'),
  feedError: document.querySelector('#feed-error'),
  addFeedBtn: document.querySelector('#add-feed-btn'),
  feedList: document.querySelector('#feed-list'),
  sampleBtn: document.querySelector('#sample-btn'),
  itemDialog: document.querySelector('#item-dialog'),
  itemForm: document.querySelector('#item-form'),
  itemTitle: document.querySelector('#item-title'),
  itemCourse: document.querySelector('#item-course'),
  itemDate: document.querySelector('#item-date'),
  itemTime: document.querySelector('#item-time'),
  itemRepeat: document.querySelector('#item-repeat'),
  itemNotes: document.querySelector('#item-notes'),
  itemError: document.querySelector('#item-error'),
  itemSave: document.querySelector('#item-save'),
  itemCancel: document.querySelector('#item-cancel'),
  kindGroup: document.querySelector('#kind-group'),
  kindButtons: [...document.querySelectorAll('#kind-group button')],
  courseOptions: document.querySelector('#course-options'),
  toast: document.querySelector('#toast'),
};

/* ----------------------------------------------------------------- state */

const state = {
  user: null,
  items: [],
  feeds: [],
  syncing: false,
  lastFetch: 0,
  bootError: '',
};

const ui = {
  view: 'checklist',
  course: 'all',
  filter: 'open',
  query: '',
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  selectedDay: dateKey(new Date()),
  authMode: 'signin',
  kind: 'task',
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new Error(data?.error || `Request failed (${res.status}).`);
    error.status = res.status;
    throw error;
  }
  return data;
}

function toast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.classList.toggle('is-error', isError);
  els.toast.classList.add('is-visible');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => els.toast.classList.remove('is-visible'), 4600);
}

function showDialog(dialog) {
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function hideDialog(dialog) {
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

/* ------------------------------------------------------------- recurrence */

function occursOn(item, key) {
  if (!item.repeats) return item.date === key;
  if (key < item.date) return false;
  if (item.repeatUntil && key > item.repeatUntil) return false;

  if (item.repeats === 'daily') return true;
  if (item.repeats === 'weekdays') {
    const weekday = parseKey(key).getDay();
    return weekday >= 1 && weekday <= 5;
  }
  if (item.repeats === 'weekly') return (dayNumber(key) - dayNumber(item.date)) % 7 === 0;
  return key === item.date;
}

function doneOn(item, key) {
  if (!item.repeats) return Boolean(item.completed);
  return item.occurrences.some((entry) => entry.date === key);
}

function nextDateOnOrAfter(item, key) {
  let cursor = key < item.date ? item.date : key;
  for (let i = 0; i < 400; i += 1) {
    if (item.repeatUntil && cursor > item.repeatUntil) return null;
    if (occursOn(item, cursor)) return cursor;
    cursor = addDays(cursor, 1);
  }
  return null;
}

/** How one stored item appears in the checklist: recurring series collapse to one row. */
function entryFor(item) {
  if (!item.repeats) {
    return { item, date: item.date, completed: Boolean(item.completed), occurrence: null };
  }
  const today = dateKey(new Date());
  const key = occursOn(item, today) ? today : nextDateOnOrAfter(item, today);
  if (!key) return { item, date: item.repeatUntil ?? item.date, completed: false, occurrence: null };
  return { item, date: key, completed: doneOn(item, key), occurrence: key };
}

function dueMs(entry) {
  const { item, date } = entry;
  if (!date) return null;

  const base = parseKey(date);
  if (!item.allDay && item.start) {
    const time = new Date(item.start);
    base.setHours(time.getHours(), time.getMinutes(), 0, 0);
  } else {
    base.setHours(23, 59, 59, 999);
  }
  return base.getTime();
}

function isOverdue(entry) {
  if (entry.completed) return false;
  const ms = dueMs(entry);
  return ms !== null && ms < Date.now();
}

function formatDue(entry) {
  const { item, date } = entry;
  if (!date) return 'No due date';
  const day = parseKey(date);
  if (!item.allDay && item.start) {
    return `${fmtDate(day)} · ${fmtTime.format(new Date(item.start))}`;
  }
  return fmtDate(day);
}

function eventTime(item) {
  if (!item.start) return 'All day';
  const start = new Date(item.start);
  if (!item.end) return fmtTime.format(start);
  return `${fmtTime.format(start)} – ${fmtTime.format(new Date(item.end))}`;
}

function bucketOf(entry) {
  if (entry.completed) return 'done';
  const ms = dueMs(entry);
  if (ms === null) return 'none';
  const diff = Math.round((startOfDay(new Date(ms)) - startOfDay(new Date())) / DAY_MS);
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff <= 7) return 'week';
  return 'later';
}

function byDue(a, b) {
  const am = dueMs(a) ?? Infinity;
  const bm = dueMs(b) ?? Infinity;
  return am === bm ? a.item.title.localeCompare(b.item.title) : am - bm;
}

function courseColor(key) {
  let hash = 0;
  for (const ch of String(key)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

/* ------------------------------------------------------------------ views */

function taskEntries() {
  return state.items.filter((item) => item.kind === 'task').map(entryFor);
}

function courseSummaries() {
  const map = new Map();
  for (const entry of taskEntries()) {
    const { item } = entry;
    let course = map.get(item.courseKey);
    if (!course) {
      course = { key: item.courseKey, name: item.courseName, total: 0, done: 0, open: 0, overdue: 0 };
      map.set(item.courseKey, course);
    }
    course.total += 1;
    if (entry.completed) course.done += 1;
    else {
      course.open += 1;
      if (isOverdue(entry)) course.overdue += 1;
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function selectedCourse() {
  return courseSummaries().find((course) => course.key === ui.course) ?? null;
}

/* --------------------------------------------------------------- rendering */

function render() {
  const signedIn = Boolean(state.user);
  const hasData = state.items.length > 0 || state.feeds.length > 0;

  els.authView.hidden = signedIn;
  els.sidebar.hidden = !signedIn;
  // Without the sidebar the grid would keep its 258px column and squeeze main.
  els.shell.classList.toggle('is-solo', !signedIn);
  els.topbarActions.hidden = !signedIn;
  els.welcome.hidden = !signedIn || hasData || ui.view !== 'checklist';

  const showList = signedIn && hasData && ui.view === 'checklist';
  const showCalendar = signedIn && hasData && ui.view === 'calendar';
  els.checklistView.hidden = !showList;
  els.calendarView.hidden = !showCalendar;

  els.navItems.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.view === ui.view));
  els.syncBtn.disabled = !state.feeds.length || state.syncing;

  if (!signedIn) {
    renderStatus();
    if (state.bootError) showAuthError(state.bootError);
    return;
  }

  els.accountInitial.textContent = (state.user.name || state.user.email).trim().charAt(0).toUpperCase();
  els.accountEmail.textContent = state.user.email;
  els.welcomeEmail.textContent = state.user.email;

  renderSidebar();
  renderStatus();

  if (!hasData) return;
  if (showList) renderChecklist();
  if (showCalendar) renderCalendar();
}

function renderStatus() {
  els.statusDot.className = 'status-dot';
  els.syncStatus.removeAttribute('title');

  if (!state.user) {
    els.statusDot.classList.add('is-idle');
    els.syncStatus.textContent = 'Not signed in';
    return;
  }
  if (state.syncing) {
    els.syncStatus.textContent = 'Syncing…';
    return;
  }
  if (!state.feeds.length) {
    els.statusDot.classList.add('is-idle');
    els.syncStatus.textContent = state.items.length ? 'Your own checklist' : 'No calendar connected';
    return;
  }

  const broken = state.feeds.find((feed) => feed.lastError);
  if (broken) {
    els.statusDot.classList.add('is-error');
    els.syncStatus.textContent = 'Sync problem';
    els.syncStatus.title = broken.lastError;
    return;
  }

  const last = state.feeds
    .map((feed) => feed.lastSyncedAt)
    .filter(Boolean)
    .sort()
    .pop();

  els.statusDot.classList.add('is-ok');
  els.syncStatus.textContent = `Synced ${relativeTime(last)}`;
}

function renderSidebar() {
  const courses = courseSummaries();
  if (ui.course !== 'all' && !courses.some((course) => course.key === ui.course)) {
    ui.course = 'all';
  }

  const entries = taskEntries();
  const openTotal = entries.filter((entry) => !entry.completed).length;
  els.navOpenCount.textContent = String(openTotal);

  let html = `
    <button class="class-item${ui.course === 'all' ? ' is-active' : ''}" data-course="all" type="button">
      <span class="class-dot" style="--dot:var(--accent)"></span>
      <span class="class-name">All classes</span>
      <span class="class-count">${openTotal}</span>
    </button>`;

  for (const course of courses) {
    const pct = course.total ? Math.round((course.done / course.total) * 100) : 0;
    html += `
      <button class="class-item${ui.course === course.key ? ' is-active' : ''}" data-course="${esc(course.key)}"
              type="button" title="${esc(course.name)} — ${course.done} of ${course.total} done">
        <span class="class-dot" style="--dot:${courseColor(course.key)}"></span>
        <span class="class-name">${esc(course.name)}</span>
        <span class="class-count">${course.open}</span>
        <span class="class-bar"><span style="width:${pct}%;background:${courseColor(course.key)}"></span></span>
      </button>`;
  }

  els.classList.innerHTML = courses.length
    ? html
    : `${html}<p class="side-empty">No tasks yet. Add one from the ＋ button.</p>`;

  const done = entries.filter((entry) => entry.completed).length;
  const overdue = entries.filter(isOverdue).length;
  els.sidebarSummary.innerHTML = `
    <div class="stat${overdue ? ' is-overdue' : ''}"><span>${overdue}</span><small>Overdue</small></div>
    <div class="stat"><span>${openTotal}</span><small>Open</small></div>
    <div class="stat"><span>${done}</span><small>Done</small></div>`;
}

function taskRow(entry) {
  const { item, completed, occurrence } = entry;
  const overdue = isOverdue(entry);
  const note = (item.notes || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const repeat = item.repeats ? REPEAT_LABELS[item.repeats] : '';
  const dateAttr = occurrence ? ` data-date="${esc(occurrence)}"` : '';

  return `
    <li class="task${completed ? ' is-done' : ''}">
      <label class="task-main">
        <input type="checkbox" class="task-check" data-id="${esc(item.id)}"${dateAttr}
               ${completed ? 'checked' : ''}
               aria-label="Mark “${esc(item.title)}” ${completed ? 'not done' : 'done'}">
        <span class="task-text">
          <span class="task-title">${esc(item.title)}</span>
          <span class="task-meta">
            <span class="course-chip" style="--dot:${courseColor(item.courseKey)}"><i></i>${esc(item.courseName)}</span>
            <span class="due-chip${overdue ? ' is-overdue' : ''}">${overdue ? 'Overdue · ' : ''}${esc(formatDue(entry))}</span>
            ${repeat ? `<span class="repeat-chip" title="Repeats ${esc(repeat.toLowerCase())}">↻ ${esc(repeat)}</span>` : ''}
          </span>
          ${note ? `<span class="task-note">${esc(note)}</span>` : ''}
        </span>
      </label>
      <span class="task-actions">
        ${item.url
          ? `<a class="task-link" href="${esc(item.url)}" target="_blank" rel="noreferrer noopener"
                title="Open in Canvas" aria-label="Open “${esc(item.title)}” in Canvas">↗</a>`
          : ''}
        <button class="task-remove" type="button" data-remove-item="${esc(item.id)}"
                title="Remove" aria-label="Remove “${esc(item.title)}”">✕</button>
      </span>
    </li>`;
}

function eventRow(entry) {
  const { item } = entry;
  const repeat = item.repeats ? REPEAT_LABELS[item.repeats] : '';
  return `
    <li class="task task-event">
      <span class="event-glyph" aria-hidden="true">◷</span>
      <span class="task-text">
        <span class="task-title">${esc(item.title)}</span>
        <span class="task-meta">
          <span class="course-chip" style="--dot:${courseColor(item.courseKey)}"><i></i>${esc(item.courseName)}</span>
          <span class="due-chip">${esc(eventTime(item))}</span>
          ${repeat ? `<span class="repeat-chip">↻ ${esc(repeat)}</span>` : ''}
        </span>
        ${item.notes ? `<span class="task-note">${esc(item.notes.replace(/\s+/g, ' ').trim().slice(0, 160))}</span>` : ''}
      </span>
      <span class="task-actions">
        <button class="task-remove" type="button" data-remove-item="${esc(item.id)}"
                title="Remove" aria-label="Remove “${esc(item.title)}”">✕</button>
      </span>
    </li>`;
}

function emptyChecklist() {
  const add = '<button class="btn btn-primary btn-sm" type="button" data-add-item>Add an item</button>';
  if (ui.query.trim()) {
    return `
      <div class="checklist-empty">
        <span class="empty-mark" aria-hidden="true">⌕</span>
        <h2>No assignments match “${esc(ui.query.trim())}”</h2>
        <p>Try a class code, part of an assignment name, or clear the search.</p>
      </div>`;
  }
  if (ui.filter === 'done') {
    return `
      <div class="checklist-empty">
        <span class="empty-mark" aria-hidden="true">☑</span>
        <h2>Nothing completed yet</h2>
        <p>Check off assignments as you finish them and they will collect here.</p>
      </div>`;
  }
  const anyTasks = state.items.some((item) => item.kind === 'task');
  return `
    <div class="checklist-empty">
      <span class="empty-mark" aria-hidden="true">${anyTasks ? '🎉' : '☁'}</span>
      <h2>${anyTasks ? 'All caught up' : 'Nothing here yet'}</h2>
      <p>${anyTasks
        ? 'Every task in this view is checked off. New work from Canvas shows up after the next sync.'
        : 'Connect a Canvas calendar, or add your own task or event.'}</p>
      ${anyTasks ? '' : add}
    </div>`;
}

function renderChecklist() {
  const course = selectedCourse();
  const scope = taskEntries().filter(
    (entry) => ui.course === 'all' || entry.item.courseKey === ui.course,
  );
  const done = scope.filter((entry) => entry.completed).length;
  const open = scope.length - done;
  const overdue = scope.filter(isOverdue).length;

  els.checklistEyebrow.textContent = ui.course === 'all' ? 'All classes' : 'Class checklist';
  els.checklistTitle.textContent = ui.course === 'all' ? 'Assignments' : (course?.name ?? 'Assignments');
  els.checklistSubline.textContent = scope.length
    ? `${open} open · ${done} complete${overdue ? ` · ${overdue} overdue` : ''}`
    : 'Nothing imported yet.';

  const pct = scope.length ? Math.round((done / scope.length) * 100) : 0;
  els.progressCard.innerHTML = `
    <div class="ring" style="--pct:${pct}"><span>${pct}%</span></div>
    <div>
      <p class="progress-title">${scope.length ? `${done} of ${scope.length} done` : 'No tasks yet'}</p>
      <p class="progress-sub">${scope.length
        ? (overdue ? `<span class="danger">${overdue} overdue</span> · ${open} open` : `${open} open`)
        : 'Add an item or sync Canvas'}</p>
    </div>`;

  const query = ui.query.trim().toLowerCase();
  const visible = scope
    .filter((entry) => {
      if (query && !`${entry.item.title} ${entry.item.courseName}`.toLowerCase().includes(query)) return false;
      if (ui.filter === 'open') return !entry.completed;
      if (ui.filter === 'done') return entry.completed;
      return true;
    })
    .sort(byDue);

  const groups = [];
  for (const key of GROUP_ORDER) {
    const list = visible.filter((entry) => bucketOf(entry) === key);
    if (list.length) groups.push({ key, items: list });
  }

  els.checklist.innerHTML = groups.length
    ? groups.map((group) => `
        <section class="group group-${group.key}">
          <header class="group-head">
            <h2>${GROUP_LABELS[group.key]}</h2>
            <span class="group-count">${group.items.length}</span>
          </header>
          <ul class="task-list">${group.items.map(taskRow).join('')}</ul>
        </section>`).join('')
    : emptyChecklist();
}

/** Expand every item into dated entries between two day keys (calendar grid). */
function entriesBetween(fromKey, toKey) {
  const map = new Map();
  const push = (key, entry) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(entry);
  };

  for (const item of state.items) {
    if (ui.course !== 'all' && item.courseKey !== ui.course) continue;

    if (!item.repeats) {
      if (item.date >= fromKey && item.date <= toKey) {
        push(item.date, { item, date: item.date, completed: Boolean(item.completed), occurrence: null });
      }
      continue;
    }

    let cursor = item.date > fromKey ? item.date : fromKey;
    while (cursor <= toKey) {
      if (item.repeatUntil && cursor > item.repeatUntil) break;
      if (occursOn(item, cursor)) {
        push(cursor, { item, date: cursor, completed: doneOn(item, cursor), occurrence: cursor });
      }
      cursor = addDays(cursor, 1);
    }
  }

  for (const list of map.values()) list.sort(byDue);
  return map;
}

function renderCalendar() {
  const year = ui.month.getFullYear();
  const month = ui.month.getMonth();
  const monthPrefix = `${year}-${pad(month + 1)}`;

  if (!ui.selectedDay || !ui.selectedDay.startsWith(monthPrefix)) {
    const today = new Date();
    ui.selectedDay = (today.getFullYear() === year && today.getMonth() === month)
      ? dateKey(today)
      : dateKey(new Date(year, month, 1));
  }

  const course = selectedCourse();
  els.calendarEyebrow.textContent = ui.course === 'all' ? 'All classes' : (course?.name ?? 'Calendar');
  els.monthTitle.textContent = fmtMonth.format(ui.month);

  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const cursor = new Date(first);
  cursor.setDate(1 - first.getDay());
  const end = new Date(last);
  end.setDate(last.getDate() + (6 - last.getDay()));

  const byDate = entriesBetween(dateKey(cursor), dateKey(end));
  const todayKey = dateKey(new Date());
  const cells = [];

  while (cursor <= end) {
    const key = dateKey(cursor);
    const list = byDate.get(key) ?? [];
    const shown = list.slice(0, 3);
    const more = list.length - shown.length;

    const chips = shown.map((entry) => `
      <span class="cal-chip${entry.completed ? ' is-done' : ''}${entry.item.kind === 'event' ? ' is-event' : ''}"
            style="--dot:${courseColor(entry.item.courseKey)}" title="${esc(entry.item.title)}">
        <span class="chip-dot"></span><span class="chip-label">${esc(entry.item.title)}</span>
      </span>`).join('');

    const classes = [
      'cal-cell',
      cursor.getMonth() !== month ? 'is-outside' : '',
      key === todayKey ? 'is-today' : '',
      key === ui.selectedDay ? 'is-selected' : '',
    ].filter(Boolean).join(' ');

    cells.push(`
      <div class="${classes}" data-date="${key}" role="button" tabindex="0"
           aria-label="${esc(`Select ${fmtLongDay.format(cursor)}, ${list.length} item${list.length === 1 ? '' : 's'}`)}">
        <div class="cal-cell-top">
          <span class="cal-daynum">${cursor.getDate()}</span>
          ${list.length ? `<span class="cal-count">${list.length}</span>` : ''}
        </div>
        <div class="cal-items">${chips}</div>
        ${more > 0 ? `<span class="cal-more">+${more} more</span>` : ''}
      </div>`);

    cursor.setDate(cursor.getDate() + 1);
  }

  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    .map((day) => `<span>${day}</span>`)
    .join('');

  els.calendar.innerHTML = `
    <div class="cal-weekdays">${weekdays}</div>
    <div class="cal-grid">${cells.join('')}</div>`;

  renderDayPanel(byDate);
}

function renderDayPanel(byDate) {
  const day = parseKey(ui.selectedDay);
  const list = byDate.get(ui.selectedDay) ?? [];
  const countLabel = list.length ? `${list.length} item${list.length === 1 ? '' : 's'}` : 'Free';
  const sameYear = day.getFullYear() === new Date().getFullYear();

  els.dayPanel.innerHTML = `
    <div class="day-panel-head">
      <div>
        <p class="eyebrow">${esc(fmtWeekday.format(day))}</p>
        <h2>${esc(sameYear ? fmtMonthDay.format(day) : fmtMonthDayYear.format(day))}</h2>
      </div>
      <span class="day-count">${countLabel}</span>
    </div>
    <ul class="day-list">
      ${list.length
        ? list.map((entry) => (entry.item.kind === 'task' ? taskRow(entry) : eventRow(entry))).join('')
        : '<li class="day-empty">Nothing due this day.</li>'}
    </ul>
    <button class="btn btn-ghost btn-sm day-add" type="button" data-add-item="${esc(ui.selectedDay)}">＋ Add on this day</button>`;
}

/* ------------------------------------------------------------------ auth */

function showAuthError(message) {
  els.authError.textContent = message;
  els.authError.hidden = false;
}

function setAuthMode(mode) {
  ui.authMode = mode;
  els.authMode.querySelectorAll('button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.mode === mode);
  });
  els.authNameField.hidden = mode !== 'signup';
  els.authSubmit.textContent = mode === 'signup' ? 'Create account' : 'Sign in';
  els.authPassword.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
  els.authError.hidden = true;
}

function adoptWorkspace(data) {
  state.user = data.user ?? null;
  state.items = data.items ?? [];
  state.feeds = data.feeds ?? [];
  state.lastFetch = Date.now();
  state.bootError = '';
  els.authForm.reset();
  els.authError.hidden = true;
  render();
  maybeAutoSync();
}

els.authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const signup = ui.authMode === 'signup';
  const email = els.authEmail.value.trim();
  const password = els.authPassword.value;

  if (!email) return showAuthError('Enter your email address.');
  if (signup && password.length < 8) return showAuthError('Passwords need at least 8 characters.');
  if (!password) return showAuthError('Enter your password.');

  els.authSubmit.disabled = true;
  els.authSubmit.textContent = signup ? 'Creating…' : 'Signing in…';

  try {
    const data = await api(`/api/auth?action=${signup ? 'signup' : 'login'}`, {
      method: 'POST',
      body: JSON.stringify({ email, password, name: els.authName.value.trim() }),
    });
    adoptWorkspace(data);
    toast(signup ? `Welcome, ${data.user.name}.` : `Welcome back, ${data.user.name}.`);
  } catch (err) {
    showAuthError(err.message);
  } finally {
    els.authSubmit.disabled = false;
    els.authSubmit.textContent = signup ? 'Create account' : 'Sign in';
  }
});

els.authMode.addEventListener('click', (event) => {
  const button = event.target.closest('[data-mode]');
  if (button) setAuthMode(button.dataset.mode);
});

els.signoutBtn.addEventListener('click', async () => {
  els.account.open = false;
  try {
    await api('/api/auth?action=logout', { method: 'POST' });
  } catch {
    /* Signing out locally is still the right outcome. */
  }
  state.user = null;
  state.items = [];
  state.feeds = [];
  ui.view = 'checklist';
  ui.course = 'all';
  els.authForm.reset();
  setAuthMode('signin');
  render();
  toast('Signed out.');
});

/* --------------------------------------------------------------- refresh */

async function refresh({ quiet = true } = {}) {
  try {
    const data = await api('/api/session');
    state.user = data.user ?? null;
    state.items = data.items ?? [];
    state.feeds = data.feeds ?? [];
    state.lastFetch = Date.now();
    render();
  } catch (err) {
    if (!quiet) toast(err.message, true);
  }
}

async function maybeAutoSync() {
  if (!state.user || !state.feeds.length || state.syncing) return;
  const last = state.feeds.map((feed) => feed.lastSyncedAt).filter(Boolean).sort().pop();
  if (!last || Date.now() - Date.parse(last) > AUTO_SYNC_AFTER_MS) {
    syncNow({ silent: true });
  }
}

async function syncNow({ silent = false } = {}) {
  if (state.syncing || !state.feeds.length) return;

  state.syncing = true;
  els.syncBtn.classList.add('is-busy');
  renderStatus();

  try {
    const data = await api('/api/feeds?action=sync', { method: 'POST' });
    state.items = data.items ?? [];
    state.feeds = data.feeds ?? [];
    state.lastFetch = Date.now();
    render();
    if (!silent) toast(data.errors?.[0] ?? 'Calendars synced.', Boolean(data.errors?.length));
  } catch (err) {
    toast(err.message, true);
  } finally {
    state.syncing = false;
    els.syncBtn.classList.remove('is-busy');
    render();
  }
}

/* ---------------------------------------------------------------- actions */

async function toggleItem(id, date, completed) {
  const query = date ? `?id=${encodeURIComponent(id)}&date=${encodeURIComponent(date)}` : `?id=${encodeURIComponent(id)}`;
  try {
    const { item } = await api(`/api/items${query}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed }),
    });
    state.items = state.items.map((entry) => (entry.id === item.id ? item : entry));
    render();
  } catch (err) {
    toast(err.message, true);
    render();
  }
}

async function removeItem(id) {
  const item = state.items.find((entry) => entry.id === id);
  if (!item) return;

  const question = item.source === 'canvas'
    ? `Remove “${item.title}”? It stays hidden even after Canvas syncs again.`
    : `Delete “${item.title}”?`;
  if (!window.confirm(question)) return;

  try {
    const result = await api(`/api/items?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    state.items = state.items.filter((entry) => entry.id !== id);
    render();
    toast(result.hidden ? 'Removed — it will not come back after syncing.' : 'Deleted.');
  } catch (err) {
    toast(err.message, true);
  }
}

function fillCourseOptions() {
  const names = [...new Set(state.items.map((item) => item.courseName).filter(Boolean))].sort();
  els.courseOptions.innerHTML = names.map((name) => `<option value="${esc(name)}"></option>`).join('');
}

function openItemDialog(prefillDate) {
  els.itemForm.reset();
  ui.kind = 'task';
  els.kindButtons.forEach((button) => button.classList.toggle('is-active', button.dataset.kind === 'task'));
  els.itemDate.value = prefillDate || dateKey(new Date());
  els.itemTime.value = '';
  els.itemError.hidden = true;
  fillCourseOptions();
  if (ui.course !== 'all') {
    const course = selectedCourse();
    els.itemCourse.value = course?.name ?? '';
  }
  showDialog(els.itemDialog);
  setTimeout(() => els.itemTitle.focus(), 30);
}

els.kindGroup.addEventListener('click', (event) => {
  const button = event.target.closest('[data-kind]');
  if (!button) return;
  ui.kind = button.dataset.kind;
  els.kindButtons.forEach((entry) => entry.classList.toggle('is-active', entry === button));
});

function showItemError(message) {
  els.itemError.textContent = message;
  els.itemError.hidden = false;
}

els.itemForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const title = els.itemTitle.value.trim();
  const date = els.itemDate.value;
  if (!title) return showItemError('Give the item a name.');
  if (!date) return showItemError('Pick a date.');

  let start = null;
  let end = null;
  if (els.itemTime.value) {
    const [hours, minutes] = els.itemTime.value.split(':').map(Number);
    const at = parseKey(date);
    at.setHours(hours, minutes, 0, 0);
    start = at.toISOString();
    if (ui.kind === 'event') end = new Date(at.getTime() + EVENT_LENGTH_MS).toISOString();
  }

  els.itemSave.disabled = true;
  els.itemSave.textContent = 'Saving…';

  try {
    const { item } = await api('/api/items', {
      method: 'POST',
      body: JSON.stringify({
        kind: ui.kind,
        title,
        course: els.itemCourse.value,
        date,
        start,
        end,
        repeats: els.itemRepeat.value || null,
        notes: els.itemNotes.value,
      }),
    });

    state.items.push(item);
    hideDialog(els.itemDialog);
    render();
    toast(item.repeats ? 'Added — it repeats as scheduled.' : 'Added.');
  } catch (err) {
    showItemError(err.message);
  } finally {
    els.itemSave.disabled = false;
    els.itemSave.textContent = 'Add';
  }
});

els.itemCancel.addEventListener('click', () => hideDialog(els.itemDialog));

/* ------------------------------------------------------------------ feeds */

function feedHost(feed) {
  return feed.host || 'calendar';
}

function openFeedsDialog() {
  renderFeedList();
  els.feedError.hidden = true;
  showDialog(els.feedsDialog);
  setTimeout(() => els.feedUrl.focus(), 30);
}

function renderFeedList() {
  if (!state.feeds.length) {
    els.feedList.innerHTML = '<li class="feed-empty">No Canvas calendars connected yet.</li>';
  } else {
    els.feedList.innerHTML = state.feeds.map((feed) => `
      <li class="feed-item">
        <div class="feed-info">
          <p class="feed-name">${esc(feed.name)}</p>
          <p class="feed-meta">${esc(feedHost(feed))} · ${feed.itemCount} item${feed.itemCount === 1 ? '' : 's'}
            · ${feed.lastSyncedAt ? `synced ${relativeTime(feed.lastSyncedAt)}` : 'not synced yet'}</p>
          ${feed.lastError ? `<p class="feed-error">${esc(feed.lastError)}</p>` : ''}
        </div>
        <button class="btn btn-ghost btn-sm" type="button" data-remove-feed="${esc(feed.id)}">Remove</button>
      </li>`).join('');
  }

  const hasSample = state.items.some((item) => item.sample);
  els.sampleBtn.textContent = hasSample ? 'Clear sample tasks' : 'Add sample tasks';
}

els.addFeedForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const url = els.feedUrl.value.trim();
  els.feedError.hidden = true;
  els.addFeedBtn.disabled = true;
  els.addFeedBtn.textContent = 'Connecting…';

  try {
    const result = await api('/api/feeds', { method: 'POST', body: JSON.stringify({ url }) });
    state.items = result.items ?? state.items;
    await refresh();
    els.feedUrl.value = '';
    ui.view = 'checklist';
    ui.course = 'all';
    ui.filter = 'open';
    hideDialog(els.feedsDialog);
    render();
    renderFeedList();
    toast(result.count
      ? `Connected — imported ${result.count} item${result.count === 1 ? '' : 's'}.`
      : 'Connected, but that calendar has no events yet.');
  } catch (err) {
    els.feedError.textContent = err.message;
    els.feedError.hidden = false;
  } finally {
    els.addFeedBtn.disabled = false;
    els.addFeedBtn.textContent = 'Connect';
  }
});

els.feedList.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-remove-feed]');
  if (!button) return;

  const feed = state.feeds.find((entry) => entry.id === button.dataset.removeFeed);
  if (!feed) return;
  if (!window.confirm(`Remove “${feed.name}” and its ${feed.itemCount} item${feed.itemCount === 1 ? '' : 's'} from your account?`)) {
    return;
  }

  try {
    await api(`/api/feeds?id=${encodeURIComponent(feed.id)}`, { method: 'DELETE' });
    await refresh();
    renderFeedList();
    toast('Calendar removed.');
  } catch (err) {
    toast(err.message, true);
  }
});

els.sampleBtn.addEventListener('click', async () => {
  const hasSample = state.items.some((item) => item.sample);
  try {
    const data = hasSample
      ? await api('/api/items?action=sample', { method: 'DELETE' })
      : await api('/api/items?action=sample', { method: 'POST' });
    state.items = data.items ?? state.items;
    hideDialog(els.feedsDialog);
    ui.view = 'checklist';
    ui.course = 'all';
    ui.filter = 'open';
    render();
    toast(hasSample ? 'Sample tasks cleared.' : 'Sample semester added — delete it any time.');
  } catch (err) {
    toast(err.message, true);
  }
});

/* ---------------------------------------------------------------- wiring */

function bindEvents() {
  els.navItems.forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.view = btn.dataset.view;
      render();
    });
  });

  els.filters.forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.filter = btn.dataset.filter;
      els.filters.forEach((other) => other.classList.toggle('is-active', other === btn));
      renderChecklist();
    });
  });

  els.search.addEventListener('input', () => {
    ui.query = els.search.value;
    if (state.items.length) renderChecklist();
  });

  els.classList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-course]');
    if (!button) return;
    ui.course = button.dataset.course;
    render();
  });

  document.addEventListener('change', (event) => {
    const checkbox = event.target.closest('.task-check');
    if (!checkbox) return;
    toggleItem(checkbox.dataset.id, checkbox.dataset.date || null, checkbox.checked);
  });

  document.addEventListener('click', (event) => {
    const add = event.target.closest('[data-add-item]');
    if (add) {
      openItemDialog(add.dataset.addItem || null);
      return;
    }

    const remove = event.target.closest('[data-remove-item]');
    if (remove) removeItem(remove.dataset.removeItem);

    const feeds = event.target.closest('[data-open-feeds]');
    if (feeds) openFeedsDialog();
  });

  els.syncBtn.addEventListener('click', () => syncNow());
  els.feedsBtn.addEventListener('click', openFeedsDialog);

  const shiftMonth = (delta) => {
    ui.month = new Date(ui.month.getFullYear(), ui.month.getMonth() + delta, 1);
    const today = new Date();
    ui.selectedDay = (today.getFullYear() === ui.month.getFullYear() && today.getMonth() === ui.month.getMonth())
      ? dateKey(today)
      : dateKey(ui.month);
    renderCalendar();
  };

  els.prevMonth.addEventListener('click', () => shiftMonth(-1));
  els.nextMonth.addEventListener('click', () => shiftMonth(1));
  els.todayBtn.addEventListener('click', () => {
    const today = new Date();
    ui.month = new Date(today.getFullYear(), today.getMonth(), 1);
    ui.selectedDay = dateKey(today);
    renderCalendar();
  });

  els.calendar.addEventListener('click', (event) => {
    const cell = event.target.closest('.cal-cell');
    if (!cell) return;
    ui.selectedDay = cell.dataset.date;
    renderCalendar();
  });

  els.calendar.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.classList.contains('cal-cell')) {
      event.preventDefault();
      ui.selectedDay = event.target.dataset.date;
      renderCalendar();
    }
  });

  els.feedsDialog.addEventListener('click', (event) => {
    if (event.target === els.feedsDialog) hideDialog(els.feedsDialog);
  });

  document.addEventListener('click', (event) => {
    if (els.account.open && !event.target.closest('.account')) els.account.open = false;
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.user && Date.now() - state.lastFetch > REFRESH_AFTER_MS) {
      refresh();
    }
  });

  // Trust the server again after a reconnect, not the stale tab.
  window.addEventListener('online', () => refresh());
}

async function boot() {
  bindEvents();
  setAuthMode('signin');
  render();

  try {
    const data = await api('/api/session');
    state.user = data.user ?? null;
    state.items = data.items ?? [];
    state.feeds = data.feeds ?? [];
    state.lastFetch = Date.now();
  } catch (err) {
    state.bootError = err.message;
  }

  render();
  maybeAutoSync();
  setInterval(renderStatus, 60_000);
}

boot();
