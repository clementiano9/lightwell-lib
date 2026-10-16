# Gate 2 fixes applied (Lightwell)

Date: 2026-10-01. Source: `gate-2-design.md` (8 ranked fixes, the smaller items, five owner calls). Owner calls are applied as decided: palette option B plus a further move off the Claude default, dark ink-3 raised, dial pointers ink, Fresh lowercase, frame grain 8 percent in one token, UI says "group" while disk and code keep `strips`, "fixed" means enriched, sweep verbs keep / let go / regroup with files to `~/Taste/let-go/`, the stamp line, and step 6 empty-state copy.

## New palette

| Token | Light | Dark | Change |
|---|---|---|---|
| paper | #F1E6DF | #231F1C (kept) | light hue 36.7 to 23.3 degrees, same lightness (rose-tinged bone) |
| glass | #F8F0EB | #2A2521 (kept) | hue 23 |
| ledge | #E8DAD2 | #1C1917 (kept) | hue 22 |
| rule | #DBCDC4 | #3B342E (kept) | hue 23 |
| ink | #2C2624 | #EDE4D6 (kept) | slightly rose-brown |
| ink-2 | #5F5450 | #B9AE9F (kept) | recomputed |
| ink-3 | #695D59 | **#9E9384** | dark raised from #938879; light recomputed |
| latent | #D1C5BD | #4A423B (kept) | the specimen card said 3A3430, now matches the token |
| latent-ink | #574C47 | #C2B7A8 | now carries lettering, so it is a text colour |
| live (was amber and amber-text) | **#3B5675** | **#8FAAC9** | one slate-blue token for stamp rule, sweep beam, selection edge, links, focus ring |
| pencil | #4A5A6A (kept) | #A9B6C2 (kept) | owner notes only, italic only; greyer than live (saturation 18 vs 33 percent) |
| failed | #8A3B2F (kept) | #D08673 (kept) | |
| select | #CFDBE8 | #2E3D4D | blue-tinted to match live |

Removed tokens: `--amber`, `--amber-text`. Grain: `--frame-grain-opacity: 0.08`, defined once in `:root`, inherited by dark, latent frames use 2x.

## Contrast (WCAG 2, `verification/contrast.py` reads `design-tokens.css`; exit code 1 on any failure)

Run result: 0 failures. Every text pair is at least 4.5:1 and every graphic pair at least 3:1, in both themes. Light / dark:

| Pair | Ratio |
|---|---|
| ink on paper / glass / ledge | 12.15 / 13.23 / 10.92 light; 12.98 / 12.04 / 13.88 dark |
| ink-2 on paper / glass / ledge | 5.97 / 6.50 / 5.36 light; 7.49 / 6.94 / 8.01 dark |
| ink-3 on paper / glass / ledge | 5.17 / 5.63 / 4.65 light; 5.42 / 5.03 / 5.80 dark (dark glass was 4.36, now 5.03) |
| live on paper / glass / ledge (text and graphic) | 6.17 / 6.73 / 5.55 light; 6.82 / 6.33 / 7.30 dark |
| pencil on paper / glass / ledge | 5.78 / 6.30 / 5.20 light; 7.91 / 7.33 / 8.46 dark |
| failed on paper / glass / ledge | 6.23 / 6.79 / 5.60 light; 5.72 / 5.30 / 6.11 dark |
| latent-ink on latent (text) | 4.91 light; 4.98 dark |
| ink on select / live on select | 10.60 / 5.39 light; 8.82 / 4.63 dark |
| paper to glass | 1.09 light; 1.08 dark (rule "within 1.1" holds) |
| rule on paper, latent against glass (decorative by intent) | 1.26 / 1.50 light; 1.34 / 1.54 dark |
| ink-3 on latent (forbidden pair, documented) | 3.76 light; 3.26 dark |

Claimed numbers updated in `UX-DESIGN-SYSTEM.md`, the specimen pair cards and PRD section 9 ("ink-2 on paper" 5.2 corrected to 5.97 / 7.49).

## Ranked fixes

| # | Fix | Files changed | Verified by |
|---|---|---|---|
| 1 | Dark ink-3 raised to #9E9384; light ink-3 and every other pair recomputed | `design-tokens.css`, `UX-DESIGN-SYSTEM.md`, `step-7a-specimen.html` (swatches, pair cards) | `contrast.py`: dark ink-3 on glass 5.03; specimen computed `.kv b` colour rgb(158,147,132) on glass rgb(42,37,33) |
| 2 | Stamp line is exactly ``Lightwell: N references, run `taste why` `` | `step-7-visual.md` (microcopy, arc), `UX-DESIGN-SYSTEM.md`, `step-7a-specimen.html` (type row, sheet) | Playwright: `.sheet .stamp` text = "Lightwell: 5 references, run `taste why`"; `rg` finds no "Taste Library ·" left outside steps 1 to 4 (history, pre-rename; IA states the mapping) |
| 3 | "fixed" = enriched. `seen` semantics removed: PRD glossary state row, `state` key rule, Table and Loupe view rules, `POST /api/clips/:uid/seen` row deleted, specimen caption, IMPLEMENTATION_PLAN M3-T3 | `PRD.md`, `IMPLEMENTATION_PLAN.md`, `step-7a-specimen.html`, `UX-DESIGN-SYSTEM.md`, `step-7-visual.md` | `rg "seen by|unseen|enriched and seen|marks seen|first open"` returns nothing. The `seen` frontmatter map stays as an open counter for the shelf, written via `PATCH {opened: true}`; it never touches `state` |
| 4 | Sweep verbs keep / let go / regroup; files to `~/Taste/let-go/`; `.trash`, "discard", per-frame "recut" removed | `PRD.md` (glossary, tree, API, screens), `step-7-visual.md`, `step-5-ia.md` (NOT column), `IMPLEMENTATION_PLAN.md` (M2-T9, M3-T6, B3) | `rg -i "\.trash|discard|recut"` leaves only IA/step 6 uses where "recut" means the daemon re-forming a group |
| 5 | Deep drawer no longer scrolls sideways at 390 px | `step-6b-wireframes.html` (`.layer` clips x overflow; `.res .matched` is `display:none` until hover or focus, wraps, and is contained to its frame at under 600 px) | Playwright 390x844 on `#/deep?q=grainy dusk game`: layer scrollWidth 390 / clientWidth 390, also with all 24 tooltips forced visible; 0 tooltips past the right edge; 0 console errors |
| 6 | Live-mark rule made true: dial pointers and centre dots are ink; the mark is the stamp rule, sweep beam or selected edge; links and focus share its hue | `UX-DESIGN-SYSTEM.md` (rules, dials), `step-7-visual.md` (Do), `step-7a-specimen.html` | Playwright: `.dial .d::after` background rgb(44,38,36) (ink); no `amber` left in the specimen |
| 7 | "group" in UI, `strips` on disk. IA vocabulary table and a new "UI word and on-disk name" paragraph; PRD glossary row, feature rows, route `#/group/<slug>`; specimen copy and icon names; design-system component renamed; group header actions unified to rename / regroup / unpin | `step-5-ia.md`, `PRD.md`, `UX-DESIGN-SYSTEM.md`, `step-7-visual.md`, `step-7a-specimen.html` | `rg -i strip` in the specimen returns nothing; remaining PRD hits are `strips/`, `strips:`, `/api/strips`, CLI and cache names (disk and code) |
| 8 | Empty-state copy: step 6 first-person lines only ("Nothing on the glass yet." / "The next thing I like, I keep, and it waits for me here."); the imperative variant and the "Empty ledge" line (which broke LS-05) dropped | `step-7-visual.md`, `step-7a-specimen.html` | `rg "press the hotkey"` returns nothing; specimen display sample and empty block match step 6 A9 |

## Palette, type and finish calls (owner decisions 1, 3, 4, 5)

| Change | Files | Verified by |
|---|---|---|
| Live mark amber to slate blue; ground yellow cream to rose bone (hue 23); dark keeps plum-brown with the lighter live blue | `design-tokens.css`, `UX-DESIGN-SYSTEM.md`, `step-7-visual.md` (revision note, chosen system, arc, motion, Do), `step-7a-specimen.html` | Light and dark specimen screenshots re-rendered and viewed once; `contrast.py` clean |
| Stamp: no uppercase, tracking 0.12em to 0.01em, 11px to 12px; no label anywhere is uppercase | tokens, specimen, design system, `step-6-wireframes.md` B6 | Playwright: 0 elements with `text-transform: uppercase` |
| Italic only for pencil notes: heading accent words (`h2 em`) now upright `.sub` labels | specimen | Playwright: italic elements are `.note` and `.t-note` only |
| Fresh label lowercase ledge type, identical to other ledges (also lowercased in the wireframe row) | specimen, design system, `step-6b-wireframes.html`, `step-6-wireframes.md` (A1 callout 11), IA vocabulary | Playwright: `fresh` h3 uses Newsreader, no transform, ink |
| Frame grain 8 percent as one token; ground and latent frames keep their grain (latent 0.16) | tokens, design system grain table, step 7 | `--frame-grain-opacity` computed 0.08 in light; dark inherits it |

## Smaller items

| Item | Resolution | Files |
|---|---|---|
| Latent dark "3A3430" on the palette card | Token is #4A423B; card now shows it | specimen |
| Loupe "fixed · 3 days" | "kept 12 Sep", a date only (matches wireframe A2 callout 3 and DR-23) | specimen, design system |
| `.frame.demo` focusable with no role or name | `role="button"` and an `aria-label`; label updates on develop; lettering removed on develop | specimen |
| `edit` / `recut` as `href="#"` links | Real `<button class="link">` elements with names (rename, regroup, unpin) | specimen |
| Roboto in the wireframe stack | `system-ui, sans-serif`; B7 text updated | `step-6b-wireframes.html`, `step-6-wireframes.md` |
| Latent text conflict (IA lettering vs "frames never carry text" vs "no label") | IA wins: a latent frame at least 96px wide shows its source domain small in latent-ink (4.91 / 4.98), hidden from assistive tech; no other frame carries text | design system, specimen, step 7 |
| B6 vs step 7 type roles | B6 marked superseded in part (two faces in the app, mono only in the terminal, no uppercase, why line upright) | `step-6-wireframes.md` |
| Session card size | PRD aligned to the IA: <= 1,500 chars (was 3,000) | `PRD.md` 5.13 |
| Frame lines per sheet | PRD aligned to the IA: default 5, owner sets 3 to 7 (was max 8) | `PRD.md` 5.13 |
| Hotkey | PRD and IMPLEMENTATION_PLAN aligned to the IA chord Ctrl+Cmd+K (was Ctrl+Cmd+L) | `PRD.md` F-01, config default, Agent section; `IMPLEMENTATION_PLAN.md` M6-T5 |
| PRD "ink-2 on paper about 5.2:1" | 5.97 light / 7.49 dark | `PRD.md` section 9 |
| Glass highlight gradient vs "no gradients on chrome" | Highlight removed (glass is flat); sweep beam is a 2px line, not a gradient | tokens, design system, step 7, specimen |
| PRD placeholder palette (`--accent #8a5a44`) | Replaced by a pointer to the tokens file | `PRD.md` section 7 |
| LS-09 vs sheet rank numerals | LS-09 now names them as allowed | `step-5-ia.md` |
| Specimen top-bar brand "taste" | "Lightwell" | specimen |
| Sheet foot label "patch" | "palette" (UI word for the patch is style guide) | specimen, design system |

## Not changed, for builders and the owner

1. Code and tests still carry the old values; this pass did not touch `src/`, `tests/` or `swift/`. To match the docs: `src/core/config.ts` and `tests/unit/config.test.ts` hotkey `ctrl+cmd+l` to `ctrl+cmd+k`; `src/core/paths.ts` `trashDir` and the `.trash` line in `src/core/index-md.ts` to `let-go`; `digest.max` clamp to 3..7 (a test sets 8); no `/seen` route, open counter via `PATCH {opened: true}`; sweep decisions `keep`, `let_go`, `regroup`.
2. The kept-mark string is "kept · fresh" in step 7 and the specimen but "kept · Fresh" in the IA, PRD and the plan's test. Not changed here because code asserts the capital F; pick one.
3. Failure copy "the file is in ~/Taste/pending" (step 7) vs `state/queue/` (PRD, outside the library by DR-11). Not in the review's list; one path is still needed.
4. IA "Fresh" is capitalised in prose as the ledge's name; only the on-screen label is lowercase.
5. `DECISIONS.md` and `HANDOFF.md` were not edited (outside the file list); HANDOFF items 2 and 3 are now resolved.
6. Steps 1 to 4 keep "Taste Library" and the old stamp wording as pre-rename history.
7. CLI names (`taste strip`, `--strip`) stay, since they are disk and code vocabulary.
8. Step 8 heuristic findings (Esc meanings, put-back undo, sweep summary, "fixed" read by screen readers) are outside this pass.
