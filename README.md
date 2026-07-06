# Routini Family

One consistent dashboard for the whole household: who's busy, who's free, what needs doing — and when the baby sleeps.

Sister app to **Routini Baby**. Same philosophy: a fast, private, no-fuss iOS app built as a Capacitor WebView around a single vanilla-JS app file.

## What it does (v0.1)

- **Today view** — a day timeline with a column per family member. Events, free/busy status at a glance, a "now" line, and browse to any future day.
- **Shared lists** — Groceries and To-Do out of the box, plus custom lists. Items can be assigned to a person (tap the avatar chip to cycle).
- **⚡ Auto-schedule** (Motion-style) — tap the lightning bolt on any to-do and Routini finds the assignee's next free calendar gap in the next 7 days and books it in.
- **Baby schedule** — if the household has a baby, a Baby tab appears. Naps, feeds and bedtime project automatically onto the family timeline. Routini Baby remains the schedule engine; direct sync is on the roadmap (see below).
- **Calendar feeds** — link each person's Apple / Google / Outlook calendar via its private ICS feed URL (Family tab → Calendar feed). Recurring events (daily/weekly rules) are expanded for the last 7 → next 60 days.
- **Household setup** — suggested multi-person household (two adults + baby) on first launch, fully customisable. All data stays on the device.

## Running it

```bash
npm run serve        # local preview at http://localhost:4870
npm test             # run the logic test harness
```

### iOS build

```bash
npm install
npm run ios:add      # first time only — creates the ios/ project
npm run ios:sync     # copy www/ into the iOS shell after changes
npm run ios:open     # open in Xcode, then build & run
```

App ID: `com.routini.family` · Web assets live in `www/` (`index.html`, `styles.css`, `app.js`).

## Testing

`test/routini_family_test_harness.js` exercises the pure logic layer (time helpers, ICS parsing, recurrence expansion, busy-merging, free-slot finding, baby projection):

```bash
node test/routini_family_test_harness.js          # defaults to www/app.js
node test/routini_family_test_harness.js path/to/other/app.js
```

Expect **all tests passing** before shipping any change.

## Roadmap

| Milestone | What it adds |
|---|---|
| **v0.2 — Cloud households** | Supabase backend: sign-in, invite links, realtime sync of events + lists across every member's phone. |
| **v0.3 — One-tap calendar sign-in** | OAuth for Google Calendar + Microsoft Graph (Outlook); on-device EventKit read for Apple Calendar. Replaces manual ICS URLs. |
| **v0.4 — Routini Baby bridge** | Shared iOS App Group: Routini Baby writes its computed schedule, Family reads it live. No manual mirroring. |
| **v0.5 — Smarter auto-planning** | Task durations, deadlines, preferred hours, fair-share balancing between adults. |

See [ARCHITECTURE.md](ARCHITECTURE.md) for how each of these slots in.

## For future development sessions

Start with **[HANDOVER.md](HANDOVER.md)** — working rules, milestone specs (v0.2–v0.5) with acceptance criteria, and model guidance. UI/visual work follows **[UI-BRIEF.md](UI-BRIEF.md)**, which also covers the Routini Baby visual refresh.
