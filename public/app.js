const PALETTE = ['#8b8cff', '#52d6a3', '#f3a4c6', '#f5c26b', '#6fb7ff', '#c49bff', '#ffa07a', '#5fd6cf'];
const DAY_MS = 86_400_000;
const AUTO_SYNC_AFTER_MS = 10 * 60 * 1000;
const STORAGE_KEY = 'canvas-checklist.v1';
const DEMO_FEED_ID = 'f_demo';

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

const els = {
  statusDot: document.querySelector('#status-dot'),
  syncStatus: document.querySelector('#sync-status'),
  syncBtn: document.querySelector('#sync-btn'),
  feedsBtn: document.querySelector('#feeds-btn'),
  navItems: [...document.querySelectorAll('.nav-item')],
  navOpenCount: document.querySelector('#nav-open-count'),
  classList: document.querySelector('#class-list'),
  sidebarSummary: document.querySelector('#sidebar-summary'),
  welcome: document.querySelector('#welcome-view'),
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
  dialog: document.querySelector('#feeds-dialog'),
  addFeedForm: document.querySelector('#add-feed-form'),
  feedUrl: document.querySelector('#feed-url'),
  feedError: document.querySelector('#feed-error'),
  addFeedBtn: document.querySelector('#add-feed-btn'),
  feedList: document.querySelector('#feed-list'),
  demoBtn: document.querySelector('#demo-btn'),
  welcomeDemo: document.querySelector('#welcome-demo'),
  toast: document.querySelector('#toast'),
};

let state = { feeds: [], items: [], lastSync: null };

/* ------------------------------------------------------------------ utils */

const pad = (n) => String(n).padStart(2, '0');

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d);
}

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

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

const ui = {
  view: 'checklist',
  course: 'all',
  filter: 'open',
  query: '',
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  selectedDay: dateKey(new Date()),
  syncing: false,
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status}).`);
  return data;
}

function toast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.classList.toggle('is-error', isError);
  els.toast.classList.add('is-visible');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => els.toast.classList.remove('is-visible'), 4600);
}

/* ---------------------------------------------------------------- storage */

function loadState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object') return { feeds: [], items: [], lastSync: null };
    return {
      feeds: Array.isArray(parsed.feeds)
        ? parsed.feeds.filter((feed) => feed && feed.id && typeof feed.url === 'string' && feed.url)
        : [],
      items: Array.isArray(parsed.items)
        ? parsed.items.filter((item) => item && item.id && item.feedId)
        : [],
      lastSync: typeof parsed.lastSync === 'string' ? parsed.lastSync : null,
    };
  } catch {
    return { feeds: [], items: [], lastSync: null };
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    toast('Could not save to this browser — storage may be full or disabled.', true);
  }
}

function feedHost(feed) {
  if (feed.demo) return 'sample data';
  try {
    return new URL(feed.url).host;
  } catch {
    return 'calendar';
  }
}

/* ------------------------------------------------------------- demo data */

function dueAt(offsetDays, hour = 23, minute = 59) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, minute, 0, 0);
  return date;
}

const DEMO_DEFINITIONS = [
  { n: 1, course: 'CS 222', title: 'Problem Set 4: Greedy Algorithms', offset: -3, completed: true, description: 'Submit proof write-ups for problems 1–4 as a single PDF.' },
  { n: 2, course: 'BIO 110', title: 'Lab Report: Photosynthesis', offset: -2, timed: [23, 59] },
  { n: 3, course: 'BIO 110', title: 'Reading: Chapter 12 — Cellular Respiration', offset: -1, completed: true },
  { n: 4, course: 'CS 222', title: 'Problem Set 5: Dynamic Programming', offset: 0 },
  { n: 5, course: 'ENGL 205', title: 'Essay 2 Outline', offset: 0, timed: [23, 59] },
  { n: 6, course: 'CS 222', title: 'Midterm Project Proposal', offset: 3, timed: [17, 0] },
  { n: 7, course: 'ENGL 205', title: 'Read Beloved, Chapters 1–6', offset: 2 },
  { n: 8, course: 'ENGL 205', title: 'Discussion Post: Symbolism in Part One', offset: 4, timed: [9, 0] },
  { n: 9, course: 'BIO 110', title: 'Lab Quiz 3', offset: 5 },
  { n: 10, course: 'HIST 140', title: 'Primary Source Analysis', offset: 6 },
  { n: 11, course: 'HIST 140', title: 'Final Essay Draft', offset: 12 },
];

const DEMO_EVENTS = [
  { n: 1, course: 'HIST 140', title: 'Study Group — Library Room 204', offset: 2, timed: [18, 0], duration: 120 },
  { n: 2, course: 'CS 222', title: 'Office Hours — Prof. Lin', offset: 1, timed: [15, 0], duration: 60 },
];

function buildDemoItems() {
  const items = [];

  for (const def of DEMO_DEFINITIONS) {
    const when = dueAt(def.offset, def.timed?.[0] ?? 23, def.timed?.[1] ?? 59);
    const allDay = !def.timed;
    items.push({
      id: `${DEMO_FEED_ID}:demo-assignment-${def.n}`,
      uid: `demo-assignment-${def.n}`,
      feedId: DEMO_FEED_ID,
      title: def.title,
      courseKey: def.course.toLowerCase(),
      courseName: def.course,
      allDay,
      date: dateKey(when),
      start: allDay ? null : when.toISOString(),
      end: null,
      description: def.description ?? '',
      url: null,
      isAssignment: true,
      completed: Boolean(def.completed),
      completedAt: def.completed ? new Date().toISOString() : null,
    });
  }

  for (const def of DEMO_EVENTS) {
    const when = dueAt(def.offset, def.timed[0], def.timed[1]);
    items.push({
      id: `${DEMO_FEED_ID}:demo-event-${def.n}`,
      uid: `demo-event-${def.n}`,
      feedId: DEMO_FEED_ID,
      title: def.title,
      courseKey: def.course.toLowerCase(),
      courseName: def.course,
      allDay: false,
      date: dateKey(when),
      start: when.toISOString(),
      end: new Date(when.getTime() + def.duration * 60_000).toISOString(),
      description: '',
      url: null,
      isAssignment: false,
      completed: false,
      completedAt: null,
    });
  }

  return items;
}

/* ------------------------------------------------------------ assignments */

function dueMs(item) {
  if (item.allDay && item.date) {
    const date = parseKey(item.date);
    date.setHours(23, 59, 59, 999);
    return date.getTime();
  }
  if (item.start) {
    const time = Date.parse(item.start);
    return Number.isNaN(time) ? null : time;
  }
  return null;
}

function isOverdue(item) {
  if (item.completed) return false;
  const ms = dueMs(item);
  return ms !== null && ms < Date.now();
}

function formatDue(item) {
  if (!item.allDay && item.start) {
    const date = new Date(item.start);
    return `${fmtDate(date)} · ${fmtTime.format(date)}`;
  }
  if (item.date) return fmtDate(parseKey(item.date));
  return 'No due date';
}

function eventTime(item) {
  if (!item.start) return 'All day';
  const start = new Date(item.start);
  if (!item.end) return fmtTime.format(start);
  return `${fmtTime.format(start)} – ${fmtTime.format(new Date(item.end))}`;
}

function bucketOf(item) {
  if (item.completed) return 'done';
  const ms = dueMs(item);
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
  return am === bm ? a.title.localeCompare(b.title) : am - bm;
}

function courseColor(key) {
  let hash = 0;
  for (const ch of String(key)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

function courseSummaries() {
  const map = new Map();
  for (const item of state.items) {
    if (!item.isAssignment) continue;
    let course = map.get(item.courseKey);
    if (!course) {
      course = { key: item.courseKey, name: item.courseName, total: 0, done: 0, open: 0, overdue: 0 };
      map.set(item.courseKey, course);
    }
    course.total += 1;
    if (item.completed) course.done += 1;
    else {
      course.open += 1;
      if (isOverdue(item)) course.overdue += 1;
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function selectedCourse() {
  return courseSummaries().find((course) => course.key === ui.course) ?? null;
}

function itemCount(feedId) {
  return state.items.filter((item) => item.feedId === feedId).length;
}

/* --------------------------------------------------------------- rendering */

function render() {
  const hasFeeds = state.feeds.length > 0;
  const hasRealFeeds = state.feeds.some((feed) => !feed.demo);

  els.welcome.hidden = hasFeeds;
  els.checklistView.hidden = !hasFeeds || ui.view !== 'checklist';
  els.calendarView.hidden = !hasFeeds || ui.view !== 'calendar';
  els.navItems.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.view === ui.view));
  els.syncBtn.disabled = !hasRealFeeds || ui.syncing;

  renderSidebar();
  renderStatus();

  if (!hasFeeds) return;
  if (ui.view === 'checklist') renderChecklist();
  else renderCalendar();
}

function renderStatus() {
  els.statusDot.className = 'status-dot';
  els.syncStatus.removeAttribute('title');

  if (!state.feeds.length) {
    els.statusDot.classList.add('is-idle');
    els.syncStatus.textContent = 'No calendar connected';
    return;
  }
  if (ui.syncing) {
    els.syncStatus.textContent = 'Syncing…';
    return;
  }
  if (!state.feeds.some((feed) => !feed.demo)) {
    els.statusDot.classList.add('is-ok');
    els.syncStatus.textContent = 'Sample data loaded';
    return;
  }

  const broken = state.feeds.find((feed) => feed.lastError);
  if (broken) {
    els.statusDot.classList.add('is-error');
    els.syncStatus.textContent = 'Sync problem';
    els.syncStatus.title = broken.lastError;
    return;
  }

  els.statusDot.classList.add('is-ok');
  els.syncStatus.textContent = `Synced ${relativeTime(state.lastSync)}`;
}

function renderSidebar() {
  const courses = courseSummaries();
  if (ui.course !== 'all' && !courses.some((course) => course.key === ui.course)) {
    ui.course = 'all';
  }

  const openTotal = state.items.filter((item) => item.isAssignment && !item.completed).length;
  els.navOpenCount.textContent = String(openTotal);

  if (!state.feeds.length) {
    els.classList.innerHTML = '<p class="side-empty">Connect a Canvas calendar to see your classes here.</p>';
    els.sidebarSummary.innerHTML = '';
    return;
  }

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
    : `${html}<p class="side-empty">No assignments found in this feed yet.</p>`;

  const assignments = state.items.filter((item) => item.isAssignment);
  const done = assignments.filter((item) => item.completed).length;
  const overdue = assignments.filter(isOverdue).length;
  els.sidebarSummary.innerHTML = `
    <div class="stat${overdue ? ' is-overdue' : ''}"><span>${overdue}</span><small>Overdue</small></div>
    <div class="stat"><span>${openTotal}</span><small>Open</small></div>
    <div class="stat"><span>${done}</span><small>Done</small></div>`;
}

function taskRow(item) {
  const overdue = isOverdue(item);
  const note = (item.description || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return `
    <li class="task${item.completed ? ' is-done' : ''}">
      <label class="task-main">
        <input type="checkbox" class="task-check" data-id="${esc(item.id)}"
               ${item.completed ? 'checked' : ''}
               aria-label="Mark “${esc(item.title)}” ${item.completed ? 'not done' : 'done'}">
        <span class="task-text">
          <span class="task-title">${esc(item.title)}</span>
          <span class="task-meta">
            <span class="course-chip" style="--dot:${courseColor(item.courseKey)}"><i></i>${esc(item.courseName)}</span>
            <span class="due-chip${overdue ? ' is-overdue' : ''}">${overdue ? 'Overdue · ' : ''}${esc(formatDue(item))}</span>
          </span>
          ${note ? `<span class="task-note">${esc(note)}</span>` : ''}
        </span>
      </label>
      ${item.url
        ? `<a class="task-link" href="${esc(item.url)}" target="_blank" rel="noreferrer noopener"
              title="Open in Canvas" aria-label="Open “${esc(item.title)}” in Canvas">↗</a>`
        : ''}
    </li>`;
}

function eventRow(item) {
  return `
    <li class="task task-event">
      <span class="event-glyph" aria-hidden="true">◷</span>
      <span class="task-text">
        <span class="task-title">${esc(item.title)}</span>
        <span class="task-meta">
          <span class="course-chip" style="--dot:${courseColor(item.courseKey)}"><i></i>${esc(item.courseName)}</span>
          <span class="due-chip">${esc(eventTime(item))}</span>
        </span>
      </span>
    </li>`;
}

function emptyChecklist() {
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
  const anyAssignments = state.items.some((item) => item.isAssignment);
  return `
    <div class="checklist-empty">
      <span class="empty-mark" aria-hidden="true">${anyAssignments ? '🎉' : '☁'}</span>
      <h2>${anyAssignments ? 'All caught up' : 'No assignments yet'}</h2>
      <p>${anyAssignments
        ? 'Every assignment in this view is checked off. New work from Canvas will show up after the next sync.'
        : 'This calendar feed has no assignments yet. Try syncing again after adding work in Canvas.'}</p>
    </div>`;
}

function renderChecklist() {
  const course = selectedCourse();
  const scope = state.items.filter(
    (item) => item.isAssignment && (ui.course === 'all' || item.courseKey === ui.course),
  );
  const done = scope.filter((item) => item.completed).length;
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
      <p class="progress-title">${scope.length ? `${done} of ${scope.length} done` : 'No assignments yet'}</p>
      <p class="progress-sub">${scope.length
        ? (overdue ? `<span class="danger">${overdue} overdue</span> · ${open} open` : `${open} open`)
        : 'Sync Canvas to fill this in'}</p>
    </div>`;

  const query = ui.query.trim().toLowerCase();
  const visible = scope
    .filter((item) => {
      if (query && !`${item.title} ${item.courseName}`.toLowerCase().includes(query)) return false;
      if (ui.filter === 'open') return !item.completed;
      if (ui.filter === 'done') return item.completed;
      return true;
    })
    .sort(byDue);

  const groups = [];
  for (const key of GROUP_ORDER) {
    const items = visible.filter((item) => bucketOf(item) === key);
    if (items.length) groups.push({ key, items });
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

  const byDate = new Map();
  for (const item of state.items) {
    if (ui.course !== 'all' && item.courseKey !== ui.course) continue;
    if (!item.date) continue;
    if (!byDate.has(item.date)) byDate.set(item.date, []);
    byDate.get(item.date).push(item);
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

  const todayKey = dateKey(new Date());
  const cells = [];

  while (cursor <= end) {
    const key = dateKey(cursor);
    const list = (byDate.get(key) ?? []).slice().sort(byDue);
    const shown = list.slice(0, 3);
    const more = list.length - shown.length;

    const chips = shown.map((item) => `
      <span class="cal-chip${item.completed ? ' is-done' : ''}${item.isAssignment ? '' : ' is-event'}"
            style="--dot:${courseColor(item.courseKey)}" title="${esc(item.title)}">
        <span class="chip-dot"></span><span class="chip-label">${esc(item.title)}</span>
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
  const list = (byDate.get(ui.selectedDay) ?? []).slice().sort(byDue);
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
        ? list.map((item) => (item.isAssignment ? taskRow(item) : eventRow(item))).join('')
        : '<li class="day-empty">Nothing due this day.</li>'}
    </ul>`;
}

/* ------------------------------------------------------------------ sync */

/** Replace a feed's items, preserving checkmarks on assignments that still exist. */
function applyFeedItems(feed, items) {
  const previous = new Map(
    state.items.filter((item) => item.feedId === feed.id).map((item) => [item.id, item]),
  );
  const merged = items.map((item) => {
    const before = previous.get(item.id);
    return before ? { ...item, completed: before.completed, completedAt: before.completedAt } : item;
  });

  state.items = state.items.filter((item) => item.feedId !== feed.id).concat(merged);
  return merged.length;
}

async function refreshFeed(feed) {
  const result = await api('/api/feed', {
    method: 'POST',
    body: JSON.stringify({ url: feed.url, feedId: feed.id }),
  });
  if (!result || !Array.isArray(result.items)) {
    throw new Error('That feed returned an unexpected response.');
  }

  const count = applyFeedItems(feed, result.items);
  feed.name = result.name || feed.name || feedHost(feed);
  feed.lastSyncedAt = new Date().toISOString();
  feed.lastError = null;
  return count;
}

async function syncNow({ silent = false } = {}) {
  if (ui.syncing) return;
  const realFeeds = state.feeds.filter((feed) => !feed.demo);
  if (!realFeeds.length) {
    if (!state.feeds.length) openFeedsDialog();
    return;
  }

  ui.syncing = true;
  els.syncBtn.classList.add('is-busy');
  renderStatus();

  const failures = [];
  try {
    for (const feed of realFeeds) {
      try {
        await refreshFeed(feed);
      } catch (err) {
        feed.lastError = err.message;
        failures.push(err.message);
      }
    }
    state.lastSync = new Date().toISOString();
    saveState();
    render();
    if (!silent) toast(failures[0] ?? 'Calendars synced.', failures.length > 0);
  } finally {
    ui.syncing = false;
    els.syncBtn.classList.remove('is-busy');
    render();
  }
}

function toggleItem(id, completed) {
  const item = state.items.find((entry) => entry.id === id);
  if (!item || item.completed === completed) return;

  item.completed = completed;
  item.completedAt = completed ? new Date().toISOString() : null;
  saveState();
  render();
}

function loadDemo() {
  const now = new Date().toISOString();
  let feed = state.feeds.find((entry) => entry.id === DEMO_FEED_ID);
  if (!feed) {
    feed = {
      id: DEMO_FEED_ID,
      url: 'demo://sample-semester',
      name: 'Sample semester',
      addedAt: now,
      lastSyncedAt: now,
      lastError: null,
      demo: true,
    };
    state.feeds.push(feed);
  }

  const previous = new Map(
    state.items.filter((item) => item.feedId === DEMO_FEED_ID).map((item) => [item.id, item]),
  );
  const items = buildDemoItems().map((item) => {
    const before = previous.get(item.id);
    return before ? { ...item, completed: before.completed, completedAt: before.completedAt } : item;
  });

  state.items = state.items.filter((item) => item.feedId !== DEMO_FEED_ID).concat(items);
  feed.lastSyncedAt = now;
  feed.lastError = null;
  saveState();

  ui.view = 'checklist';
  ui.course = 'all';
  ui.filter = 'open';
  closeFeedsDialog();
  render();
  renderFeedList();
  toast('Sample semester loaded — try checking something off.');
}

function removeFeed(id) {
  const feed = state.feeds.find((entry) => entry.id === id);
  if (!feed) return;
  const count = itemCount(feed.id);
  if (!window.confirm(`Remove “${feed.name}” and its ${count} item${count === 1 ? '' : 's'} from this browser?`)) {
    return;
  }

  state.feeds = state.feeds.filter((entry) => entry.id !== feed.id);
  state.items = state.items.filter((item) => item.feedId !== feed.id);
  if (ui.course !== 'all' && !courseSummaries().some((course) => course.key === ui.course)) {
    ui.course = 'all';
  }
  saveState();
  render();
  renderFeedList();
  toast('Calendar removed.');
}

/* ------------------------------------------------------------------ dialog */

function openFeedsDialog() {
  renderFeedList();
  els.feedError.hidden = true;
  if (typeof els.dialog.showModal === 'function') els.dialog.showModal();
  else els.dialog.setAttribute('open', '');
  setTimeout(() => els.feedUrl.focus(), 30);
}

function closeFeedsDialog() {
  if (typeof els.dialog.close === 'function') els.dialog.close();
  else els.dialog.removeAttribute('open');
}

function renderFeedList() {
  if (!state.feeds.length) {
    els.feedList.innerHTML = '<li class="feed-empty">No calendars connected yet.</li>';
    return;
  }

  els.feedList.innerHTML = state.feeds.map((feed) => {
    const count = itemCount(feed.id);
    return `
      <li class="feed-item">
        <div class="feed-info">
          <p class="feed-name">${esc(feed.name)}${feed.demo ? ' <span class="tag">sample</span>' : ''}</p>
          <p class="feed-meta">${esc(feedHost(feed))} · ${count} item${count === 1 ? '' : 's'}
            · ${feed.lastSyncedAt ? `synced ${relativeTime(feed.lastSyncedAt)}` : 'not synced yet'}</p>
          ${feed.lastError ? `<p class="feed-error">${esc(feed.lastError)}</p>` : ''}
        </div>
        <button class="btn btn-ghost btn-sm" type="button" data-remove-feed="${esc(feed.id)}">Remove</button>
      </li>`;
  }).join('');
}

/* ------------------------------------------------------------------- wiring */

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
    if (state.feeds.length) renderChecklist();
  });

  els.classList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-course]');
    if (!button) return;
    ui.course = button.dataset.course;
    render();
  });

  // One listener covers both the checklist and the calendar's day panel.
  document.addEventListener('change', (event) => {
    const checkbox = event.target.closest('.task-check');
    if (checkbox) toggleItem(checkbox.dataset.id, checkbox.checked);
  });

  els.syncBtn.addEventListener('click', () => syncNow());
  els.feedsBtn.addEventListener('click', openFeedsDialog);
  document.querySelectorAll('[data-open-feeds]').forEach((button) => {
    button.addEventListener('click', openFeedsDialog);
  });

  els.addFeedForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const url = els.feedUrl.value.trim();
    els.feedError.hidden = true;
    els.addFeedBtn.disabled = true;
    els.addFeedBtn.textContent = 'Connecting…';

    try {
      const feedId = `f_${Math.random().toString(36).slice(2, 10)}`;
      const result = await api('/api/feed', {
        method: 'POST',
        body: JSON.stringify({ url, feedId }),
      });

      if (state.feeds.some((feed) => !feed.demo && feed.url === result.url)) {
        throw new Error('That calendar feed is already connected.');
      }

      const now = new Date().toISOString();
      const feed = {
        id: feedId,
        url: result.url,
        name: result.name || feedHost({ url: result.url }),
        addedAt: now,
        lastSyncedAt: now,
        lastError: null,
      };
      state.feeds.push(feed);
      applyFeedItems(feed, result.items);
      state.lastSync = now;
      saveState();

      els.feedUrl.value = '';
      ui.view = 'checklist';
      ui.course = 'all';
      ui.filter = 'open';
      closeFeedsDialog();
      render();
      renderFeedList();
      toast(result.items.length
        ? `Connected — imported ${result.items.length} item${result.items.length === 1 ? '' : 's'}.`
        : 'Connected, but that calendar has no events yet.');
    } catch (err) {
      els.feedError.textContent = err.message;
      els.feedError.hidden = false;
    } finally {
      els.addFeedBtn.disabled = false;
      els.addFeedBtn.textContent = 'Connect';
    }
  });

  els.feedList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-feed]');
    if (button) removeFeed(button.dataset.removeFeed);
  });

  els.demoBtn.addEventListener('click', loadDemo);
  els.welcomeDemo.addEventListener('click', loadDemo);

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

  els.dialog.addEventListener('click', (event) => {
    if (event.target === els.dialog) closeFeedsDialog();
  });

  // Keep tabs in sync when localStorage changes elsewhere.
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    state = loadState();
    render();
  });
}

function init() {
  bindEvents();
  state = loadState();
  render();

  const hasRealFeeds = state.feeds.some((feed) => !feed.demo);
  const lastSyncMs = state.lastSync ? Date.parse(state.lastSync) : 0;
  if (hasRealFeeds && Date.now() - lastSyncMs > AUTO_SYNC_AFTER_MS) {
    syncNow({ silent: true });
  }

  setInterval(renderStatus, 60_000);
}

init();
