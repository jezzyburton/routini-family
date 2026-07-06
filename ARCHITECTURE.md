# Routini Family — Architecture

## Stack

Deliberately identical to Routini Baby so one person can maintain both:

- **UI**: single-page vanilla JS (`www/app.js`) + `styles.css` + `index.html`. No framework, no build step.
- **Shell**: Capacitor 6 → iOS WebView. `capacitor.config.json` points at `www/`.
- **Storage**: `localStorage` key `routini.family.v1` (versioned; migrations bump the number).
- **Tests**: node harness over the pure-logic functions, which `app.js` exports via a `module.exports` guard.

## app.js layout

1. **Utils** — `esc()` (XSS-safe rendering everywhere user text appears), ids, date/time helpers. `minsToTime` clamps and can never emit `9:60`-style output.
2. **Pure logic** — everything testable without a DOM:
   - `parseICS` / `parseICSDate` / `unfoldICS` / `parseRRule` — RFC 5545 subset: VEVENT, SUMMARY, DTSTART/DTEND (local, UTC `Z`, all-day `VALUE=DATE`), folded lines, RRULE `FREQ=DAILY|WEEKLY` with `INTERVAL`, `BYDAY`, `UNTIL`, `COUNT`. Unsupported frequencies degrade to a single occurrence.
   - `expandEvents` — expands recurrences into per-day minute blocks inside a window (default: −7 → +60 days), splitting multi-day events per day.
   - `mergeBusy` / `findFreeSlot` — free/busy engine behind both the "Free until…" chips and ⚡ auto-scheduling.
   - `projectBabySchedule` — turns the baby's daily template into timeline events.
3. **State** — one JSON document: `household.members[]`, `events[]`, `lists[]`, `baby.items[]`. Events are `{memberId, title, date:'YYYY-MM-DD', start/end: minutes, source}` where `source ∈ manual | ics | task | baby`.
4. **Rendering** — full re-render per state change (the document is tiny; simplicity beats diffing). Tabs: Today / Lists / Baby (only when a baby member exists) / Family.
5. **Modals + onboarding**.

## Calendar input strategy

**Now (v0.1): ICS feeds.** Every major provider exposes a private subscription URL — Google (Settings → "Secret address in iCal format"), Outlook (Publish calendar), Apple (public calendar link). One paste per person, no OAuth apps to register, works for read-only free/busy which is all the dashboard needs. On iOS the fetch goes through `CapacitorHttp` (no CORS); in a desktop browser preview users can paste raw ICS text instead.

**Next (v0.3): native integrations**, replacing the URL paste:

| Provider | Mechanism |
|---|---|
| Apple Calendar | On-device EventKit read via a Capacitor calendar plugin — no server, no OAuth. |
| Google Calendar | OAuth (PKCE) + Calendar API `events.list`; refresh handled client-side, tokens in iOS Keychain. |
| Outlook | Microsoft Graph `/me/calendarView`, same OAuth pattern via MSAL. |

Both paths normalise into the same internal event shape, so nothing downstream changes.

## Multi-device sync (v0.2)

Local-first stays: the app must work offline and account-free for a single device. Sync adds a thin adapter:

- **Backend**: Supabase (Postgres + Auth + Realtime). One `households` row, `members`, `events`, `list_items` tables with row-level security scoped to household membership.
- **Join flow**: creator gets an invite link/QR; family members sign in (Apple Sign-In first, it's an App Store requirement anyway) and attach to the household.
- **Conflict policy**: last-write-wins per row, which is fine at family scale; ICS-sourced events are owned by the importing device and replaced wholesale on re-import.

## Routini Baby bridge (v0.4)

Routini Baby stays a fully independent app and remains the **source of truth** for the schedule engine.

1. Both apps join the App Group `group.com.routini.shared`.
2. Routini Baby writes `schedule.json` (today's computed naps/feeds/bedtime) to the shared container after every recompute.
3. Routini Family reads it at launch/foreground and projects it onto the timeline exactly like today's manual mirror (`source: 'baby'`).
4. Once cloud sync exists, the reading device uploads the baby schedule so the rest of the family sees it too.

Until then, the Baby tab's manual template renders identically, so the UI is already final.

## Security & privacy notes

- All user-entered text passes through `esc()` before hitting `innerHTML` (same hardening standard as the Routini Baby v2.24 audit).
- No analytics, no accounts, no server in v0.1. ICS URLs are stored locally only.
- ICS parsing is bounded (expansion guards, capped windows) so a hostile feed can't hang the app.
