/* =========================================================================
   ROUTINI FAMILY — app.js  (v0.1.0)
   Single-file app logic, same philosophy as Routini Baby:
   vanilla JS, no framework, localStorage persistence, Capacitor iOS shell.

   Sections:
     1. Utils (escaping, ids, date/time)
     2. Pure logic (ICS parsing, recurrence, busy/free, auto-scheduling)
     3. State + persistence
     4. Rendering (tabs: Today / Lists / Baby / Family)
     5. Modals + onboarding
     6. Boot + harness exports
   ========================================================================= */

'use strict';

/* ------------------------------------------------------------------ */
/* 1. UTILS                                                            */
/* ------------------------------------------------------------------ */

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function uid() {
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

var PALETTE = ['#5B8DEF', '#F2795C', '#4FB286', '#B67CDE', '#E8A33D', '#4CBFD6', '#E36FA0', '#8A9B68'];

var MEMBER_TYPES = { adult: 'Adult', child: 'Child', baby: 'Baby' };

function pad2(n) { return (n < 10 ? '0' : '') + n; }

/** minutes-since-midnight -> "H:MM" (24h). Guards out-of-range input. */
function minsToTime(mins) {
  mins = Math.round(Number(mins) || 0);
  if (mins < 0) mins = 0;
  if (mins > 1439) mins = 1439;
  var h = Math.floor(mins / 60), m = mins % 60;
  return h + ':' + pad2(m);
}

/** "HH:MM" -> minutes since midnight. Returns null for junk. */
function timeToMins(str) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(str || '').trim());
  if (!m) return null;
  var h = parseInt(m[1], 10), mm = parseInt(m[2], 10);
  if (h > 23 || mm > 59) return null;
  return h * 60 + mm;
}

function fmtDateKey(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function dateFromKey(key) {
  var p = String(key).split('-');
  return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
}

function addDays(d, n) {
  var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

function todayKey() { return fmtDateKey(new Date()); }

function humanDate(key) {
  var d = dateFromKey(key);
  var t = todayKey();
  if (key === t) return 'Today';
  if (key === fmtDateKey(addDays(new Date(), 1))) return 'Tomorrow';
  if (key === fmtDateKey(addDays(new Date(), -1))) return 'Yesterday';
  var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return days[d.getDay()] + ' ' + d.getDate() + ' ' + months[d.getMonth()];
}

/* ------------------------------------------------------------------ */
/* 2. PURE LOGIC — ICS parsing, recurrence, free/busy, auto-schedule   */
/* ------------------------------------------------------------------ */

/**
 * Parse an ICS datetime value.
 *   "20260705"           -> local date, allDay
 *   "20260705T140000"    -> local time
 *   "20260705T140000Z"   -> UTC, converted to local
 * Returns { date: Date, allDay: bool } or null.
 */
function parseICSDate(val) {
  var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(val || '').trim());
  if (!m) return null;
  var y = +m[1], mo = +m[2] - 1, d = +m[3];
  if (!m[4]) return { date: new Date(y, mo, d), allDay: true };
  var h = +m[4], mi = +m[5], s = +(m[6] || 0);
  if (m[7] === 'Z') return { date: new Date(Date.UTC(y, mo, d, h, mi, s)), allDay: false };
  return { date: new Date(y, mo, d, h, mi, s), allDay: false };
}

/** Unfold ICS folded lines (RFC 5545: continuation lines start with space/tab). */
function unfoldICS(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
}

/**
 * Parse ICS text into raw event descriptors:
 * [{ title, start: Date, end: Date, allDay, rrule: {freq, interval, byday[], until: Date|null, count|null} | null }]
 */
function parseICS(text) {
  var lines = unfoldICS(text).split('\n');
  var events = [];
  var cur = null;
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (/^BEGIN:VEVENT/i.test(line)) { cur = {}; continue; }
    if (/^END:VEVENT/i.test(line)) {
      if (cur && cur.start) {
        if (!cur.end) {
          cur.end = cur.allDay
            ? new Date(cur.start.getTime() + 24 * 60 * 60000)
            : new Date(cur.start.getTime() + 60 * 60000);
        }
        cur.title = cur.title || '(untitled)';
        cur.rrule = cur.rrule || null;
        events.push(cur);
      }
      cur = null; continue;
    }
    if (!cur) continue;
    var idx = line.indexOf(':');
    if (idx < 0) continue;
    var keyPart = line.slice(0, idx);
    var val = line.slice(idx + 1);
    var key = keyPart.split(';')[0].toUpperCase();
    if (key === 'SUMMARY') {
      cur.title = val.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/g, ' ').replace(/\\\\/g, '\\');
    } else if (key === 'DTSTART') {
      var ps = parseICSDate(val);
      if (ps) { cur.start = ps.date; cur.allDay = ps.allDay; }
    } else if (key === 'DTEND') {
      var pe = parseICSDate(val);
      if (pe) cur.end = pe.date;
    } else if (key === 'RRULE') {
      cur.rrule = parseRRule(val);
    }
  }
  return events;
}

var BYDAY_MAP = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function parseRRule(val) {
  var rule = { freq: null, interval: 1, byday: [], until: null, count: null };
  String(val).split(';').forEach(function (part) {
    var kv = part.split('=');
    var k = (kv[0] || '').toUpperCase(), v = kv[1] || '';
    if (k === 'FREQ') rule.freq = v.toUpperCase();
    else if (k === 'INTERVAL') rule.interval = Math.max(1, parseInt(v, 10) || 1);
    else if (k === 'BYDAY') rule.byday = v.split(',').map(function (d) { return BYDAY_MAP[d.trim().toUpperCase()]; }).filter(function (d) { return d != null; });
    else if (k === 'UNTIL') { var u = parseICSDate(v); if (u) rule.until = u.date; }
    else if (k === 'COUNT') rule.count = parseInt(v, 10) || null;
  });
  if (rule.freq !== 'DAILY' && rule.freq !== 'WEEKLY') return null; // unsupported freq -> single occurrence
  return rule;
}

/**
 * Expand parsed ICS events into per-day blocks inside [windowStart, windowEnd] (Date, inclusive days):
 * [{ date: 'YYYY-MM-DD', start: mins, end: mins, title, allDay }]
 * Multi-day timed events are clipped to each day they touch.
 */
function expandEvents(parsed, windowStart, windowEnd) {
  var out = [];
  var winStartMs = new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate()).getTime();
  var winEndMs = new Date(windowEnd.getFullYear(), windowEnd.getMonth(), windowEnd.getDate(), 23, 59, 59).getTime();

  parsed.forEach(function (ev) {
    var durMs = Math.max(0, ev.end.getTime() - ev.start.getTime());
    var occurrences = [];
    if (!ev.rrule) {
      occurrences.push(ev.start);
    } else {
      var r = ev.rrule;
      var cursor = new Date(ev.start.getTime());
      var count = 0;
      var guard = 0;
      while (cursor.getTime() <= winEndMs && guard++ < 1000) {
        if (r.until && cursor.getTime() > r.until.getTime()) break;
        if (r.count && count >= r.count) break;
        var include = true;
        if (r.freq === 'WEEKLY' && r.byday.length) include = r.byday.indexOf(cursor.getDay()) >= 0;
        if (include) {
          count++;
          if (cursor.getTime() + durMs >= winStartMs) occurrences.push(new Date(cursor.getTime()));
        }
        if (r.freq === 'DAILY') {
          cursor.setDate(cursor.getDate() + r.interval);
        } else { // WEEKLY: step day by day; interval applied when wrapping past the start weekday
          if (r.byday.length) {
            cursor.setDate(cursor.getDate() + 1);
            if (cursor.getDay() === ev.start.getDay() && r.interval > 1) cursor.setDate(cursor.getDate() + (r.interval - 1) * 7);
          } else {
            cursor.setDate(cursor.getDate() + 7 * r.interval);
          }
        }
      }
    }

    occurrences.forEach(function (occStart) {
      var occEnd = new Date(occStart.getTime() + durMs);
      // split across days
      var dayCursor = new Date(occStart.getFullYear(), occStart.getMonth(), occStart.getDate());
      var safety = 0;
      while (dayCursor.getTime() < occEnd.getTime() && safety++ < 60) {
        var dayEndMs = dayCursor.getTime() + 24 * 60 * 60000;
        var segStartMs = Math.max(occStart.getTime(), dayCursor.getTime());
        var segEndMs = Math.min(occEnd.getTime(), dayEndMs);
        if (segEndMs > segStartMs && segEndMs > winStartMs && segStartMs < winEndMs + 1000) {
          var startMins = Math.round((segStartMs - dayCursor.getTime()) / 60000);
          var endMins = Math.round((segEndMs - dayCursor.getTime()) / 60000);
          if (endMins > 1439 || endMins === 0) endMins = ev.allDay ? 1439 : Math.min(1439, endMins || 1439);
          out.push({
            date: fmtDateKey(dayCursor),
            start: ev.allDay ? 0 : startMins,
            end: ev.allDay ? 1439 : Math.max(startMins + 5, endMins),
            title: ev.title,
            allDay: !!ev.allDay
          });
        }
        dayCursor = new Date(dayEndMs);
      }
    });
  });
  return out.filter(function (b) {
    var t = dateFromKey(b.date).getTime();
    return t >= winStartMs && t <= winEndMs;
  });
}

/** Merge overlapping/adjacent busy blocks [{start,end}] -> sorted merged copy. */
function mergeBusy(blocks) {
  var sorted = blocks.slice().sort(function (a, b) { return a.start - b.start; });
  var out = [];
  sorted.forEach(function (b) {
    var last = out[out.length - 1];
    if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
    else out.push({ start: b.start, end: b.end });
  });
  return out;
}

/**
 * Find the first free slot of `duration` minutes between dayStart and dayEnd,
 * given busy blocks. Returns {start, end} in minutes or null.
 */
function findFreeSlot(busy, dayStart, dayEnd, duration) {
  var merged = mergeBusy(busy);
  var cursor = dayStart;
  for (var i = 0; i < merged.length; i++) {
    if (merged[i].end <= cursor) continue;
    if (merged[i].start - cursor >= duration) return { start: cursor, end: cursor + duration };
    cursor = Math.max(cursor, merged[i].end);
  }
  if (dayEnd - cursor >= duration) return { start: cursor, end: cursor + duration };
  return null;
}

/** Project the baby schedule template onto a date -> pseudo events. */
function projectBabySchedule(babyItems, babyMemberId, dateKey) {
  var labels = { nap: 'Nap', feed: 'Feed', bedtime: 'Bedtime' };
  return (babyItems || []).map(function (it) {
    var end = it.type === 'feed' ? it.start + 30 : (it.type === 'bedtime' ? Math.min(1439, it.start + 30) : it.end);
    return {
      id: 'baby-' + it.id + '-' + dateKey,
      memberId: babyMemberId,
      title: labels[it.type] || it.type,
      date: dateKey,
      start: it.start,
      end: Math.max(it.start + 10, end || it.start + 30),
      source: 'baby',
      allDay: false
    };
  });
}

/* ------------------------------------------------------------------ */
/* 3. STATE + PERSISTENCE                                              */
/* ------------------------------------------------------------------ */

var STORE_KEY = 'routini.family.v1';

var state = null;      // null until onboarded
var viewDate = todayKey();
var activeTab = 'today';
var activeListId = null;

function defaultLists() {
  return [
    { id: uid(), name: 'Groceries', icon: '🛒', items: [] },   // 🛒
    { id: uid(), name: 'To-Do', icon: '✅', items: [] }              // ✅
  ];
}

function newState(householdName, members) {
  return {
    version: 1,
    household: { name: householdName, members: members },
    events: [],                      // {id, memberId, title, date, start, end, source, allDay}
    lists: defaultLists(),
    baby: { items: [] }              // daily template: {id, type, start, end}
  };
}

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* storage full/unavailable */ }
}

function load() {
  try {
    var raw = localStorage.getItem(STORE_KEY);
    if (raw) state = JSON.parse(raw);
  } catch (e) { state = null; }
}

function babyMember() {
  if (!state) return null;
  for (var i = 0; i < state.household.members.length; i++) {
    if (state.household.members[i].type === 'baby') return state.household.members[i];
  }
  return null;
}

function memberById(id) {
  if (!state) return null;
  for (var i = 0; i < state.household.members.length; i++) {
    if (state.household.members[i].id === id) return state.household.members[i];
  }
  return null;
}

/** All events for a member on a date, including projected baby schedule. */
function eventsFor(memberId, dateKey) {
  var evs = state.events.filter(function (e) { return e.memberId === memberId && e.date === dateKey; });
  var bm = babyMember();
  if (bm && bm.id === memberId) evs = evs.concat(projectBabySchedule(state.baby.items, bm.id, dateKey));
  return evs.sort(function (a, b) { return a.start - b.start; });
}

function sampleState() {
  var m1 = { id: uid(), name: 'Jess', type: 'adult', color: PALETTE[0], icsUrl: '' };
  var m2 = { id: uid(), name: 'Sam', type: 'adult', color: PALETTE[1], icsUrl: '' };
  var m3 = { id: uid(), name: 'Ivy', type: 'baby', color: PALETTE[2], icsUrl: '' };
  var s = newState('The Burtons', [m1, m2, m3]);
  var t = todayKey();
  var tm = fmtDateKey(addDays(new Date(), 1));
  s.events = [
    { id: uid(), memberId: m1.id, title: 'Team stand-up', date: t, start: 9 * 60, end: 9 * 60 + 30, source: 'manual', allDay: false },
    { id: uid(), memberId: m1.id, title: 'Client review', date: t, start: 13 * 60, end: 14 * 60 + 30, source: 'manual', allDay: false },
    { id: uid(), memberId: m2.id, title: 'Gym', date: t, start: 6 * 60 + 30, end: 7 * 60 + 30, source: 'manual', allDay: false },
    { id: uid(), memberId: m2.id, title: 'Site visit', date: t, start: 10 * 60, end: 12 * 60, source: 'manual', allDay: false },
    { id: uid(), memberId: m2.id, title: 'School pickup', date: t, start: 15 * 60, end: 15 * 60 + 45, source: 'manual', allDay: false },
    { id: uid(), memberId: m1.id, title: 'Swim class (Ivy)', date: tm, start: 9 * 60 + 30, end: 10 * 60 + 30, source: 'manual', allDay: false }
  ];
  s.baby.items = [
    { id: uid(), type: 'feed', start: 7 * 60, end: 7 * 60 + 30 },
    { id: uid(), type: 'nap', start: 9 * 60 + 30, end: 10 * 60 + 45 },
    { id: uid(), type: 'feed', start: 11 * 60 + 30, end: 12 * 60 },
    { id: uid(), type: 'nap', start: 13 * 60 + 30, end: 15 * 60 },
    { id: uid(), type: 'bedtime', start: 19 * 60, end: 19 * 60 + 30 }
  ];
  s.lists[0].items = [
    { id: uid(), text: 'Milk', done: false, assigneeId: null, due: null },
    { id: uid(), text: 'Nappies size 4', done: false, assigneeId: m2.id, due: null },
    { id: uid(), text: 'Bananas', done: true, assigneeId: null, due: null }
  ];
  s.lists[1].items = [
    { id: uid(), text: 'Book dentist check-up', done: false, assigneeId: m1.id, due: null, durationMins: 30 },
    { id: uid(), text: 'Car service booking', done: false, assigneeId: m2.id, due: null, durationMins: 30 },
    { id: uid(), text: 'Renew house insurance', done: false, assigneeId: null, due: null, durationMins: 45 }
  ];
  return s;
}

/* ------------------------------------------------------------------ */
/* 4. RENDERING                                                        */
/* ------------------------------------------------------------------ */

var DAY_START = 6 * 60;    // timeline default window 06:00–22:00 (auto-extends)
var DAY_END = 22 * 60;
var PPM = 1.05;            // pixels per minute

function $(sel) { return document.querySelector(sel); }

function render() {
  var app = $('#app');
  if (!app) return;
  if (!state) { renderOnboarding(app); return; }
  var hasBaby = !!babyMember();
  if (activeTab === 'baby' && !hasBaby) activeTab = 'today';
  if (!activeListId && state.lists.length) activeListId = state.lists[0].id;

  var body = '';
  if (activeTab === 'today') body = renderToday();
  else if (activeTab === 'lists') body = renderLists();
  else if (activeTab === 'baby') body = renderBaby();
  else body = renderFamily();

  app.innerHTML =
    '<div class="shell">' +
      '<main class="view" id="view">' + body + '</main>' +
      renderTabBar(hasBaby) +
    '</div>' +
    '<div id="modal-root"></div>';

  bindView();
}

function renderTabBar(hasBaby) {
  var tabs = [
    { id: 'today', label: 'Today', icon: '📅' },       // 📅
    { id: 'lists', label: 'Lists', icon: '📝' }        // 📝
  ];
  if (hasBaby) tabs.push({ id: 'baby', label: 'Baby', icon: '🍼' }); // 🍼
  tabs.push({ id: 'family', label: 'Family', icon: '👥' });          // 👥
  return '<nav class="tabbar">' + tabs.map(function (t) {
    return '<button class="tab' + (activeTab === t.id ? ' active' : '') + '" data-tab="' + t.id + '">' +
      '<span class="tab-icon">' + t.icon + '</span><span>' + t.label + '</span></button>';
  }).join('') + '</nav>';
}

/* ---- TODAY -------------------------------------------------------- */

function memberStatus(member, dateKey) {
  if (dateKey !== todayKey()) return '';
  var now = new Date();
  var nowMins = now.getHours() * 60 + now.getMinutes();
  var busy = mergeBusy(eventsFor(member.id, dateKey).filter(function (e) { return !e.allDay; })
    .map(function (e) { return { start: e.start, end: e.end }; }));
  for (var i = 0; i < busy.length; i++) {
    if (nowMins >= busy[i].start && nowMins < busy[i].end) {
      return '<span class="status busy">Busy · free ' + minsToTime(busy[i].end) + '</span>';
    }
    if (busy[i].start > nowMins) {
      return '<span class="status free">Free · until ' + minsToTime(busy[i].start) + '</span>';
    }
  }
  return '<span class="status free">Free</span>';
}

function renderToday() {
  var members = state.household.members;
  var dayStart = DAY_START, dayEnd = DAY_END;
  members.forEach(function (m) {
    eventsFor(m.id, viewDate).forEach(function (e) {
      if (e.allDay) return;
      if (e.start < dayStart) dayStart = Math.max(0, Math.floor(e.start / 60) * 60);
      if (e.end > dayEnd) dayEnd = Math.min(1440, Math.ceil(e.end / 60) * 60);
    });
  });
  var totalPx = (dayEnd - dayStart) * PPM;

  var hourMarks = '';
  for (var h = dayStart / 60; h <= dayEnd / 60; h++) {
    var top = (h * 60 - dayStart) * PPM;
    hourMarks += '<div class="hour-line" style="top:' + top + 'px"></div>' +
      '<div class="hour-label" style="top:' + (top - 8) + 'px">' + h + ':00</div>';
  }

  var nowLine = '';
  if (viewDate === todayKey()) {
    var now = new Date();
    var nowMins = now.getHours() * 60 + now.getMinutes();
    if (nowMins >= dayStart && nowMins <= dayEnd) {
      nowLine = '<div class="now-line" style="top:' + ((nowMins - dayStart) * PPM) + 'px"></div>';
    }
  }

  var cols = members.map(function (m) {
    var evs = eventsFor(m.id, viewDate);
    var allDay = evs.filter(function (e) { return e.allDay; });
    var timed = evs.filter(function (e) { return !e.allDay; });
    var blocks = timed.map(function (e) {
      var top = Math.max(0, (e.start - dayStart) * PPM);
      var height = Math.max(26, (Math.min(e.end, dayEnd) - Math.max(e.start, dayStart)) * PPM);
      var cls = 'event-block src-' + e.source;
      return '<div class="' + cls + '" data-event="' + esc(e.id) + '" style="top:' + top + 'px;height:' + height +
        'px;--mc:' + esc(m.color) + '">' +
        '<div class="ev-title">' + esc(e.title) + '</div>' +
        '<div class="ev-time">' + minsToTime(e.start) + '–' + minsToTime(e.end) + '</div></div>';
    }).join('');
    var allDayChips = allDay.map(function (e) {
      return '<div class="allday-chip" data-event="' + esc(e.id) + '" style="--mc:' + esc(m.color) + '">' + esc(e.title) + '</div>';
    }).join('');
    return '<div class="member-col">' +
      '<div class="member-head" style="--mc:' + esc(m.color) + '">' +
        '<div class="avatar">' + esc(m.name.charAt(0).toUpperCase()) + '</div>' +
        '<div class="member-meta"><div class="member-name">' + esc(m.name) + '</div>' + memberStatus(m, viewDate) + '</div>' +
      '</div>' +
      '<div class="allday-row">' + allDayChips + '</div>' +
      '<div class="col-track" style="height:' + totalPx + 'px" data-member="' + esc(m.id) + '">' + blocks + '</div>' +
    '</div>';
  }).join('');

  return '' +
    '<header class="day-header">' +
      '<button class="icon-btn" id="prev-day">‹</button>' +
      '<div class="day-title" id="goto-today"><strong>' + esc(humanDate(viewDate)) + '</strong>' +
        (humanDate(viewDate) !== viewDate ? '<span class="day-sub">' + esc(viewDate) + '</span>' : '') + '</div>' +
      '<button class="icon-btn" id="next-day">›</button>' +
    '</header>' +
    '<div class="timeline-wrap">' +
      '<div class="timeline">' +
        '<div class="hours-gutter" style="height:' + totalPx + 'px">' + hourMarks + nowLine + '</div>' +
        '<div class="cols">' + cols + '</div>' +
      '</div>' +
    '</div>' +
    '<button class="fab" id="add-event">+</button>';
}

/* ---- LISTS -------------------------------------------------------- */

function renderLists() {
  var tabs = state.lists.map(function (l) {
    return '<button class="pill' + (l.id === activeListId ? ' active' : '') + '" data-list="' + esc(l.id) + '">' +
      esc(l.icon ? l.icon + ' ' : '') + esc(l.name) + '</button>';
  }).join('') + '<button class="pill ghost" id="new-list">+ New list</button>';

  var list = null;
  for (var i = 0; i < state.lists.length; i++) if (state.lists[i].id === activeListId) list = state.lists[i];
  if (!list) list = state.lists[0];

  var itemsHtml = (list ? list.items : []).map(function (it) {
    var assignee = it.assigneeId ? memberById(it.assigneeId) : null;
    var dueTxt = it.due ? '<span class="due-chip">📅 ' + esc(humanDate(it.due.date)) + ' ' + minsToTime(it.due.start) + '</span>' : '';
    return '<div class="list-item' + (it.done ? ' done' : '') + '" data-item="' + esc(it.id) + '">' +
      '<button class="check" data-toggle="' + esc(it.id) + '">' + (it.done ? '✓' : '') + '</button>' +
      '<div class="item-body"><div class="item-text">' + esc(it.text) + '</div>' +
        '<div class="item-meta">' + dueTxt + '</div></div>' +
      '<button class="assign-chip" data-assign="' + esc(it.id) + '" style="--mc:' + esc(assignee ? assignee.color : '#c8c8d0') + '">' +
        (assignee ? esc(assignee.name.charAt(0).toUpperCase()) : '+') + '</button>' +
      (!it.done ? '<button class="mini-btn" data-slot="' + esc(it.id) + '" title="Find a free slot">⚡</button>' : '') +
      '<button class="mini-btn danger" data-del-item="' + esc(it.id) + '">×</button>' +
    '</div>';
  }).join('');

  return '' +
    '<header class="page-header"><h1>Shared lists</h1><p>Everyone in ' + esc(state.household.name) + ' sees these.</p></header>' +
    '<div class="pill-row">' + tabs + '</div>' +
    '<div class="card list-card">' +
      (itemsHtml || '<div class="empty">Nothing here yet — add the first item below.</div>') +
      '<form class="add-row" id="add-item-form">' +
        '<input type="text" id="new-item-text" placeholder="Add to ' + esc(list ? list.name : 'list') + '…" maxlength="120" autocomplete="off">' +
        '<button type="submit" class="btn primary">Add</button>' +
      '</form>' +
    '</div>' +
    '<p class="hint">⚡ finds the assignee’s next free calendar slot and books it in — like Motion, but for the family.</p>';
}

/* ---- BABY --------------------------------------------------------- */

function renderBaby() {
  var bm = babyMember();
  var rows = state.baby.items.slice().sort(function (a, b) { return a.start - b.start; }).map(function (it) {
    return '<div class="baby-row" data-baby-item="' + esc(it.id) + '">' +
      '<select data-baby-type="' + esc(it.id) + '">' +
        ['nap', 'feed', 'bedtime'].map(function (t) {
          return '<option value="' + t + '"' + (it.type === t ? ' selected' : '') + '>' + t.charAt(0).toUpperCase() + t.slice(1) + '</option>';
        }).join('') +
      '</select>' +
      '<input type="time" value="' + pad2(Math.floor(it.start / 60)) + ':' + pad2(it.start % 60) + '" data-baby-start="' + esc(it.id) + '">' +
      (it.type === 'nap'
        ? '<span class="to">to</span><input type="time" value="' + pad2(Math.floor(it.end / 60)) + ':' + pad2(it.end % 60) + '" data-baby-end="' + esc(it.id) + '">'
        : '<span class="to muted">—</span>') +
      '<button class="mini-btn danger" data-del-baby="' + esc(it.id) + '">×</button>' +
    '</div>';
  }).join('');

  return '' +
    '<header class="page-header"><h1>' + esc(bm.name) + '’s day</h1>' +
      '<p>Naps, feeds and bedtime show automatically on the family timeline.</p></header>' +
    '<div class="card">' +
      (rows || '<div class="empty">No schedule yet — add a nap or feed below.</div>') +
      '<div class="row-gap">' +
        '<button class="btn" id="add-baby-item">+ Add nap / feed</button>' +
      '</div>' +
    '</div>' +
    '<div class="card note-card">' +
      '<h3>🍼 Routini Baby stays in charge</h3>' +
      '<p>Routini Baby remains the source of truth for the schedule engine. Direct sync between the two apps ' +
      '(via a shared iOS App Group) is on the roadmap — for now, mirror the schedule here and it will appear ' +
      'in everyone’s family view.</p>' +
      '<button class="btn ghost" id="baby-sync-info">How syncing will work</button>' +
    '</div>';
}

/* ---- FAMILY ------------------------------------------------------- */

function renderFamily() {
  var members = state.household.members.map(function (m) {
    return '<div class="card member-card" style="--mc:' + esc(m.color) + '">' +
      '<div class="avatar big">' + esc(m.name.charAt(0).toUpperCase()) + '</div>' +
      '<div class="member-meta">' +
        '<div class="member-name">' + esc(m.name) + '</div>' +
        '<div class="member-type">' + esc(MEMBER_TYPES[m.type] || m.type) + (m.icsUrl ? ' · 🔗 calendar linked' : '') + '</div>' +
      '</div>' +
      '<div class="member-actions">' +
        '<button class="btn small" data-cal="' + esc(m.id) + '">Calendar feed</button>' +
        '<button class="btn small" data-edit-member="' + esc(m.id) + '">Edit</button>' +
        '<button class="btn small danger" data-del-member="' + esc(m.id) + '">Remove</button>' +
      '</div>' +
    '</div>';
  }).join('');

  return '' +
    '<header class="page-header"><h1>' + esc(state.household.name) + '</h1>' +
      '<p>Your household. Everyone shares the calendar and lists.</p></header>' +
    members +
    '<button class="btn primary wide" id="add-member">+ Add family member</button>' +
    '<div class="card note-card">' +
      '<h3>📡 Connecting calendars</h3>' +
      '<p>Each person can link their Apple, Google or Outlook calendar with a private ICS feed URL — tap ' +
      '<em>Calendar feed</em> on their card. Full one-tap OAuth sign-in and true multi-device cloud sync are ' +
      'the next milestones (see the roadmap in the repo).</p>' +
    '</div>' +
    '<div class="card note-card danger-zone">' +
      '<h3>Data</h3>' +
      '<p>Everything is stored on this device.</p>' +
      '<button class="btn ghost" id="export-data">Export data (JSON)</button> ' +
      '<button class="btn ghost danger" id="reset-data">Reset app</button>' +
    '</div>';
}

/* ---- EVENT BINDING ------------------------------------------------ */

function bindView() {
  document.querySelectorAll('[data-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () { activeTab = btn.getAttribute('data-tab'); render(); });
  });

  var prev = $('#prev-day'), next = $('#next-day'), goToday = $('#goto-today');
  if (prev) prev.addEventListener('click', function () { viewDate = fmtDateKey(addDays(dateFromKey(viewDate), -1)); render(); });
  if (next) next.addEventListener('click', function () { viewDate = fmtDateKey(addDays(dateFromKey(viewDate), 1)); render(); });
  if (goToday) goToday.addEventListener('click', function () { viewDate = todayKey(); render(); });

  var addEv = $('#add-event');
  if (addEv) addEv.addEventListener('click', function () { openEventModal(null); });

  document.querySelectorAll('[data-event]').forEach(function (el) {
    el.addEventListener('click', function () { openEventDetails(el.getAttribute('data-event')); });
  });

  // Lists
  document.querySelectorAll('[data-list]').forEach(function (btn) {
    btn.addEventListener('click', function () { activeListId = btn.getAttribute('data-list'); render(); });
  });
  var newList = $('#new-list');
  if (newList) newList.addEventListener('click', openNewListModal);
  var addItemForm = $('#add-item-form');
  if (addItemForm) addItemForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var input = $('#new-item-text');
    var text = (input.value || '').trim();
    if (!text) return;
    var list = state.lists.filter(function (l) { return l.id === activeListId; })[0];
    if (list) { list.items.push({ id: uid(), text: text, done: false, assigneeId: null, due: null, durationMins: 30 }); save(); render(); }
  });
  document.querySelectorAll('[data-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      forEachListItem(btn.getAttribute('data-toggle'), function (it) { it.done = !it.done; });
      save(); render();
    });
  });
  document.querySelectorAll('[data-del-item]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-del-item');
      state.lists.forEach(function (l) { l.items = l.items.filter(function (it) { return it.id !== id; }); });
      save(); render();
    });
  });
  document.querySelectorAll('[data-assign]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      forEachListItem(btn.getAttribute('data-assign'), function (it) {
        var ids = state.household.members.map(function (m) { return m.id; });
        if (!it.assigneeId) it.assigneeId = ids[0];
        else {
          var idx = ids.indexOf(it.assigneeId);
          it.assigneeId = (idx === ids.length - 1) ? null : ids[idx + 1];
        }
      });
      save(); render();
    });
  });
  document.querySelectorAll('[data-slot]').forEach(function (btn) {
    btn.addEventListener('click', function () { autoScheduleItem(btn.getAttribute('data-slot')); });
  });

  // Baby
  var addBaby = $('#add-baby-item');
  if (addBaby) addBaby.addEventListener('click', function () {
    state.baby.items.push({ id: uid(), type: 'nap', start: 9 * 60 + 30, end: 10 * 60 + 30 });
    save(); render();
  });
  document.querySelectorAll('[data-del-baby]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-del-baby');
      state.baby.items = state.baby.items.filter(function (it) { return it.id !== id; });
      save(); render();
    });
  });
  document.querySelectorAll('[data-baby-type]').forEach(function (sel) {
    sel.addEventListener('change', function () {
      forEachBabyItem(sel.getAttribute('data-baby-type'), function (it) {
        it.type = sel.value;
        if (it.type !== 'nap') it.end = it.start + 30;
      });
      save(); render();
    });
  });
  document.querySelectorAll('[data-baby-start]').forEach(function (inp) {
    inp.addEventListener('change', function () {
      var mins = timeToMins(inp.value);
      if (mins == null) return;
      forEachBabyItem(inp.getAttribute('data-baby-start'), function (it) {
        var dur = Math.max(10, it.end - it.start);
        it.start = mins; it.end = Math.min(1439, mins + dur);
      });
      save(); render();
    });
  });
  document.querySelectorAll('[data-baby-end]').forEach(function (inp) {
    inp.addEventListener('change', function () {
      var mins = timeToMins(inp.value);
      if (mins == null) return;
      forEachBabyItem(inp.getAttribute('data-baby-end'), function (it) {
        if (mins > it.start) it.end = mins;
      });
      save(); render();
    });
  });
  var babyInfo = $('#baby-sync-info');
  if (babyInfo) babyInfo.addEventListener('click', function () {
    openModal('How Routini Baby sync will work',
      '<p>Both apps will join a shared iOS <strong>App Group</strong>, giving them a small shared storage container on the device.</p>' +
      '<ol><li>Routini Baby writes today’s computed schedule (naps, feeds, bedtime) into the shared container after every change.</li>' +
      '<li>Routini Family reads it on launch and whenever it returns to the foreground — no accounts, no server, fully private.</li>' +
      '<li>When family cloud sync ships, the baby schedule piggybacks on it so other family members’ phones see it too.</li></ol>' +
      '<p>Until then, the mirror schedule you set here behaves identically on the timeline.</p>',
      [{ label: 'Got it', primary: true }]);
  });

  // Family
  var addMember = $('#add-member');
  if (addMember) addMember.addEventListener('click', function () { openMemberModal(null); });
  document.querySelectorAll('[data-edit-member]').forEach(function (btn) {
    btn.addEventListener('click', function () { openMemberModal(btn.getAttribute('data-edit-member')); });
  });
  document.querySelectorAll('[data-del-member]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var m = memberById(btn.getAttribute('data-del-member'));
      if (!m) return;
      openModal('Remove ' + esc(m.name) + '?',
        '<p>Their events and list assignments will also be removed. This can’t be undone.</p>',
        [
          { label: 'Cancel' },
          { label: 'Remove', danger: true, onClick: function () {
              state.household.members = state.household.members.filter(function (x) { return x.id !== m.id; });
              state.events = state.events.filter(function (e) { return e.memberId !== m.id; });
              state.lists.forEach(function (l) { l.items.forEach(function (it) { if (it.assigneeId === m.id) it.assigneeId = null; }); });
              save(); render();
            } }
        ]);
    });
  });
  document.querySelectorAll('[data-cal]').forEach(function (btn) {
    btn.addEventListener('click', function () { openCalendarModal(btn.getAttribute('data-cal')); });
  });
  var exportBtn = $('#export-data');
  if (exportBtn) exportBtn.addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'routini-family-export.json';
    a.click();
  });
  var resetBtn = $('#reset-data');
  if (resetBtn) resetBtn.addEventListener('click', function () {
    openModal('Reset Routini Family?', '<p>All household data on this device will be deleted.</p>',
      [{ label: 'Cancel' }, { label: 'Reset', danger: true, onClick: function () {
        localStorage.removeItem(STORE_KEY); state = null; activeTab = 'today'; render();
      } }]);
  });
}

function forEachListItem(id, fn) {
  state.lists.forEach(function (l) { l.items.forEach(function (it) { if (it.id === id) fn(it); }); });
}
function forEachBabyItem(id, fn) {
  state.baby.items.forEach(function (it) { if (it.id === id) fn(it); });
}

/* ---- AUTO-SCHEDULE (Motion-style) --------------------------------- */

function autoScheduleItem(itemId) {
  var item = null, listName = '';
  state.lists.forEach(function (l) { l.items.forEach(function (it) { if (it.id === itemId) { item = it; listName = l.name; } }); });
  if (!item) return;
  var assignee = item.assigneeId ? memberById(item.assigneeId) : null;
  if (!assignee) {
    assignee = state.household.members.filter(function (m) { return m.type === 'adult'; })[0] || state.household.members[0];
    if (assignee) item.assigneeId = assignee.id;
  }
  if (!assignee) return;
  var duration = item.durationMins || 30;
  var now = new Date();
  var nowMins = now.getHours() * 60 + now.getMinutes();

  for (var d = 0; d < 7; d++) {
    var dateKey = fmtDateKey(addDays(new Date(), d));
    var busy = eventsFor(assignee.id, dateKey).filter(function (e) { return !e.allDay; })
      .map(function (e) { return { start: e.start, end: e.end }; });
    var windowStart = d === 0 ? Math.max(8 * 60, Math.ceil(nowMins / 15) * 15) : 8 * 60;
    var slot = findFreeSlot(busy, windowStart, 18 * 60, duration);
    if (slot) {
      var ev = { id: uid(), memberId: assignee.id, title: item.text, date: dateKey, start: slot.start, end: slot.end, source: 'task', allDay: false };
      state.events.push(ev);
      item.due = { date: dateKey, start: slot.start, eventId: ev.id };
      save(); render();
      openModal('Scheduled ⚡',
        '<p><strong>' + esc(item.text) + '</strong> is booked into ' + esc(assignee.name) + '’s next free slot:</p>' +
        '<p class="slot-result">' + esc(humanDate(dateKey)) + ' · ' + minsToTime(slot.start) + '–' + minsToTime(slot.end) + '</p>',
        [{ label: 'Nice', primary: true }]);
      return;
    }
  }
  openModal('No free slot found', '<p>' + esc(assignee.name) + ' has no free ' + duration + '-minute gap (8:00–18:00) in the next 7 days.</p>',
    [{ label: 'OK', primary: true }]);
}

/* ------------------------------------------------------------------ */
/* 5. MODALS + ONBOARDING                                              */
/* ------------------------------------------------------------------ */

function closeModal() {
  var root = $('#modal-root');
  if (root) root.innerHTML = '';
}

/**
 * openModal(title, bodyHTML, actions)
 * actions: [{label, primary?, danger?, onClick?, keepOpen?}]
 */
function openModal(title, bodyHTML, actions, onOpen) {
  var root = $('#modal-root');
  if (!root) return;
  root.innerHTML =
    '<div class="overlay" id="overlay">' +
      '<div class="sheet" role="dialog" aria-label="' + esc(title) + '">' +
        '<h2>' + title + '</h2>' +
        '<div class="sheet-body">' + bodyHTML + '</div>' +
        '<div class="sheet-actions">' + (actions || []).map(function (a, i) {
          return '<button class="btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : '') + '" data-action="' + i + '">' + esc(a.label) + '</button>';
        }).join('') + '</div>' +
      '</div>' +
    '</div>';
  var overlay = $('#overlay');
  overlay.addEventListener('click', function (e) { if (e.target === overlay) closeModal(); });
  (actions || []).forEach(function (a, i) {
    root.querySelector('[data-action="' + i + '"]').addEventListener('click', function () {
      var keep = false;
      if (a.onClick) keep = a.onClick() === false;
      if (!keep && !a.keepOpen) closeModal();
    });
  });
  if (onOpen) onOpen(root);
}

/* ---- event add/edit ---- */

function openEventModal(existing) {
  var members = state.household.members;
  var ev = existing || { title: '', memberId: members[0] ? members[0].id : null, date: viewDate, start: 9 * 60, end: 10 * 60 };
  var memberOpts = members.map(function (m) {
    return '<option value="' + esc(m.id) + '"' + (m.id === ev.memberId ? ' selected' : '') + '>' + esc(m.name) + '</option>';
  }).join('');
  var body =
    '<label>What<input type="text" id="ev-title" maxlength="80" value="' + esc(ev.title) + '" placeholder="e.g. Swimming lesson"></label>' +
    '<label>Who<select id="ev-member">' + memberOpts + '</select></label>' +
    '<label>Date<input type="date" id="ev-date" value="' + esc(ev.date) + '"></label>' +
    '<div class="two-col">' +
      '<label>From<input type="time" id="ev-start" value="' + pad2(Math.floor(ev.start / 60)) + ':' + pad2(ev.start % 60) + '"></label>' +
      '<label>To<input type="time" id="ev-end" value="' + pad2(Math.floor(ev.end / 60)) + ':' + pad2(ev.end % 60) + '"></label>' +
    '</div>';
  openModal(existing ? 'Edit event' : 'New event', body, [
    { label: 'Cancel' },
    { label: existing ? 'Save' : 'Add', primary: true, onClick: function () {
        var title = ($('#ev-title').value || '').trim();
        var memberId = $('#ev-member').value;
        var date = $('#ev-date').value;
        var start = timeToMins($('#ev-start').value);
        var end = timeToMins($('#ev-end').value);
        if (!title || !date || start == null || end == null || end <= start) return false;
        if (existing) {
          existing.title = title; existing.memberId = memberId; existing.date = date; existing.start = start; existing.end = end;
        } else {
          state.events.push({ id: uid(), memberId: memberId, title: title, date: date, start: start, end: end, source: 'manual', allDay: false });
        }
        viewDate = date; save(); render();
      } }
  ]);
}

function openEventDetails(eventId) {
  if (/^baby-/.test(eventId)) {
    activeTab = 'baby'; render(); return;
  }
  var ev = state.events.filter(function (e) { return e.id === eventId; })[0];
  if (!ev) return;
  var m = memberById(ev.memberId);
  if (ev.source === 'ics') {
    openModal(esc(ev.title),
      '<p>' + esc(m ? m.name : '') + ' · ' + esc(humanDate(ev.date)) + ' · ' + minsToTime(ev.start) + '–' + minsToTime(ev.end) + '</p>' +
      '<p class="hint">Imported from a linked calendar — edit it in the source calendar and re-import.</p>',
      [{ label: 'Close', primary: true }]);
    return;
  }
  openModal(esc(ev.title),
    '<p>' + esc(m ? m.name : '') + ' · ' + esc(humanDate(ev.date)) + ' · ' + minsToTime(ev.start) + '–' + minsToTime(ev.end) + '</p>',
    [
      { label: 'Delete', danger: true, onClick: function () {
          state.events = state.events.filter(function (e) { return e.id !== ev.id; });
          state.lists.forEach(function (l) { l.items.forEach(function (it) { if (it.due && it.due.eventId === ev.id) it.due = null; }); });
          save(); render();
        } },
      { label: 'Edit', onClick: function () { openEventModal(ev); return false; } },
      { label: 'Close', primary: true }
    ]);
}

/* ---- member add/edit ---- */

function openMemberModal(memberId) {
  var m = memberId ? memberById(memberId) : null;
  var typeOpts = Object.keys(MEMBER_TYPES).map(function (t) {
    return '<option value="' + t + '"' + (m && m.type === t ? ' selected' : '') + '>' + MEMBER_TYPES[t] + '</option>';
  }).join('');
  openModal(m ? 'Edit ' + esc(m.name) : 'Add family member',
    '<label>Name<input type="text" id="mem-name" maxlength="40" value="' + esc(m ? m.name : '') + '" placeholder="e.g. Sam"></label>' +
    '<label>Type<select id="mem-type">' + typeOpts + '</select></label>',
    [
      { label: 'Cancel' },
      { label: m ? 'Save' : 'Add', primary: true, onClick: function () {
          var name = ($('#mem-name').value || '').trim();
          var type = $('#mem-type').value;
          if (!name) return false;
          if (m) { m.name = name; m.type = type; }
          else {
            state.household.members.push({
              id: uid(), name: name, type: type,
              color: PALETTE[state.household.members.length % PALETTE.length], icsUrl: ''
            });
          }
          save(); render();
        } }
    ]);
}

/* ---- new list ---- */

function openNewListModal() {
  openModal('New shared list',
    '<label>Name<input type="text" id="list-name" maxlength="40" placeholder="e.g. Holiday packing"></label>',
    [
      { label: 'Cancel' },
      { label: 'Create', primary: true, onClick: function () {
          var name = ($('#list-name').value || '').trim();
          if (!name) return false;
          var l = { id: uid(), name: name, icon: '📋', items: [] };
          state.lists.push(l); activeListId = l.id; save(); render();
        } }
    ]);
}

/* ---- calendar (ICS) linking ---- */

function openCalendarModal(memberId) {
  var m = memberById(memberId);
  if (!m) return;
  var body =
    '<p class="hint">Paste a <strong>private ICS feed URL</strong> from Apple Calendar (public calendar link), Google Calendar ' +
    '(Settings → Secret address in iCal format) or Outlook (Publish calendar → ICS). Or paste the raw .ics text below.</p>' +
    '<label>Feed URL<input type="url" id="ics-url" placeholder="https://…/basic.ics" value="' + esc(m.icsUrl || '') + '"></label>' +
    '<label>…or paste ICS text<textarea id="ics-text" rows="5" placeholder="BEGIN:VCALENDAR…"></textarea></label>' +
    '<div id="ics-status" class="hint"></div>';
  openModal('Link ' + esc(m.name) + '’s calendar', body, [
    { label: 'Cancel' },
    { label: 'Import', primary: true, keepOpen: true, onClick: function () {
        var url = ($('#ics-url').value || '').trim();
        var text = ($('#ics-text').value || '').trim();
        var status = $('#ics-status');
        if (text) { importICSText(m, text, url); return; }
        if (!url) { status.textContent = 'Enter a feed URL or paste ICS text.'; return false; }
        status.textContent = 'Fetching…';
        fetchICS(url).then(function (icsText) {
          importICSText(m, icsText, url);
        }).catch(function (err) {
          status.textContent = 'Couldn’t fetch the feed (' + (err && err.message ? err.message : 'network/CORS') +
            '). In the iOS app this works natively; in the browser preview, paste the ICS text instead.';
        });
        return false;
      } }
  ]);
}

/** Fetch ICS via Capacitor native HTTP when available (no CORS), else fetch(). */
function fetchICS(url) {
  var cap = (typeof window !== 'undefined') && window.Capacitor;
  if (cap && cap.Plugins && cap.Plugins.CapacitorHttp) {
    return cap.Plugins.CapacitorHttp.get({ url: url }).then(function (res) {
      if (res.status >= 200 && res.status < 300) return String(res.data);
      throw new Error('HTTP ' + res.status);
    });
  }
  return fetch(url).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.text();
  });
}

function importICSText(member, icsText, url) {
  var parsed = parseICS(icsText);
  if (!parsed.length) {
    var status = $('#ics-status');
    if (status) status.textContent = 'No events found in that ICS data.';
    return;
  }
  var win0 = addDays(new Date(), -7), win1 = addDays(new Date(), 60);
  var blocks = expandEvents(parsed, win0, win1);
  // replace previous imports for this member
  state.events = state.events.filter(function (e) { return !(e.memberId === member.id && e.source === 'ics'); });
  blocks.forEach(function (b) {
    state.events.push({ id: uid(), memberId: member.id, title: b.title, date: b.date, start: b.start, end: b.end, source: 'ics', allDay: b.allDay });
  });
  member.icsUrl = url || member.icsUrl || '';
  save();
  closeModal();
  activeTab = 'today';
  render();
  openModal('Calendar linked 🎉',
    '<p>Imported <strong>' + blocks.length + '</strong> event' + (blocks.length === 1 ? '' : 's') + ' (last 7 → next 60 days) for ' + esc(member.name) + '.</p>',
    [{ label: 'Great', primary: true }]);
}

/* ---- onboarding ---- */

function renderOnboarding(app) {
  app.innerHTML =
    '<div class="onboarding">' +
      '<div class="ob-hero"><div class="ob-logo">🏡</div>' +
        '<h1>Routini <span>Family</span></h1>' +
        '<p>One dashboard for the whole household — who’s busy, who’s free, what needs doing, and when the baby sleeps.</p>' +
      '</div>' +
      '<div class="card">' +
        '<label>Household name<input type="text" id="ob-name" maxlength="40" placeholder="e.g. The Burtons" value="Our Family"></label>' +
        '<div class="ob-members-label">Who’s in the house? <span class="hint-inline">(you can change this any time)</span></div>' +
        '<div id="ob-members"></div>' +
        '<button class="btn ghost" id="ob-add">+ Add another person</button>' +
      '</div>' +
      '<button class="btn primary wide" id="ob-create">Create household</button>' +
      '<button class="btn ghost wide" id="ob-sample">Or explore with an example family</button>' +
    '</div>';

  var rows = [
    { name: '', type: 'adult' },
    { name: '', type: 'adult' },
    { name: '', type: 'baby' }
  ];

  function drawRows() {
    $('#ob-members').innerHTML = rows.map(function (r, i) {
      return '<div class="ob-row">' +
        '<input type="text" maxlength="40" placeholder="Name" value="' + esc(r.name) + '" data-ob-name="' + i + '">' +
        '<select data-ob-type="' + i + '">' + Object.keys(MEMBER_TYPES).map(function (t) {
          return '<option value="' + t + '"' + (r.type === t ? ' selected' : '') + '>' + MEMBER_TYPES[t] + '</option>';
        }).join('') + '</select>' +
        '<button class="mini-btn danger" data-ob-del="' + i + '">×</button>' +
      '</div>';
    }).join('');
    document.querySelectorAll('[data-ob-name]').forEach(function (inp) {
      inp.addEventListener('input', function () { rows[+inp.getAttribute('data-ob-name')].name = inp.value; });
    });
    document.querySelectorAll('[data-ob-type]').forEach(function (sel) {
      sel.addEventListener('change', function () { rows[+sel.getAttribute('data-ob-type')].type = sel.value; });
    });
    document.querySelectorAll('[data-ob-del]').forEach(function (btn) {
      btn.addEventListener('click', function () { rows.splice(+btn.getAttribute('data-ob-del'), 1); drawRows(); });
    });
  }
  drawRows();

  $('#ob-add').addEventListener('click', function () { rows.push({ name: '', type: 'child' }); drawRows(); });
  $('#ob-create').addEventListener('click', function () {
    var name = ($('#ob-name').value || '').trim() || 'Our Family';
    var members = rows.filter(function (r) { return (r.name || '').trim(); }).map(function (r, i) {
      return { id: uid(), name: r.name.trim(), type: r.type, color: PALETTE[i % PALETTE.length], icsUrl: '' };
    });
    if (!members.length) {
      members = [{ id: uid(), name: 'Me', type: 'adult', color: PALETTE[0], icsUrl: '' }];
    }
    state = newState(name, members);
    save(); render();
  });
  $('#ob-sample').addEventListener('click', function () {
    state = sampleState(); save(); render();
  });
}

/* ------------------------------------------------------------------ */
/* 6. BOOT + HARNESS EXPORTS                                           */
/* ------------------------------------------------------------------ */

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', function () {
    load();
    render();
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    esc: esc,
    minsToTime: minsToTime,
    timeToMins: timeToMins,
    fmtDateKey: fmtDateKey,
    parseICSDate: parseICSDate,
    unfoldICS: unfoldICS,
    parseICS: parseICS,
    parseRRule: parseRRule,
    expandEvents: expandEvents,
    mergeBusy: mergeBusy,
    findFreeSlot: findFreeSlot,
    projectBabySchedule: projectBabySchedule
  };
}
