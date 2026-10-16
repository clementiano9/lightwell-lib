# Gate 2: independent design verification (Lightwell)

Verifier: independent agent, refutation-biased. Date: 2026-10-01. Tools: Playwright (Chromium) on file:// URLs at 1280x900 and 390x844, `document.fonts`, a WCAG 2 relative-luminance script run in-page, DesignTaste ScoringRubric.md, tavily + firecrawl for the distinctiveness check. Screenshots: `wf-1280-*.png`, `wf-390-*.png`, `specimen-light-verify.png`, `specimen-dark-verify.png` in this folder. No design file was edited.

## Verdict table

| # | Check | Verdict | Evidence |
|---|---|---|---|
| 1a | Wireframes: console errors, all 8 routes | PASS | 0 console errors, 0 page errors across `#/table #/loupe/lfox #/deep #/deep?q= #/sheets #/sheets/<id> #/sweep #/settings` at both widths |
| 1b | Wireframes: horizontal scroll at 390 | PASS (document) / FAIL (Deep layer) | `documentElement.scrollWidth` = 390 on every route, but `#deep` with search results has `scrollWidth` 595 vs `clientWidth` 390: the `.matched` tooltips (`white-space:nowrap`, `visibility:hidden`) overflow the drawer and give it a horizontal scrollbar (wf-390-deep-search.png) |
| 1c | Wireframes: tab order and visible focus | PASS | DOM order skip link > top bar > lead > Fresh > row headers > rows > handle; focus ring measured `outline 3px solid #000` + `0 0 0 2px #fff` halo on every stop; Esc from Loupe returns focus to the opening frame (verified: `button.frame[data-id=g0]`) |
| 1d | Wireframes: counts, badges, unread dots (DR-22, DR-23, LS-09) | PASS with one note | No count, badge, dot or "n of m" anywhere; only dates, hex, paths, times. Note: the sheet shows rank numerals 1..5 beside each entry (wf-1280-sheet.png); LS-09 allows "the stamp" but not ranks. Harmless, but LS-09 should say so |
| 1e | Wireframes: library states 0 / 1 / 12 / 5,000, keep, fail, new visit | PASS | 0: search and dials hidden, owner-voice text. 1: "the first one". 12: lead "just developed", handle without sweep line. Keep: "kept · Fresh" + sliver; frames join Fresh only after "lay the table again" (9 -> 11, LS-03 holds). Fail: "not kept, retrying" + why, then "kept now" |
| 2a | Specimen: fonts load from local woff2, no network | PASS | 5 requests total, all `file://` (html, css, 3 woff2). `document.fonts`: Newsreader normal + italic and Commissioner all `loaded`; `fonts.check()` true for both; computed `font-family` resolves to Newsreader / Commissioner |
| 2b | Specimen: WCAG contrast, claimed vs measured | PASS (light) / FAIL (dark, gate) | 25 of 26 claimed ratios reproduce to 2 dp (table below). Dark `ink-3` on `glass` = 4.36 and it IS used for 11-12 px text on glass in the specimen (`.kv b`, `.fixer span`, `h3.fresh`): below AA 4.5. Also paper/glass claimed 1.06 light, measured 1.08 |
| 2c | Specimen: prefers-reduced-motion | PASS | `--dur-develop` 0ms, frame `transition-duration` 0s, fixer reveal 120ms, as specified |
| 2d | Specimen: light and dark both render, toggle | PASS | Dark via `prefers-color-scheme` applies tokens (`--paper` #231F1C), label flips to "noon" (specimen-dark-verify.png) |
| 2e | Specimen: DesignTaste rubric | NEEDS-OWNER-JUDGMENT | Gate: light passes, dark fails contrast. Light judged score 3.75 / 5 weighted; emotional match parked at 3 because the palette is now the documented Claude default (section C) |
| 3 | Distinctiveness | NEEDS-OWNER-JUDGMENT (BORDERLINE) | Fonts are clean: neither Newsreader nor Commissioner appears on any slop list found. The combination (cream paper + serif voice + amber/terracotta accent + tracked-out uppercase label) is the Claude Design house style named by The New Yorker, Muzli and HN. Banned list respected in tokens/specimen; `Roboto` sits in the wireframe fallback stack |
| 4 | Step 8 pre-build evaluation | done, see section D | 3 severity-3 heuristic findings, 2 think-aloud friction points per role, EG table: 5 met, 3 partly, 1 missed |
| 5 | Consistency IA / wireframes / PRD / design system | FAIL | 11 mismatches, 4 of them load-bearing: stamp text (3 variants), sweep third action (regroup / recut / discard), "fixed" semantics (IA says enriched only; PRD and specimen say seen), group vs strip vocabulary in files and UI |

Totals: PASS 8, FAIL 3 (1b Deep layer scroll, 2b dark contrast, 5 consistency), NEEDS-OWNER-JUDGMENT 2.

## Top 8 fixes, ranked by severity x EG impact

1. **Dark-mode meta text fails AA.** `design-tokens.css` dark `--ink-3` #938879 on `--glass` #2A2521 = 4.36. Raise dark `--ink-3` to about #9E9384 (gives >= 4.8 on glass) or forbid ink-3 on glass in `UX-DESIGN-SYSTEM.md` and switch `.kv b`, `.fixer span`, `h3.fresh` in `step-7a-specimen.html` to `--ink-2`. EG-04 (reading in the darkroom is where the owner is calmest; illegible meta breaks it). Rubric gate failure until fixed.
2. **Stamp text disagrees in three places.** IA, wireframes and PRD: `Lightwell: N references, run \`taste why\``. `step-7-visual.md` line 126 and `step-7a-specimen.html` lines 279/382: "Taste Library · 5 references · run taste why". `UX-DESIGN-SYSTEM.md` line 105 the same. Replace with the Lightwell form and keep the colon and backticks: the stamp is the single proof line (DR-30, EG-09) and the owner will grep for it.
3. **"Fixed" means two things.** `step-5-ia.md` change 1: fixed = enriched, no unread state. `PRD.md` line 37: fixed = "seen by owner or 24 h old", line 498 "become fixed on view", line 499 "opening marks seen", API `POST /api/clips/:uid/seen`. `step-7a-specimen.html` line 431: "enriched and seen". Pick the IA definition (it is the one DR-23 and EG-03 need) and delete the seen semantics from PRD 5.5, the API table and the specimen caption.
4. **Sweep's third action has three names.** Wireframes and IA: keep / let go / regroup, file goes to `~/Taste/let-go`. `step-7-visual.md`: keep, let go, or recut. `PRD.md` 502: keep / discard / recut, file goes to `.trash`. Settle on the IA set (let go, regroup, `let-go/`) in `PRD.md` and `step-7-visual.md`; "recut" is already the name for re-forming a group, so it cannot also mean re-filing one frame. EG-06 depends on "deleting feels like editing", which the verb carries.
5. **Deep drawer scrolls sideways at 390 on search.** `step-6b-wireframes.html` line 118: `.res .matched{position:absolute;...white-space:nowrap;visibility:hidden}`. Add `max-width:calc(100vw - 2*var(--side)); white-space:normal` or move the tooltip to `display:none` until hover/focus so hidden text does not widen the scroll container. EG-02 (the Returner's search is the moment).
6. **Amber appears more than once per screen in the system's own mock.** Rule (step-7 "Do", UX-DESIGN-SYSTEM colour rules): amber at most once per screen. Specimen table mock: two dial pointers + two dial centre dots + amber `edit` / `recut` links on hover; sheet: amber rule + amber `a` colour on any link. Either reword the rule to "amber for one class of live thing per screen" or make the dial pointer ink and keep amber for the stamp rule only. EG-04 (chrome competing with imagery).
7. **Group / strip / ledge leak into UI and files.** IA section 7: "strip" becomes **group** in UI and files (`groups/<slug>.md`), frame/ledge/strip stay internal. `PRD.md`: `strips/<slug>.md`, `strips:` frontmatter, Strip view `#/s/<slug>`, INDEX.md `## Strips`. `step-7a-specimen.html` line 363: "on the strips · dusk and grain", line 449 "pin to a ledge", line 450 "recut strip". `UX-DESIGN-SYSTEM.md` names the component **Strip (collection view)**. Decide once (IA says group) and sweep PRD 5.5, 5.6, 5.9 routes, INDEX.md headings and the specimen copy. Also the group-header actions differ: wireframes rename / regroup / unpin; specimen edit / recut.
8. **Empty-state copy contradicts its own rule and the wireframes.** `step-7-visual.md` line 98: "a pencil line ... without an imperative verb at the front"; line 115 and specimen line 438 begin "press the hotkey on anything...". Wireframes A9 use a different line entirely ("Nothing on the glass yet. The next thing I like, I keep, and it waits for me here."). Keep the step-6 lines (first person, no imperative) and drop the step-7 variant. EG-05.

Smaller items, no ranking: specimen palette card says latent dark "3A3430" but the token is #4A423B (`step-7a-specimen.html` line 252); Loupe top-right "fixed · 3 days" is a state word plus a relative count, which wireframe A2 (3) and DR-23 forbid; `.frame.demo` divs are focusable with no role or name; `edit`/`recut` links are `href="#"`; wireframe body stack includes `Roboto` (step-7 ban list) and should be `system-ui` only, as B7 claims; IA latent frame "source domain lettered small" vs design system "Frames never carry text" vs specimen "matte grey with no label"; step-6 B6 "no all-caps labels" and "machine role monospaced" vs step-7 uppercase stamp and "the app never uses a mono" (step 7 may override, but B6 should be marked superseded); PRD session card <= 3,000 chars vs IA SessionStart under 1.5k; PRD max 8 frame lines vs IA 3 to 7; PRD hotkey Ctrl+Cmd+L vs IA ⌃⌘K; PRD "ink-2 on paper about 5.2:1" (measured 6.10 with final tokens); glass highlight is a radial gradient on chrome while the Do-not list says no gradients on chrome.

## Taste calls only the owner can make (answer all five in one pass)

1. **Palette: keep Noon Paper, or shift one notch away from the Claude default?** A) Keep cream #F1EADF + amber #B8742A; it fits the light-table metaphor and the taste signal (The Little Fox). B) Keep the paper/glass pair but move the live mark from amber to the pencil blue-grey (#4A5A6A) and drop uppercase tracking on the stamp, which removes the two most-cited tells (rusty accent, tracked-out caps). Recommendation: B, because the fonts are already clean and the accent and the tracking are the only parts that read as generated; the metaphor survives a cooler mark.
2. **Dark ink-3: brighten the token or ban it on glass?** A) Brighten dark `--ink-3` to ~#9E9384 everywhere (one-line fix, slightly less recession). B) Keep #938879 and forbid it on glass, stepping meta on glass up to ink-2. Recommendation: A; one token, no component rules to remember.
3. **Dial pointers: amber or ink?** A) Amber pointers, accept two live marks per screen and rewrite the rule. B) Ink pointers, amber only for the stamp rule and the sweep beam. Recommendation: B; the dials are controls, not the one live thing, and the rule stays true.
4. **Fresh label: uppercase tracked stamp type or lowercase ledge type?** A) Keep `FRESH` in stamp type (distinct from owner-named ledges). B) Lowercase "fresh" in ledge type at ink-3, as every other ledge. Recommendation: B; it removes a documented AI tell and the step-6 rule "no all-caps labels" already asked for it; reserve uppercase for the stamp line only.
5. **Frame grain on fixed prints: 16 percent or lower?** A) 16 percent (current), visible paper on every print. B) 8 percent, grain mostly on the ground and latent frames. Recommendation: cannot be judged on gradient placeholders; defer to M0 with real screenshots in the frames (step-7 already says so). If a default is needed now, B, since screenshots of UI carry their own texture.

## C. Distinctiveness

### Fonts

- Newsreader (Production Type, OFL) and Commissioner (Kostas Bartsokas, OFL): no hit on any slop list. The Show HN audit list cited in DECISIONS.md names Space Grotesk, Instrument Serif, Geist, Syne, Fraunces ([HN 47865795](https://news.ycombinator.com/item?id=47865795)); the 16-pattern write-up adds Inter and the serif-italic accent word ([Developers Digest](https://www.developersdigest.tech/blog/ai-design-slop-and-how-to-spot-it)). Newsreader appears only as a listed alternative to Fraunces/Bodoni on a font-alternatives site, which is a classification neighbour, not usage evidence.
- Banned list: `rg` over tokens, specimen, PRD, implementation plan finds no banned family in use. `step-6b-wireframes.html` line 27 has `Roboto` in the fallback stack (greyscale skeleton, pre-step-7, but the step-7 ban says "anywhere").
- Fonts verdict: ACCEPTABLE, leaning distinctive. The pairing (optical-size text serif for the owner's voice, low-contrast humanist grotesque for chrome) is a sound editorial pair that the generators do not default to.

### Palette and combination

- The New Yorker (Sept 2026) describes the emerging Claude Design aesthetic as "beige- and cream-colored backgrounds, rusty orange-hued accents, and large serif typefaces that are italicized", with subheadings "tracked out" ([newyorker.com](https://www.newyorker.com/culture/infinite-scroll/the-ai-design-aesthetic-thats-taking-over-the-internet)). Muzli: Opus 4.7 "has its own house style it falls back to (warm cream backgrounds, Fraunces-style serifs, terracotta accents)" ([muz.li](https://muz.li/blog/claude-design-one-week-in-hacks-best-practices-tips-from-real-world-use)). HN: "Editorial layout, Cream canvas, Cobalt or Terracotta ink, Persimmon or Coral signal, Mono font" ([HN 48269907](https://news.ycombinator.com/item?id=48269907)). Panze's 2026 trend list names "default serif and sans pairings that read as AI-made" as fading ([panze.co](https://panze.co/blog/graphic-design-trends)).
- Lightwell's specimen has four of those five tells: cream canvas, serif voice with italic accent, amber/terracotta accent, tracked-out uppercase label (stamp, Fresh). It avoids the mono font and the italic-accent-word-in-a-sans-headline pattern. The ownable parts (paper/glass as a change of plane, state as print finish, pencil notes, veiled failure) are structural, not chromatic, and survive a palette shift.
- Combination verdict: BORDERLINE, between ACCEPTABLE and SPAMMED. Not SPAMMED because the structural devices are specific and the metaphor justifies cream and amber (light table, safelight); not clean because the first-glance read is the Claude default. Owner call 1 above is the lever.

### Replacement pairs (only if the owner wants distance; both keep the calm voice, both OFL, URLs HEAD-verified 200 font/woff2 on 2026-10-01)

1. **Alegreya (voice) + Alegreya Sans (chrome)**, Juan Pablo del Peral / Huerta Tipográfica. Same designer, so the pair is built to sit together; Alegreya is a calligraphic text serif with a real italic, Alegreya Sans is a humanist sans with the same rhythm. Rarely used in generated sites.
   - https://cdn.jsdelivr.net/fontsource/fonts/alegreya:vf@latest/latin-wght-normal.woff2 (43,476 B)
   - https://cdn.jsdelivr.net/fontsource/fonts/alegreya:vf@latest/latin-wght-italic.woff2 (44,456 B)
   - https://cdn.jsdelivr.net/fontsource/fonts/alegreya-sans@latest/latin-400-normal.woff2 (23,708 B) and `latin-500-normal.woff2` (23,928 B); static weights, no variable build on Fontsource
   - Licences: https://raw.githubusercontent.com/google/fonts/main/ofl/alegreya/OFL.txt and `.../ofl/alegreyasans/OFL.txt`
2. **Brygada 1918 (voice) + Hanken Grotesk (chrome)**. Brygada is a revived Polish text serif with soft modulation and a true italic, almost unseen on the web; Hanken Grotesk is a quiet low-contrast grotesque (already the sans in Territory 3). Both variable.
   - https://cdn.jsdelivr.net/fontsource/fonts/brygada-1918:vf@latest/latin-wght-normal.woff2 (23,520 B)
   - https://cdn.jsdelivr.net/fontsource/fonts/brygada-1918:vf@latest/latin-wght-italic.woff2 (24,392 B)
   - https://cdn.jsdelivr.net/fontsource/fonts/hanken-grotesk:vf@latest/latin-wght-normal.woff2 (34,704 B)
   - Licences: https://raw.githubusercontent.com/google/fonts/main/ofl/brygada1918/OFL.txt and `.../ofl/hankengrotesk/OFL.txt`
   Also verified reachable if wanted: Literata vf (normal 110,080 B, italic 113,180 B), Petrona vf, Albert Sans vf at the same CDN path pattern.

## D. Step 8 pre-build evaluation of the wireframes

### Nielsen heuristic evaluation (severity 0-4; top findings only)

| Sev | Heuristic | Finding | Where |
|---|---|---|---|
| 3 | Visibility of system status | Pinned-row faces freeze between visits (PG-04) and daemon additions land beyond the face. Nothing on the Table tells the owner a row grew; the only cue is a Deep visit. Deliberate (LS-03), but the design has no "something changed since last visit" signal at all, so the Returner can miss a week of enrichment with no feedback. Needs a one-line visit note, not a badge | A1 (15), PG-04 |
| 3 | Error prevention / recognition over recall | Sweep: "done" applies up to ten irreversible-feeling marks with no summary; undo lasts until the next visit, but the next visit can be the same minute (⌘R). Show the post-done edit with the let-go frames named before they move | A6, SW-07 |
| 3 | Match to the real world | "fixed", "latent", "developing" reach the screen reader (IA 2.8) while the voice guide bans darkroom words from the UI. A blind owner hears the metaphor the sighted owner never sees; "developing" alone is fine, "fixed" is jargon | IA 2.8, B5 |
| 2 | Consistency and standards | Esc has four meanings (hide why-line, close Loupe, clear search, close Deep) resolved by focus position; a focused search field with text swallows the first Esc so Deep needs two presses, documented but easy to mis-predict | B4, `onEsc` |
| 2 | User control and freedom | Lead frame "put back" hides it for 60 days with no undo (LF-03 says no next, no shuffle). A mis-click loses a resurfaced frame for two months | A1 (10) |
| 2 | Flexibility and efficiency | Rows use a roving tab stop (good), but dials are reachable only via Tab through the header or ⌘⌥ arrows; at 390 they live behind a "light" button with no shortcut hint | B4, 390 top bar |
| 1 | Aesthetic and minimalist | Sheets entry shows hex both as swatches and as text, then again in the terminal block below; three renderings of the same five values on one screen | A4 |
| 1 | Help and documentation | `taste doctor` is named once at setup and in Settings > About only; a daemon-down state on the Table says "Lightwell isn't running" with "start it . taste doctor" (B3), fine, but Chrome's held-keep state has no path to doctor | B3 |

Verified OK (no finding): no horizontal page scroll, focus return on Esc, no counts, keep preselected on sweep, dials dim in place, LS-03 holds under simulated keeps, 0/1/12/5000 states differ as the IA table says.

### Simulated think-aloud, three roles, three critical flows

**Clipper, 2-second clip (Flow 1), wireframe A5 + simulate-a-keep.**
- Thinks: "⌃⌘K, did it take?" Sees a matte mini frame bottom-right with "kept · Fresh" and a faint "add a line". Feels: done. Friction 1: the sliver is a link that takes focus if clicked, and a second ⌃⌘K within 2 s opens a text field; the mark that promised "never takes focus" now holds focus in a floating panel. Friction 2: on failure the mark says "not kept, retrying" and stays; the simulated path resolves to "kept now" after 4 s, but there is no statement of where the file is until day two ("~/Taste/pending" in step-7 copy, `state/queue/` in the PRD, two different places). Verdict: EG-01 met on the happy path, the failure copy needs one path.

**Returner, half-remembered item (Flow 2), `#/deep?q=grainy dusk game`.**
- Thinks: "that grainy dusk game menu". Types without clicking; the search field catches the keystroke, Deep slides up, results appear "closest" first with no count. Feels: relief that the Table underneath did not move. Friction 1: the "matched:" reason is hover/focus only and the first result's reason is not shown by default, so the first glance gives no confirmation that the hit is for the right reason; at 390 the hidden reasons widen the drawer (fix 5). Friction 2: dials are the natural second move ("I remember it was warm") but at 390 they are behind "light" and the search field keeps focus, so the second query costs three taps. Verdict: EG-02 met at desktop, partly at narrow width.

**AI-delegator, reading a contact sheet (Flow 3), `#/sheets/<id>`.**
- Thinks: "did it actually use my stuff?" Sees the stamp line first in monospace, then harness, time, trigger ("fired on landing page"), the task in quotes, five entries with why and path, style guide, pulled later, left out, then the exact text the model got and `taste why`. Feels: certain. Friction 1: "used / not this" are plain toggles with no explanation of effect; the IA says marks feed ranking, the screen does not. Friction 2: the specimen's stamp text differs from the wireframe's and the PRD's (fix 2), so the line the owner learns to look for in the terminal will not match the one in the app. Verdict: EG-09 met; EG-08 cannot be judged from wireframes (depends on model output).

### Emotional Impact Check, EG-01..09

| EG | Moment | Verdict | Design element responsible |
|---|---|---|---|
| EG-01 finished and unburdened at save | 300 ms after ⌃⌘K | Met | Matte mini frame + "kept · Fresh", no question, auto-dismiss (A5, simulate-a-keep); the same object later appears on Fresh |
| EG-02 quiet confidence nothing is lost | first search | Met (desktop), Partly (390) | Type-over-the-glass, images first, no count, no-match line with "closest by colour"; at 390 the hidden match reasons widen the drawer and the dials are a tap away |
| EG-03 treasure chest, not backlog | opening screen | Met | One lead frame with the owner's quote, Fresh without a number, fixed row order, "earlier ones are in Deep" instead of overflow; empty regions omitted (LS-05 verified at size 12) |
| EG-04 calmer leaving than arriving | any chrome-vs-imagery moment | Partly | Wireframes: fine. Specimen: two amber dials + amber links + uppercase tracked labels compete with the frames on the home mock; dark meta text under AA strains reading in the darkroom |
| EG-05 warm and inhabited | empty collection, clip without note | Partly | Owner-voice empty states exist (A9) and the pencil note is first in the Loupe; but a frame with no note shows "add a line" as a button, and the Loupe's `still developing on this Mac` meta is the only text on a latent frame, which reads as a database row |
| EG-06 pride, curator not hoarder | weekly sweep, shareable view | Partly | Sweep is bounded (ten, keep preselected) and "this week's edit" renders as a sheet; but the verb set is unsettled (regroup / recut / discard) and the export is a stub, so the publication moment is not yet designed |
| EG-07 theirs for good | first sight of the folder, first export | Met | Absolute path, "copy path", "show in Finder", "processed on this Mac" on every Loupe; Settings > Privacy states the network record and export in plain words |
| EG-08 output looks like theirs | first render after a design prompt | Missed (not designable here) | Depends on the model consuming the sheet; the sheet gives hex, mood, why, path and a style guide, which is the right material, but no wireframe shows the owner the result side by side with the references |
| EG-09 sure the library was consulted | first line of the model's context | Met | Stamp line first in the sheet view and in the terminal block; `taste why` output on the same screen; "fired on" names the trigger |

### URD cross-reference, unresolved

- URD-10 (learnable places): PG-04 frozen faces conflict with "see what the daemon added" (heuristic 1 above).
- URD-13 (nothing pushed): the Deep handle's sweep-day line is the only push and it is plain text; holds.
- URD-26 (prove it fired): holds, pending stamp text alignment.

### Summative readiness (brief)

Moderated, in-person, on the owner's own Mac with the design-inspirations seed imported: Task 1 keep five things from five surfaces (SAM immediately after each mark, target low arousal, high valence); Task 2 find "the grainy dusk game menu" (success within 2 queries, AttrakDiff2 pragmatic items right after); Task 3 open the Table cold after 3 days away (Reaction Cards picked within 30 s of open, target calm / inviting / personal); Task 4 run a design prompt in Claude Code and point at the stamp (ask "did it use your references?", semantic differential generic-vs-mine on the output). Judge on real frames, not on the specimen gradients.

## Appendix: contrast, claimed vs measured (WCAG 2, computed from the rendered token values)

| Pair | Claimed light / dark | Measured light / dark |
|---|---|---|
| ink on paper | 12.53 / 12.98 | 12.53 / 12.98 |
| ink on glass | 13.54 / 12.04 | 13.54 / 12.04 |
| ink on ledge | 11.12 / 13.88 | 11.12 / 13.88 |
| ink-2 on paper | 6.10 / 7.49 | 6.10 / 7.49 |
| ink-2 on glass | 6.60 / 6.94 | 6.60 / 6.94 |
| ink-2 on ledge | 5.42 / 8.01 | 5.42 / 8.01 |
| ink-3 on paper | 5.07 / 4.70 | 5.07 / 4.70 |
| ink-3 on glass | 5.48 / 4.36 | 5.48 / **4.36 (used at 11-12 px, fails AA)** |
| ink-3 on ledge | 4.50 / 5.03 | 4.50 / 5.03 |
| amber-text on paper | 4.98 / 8.13 | 4.98 / 8.13 |
| amber-text on glass | 5.39 / 7.54 | 5.39 / 7.54 |
| pencil on paper | 5.93 / 7.91 | 5.93 / 7.91 |
| pencil on glass | 6.41 / 7.33 | 6.41 / 7.33 |
| failed on paper | 6.40 / 5.72 | 6.40 / 5.72 |
| failed on glass | 6.92 / 5.30 | 6.92 / 5.30 |
| amber on paper (graphic) | 3.16 / 6.68 | 3.16 / 6.68 |
| amber on glass (graphic) | 3.41 / not stated | 3.41 / 6.19 |
| latent-ink on latent (graphic) | 3.38 / 4.27 | 3.38 / 4.27 |
| latent on glass | 1.53 / 1.54 | 1.53 / 1.54 |
| rule on paper | 1.29 / 1.34 | 1.29 / 1.34 |
| glass on paper | 1.06 / 1.08 | **1.08** / 1.08 |
| ink on select | 10.25 / 8.66 | 10.25 / 8.66 |
| not claimed: ink-3 on latent | | 3.58 / 2.83 (if latent frames ever carry the IA's domain lettering, this is the pair that fails) |

Rendered-element samples (actual computed colour over actual background): light stamp 6.60, loupe kv label 5.48, fixer 5.48, tag 6.60, Fresh label 5.48; dark stamp 6.94, loupe kv label 4.36, fixer 4.36, tag 6.94, Fresh label 4.36.

## Appendix: DesignTaste scoring (light theme, specimen table + loupe + sheet mocks)

Gate: colour semantics PASS (amber = live mark, pencil = owner's hand, failed = red, amber-text = link/focus; written before scoring; note amber-text doubles as link colour, which is a second job); CTA count PASS (none, DR-22); type families PASS (2); copy register PASS; steps per decision n/a; contrast PASS light, FAIL dark.

| Dimension | Score | Evidence |
|---|---|---|
| Focal clarity | 4 | The lead frame with the owner's pencil line is the one thing and it does real work (LF-01); the two amber dials pull the eye second |
| Emotional match | 3 | Calm is reached through cream + serif + amber, which is now the category cliché for "calm editorial" (section C); the structural devices (paper/glass, finish-as-state) would earn a 5 under a palette that is not the default |
| Voice authenticity | 4 | Margin-note register is specific ("saved while playing The Little Fox"); "Nothing here yet, and that is fine." is close to generic reassurance copy |
| Reward tangibility | 5 | State is read from the print itself (latent grey, quarter-saturated developing, veiled failed); no bar, ring or dot anywhere |
| Motion intentionality | 4 | Develop as a 900 ms settle on open only, sweep beam once; specified and content-specific, but not yet seen on real frames |
| Production value | 4 | Type and spacing precise, hairlines and 2 px radii consistent; print placeholders are visibly CSS gradients and the dark glass glow is a gradient on chrome, which the system itself forbids |

Weighted (functional screen weights, 60 measurable / 40 judged): gate passes light, judged mean 4.0; emotional match at 3 is the only dimension where the cheap fix (palette shift) raises the score. Single-rater score; per the rubric this should be confirmed by a second rater before it is quoted.
