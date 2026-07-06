#!/usr/bin/env node
/* =========================================================================
   ROUTINI FAMILY — test harness
   Usage:  node test/routini_family_test_harness.js [path/to/app.js]
   Defaults to www/app.js. Exercises the pure logic layer:
   time helpers, ICS parsing, recurrence expansion, busy merging,
   free-slot finding (auto-schedule) and baby schedule projection.
   ========================================================================= */

'use strict';

var path = require('path');
var target = process.argv[2] || path.join(__dirname, '..', 'www', 'app.js');
var A = require(path.resolve(target));

var pass = 0, fail = 0, failures = [];

function eq(name, actual, expected) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; }
  else { fail++; failures.push(name + '\n    expected ' + e + '\n    got      ' + a); }
}
function ok(name, cond) {
  if (cond) { pass++; }
  else { fail++; failures.push(name); }
}

/* ---- time helpers ---- */

eq('minsToTime basic', A.minsToTime(9 * 60 + 5), '9:05');
eq('minsToTime midnight', A.minsToTime(0), '0:00');
eq('minsToTime clamps high', A.minsToTime(2000), '23:59');
eq('minsToTime clamps negative', A.minsToTime(-30), '0:00');
eq('minsToTime never emits :60', A.minsToTime(599.9), '10:00'); // rounds, no 9:60
eq('timeToMins basic', A.timeToMins('14:30'), 14 * 60 + 30);
eq('timeToMins rejects junk', A.timeToMins('banana'), null);
eq('timeToMins rejects 25:00', A.timeToMins('25:00'), null);
eq('timeToMins rejects 10:75', A.timeToMins('10:75'), null);
eq('round trip', A.minsToTime(A.timeToMins('7:45')), '7:45');

/* ---- sanitisation ---- */

eq('esc strips script', A.esc('<script>alert(1)</script>'),
  '&lt;script&gt;alert(1)&lt;/script&gt;');
eq('esc quotes', A.esc('a"b\'c'), 'a&quot;b&#39;c');
eq('esc null-safe', A.esc(null), '');

/* ---- ICS date parsing ---- */

var d1 = A.parseICSDate('20260705');
ok('ICS all-day parsed', d1 && d1.allDay === true && d1.date.getDate() === 5 && d1.date.getMonth() === 6);
var d2 = A.parseICSDate('20260705T141500');
ok('ICS local time parsed', d2 && !d2.allDay && d2.date.getHours() === 14 && d2.date.getMinutes() === 15);
var d3 = A.parseICSDate('20260705T120000Z');
ok('ICS UTC converts to local', d3 && !d3.allDay && d3.date.getTime() === Date.UTC(2026, 6, 5, 12, 0, 0));
eq('ICS junk rejected', A.parseICSDate('not-a-date'), null);

/* ---- ICS unfolding + parsing ---- */

var ICS =
  'BEGIN:VCALENDAR\r\n' +
  'BEGIN:VEVENT\r\n' +
  'SUMMARY:Dentist with a very long na\r\n me that folds\r\n' +
  'DTSTART:20260706T090000\r\n' +
  'DTEND:20260706T100000\r\n' +
  'END:VEVENT\r\n' +
  'BEGIN:VEVENT\r\n' +
  'SUMMARY:Sports day\r\n' +
  'DTSTART;VALUE=DATE:20260710\r\n' +
  'DTEND;VALUE=DATE:20260711\r\n' +
  'END:VEVENT\r\n' +
  'BEGIN:VEVENT\r\n' +
  'SUMMARY:Weekly swim\r\n' +
  'DTSTART:20260707T160000\r\n' +
  'DTEND:20260707T170000\r\n' +
  'RRULE:FREQ=WEEKLY;BYDAY=TU\r\n' +
  'END:VEVENT\r\n' +
  'BEGIN:VEVENT\r\n' +
  'SUMMARY:Vitamins\r\n' +
  'DTSTART:20260706T080000\r\n' +
  'DTEND:20260706T081000\r\n' +
  'RRULE:FREQ=DAILY;COUNT=3\r\n' +
  'END:VEVENT\r\n' +
  'END:VCALENDAR\r\n';

var parsed = A.parseICS(ICS);
eq('parseICS finds 4 events', parsed.length, 4);
eq('folded SUMMARY unfolds', parsed[0].title, 'Dentist with a very long name that folds');
ok('all-day flag set', parsed[1].allDay === true);
ok('weekly rrule parsed', parsed[2].rrule && parsed[2].rrule.freq === 'WEEKLY' && parsed[2].rrule.byday[0] === 2);
ok('daily count rrule parsed', parsed[3].rrule && parsed[3].rrule.freq === 'DAILY' && parsed[3].rrule.count === 3);

/* ---- recurrence expansion ---- */

var win0 = new Date(2026, 6, 6);   // 6 Jul 2026 (Mon)
var win1 = new Date(2026, 6, 20);  // 20 Jul 2026
var blocks = A.expandEvents(parsed, win0, win1);

var dentist = blocks.filter(function (b) { return /Dentist/.test(b.title); });
eq('single event expands once', dentist.length, 1);
eq('single event times', [dentist[0].date, dentist[0].start, dentist[0].end], ['2026-07-06', 540, 600]);

var swim = blocks.filter(function (b) { return b.title === 'Weekly swim'; });
eq('weekly rrule occurs on Tuesdays in window', swim.map(function (b) { return b.date; }),
  ['2026-07-07', '2026-07-14']);

var vits = blocks.filter(function (b) { return b.title === 'Vitamins'; });
eq('daily COUNT=3 expands 3 times', vits.map(function (b) { return b.date; }),
  ['2026-07-06', '2026-07-07', '2026-07-08']);

var sports = blocks.filter(function (b) { return b.title === 'Sports day'; });
ok('all-day expands as full-day block', sports.length >= 1 && sports[0].start === 0 && sports[0].end === 1439 && sports[0].allDay);

/* window clipping */
var early = A.expandEvents(parsed, new Date(2026, 6, 8), new Date(2026, 6, 9));
ok('window excludes events outside range', early.filter(function (b) { return /Dentist/.test(b.title); }).length === 0);

/* ---- busy merging ---- */

eq('mergeBusy merges overlaps',
  A.mergeBusy([{ start: 60, end: 120 }, { start: 100, end: 180 }, { start: 300, end: 360 }]),
  [{ start: 60, end: 180 }, { start: 300, end: 360 }]);
eq('mergeBusy sorts input',
  A.mergeBusy([{ start: 500, end: 560 }, { start: 60, end: 90 }]),
  [{ start: 60, end: 90 }, { start: 500, end: 560 }]);
eq('mergeBusy empty', A.mergeBusy([]), []);

/* ---- free slot finding ---- */

var busy = [{ start: 540, end: 600 }, { start: 660, end: 780 }]; // 9-10, 11-13
eq('slot before first block', A.findFreeSlot(busy, 480, 1080, 30), { start: 480, end: 510 });
eq('slot in gap when start busy', A.findFreeSlot(busy, 540, 1080, 45), { start: 600, end: 645 });
eq('slot skips small gap for long task', A.findFreeSlot(busy, 540, 1080, 90), { start: 780, end: 870 });
eq('slot after single block', A.findFreeSlot([{ start: 540, end: 780 }], 540, 1080, 90), { start: 780, end: 870 });
eq('no slot returns null', A.findFreeSlot([{ start: 480, end: 1080 }], 480, 1080, 15), null);
eq('exact-fit gap accepted', A.findFreeSlot([{ start: 480, end: 540 }, { start: 600, end: 700 }], 480, 700, 60), { start: 540, end: 600 });

/* ---- baby schedule projection ---- */

var babyItems = [
  { id: 'n1', type: 'nap', start: 570, end: 645 },
  { id: 'f1', type: 'feed', start: 420, end: 450 },
  { id: 'b1', type: 'bedtime', start: 1140, end: 1170 }
];
var proj = A.projectBabySchedule(babyItems, 'baby-1', '2026-07-06');
eq('projects all items', proj.length, 3);
ok('nap keeps end time', proj[0].start === 570 && proj[0].end === 645 && proj[0].title === 'Nap');
ok('projection tagged as baby source', proj.every(function (p) { return p.source === 'baby' && p.memberId === 'baby-1' && p.date === '2026-07-06'; }));
ok('bedtime never crosses midnight', proj[2].end <= 1439);

/* ---- results ---- */

var total = pass + fail;
console.log('\nROUTINI FAMILY harness: ' + pass + '/' + total + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
if (failures.length) {
  console.log('\nFailures:');
  failures.forEach(function (f) { console.log('  ✗ ' + f); });
  process.exit(1);
}
process.exit(0);
