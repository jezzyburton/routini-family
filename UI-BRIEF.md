# Routini — UI & Art Direction Brief

**Covers:** Routini Family (this repo) and the Routini Baby visual refresh.
**Written:** 7 July 2026. Owner: Jessica. Aesthetic in one line: **calm neutrals + fine line art — a family planner that feels like a nice stationery shop, not a dashboard.**

---

## 1. Design principles

1. **Neutral first, colour as information.** The canvas is warm off-whites and greige. The *only* saturated colour on screen is meaningful: each family member's identity colour. If something is colourful, it should be telling you *whose* it is.
2. **Line art, not icon fonts or emoji.** Thin, single-weight strokes, rounded caps, slightly imperfect/hand-drawn warmth. Think Muji instructions or a good moleskine doodle — not Silicon Valley SaaS.
3. **Soft, papery depth.** Very subtle shadows, generous corner radii, no gradients, no glassmorphism.
4. **Quietly playful copy.** "Who's in the house?", "Nothing here yet". Friendly, never cutesy-corporate.

## 2. Design tokens (target palette)

Replace the current `:root` variables in `www/styles.css` with:

```css
:root {
  /* neutrals — the app is 90% these */
  --paper:      #FAF8F4;   /* app background — warm off-white */
  --card:       #FFFFFF;
  --linen:      #F0EDE6;   /* secondary surfaces, hover states */
  --hairline:   #E4E0D6;   /* borders, timeline hour lines */
  --ink:        #35322C;   /* primary text — warm near-black, never pure #000 */
  --ink-soft:   #8A857A;   /* secondary text — warm grey */

  /* single functional accent — muted, clay-like */
  --accent:     #A8937D;   /* warm taupe/clay for primary buttons & active tab */
  --accent-ink: #FFFFFF;

  /* status — desaturated, used sparingly */
  --ok:         #7D9B76;   /* sage green — "Free" */
  --alert:      #C07B6A;   /* terracotta — "Busy", destructive actions */

  /* member identity palette — muted heritage tones, max 8 */
  /* dusty blue, terracotta, sage, mauve, ochre, slate teal, dusty rose, olive */
  --m1: #7A94B8; --m2: #C08A6E; --m3: #8FAE8B; --m4: #A98BA8;
  --m5: #C9A55C; --m6: #6E9A9E; --m7: #C494A0; --m8: #9A9C72;

  --radius: 14px;
  --shadow: 0 1px 4px rgba(53, 50, 44, 0.06);
}
```

Also update `PALETTE` in `www/app.js` to the eight member tones above (keep the same array position → existing stored members keep a sensible colour).

**Typography:** stay with the system stack (SF Pro) — it's free, native, and right. Headings: `-0.02em` letter-spacing, weight 700. Consider `font-variant-numeric: tabular-nums` on all times so timeline labels align.

**What to remove in the restyle:** all emoji used as UI (tab icons 📅📝🍼👥, list icons 🛒✅, buttons ⚡📡🏡🎉) — replaced by line-art SVGs per §4. Emoji in *user content* stays, of course.

## 3. Component notes

- **Tab bar:** line-art icons, 1.5px stroke, `--ink-soft` inactive → `--ink` active with a small 4px dot in `--accent` underneath. No filled pill background.
- **Timeline events:** white cards, 3px left rule in the member colour, radius 10px. Baby events (`src-baby`): `--linen` fill with a *dotted* member-colour rule — reads as "soft/automatic". Linked-calendar events (`src-ics`): hairline border, no fill — reads as "imported/read-only". Auto-scheduled (`src-task`): tiny line-art bolt in the corner.
- **Free/busy chips:** plain text in `--ok`/`--alert`, no pill backgrounds.
- **Buttons:** primary = `--accent` fill; everything else = hairline outline on white. Destructive = `--alert` text, outline only, filled only inside a confirm sheet.
- **Empty states are the personality moment:** each one gets a spot illustration (§4) + one warm line of copy. This is where the art budget pays off most.

## 4. External art — shopping list

Style reference for the artist/generator: **single-weight fine line (~1.5–2px at rendered size), warm dark-grey ink (`#35322C`) on transparent, rounded line caps, minimal or no fill, one accent tone (`#A8937D` or the member palette) used sparingly as a soft blob/highlight behind the line work.** Slightly hand-drawn is good; sterile geometric is not. Every asset must work on both `#FAF8F4` and white.

**Deliverables — vector (SVG) unless stated:**

| # | Asset | Notes |
|---|---|---|
| 1 | App icon, 1024×1024 PNG | The one exception to line art: needs presence at 60px. Suggest: `--paper` background, simple clay-accent house containing a minimal family line mark. Must feel sibling-to Routini Baby's icon (see §5). No text. |
| 2 | Icon set, 24×24 grid, 1.5px stroke | calendar/day, list/checkbox, bottle (baby), people (family), plus, lightning (auto-schedule), link/feed, gear, chevrons L/R, cross, tick, clock, trash, pencil |
| 3 | Spot illustrations, ~400×300 | (a) onboarding hero — family + house; (b) empty list — jar/basket; (c) empty timeline — open diary with coffee; (d) baby tab — sleeping baby crescent; (e) "no free slot" — overflowing diary; (f) calendar-linked celebration — small bunting |
| 4 | App Store screenshots frame/background set | `--paper` background, thin-line decorative border, headline space top |
| 5 | (Later, with v0.2) "invite the family" illustration — paper aeroplane/envelope |

Emoji currently used in `loading` and celebration copy ("Calendar linked 🎉") can stay until asset 3f exists.

**Where assets live:** `www/assets/icons/` (individual SVGs, referenced inline — paste the SVG into the JS template strings so they inherit `currentColor`) and `www/assets/art/`. Optimise SVGs (SVGO or hand-trim); no SVG should exceed ~10KB.

**Sourcing options, in order of coherence:** one human illustrator on a small brief (best consistency, this list is a 1–2 day job); a single consistent AI-generation session with the style paragraph above as the prompt, then hand-vectorised; or a quality line-art icon library (e.g. Lucide) for asset 2 only, with custom art for 1 and 3 — icons are the easiest thing to buy, spots are where custom matters.

## 5. Routini Baby refresh — "de-tyre-shop" plan

Goal: Routini Baby should look like Routini Family's sibling — same paper, same ink, same line-art language — while **changing zero engine logic**.

Rules of engagement (from the Routini Baby handover conventions):

1. Copy the current live `app.js` (and its HTML/CSS) into a **new dated folder** under `Claude Updates for XCode/` — never edit an existing dated folder.
2. The restyle touches **CSS custom properties, fonts, borders, shadows, and icon/emoji swaps only**. If a change would touch schedule logic, stop and split it out.
3. Run both harnesses after (`routini_test_harness.js` expect ~62,95x with the one known stale failure; `routini_fuzz_harness.js` expect ~98.4%). A pure restyle cannot move these numbers — if it does, you broke something.
4. Apply the §2 token palette, with one difference: Routini Baby may use a slightly softer accent (suggest the sage `#8FAE8B` or a muted peach `#D9A88F`) so the two apps are siblings, not twins. Baby's schedule blocks adopt the same card language as Family's timeline events.
5. Kill the tyre-shop tells: any pure black, any saturated red/yellow warning colours (→ `--alert` terracotta), any default-blue links/buttons (→ accent), heavy borders (→ hairlines), and harsh shadows (→ the soft token shadow).
6. Screenshot before/after every screen for Jessica's approval **before** she copies it towards an App Store build; marketing images (`marketing-images.html` in FABLE CHECKED) will need regenerating in the new palette afterwards.

## 6. Acceptance for any UI work

- Harnesses pass (both apps' own harnesses).
- No emoji left as UI chrome in Family; all icons render crisply at @2x/@3x.
- Every screen checked at 375×812 (iPhone mini/SE class) and with iOS Dynamic-Type-ish zoom (browser 120%).
- Contrast: body text ≥ 4.5:1 on `--paper` (the tokens above pass; keep it that way).
- Jessica sees screenshots and says yes before anything is called done.
