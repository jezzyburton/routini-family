# Routini Family — Engineering Handover

**For:** any Claude model (Opus / Sonnet) or human developer picking up this project.
**Written:** 7 July 2026, at v0.1.0 (commit `c6b96f0`), by Claude Fable 5.
**Read this and [ARCHITECTURE.md](ARCHITECTURE.md) before touching anything.**

---

## 1. Who you're working with

Jessica (GitHub `jezzyburton`) is the solo owner. She is product-minded, not a professional developer — she works in Xcode/Finder, tests on a real iPhone, and ships to the App Store herself (she has done this successfully with Routini Baby). Practical implications:

- **Never leave the repo in a broken state.** Every commit must have the harness passing and the app loading.
- **Explain what you did in plain English** at the end of a session — outcomes, not diffs.
- **Don't introduce build steps.** No bundlers, no TypeScript, no npm-installed frontend frameworks. The app is `www/index.html` + `styles.css` + `app.js`, editable directly. This is a deliberate architectural decision, not an oversight.
- Working directory quirk: the repo lives inside iCloud Drive (`ROUTINI/ROUTINI FAMILY/`). The path contains spaces — always quote it in shell commands. GitHub is the real backup; push after every meaningful change.
- Git auth: a fine-grained PAT scoped to this repo is in the macOS keychain; plain `git push` works. If pushes 403, the token expired — Jessica regenerates at github.com/settings/personal-access-tokens (Contents → Read and write).

## 2. The sister app: Routini Baby

Routini Baby is a separate, shipped, revenue-generating app (Capacitor + single-file `app.js`, RevenueCat IAP). Its code lives under `ROUTINI/GIT HUB DOWNLOAD 100426/Claude Updates for XCode/` in dated folders — **never delete or edit her dated folders; always copy into a new one**. It has its own harnesses (`routini_test_harness.js`, `routini_fuzz_harness.js`) which must pass before any Routini Baby change ships. Routini Baby is and remains the **source of truth for the baby schedule engine** — Routini Family only ever *displays* baby data, it never computes schedules.

## 3. Non-negotiable working rules

1. **Run the harness before and after every change:** `node test/routini_family_test_harness.js` → must print `41/41 passed` (or more, if you add tests — never fewer). Add tests for any new pure-logic function.
2. **All user text goes through `esc()` before touching `innerHTML`.** This is the same XSS standard the Routini Baby v2.24 audit enforced. No exceptions, including "safe-looking" fields.
3. **Pure logic stays pure.** Anything computational (parsing, scheduling, free/busy) must work without a DOM and be exported through the `module.exports` guard at the bottom of `app.js`, so the node harness can test it.
4. **Full re-render, no diffing.** State changes call `save()` then `render()`. Don't introduce partial-update cleverness; the document is small and this pattern has no stale-UI bugs.
5. **Version the storage key.** Current: `routini.family.v1`. If you change the state shape, write a migration from the old shape and bump to `.v2` — never silently break existing devices.
6. **Verify in a browser** (`npm run serve`, port 4870) before declaring anything done: load the example family, click through all four tabs, check the console for errors.

## 4. Current state (v0.1.0) — what exists and works

- Onboarding (suggested 2 adults + baby household, customisable, "example family" seeding).
- Today: per-member day timeline, free/busy chips, now-line, day navigation, add/edit/delete events.
- Lists: Groceries/To-Do/custom, assignment chips, ⚡ auto-scheduler (`findFreeSlot`) that books a to-do into the assignee's next free gap (8:00–18:00 window, 7-day lookahead).
- Baby tab (only when a baby member exists): daily nap/feed/bedtime template, projected onto the timeline via `projectBabySchedule` with `source:'baby'`.
- Calendar import: ICS feed URL (via `CapacitorHttp` on iOS, `fetch` in browser) or pasted ICS text. Parser supports VEVENT, folded lines, all-day, UTC/local times, RRULE FREQ=DAILY/WEEKLY (INTERVAL, BYDAY, UNTIL, COUNT). Expansion window −7 to +60 days. Re-import replaces all `source:'ics'` events for that member.
- iOS shell: `capacitor.config.json` ready; `npm install && npm run ios:add && npm run ios:sync && npm run ios:open`. **The ios/ project has not been generated yet** — the first iOS build session should do this and commit the generated project.

Known cosmetic gap: two events overlapping in time in the *same member's* column overlay each other rather than splitting side-by-side. Acceptable for now; fix opportunistically.

---

## 5. Milestone specs

Do these **in order** — each builds on the last. One milestone per session/PR. Bump the version in `package.json` and tag when a milestone completes.

### v0.2 — Cloud households (recommended: Opus)

**Goal:** every family member logs in on their own iPhone and sees the same household, live.

- **Backend: Supabase** (free tier is fine to start). Jessica must create the Supabase project herself (supabase.com, sign in, new project) — walk her through it and have her paste the project URL + anon key. Put them in a `www/config.js` (gitignored template committed as `config.example.js`).
- **Schema:** `households(id, name, created_at)`, `members(id, household_id, name, type, color, user_id nullable)`, `events(id, household_id, member_id, title, date, start_mins, end_mins, source, all_day)`, `list_groups(id, household_id, name, icon)`, `list_items(id, group_id, text, done, assignee_id, due_json, duration_mins)`.
- **Row-level security is mandatory**, on every table, scoped via a `household_members(user_id, household_id)` join table. Test RLS explicitly: a second test user must NOT be able to read another household. Do not ship without this check.
- **Auth:** Supabase Auth with **Sign in with Apple** first (App Store requirement when offering third-party login) plus email magic-link as fallback.
- **Join flow:** creator generates an invite code (short-lived row in an `invites` table); joiner enters code → inserted into `household_members`.
- **Sync model:** keep local-first. On login, pull household → merge into local state; subscribe to Supabase Realtime for changes; push local mutations through a small queue so offline edits sync on reconnect. Conflict policy: last-write-wins per row (fine at family scale). ICS events remain owned by the importing member and are replaced wholesale on re-import.
- **Keep the no-account mode working.** If the user never signs in, the app must behave exactly as v0.1. Sync is an upgrade, not a requirement.
- **Load Supabase via its CDN single-file build** (`@supabase/supabase-js` UMD) — no bundler.
- Acceptance: two browsers signed in as two users in one household see each other's list ticks and new events within seconds; harness still passes; offline edit syncs on reconnect.

### v0.3 — Native calendar sign-in (recommended: Opus)

**Goal:** replace ICS URL pasting with one-tap connections.

- **Apple Calendar:** on-device EventKit read via a Capacitor plugin (evaluate `@ebarooni/capacitor-calendar` or current best-maintained option). Read-only, free/busy + titles. No server involved.
- **Google Calendar:** OAuth 2.0 with PKCE (native app flow, custom URL scheme redirect), Calendar API `events.list` on the primary calendar. Jessica must create the Google Cloud OAuth client — write her a step-by-step. Tokens in iOS Keychain (Capacitor Preferences with keychain backing or a keychain plugin), refresh client-side.
- **Outlook:** Microsoft Graph `/me/calendarView` via MSAL-style PKCE flow, same pattern.
- **Normalise all three into the existing internal event shape** (`{date, start, end, title, allDay, source:'ics'}` — consider renaming source to `'linked'` with a migration). Everything downstream (timeline, free/busy, ⚡) must not change.
- Keep ICS URL/paste as the fallback path — it's zero-setup and some calendars only offer that.
- Refresh linked calendars on app foreground; show "last updated" per member.
- Acceptance: connect a real Google calendar on a device build; events appear; token survives app restart; disconnect removes events.

### v0.4 — Routini Baby bridge (Sonnet can do this)

**Goal:** naps appear in Family with zero manual mirroring.

- Both apps join App Group `group.com.routini.shared` (Jessica flips this on in both apps' Xcode Signing & Capabilities — give her exact click-path instructions).
- **Routini Baby side:** after every schedule recompute, write `schedule.json` to the shared container: `{version:1, date:'YYYY-MM-DD', updatedAt:ISO, items:[{type:'nap'|'feed'|'bedtime', start:mins, end:mins}]}`. This change happens in Routini Baby's `app.js` + a tiny native write bridge — copy her live `app.js` into a NEW dated folder, make the change there, run BOTH Routini Baby harnesses (expect ~62,95x with exactly one known stale failure, and ~98.4% on fuzz).
- **Family side:** small Capacitor plugin (or `@capacitor/filesystem` with App Group path) reads `schedule.json` on launch/foreground; if fresher than the manual template, it wins; render identically to today's `source:'baby'` events. Manual template stays as fallback for households where Routini Baby isn't installed.
- Acceptance: change a nap in Routini Baby on a test device → reopen Family → timeline reflects it.

### v0.5 — Smarter auto-planning (Sonnet can do this)

- Per-item duration (editable), deadlines ("by Friday"), preferred hours per member (e.g. no tasks before 9:00), and fair-share: when unassigned, ⚡ proposes the adult with more free time that day.
- All of it is pure logic on top of `findFreeSlot` — extend the harness substantially (this milestone should add 20+ tests).

### Continuous / opportunistic

- Side-by-side layout for overlapping same-member events.
- Week view (7-day columns per member, or one member across 7 days).
- App icon + design refresh per [UI-BRIEF.md](UI-BRIEF.md).

## 6. Which model for what — honest guidance

| Task | Model | Why |
|---|---|---|
| v0.2 cloud sync, v0.3 OAuth | **Opus** | Security-sensitive (RLS, tokens), multi-system, worth the strongest reasoning |
| v0.4 App Group bridge | Opus or Sonnet | Small surface, but touches shipped Routini Baby code — be careful, run her harnesses |
| v0.5 planning logic | Sonnet | Pure logic + tests, well-specified above |
| UI restyle (both apps) | Sonnet | CSS-only, spec'd in UI-BRIEF.md |

Any model: if something in this document contradicts what you find in the code, trust the code, tell Jessica, and update this document.
