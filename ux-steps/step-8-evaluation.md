# Step 8: Evaluation and Iteration

**Product:** Lightwell (CLI `taste`, folder ~/Taste)  ·  **Type:** local-first reference library (app + clipper + CLI + MCP server)  ·  **Audience:** creators and builders who work with AI harnesses  ·  **Domain:** personal creative reference management and AI context retrieval

> Prompt: UxPipeline PromptLibrary.md STEP 8  ·  Schema: OutputSchemas.md Step 8  ·  Evaluator: independent, refutation-biased; did not design or build the app. Inputs: step-3 (EG-01..09, DR), step-5-ia.md, step-6-wireframes.md, step-7-visual.md, UX-DESIGN-SYSTEM.md, DECISIONS.md, verification/gate-2-design.md and gate-2-fixes.md, DesignTaste ScoringRubric.md.

## Method

- Snapshot of the repo (no node_modules, dist, .git) built in a scratchpad with `bun install`, `scripts/build.sh`, `scripts/build-swift.sh`. Nothing under the real home was read or written; `codex` was never called.
- Five sandbox libraries, each with its own daemon on a free port: **notes** (33 seed files from ~/ai-projects/design-inspirations, read-only, imported with the owner note map, `enrich --drain` 41 s, 33 fixed, 0 network calls), **bare** (same files, no notes), **empty**, **one** (The Little Fox, left latent), **twelve** (12 seeds plus one frame forced to fail with `TASTE_TEST_FAIL_STAGE=*`).
- The app was driven with Playwright over Chrome at 1280x900, 800x900 and 390x844, light and dark, signed in through the gate flow (`/auth?t=<token>`, as tests/ui does). Every number below comes from `getComputedStyle`, `getBoundingClientRect`, `performance.now()` or the CLI; every finding names a screenshot in `verification/step8-*.png`.
- The CLI and the real `taste hook claude-prompt` were run with JSON on stdin as Claude Code sends it. Axe (axe-core 4.13) ran on Table, Loupe and Sheets at 1280 and 390: **0 serious or critical violations** in both themes.
- Not exercised here: the macOS hotkey tile and the Chrome extension need a human gesture; their code (swift/agent/Mark.swift, extension) and the M6 test evidence (mark in 281 ms after a worker restart) were read instead.

Library facts that frame every finding below: the seed import yields **no "dusk and grain" group**. After the Gate A grain retune only The Little Fox is `grainy` and only WLPPR Home is `dusk`, so the pair never reaches the 4-frame floor. The daemon cut three groups instead: `bright and muted` (11), `cool and vivid` (6), `bright and cool` (4). The HANDOFF note about green screens in "dusk and grain" describes a library enriched before that retune.

---

## 1. Heuristic evaluation (Nielsen 10, severity 0 to 4)

Severity: 4 catastrophe, 3 major, 2 minor, 1 cosmetic. Counts: **sev 4: 1, sev 3: 5, sev 2: 9, sev 1: 5** (20 findings).

| # | Sev | Heuristic | Finding | Evidence |
|---|---|---|---|---|
| H1 | 4 | Visibility of system status; Recognition over recall | **Sweep cards show no picture.** Every frame in the sweep renders at 0 x 0 px inside its 204 px holder, so the owner is asked to keep, let go or regroup ten things they cannot see. `this week's edit` (after done) renders the same frames correctly. | `step8-notes-sweep-1280-light.png`, `-1280-dark`, `-390-light`; measured on bare: `button.frame` rect `[37,447,0,0]`, computed `height: 0px; width: 0px`, image `naturalWidth 282, complete: true`. Cause: `app/pages.css:110` sets `height: auto; width: 100%` on a button whose parent `li.frame-item` has `flex: none` and no width |
| H2 | 3 | Visibility of system status | **The prompt hook is silent on the IA's own example.** `build the landing page for the sample flip engine` fires the design gate (`gated: true`) but no frame clears `digest.min_score` 0.25, nothing is pinned, so `taste hook claude-prompt` prints nothing: no stamp, no `Lightwell: no close references, run taste why` line (IA 2.9, Flow 3 step 2), and `taste why` has no record of the decision (it lists sheets only). `taste stats` already reports `sheet on gated design prompts: 0.667 (target > 0.95)`. | CLI transcript: hook wall time 140 ms, empty stdout; `events.jsonl` `{"e":"digest","gated":true,"injected":false,"chars":0}`; `taste why --last 3` lists two sheets, not the silent prompt. Code: `src/hooks/claude.ts:17-20` returns `null` when `reply.text` is empty |
| H3 | 3 | Match between system and the real world | **The library style guide contradicts the owner's taste.** With nothing pinned or marked used, `computePatch` averages all 33 frames: palette `#ffffff #989898 #7c79ca #040608 #50adcd #ac6671`, mood `clean, cool, bright, muted`. `#50adcd` is Anchor Select's cyan and `#7c79ca` is Reflectly's purple, while the same block lists all three Anchor frames under `avoid`. The owner's stated signal (grain, dusk, warm) appears nowhere. This block is handed to the model on every sheet. | `step8-notes-sheets-1280-light.png` (style guide foot), `PATCH.md` in the sandbox, sheet text line `Patch: palette ... avoid Anchor...`. Code: `src/core/patch.ts:131` clusters every row; the `avoid` filter at `:115` only names titles |
| H4 | 3 | Aesthetic and minimalist design; Visibility | **A 33-frame library opens almost empty.** With no owner pin the Table is one lead frame plus one Fresh frame: 2 of 33 frames visible, imagery covers 6.7 percent of the viewport at 1280, 4.4 percent on bare (1 frame). The note "Everything I've kept is in Deep. When a group feels like mine, I pin it here." only renders when Fresh is also empty, so the owner is not told where the other 31 are except by the small "earlier ones are in Deep" link. | `step8-notes-table-1280-light.png`, `step8-bare-table-1280-light.png`; measurement `framesVisible: 2, frameAreaShare: 6.7`. With two groups pinned the Table is what the design intended (`step8-bare-table-pinned-1280-light.png`, 17 frames) |
| H5 | 3 | Visibility of system status; Error recognition | **A failed frame carries no words on the Table.** The veil and 2 px red foot rule render, but the state matrix's label ("not kept, retrying" or any text under the frame) does not exist; only assistive technology hears "could not be developed". The Loupe does say "I couldn't read this one. It is kept. taste doctor says why." | `step8-twelve-table-1280-light.png` (first Fresh frame, dark veil), `step8-twelve-failed-loupe-1280-light.png`; measured `::after` background `rgba(20,14,10,0.68)`, `::before` inset `rgb(138,59,47) 0 -2px`, `innerText: ""` |
| H6 | 3 | User control and freedom | **A frame can stay "developing" with no way out in the UI.** A dropped 1x1 PNG failed OCR (`ocr: error:vision-exit-1`), `enrich.done` stayed false and the Table showed it quarter-saturated for 45 s and beyond; the Loupe says "still developing on this Mac" indefinitely. The only recovery is `taste reindex --enrich-missing`, which no screen names. | `step8-notes-flow-clipper-after-1280-light.png`; frame file `state: developing`, `enrich.done: false`; measurement `developedMs: -1` after 45 s |
| H7 | 2 | Consistency and standards | **Group "why here" is a tag list, not a reason.** DP-03 asks for "a reading the daemon can state in under ten words"; the fixer is the three most shared terms (`bright, muted, clean`) and the title is the first two of them (`bright and muted`), so the row name and its explanation say the same thing twice. Light adjectives are the only vocabulary the daemon has. | `step8-notes-deep-1280-light.png`, `step8-notes-group-1280-light.png`; `src/core/strips.ts:71-77` |
| H8 | 2 | Aesthetic and minimalist design | **Tags repeat the mood words.** 28 of 33 frames carry `clean`; for 29 frames the tag set equals the mood set (`mood: grainy/warm`, `tags: grainy, warm`), so the Loupe shows the same two words as a mood line and again as chips 40 px below. Only 7 frames carry a non-light tag (`large type`, `wordmark`, `furniture`, `stool`, `people`, `art`, `illustrations`). | `step8-notes-loupe-1280-light.png`; `taste list --json` dump (notes and bare) |
| H9 | 2 | Match between system and the real world | **The summary line leaks template words into search.** Every frame's summary reads `Image; <mood> palette.`, so a prompt containing "palette" matches 5 unrelated frames with `why: words: "warm", "palette"`, and `rose test` (a flat test image) reached the sheet at rank 5. | `taste why` output for the dusk prompt; `src/enrich/stages/summary.ts:18` |
| H10 | 2 | Aesthetic and minimalist design | **Lead frame layout at 1280.** A portrait phone screenshot is capped at 300 px high, so the lead is 169 x 300 px with a 392 px text column beside it and 613 px (49 percent of the glass) empty to the right; B2 planned "lead image 5/12 with text to its right" (502 px). The `.lead-words` block sits at the frame's foot (`align-items: end`), leaving 180 px of empty glass above the words. | `step8-notes-table-1280-light.png`; measured `frame {w:169,h:300}`, `words {l:238,w:392}`; `app/views.css:132-138` |
| H11 | 2 | Match between system and the real world | **Loupe copy reads as a database row for imports.** `source: kept from a file · link and thumbnail kept` (there is no link for a file import), `groups: none yet`, and for the lead "from the shelf" the only context line is the date `2 Jul` because imports have no source moment. | `step8-notes-loupe-1280-light.png`, `step8-notes-table-1280-light.png`; `app/views/loupe.js:172, :267, :113` |
| H12 | 2 | Aesthetic and minimalist design | **Sheets render the same five hex values three times.** 49 six-digit hex strings and 24 swatches on one sheet (entries, style guide, terminal block); the terminal `<pre>` is 3808 px wide inside an 878 px column (358 px at 390) and scrolls sideways. | `step8-notes-sheets-1280-light.png`, `-390-light`; measured `hexMentions: 49, swatches: 24, terminalWidth: 3808` |
| H13 | 2 | Consistency and standards | **The in-window kept mark is not the designed mark.** A drop on the window shows a text-only quiet line at the bottom-left (`.quiet-line { left: 24px; bottom: 24px }`) for 3.2 s; the design system specifies a glass tile at the bottom-right with a 36 px latent frame, 1.6 s hold, 0.4 s fade. The hotkey tile (Mark.swift) does follow the spec. | `step8-notes-flow-clipper-mark-1280-light.png`; measured `markShownMs: 72, markGoneMs: 3272`; `app/base.css:276-291` |
| H14 | 2 | Help and documentation | **`taste doctor` says "all good" under a warning.** After one `taste add` the report prints `warning INDEX.md is stale; run taste reindex` and then `all good`; Settings > About shows `index ok`. | CLI transcript; `app/views/settings.js:90` |
| H15 | 2 | Flexibility and efficiency | **The sweep is 60 labelled radio controls.** Ten cards x (keep, let go, regroup) plus a key hint each, at 1280 and at 390 (two columns, ten screens tall). The wireframe's look-alike pairs and the proposed-group row exist, but the proposal is a repeat of the daemon's group with its tag-list name. | `step8-notes-sweep-390-light.png`; measured `radios: 30`, text `keep K let go L regroup R` x10 |
| H16 | 1 | Consistency and standards | Loupe step label reads "this row" when opened from search results, "fresh" from Fresh; the IA names the origin row. | `step8-notes-flow-returner-loupe-1280-light.png`; `app/views/loupe.js:232` |
| H17 | 1 | Aesthetic and minimalist design | "handed out" lists the same sheet twice when the same prompt ran twice (one line per sheet, no collapse). | `step8-notes-loupe-1280-light.png` |
| H18 | 1 | Consistency and standards | The hotkey tile uses `Georgia-Italic` and the system sans, not the bundled Newsreader and Commissioner, and stays paper-light on a dark desktop (dark glass is used only for failure). | `swift/agent/Mark.swift:48, :67, :82` |
| H19 | 1 | Visibility of system status | `used` / `not this` confirm only through `aria-pressed` and a live-region string ("Marked used."); nothing visible changes beyond the button border. | `step8-notes-flow-ai-used-1280-light.png` |
| H20 | 1 | Help and documentation | The daemon-down banner is correct and calm ("Lightwell isn't running on this Mac. Start it with taste daemon start, or run taste doctor.") but the base view behind it goes blank rather than keeping the last table. | `step8-one-daemon-down-1280-light.png` |

Verified without a finding: no horizontal page scroll at any width (`scrollWidth` equals the viewport on every screen, Deep included); no counts, badges or unread marks on any human surface (only dates, hex and "kept 2 Jul"); 0 uppercase elements; italic only on `.note`; fonts load as Newsreader and Commissioner from local woff2; minimum measured text contrast 5.63 light and 5.03 dark on every screen sampled (ink-3 on glass); focus returns to the opening frame after Esc from the Loupe and after closing Deep; Esc clears the query first, then closes Deep, then returns to the Table (three presses from a result); keep is preselected on every sweep card; dials dim in place; "The table holds seven" guard present; let go moves files to `let-go/` with a 10 s undo; `taste add` returns in 50 ms and prints `kept · fresh` with the file path; a duplicate drop says `already kept`.

---

## 2. Simulated think-aloud, three work roles, three critical flows

**Clipper, Flow 1, keep something and see the confirmation.** Performed as `taste add rose-test.png --note "a test keep"` and as a file drop on the Table at 1280 light.
- Thinks: "did it take?" Does: drops the file. Sees: a hairline tile at the bottom-left, `kept · fresh`, 72 ms after the drop; the frame appears at the left of Fresh in the same 72 ms as a matte latent print; focus stays where it was (`document.activeElement` is `body` before and after). Feels: done. The CLI path is the same feeling: `kept · fresh  2026-10-01-rose-test  <path>` in 50 ms wall time.
- Friction 1: the mark is text only and at the wrong corner (H13); the thing that later appears on Fresh is not the same object the design promised, so the "recognition later closes the loop" idea (step 7 arc) is lost on this surface.
- Friction 2: the line stays 3.2 s (spec 2.2 s), long enough to read twice.
- Friction 3: the second keep of a bad image (1x1 PNG) never finished developing; the owner has no way to know why or to retry from the UI (H6).
- Verdict: EG-01 earned on the hotkey (code-read) and CLI, earned with a weaker object in the window.

**Returner, Flow 2, find "the grainy dusk game menu" and open it.** Performed by typing on the Table (focus on `#main`), 1280 light, notes library; repeated on bare.
- Thinks: "that grainy dusk one." Does: types without clicking. Sees: the field catches the first key, Deep slides over the Table, results land 1,077 ms after the first keystroke (21 characters at 40 ms plus the 150 ms debounce), The Little Fox is rank 1 of 4, the Table underneath is untouched (`scrollTop` 0 before and after). Feels: relief.
- Does: presses Enter in the field; focus jumps to the first result and its reason appears: `matched: words: "grainy", "dusk"; owner note`. Presses Enter again: the Loupe opens with `back to deep`, the pencil line "Grain, dusk light, soft polygon shapes, warm gradient.", six hex swatches, `grainy · warm`. Presses Esc: back on the result with focus on it; Esc, Esc: Table, query cleared, focus on the Deep handle.
- Friction 1: on bare (no notes) the fox and WLPPR Home tie at 0.366; the fox is first only by tie order, and "game menu" contributed nothing (no OCR words in the frame). The second query the IA budgets for would be needed if the tie broke the other way.
- Friction 2: the reason is hidden until hover or focus; at 390 the first glance gives no confirmation that the hit is for the right reason (same as the wireframe finding, still true: `tipVisible: 0`).
- Friction 3: the Loupe's `groups: none yet`, `kept from a file · link and thumbnail kept` and the raw absolute path make the right column read as a record, not a note (H11).
- Verdict: EG-02 earned in one query, with a weak margin on bare.

**AI-delegator, Flow 3, read the Sheets view and run `taste why`.** Performed with the real hook (`taste hook claude-prompt`, JSON on stdin) on three prompts, then the Sheets view at 1280 light.
- Thinks: "did it actually use my stuff?" Does: types the IA's example `build the landing page for the sample flip engine`. Sees: nothing. No stamp in the harness, nothing in Sheets, `taste why` still shows the previous sheet (H2). Feels: confused, the exact feeling EG-09 names as failure.
- Does: types `design the menu screen with a grainy dusk warm palette like my references`. Sees: `Lightwell: 5 references, run taste why` as the first line, 161 ms after the prompt; the sheet is 3,235 chars; in Sheets the 2 px live rule, the stamp, `claude code · 1 Oct 20:50`, the task line in Newsreader, five entries with image, rank, title, type, mood, hex, why and path, the style guide block, and the verbatim text block. Feels: certain it fired, then uneasy reading the style guide: `mood clean, cool, bright, muted`, a cyan and a purple in the palette, and `avoid Anchor...` on the next line (H3). "That is not my taste, that is the average of my screenshots."
- Does: clicks `used` on entry 1. Sees: the button border darkens, `aria-pressed=true`, nothing else (H19). Runs `taste why`: the same sheet, scores and why lines, file path. Good.
- Friction: `pulled later` and `left out` are absent (known API gap); the terminal block scrolls sideways (H12).
- Verdict: EG-09 earned only when references clear the floor; EG-08 undermined by the style guide on this seed.

---

## 3. Emotional Impact Check (EG-01..09)

| EG | Moment | Verdict | Design element responsible, with the measurement |
|---|---|---|---|
| EG-01 finished and unburdened at save | 300 ms after the keep | **Met** | CLI returns in 50 ms with `kept · fresh` and the path; drop mark at 72 ms, no focus change, Fresh updated at 72 ms; hotkey tile (Mark.swift) is non-activating, 288x52 at bottom-right, 160 ms in, 1.6 s hold. Weak spot: the in-window mark is text at the bottom-left (H13) |
| EG-02 quiet confidence nothing is lost | first search for the half-remembered item | **Met** | Rank 1 in one query on notes (0.514 vs 0.366) and bare (tie at 0.366); reason line on focus; Table untouched under Deep; Esc returns focus. Risk: the bare tie and the hidden reason at 390 |
| EG-03 treasure chest, not backlog | the opening screen | **Partly** | No counts, no badges, no unread marks (0 badge-like elements, 0 digits other than dates). But with nothing pinned the Table shows 2 of 33 frames and 6.7 percent imagery (H4), and the lead is a frame with no note whose only line is `2 Jul`. With two pins it is the designed screen (17 frames, rows in a fixed order) |
| EG-04 calmer leaving than arriving | any moment chrome competes with imagery | **Partly** | Table: 9 controls and 15 text blocks, no live colour except links and the focus ring, min contrast 5.63 / 5.03, both themes quiet (`step8-notes-table-1280-dark.png`). Sheets: 49 hex strings and 24 swatches compete with five thumbnails (H12). Sweep: 60 radio labels and no pictures (H1, H15) |
| EG-05 warm and inhabited | an empty collection or a clip without context | **Partly** | Owner lines are present and in the right voice (empty table, `the first one`, sweep opening, `Nothing to sweep this week.`, `No AI has asked yet...`). But the shelf picked a note-less frame (`note: null`, source `2 Jul` only), the Loupe says `none yet` and `kept from a file · link and thumbnail kept`, and tags duplicate moods (H8, H11) |
| EG-06 pride, curator not hoarder | the weekly sweep and the shareable view | **Missed** | The sweep moment is lost: ten blank 0 x 0 frames with titles and radios (H1). `this week's edit` after done does read as a sheet (`step8-notes-sweep-edit-1280-light.png`), and `export a page of this group: copy the command` exists on the Group view, so the fix is one CSS rule away |
| EG-07 theirs for good | first sight of the folder, first export | **Met** | Setup step 1 shows the folder path in plain type; every Loupe shows the absolute path, `copy path`, `processed on this Mac`; Settings > Privacy states what leaves and what AI tools receive; `taste stats` records 0 network calls over 34 enrichments; `taste export` command on Settings > Library |
| EG-08 output looks like theirs | first render after a design prompt | **Missed** (on this seed) | The material handed over averages the library: palette `#ffffff #989898 #7c79ca #040608 #50adcd #ac6671`, mood `clean, cool, bright, muted`, while the same block says `avoid Anchor Content; Anchor Home; Anchor Select` (H3). The five ranked frames are right (fox first); the guide beneath them points the model the other way |
| EG-09 sure the library was consulted | first line of the model's context after a design prompt | **Partly** | When frames clear the floor the stamp is the first line in 161 ms and Sheets repeats it under a 2 px live rule. On the IA's own example prompt the hook is silent and `taste why` cannot explain it (H2) |

Tally: Met 3 (EG-01, EG-02, EG-07), Partly 4 (EG-03, EG-04, EG-05, EG-09), Missed 2 (EG-06, EG-08).

---

## 4. Calm and taste review

### Against the owner's taste signals (DECISIONS.md)

- **Quiet grounds, imagery leads.** The rose-bone paper and glass pair reads as one plane; frames are the only colour on the Table and in Deep; the 8 percent print grain is visible on the matte latent print and on `the first one` without reading as a filter on real screenshots (`step8-one-table-1280-light.png`, `step8-notes-loupe-1280-light.png`). The dark room holds: dark glass, no glow, the slate-blue live mark only on links and the focus ring.
- **Grain and dusk warmth.** The Little Fox renders well in the Loupe and in results. But the library-wide voice of the product (style guide, group names, sweep proposal) speaks in `clean, cool, bright, muted`; the product's machine vocabulary is the opposite of the signal in the owner's notes.
- **Imagery leads, except where it does not.** Two screens invert the rule: the Sweep (titles and radios, no pictures, H1) and the Sheets detail (hex text dominates, H12).

### AI-slop markers (DesignTaste five-ingredient bundle, counted only when unjustified)

Gate: colour semantics PASS (live = links, focus, stamp rule, selection; pencil = owner's notes; failed = red veil rule; no other hue in chrome). CTA count PASS (0 filled buttons anywhere). Type families PASS (2). Copy register PASS (owner-voice lines are specific; the machine never says "you have"). Contrast PASS (min 5.63 / 5.03 on sampled text; axe 0 serious).

Bundle count: 1 of 5 present, justified (serif as the owner's voice only; measured: italic appears only on `.note`). No gradient, no card radius above 6 px, no greeting, no accent CTA. The Gate 2 tells (cream, terracotta, tracked caps) are gone: 0 uppercase elements, accent hue 210 instead of 30. Residual risk: the empty state (`step8-empty-table-1280-light.png`) is a large light serif display line over a muted ground with an italic sub-line, which is the one composition that still reads as the generated editorial default; it is justified by the voice rule but a reader would not know that.

Judged dimensions (single rater; per the rubric a second rater should confirm): focal clarity 3 (the lead does real work, but on an unpinned library it is one small frame in 90 percent empty glass), emotional match 4 (the paper, glass and finish-as-state devices are specific to this product; the machine words are not), voice authenticity 4, reward tangibility 4 (state is read from the print; the kept mark in-window is a text line), motion intentionality 3 (develop and loupe grow are specified and run; not re-checked under reduced motion here), production value 4 (type and hairlines precise; sweep cards collapse).

### Auto-grouping quality

- No `dusk and grain` group can form on this seed after the grain retune (1 grainy frame). The three groups cut are light-adjective pairs. `bright and muted` holds a pet shop, a supplement store, a recipe app, Cosmos, a budgeting app, a chat UI and a PANTONE card: coherent in brightness, incoherent in taste. `cool and vivid` is six purple screens, five of them Reflectly and Anchor, which is the owner's counter-example set, so the daemon's first proposed group in the sweep is literally what the owner tagged `avoid`. `bright and cool` shares 2 of its 4 members with `bright and muted`.
- Names and why-lines are the same three words (H7). A Returner learning "where things live" (URD-10) learns light levels, not taste.

### Tag noise

2 to 7 tags per frame, median 3; 29 of 33 tag sets equal the mood set; `clean` on 28 of 33 (bare: 28 of 33). The DR-15 cap holds and label scaffolding is gone, but the tags carry almost no information beyond mood. The Loupe shows each word twice (H8).

### Hero card whitespace at 1280

Lead frame 169 x 300 px (portrait capped at `min(300px, 40vh)`), words column 392 px, 613 px empty to the right, words aligned to the frame's foot with 180 px of glass above them. At 800 the words drop below the frame and the composition improves (`step8-notes-table-800-light.png`). At 390 it is a phone screenshot above three lines, fine.

### Empty and first-run states (0, 1, 12)

- 0: a first visit lands on Setup (`step8-empty-setup-1280-light.png`): five named steps, the folder path, a pencil line, four `ok` checks; `skip setup` and `next`. The Table after it (`step8-empty-table-1280-light.png`): `Nothing on the glass yet.` and the pencil line, three ways to keep, `bring in a folder I already keep` revealing the import command. Search, dials and handle hidden as the IA table says. Earned.
- 1: `the first one` as a matte latent print with "The first one is in. It will have its colour by the time I look again."; search visible, dials hidden. Earned (`step8-one-table-1280-light.png`). The Loupe of it: `still developing on this Mac`, then `none yet` and the file facts, a record not a note.
- 12: `just developed` lead, Fresh with all twelve, handle shown, Deep has one month and no groups, Sheets and Sweep speak in the owner's lines (`step8-twelve-table-1280-light.png`, `step8-twelve-sheets-empty-1280-light.png`). Earned, except that the failed frame sits in Fresh as a dark veil with no words (H5).

### Failure states

- Enrichment failure: veiled frame on the Table (no words), Loupe line in failed red, `taste doctor` named. Half earned (H5).
- Daemon down: red banner under the top bar in meta type, `taste daemon start` and `taste doctor` named, no modal (`step8-one-daemon-down-1280-light.png`). Earned, with the base view going blank (H20).
- Save failure (`not kept, retrying`): exists in the hotkey tile and the CLI exit path (Capture.swift:8, DECISIONS M2 retry queue); not reproduced here.
- Stuck developing: no state and no copy (H6).

---

## 5. URD cross-reference, unresolved needs

| URD | Type | Need | Status after this evaluation | Finding |
|---|---|---|---|---|
| URD-03 | E | feel finished at save, no re-save | Met on hotkey and CLI; the window's own mark is a text line at the wrong corner | H13 |
| URD-05 | F | references come back when a task starts | Fires on 2 of 3 design prompts tested; silent on the IA's example | H2 |
| URD-07 | E | confidence nothing is lost | Met in one query; stuck-developing frames have no path out | H6 |
| URD-08 | E | open and feel calm, not flooded or guilty | No counts anywhere; but a 33-frame library shows 2 frames until the owner pins | H4 |
| URD-09 | F | bounded, meaningful auto tags | Bounded (max 7) but tags equal moods on 29 of 33 frames | H8 |
| URD-10 | F | see and correct structure; learn where things live | Groups are light pairs with tag-list reasons; no taste group forms on this seed | H7 |
| URD-12 | E | interface recedes behind imagery | Table and Loupe yes; Sweep and Sheets no | H1, H12, H15 |
| URD-14 | E | warm, inhabited by the owner | Owner lines present; Loupe facts and import copy read cold; shelf picked a note-less frame | H11 |
| URD-16 | F | prune and resurface | Sweep logic correct (10, keep preselected, let-go with undo) but frames invisible | H1 |
| URD-21 | F | references with hex and mood | Delivered; the library-wide guide averages in the avoid set | H3 |
| URD-22 | E | output looks like theirs | Not testable without a model run; the handed material contradicts the taste on this seed | H3 |
| URD-26 | E | prove the library was consulted | Stamp present and first when frames exist; silent decisions are unrecorded in `taste why` | H2 |

Resolved and verified: URD-01, 02, 06, 11, 13, 17, 18, 19, 20, 24 (sheet 3,235 chars, under 8k), 27 (CLI 50 ms, hook 124 to 161 ms). Not evaluable here: URD-04 (phone), URD-15 (export page, command exists), URD-25 (other harnesses, file-shape only).

---

## 6. Summative readiness

**Method.** Moderated, in person, on the owner's own Mac, with the real ~/Taste seeded from design-inspirations through `scripts/seed-real.sh` and two groups pinned beforehand (otherwise task 3 measures H4, not the design). One session of about 50 minutes, then a two-week diary with `taste stats` as the instrument of record. Fix H1, H2 and H3 first; a test on the current build measures those three bugs.

| Task | Benchmark | Emotional instrument, when |
|---|---|---|
| T1 Keep five things from five surfaces (hotkey, region, Chrome, drop, `taste add`) | mark under 300 ms on all five (`taste stats` mark latency p95); 0 duplicate keeps; 0 re-opens of the app within 2 min | SAM (arousal, valence) immediately after the fifth mark, 9-point scales, under 20 s |
| T2 Find "the grainy dusk game menu" and copy its path | success within 2 queries (> 80 percent of attempts); path on the clipboard | AttrakDiff2 pragmatic items (confusing vs clearly structured, unpredictable vs predictable) right after the path is copied, before anything else |
| T3 Open the Table cold after 3 days away, say what you would do first | names a frame or a row within 30 s; no mention of "catching up" | Reaction Cards (pick 5 of 20, target calm, inviting, personal; failure overwhelming, stressful) within 30 s of the window appearing |
| T4 Run the weekly sweep | all ten decided in under 4 min; at least one let go; undo found without help | PrEmo (pride, satisfaction vs boredom, shame) immediately after `done` |
| T5 Type a design prompt in Claude Code, then point to the proof | stamp seen on the first line without prompting; `taste why` run < 1 time per 10 prompts over the diary | semantic differential generic vs mine on the model's first render; a one-item "did it use your references" (sure, unsure) asked as soon as the stamp appears |
| T6 Open the folder in Finder and run `taste export` | export completes; owner can name where a frame lives | Reaction Cards (secure, trustworthy vs locked-in) right after the zip appears |

Diary metrics (two weeks, read from `taste stats` and `events.jsonl`): sessions per week, session p95 under 20 min, notes per 10 keeps, sheet-on-gated-prompts share (target > 0.95, now 0.667), `why_run` events per sheet, re-paste events (self-reported).

---

## 7. Iteration plan, top 7 by severity x URD impact

| # | Issue | Fix an engineer can apply now |
|---|---|---|
| 1 | **H1 sweep frames 0 x 0** (EG-06, URD-16, URD-12) | `app/pages.css:110`: replace `.card-frame .frame { height: auto; width: 100%; max-width: calc(200px * var(--ar, 1)); max-height: 200px; }` with `.card-frame .frame { width: calc(200px * var(--ar, 1)); max-width: 100%; height: auto; }` so the width is definite and `aspect-ratio` gives the height; add `.card-frame .frame-item { min-width: 0; max-width: 100%; }`. Verify: `button.frame` rect height 200 in `tests/ui/sweep.test.mjs` |
| 2 | **H2 silent hook when design fires but nothing clears the floor** (EG-09, URD-05, URD-26) | `src/hooks/claude.ts:17-20`: when `gate(prompt).fires` and `reply.text` is empty, return `{ systemMessage: "Lightwell: no close references, run \`taste why\`", hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "Lightwell: no close references for this task. Library index: <INDEX.md path>" } }` (IA section 2.9, same shape as the session card). Also persist the decision: write a sheet-less record `{prompt_head, fired, reason}` to `<state>/last-decision.json` in `src/digest/sheet.ts:202` and let `src/cli/commands/why.ts` print the IA's "Nothing handed over" block from it when it is newer than the last sheet. Same change in `src/hooks/codex.ts` and `gemini.ts` |
| 3 | **H3 style guide averages the avoid set** (EG-08, URD-21, URD-22) | `src/core/patch.ts:106-137`: compute `avoidSet` first (`tags_owner` has `avoid` or `not_this >= 2`), exclude those rows from `clusterPalette` (`:131`) and `moodCounts` (`:112`); when no row is pinned or used, weight rows with an owner note x2 instead (the note is the owner's only signal on a fresh import), so the seed yields a palette led by the fox and PANTONE values. Add a unit case: a library of 3 avoid frames and 1 noted frame must not list an avoid colour |
| 4 | **H4 unpinned library opens nearly empty** (EG-03, URD-08) | `app/views/table.js:233-247`: when `data.rows.length === 0` and `data.total > 1`, lay the two largest unpinned groups as rows on the Table with the head link `pin to the table` in the live hue (groups "not on the table" already have faces); and always append the quiet note "Everything I've kept is in Deep. When a group feels like mine, I pin it here." when `rows.length === 0`, not only when Fresh is empty (`:243`). Nothing moves between visits because the rows are composed once per visit (LS-02) |
| 5 | **H5 failed frame carries no words on the Table** (EG-02, URD-02) | `app/components/frame.js:53-56`: for `state === "failed"` append `h("span", { class: "dom fail", "aria-hidden": "true" }, "couldn't develop")` and in `app/views.css` add `.frame[data-state="failed"] .dom.fail { color: var(--failed); font: var(--text-label); }` (the veil keeps the 5.3+ contrast measured for `failed` on dark grounds). Keep the Loupe line as is |
| 6 | **H6 stuck developing with no way out** (EG-02, URD-07) | `src/daemon/timers.ts:34-41` (the nightly job): retry frames with `enrich.done: false` and any `error:` stage once per day (the same path as `reindex --enrich-missing`), and after 3 nightly failures set `state: fixed` with what exists (the M1 rule already allows "gave up after 3 tries"). UI copy in `app/views/loupe.js:255`: after 24 h in `developing`, say "still developing on this Mac. If it never does: taste reindex --enrich-missing" |
| 7 | **H7 + H8 + H9 machine vocabulary: tag-list reasons, duplicated tags, summary words in search** (URD-09, URD-10, URD-14) | `src/core/strips.ts:73-77`: build the fixer from terms that are not in the title: `terms.filter((t) => !title.includes(t)).slice(0, 3)`, and prefer owner vocabulary and non-light tags (`large type`, `wordmark`) over light words when present. `src/enrich/stages/tags.ts` (mergeTags): do not offer a mood word as an automatic tag when it is already in `mood` (keeps DR-16 moods and DR-15 tags distinct; the Loupe stops showing each word twice). `src/enrich/stages/summary.ts:18`: write `${mood.slice(0,2).join(", ")}` without the word "palette" so prompt words like "palette" stop matching every frame |

Also recommended, below the top 7: H10 lead layout (`app/views.css:134-138`: `--lead-h: min(360px, 44vh)` and `grid-template-columns: minmax(0, 5fr) minmax(0, 7fr)`, words `align-self: start`); H11 copy (`app/views/loupe.js:172`: say `file kept` when `f.source?.url` is null; `:113`: `not in a group yet`); H12 (`app/pages.css:95-104`: `white-space: pre-wrap; overflow-wrap: anywhere` on `.terminal`, and drop the hex text from entries when the swatch is shown, keep it on hover like the Table palette); H13 (`app/base.css:276`: `right: 24px; left: auto`, add a 36 px latent thumb, `ms: 2200` in `app/app.js:788`); H14 (`src/cli/commands/doctor.ts`: print `look at the warning above` instead of `all good` when `warnings.length`).

---

## 8. Taste calls only the owner can make (max 5, two options each)

1. **What should the Table show before the owner has pinned anything?** A) Nothing but the lead and Fresh, as built (pure LS-07, the owner pins or it stays empty). B) The two largest daemon groups laid as unpinned rows with a quiet `pin to the table` link, composed once per visit. Recommendation: B; a 33-frame library that opens on 2 frames reads as "nothing here", not as calm.
2. **Should mood words also be tags?** A) Keep as built: moods double as tags so `taste search warm` and group cutting have more to grip. B) Tags exclude moods; groups cut on mood pairs and on non-light tags separately. Recommendation: B; the Loupe repeats itself today and the groups are light pairs only.
3. **Library style guide when nothing is pinned or used.** A) Average the whole library, as built, with avoid frames excluded (fix 3). B) Hand over no palette at all until the owner pins one group or marks three frames used, and say so in the sheet (`style guide: none yet, pin a group`). Recommendation: A with the exclusion; an empty guide is honest but the model then invents one.
4. **Lead frame on a portrait screenshot at 1280.** A) Keep the 300 px cap and accept the empty right half (quiet). B) Let a portrait lead reach 44vh and move the words beside its top edge. Recommendation: B; the page is 90 percent glass today and the words sit in the frame's shadow.
5. **The in-window kept mark.** A) Keep the quiet line (text, bottom-left) for drops and reserve the tile for the hotkey. B) Make the window show the same 288 x 52 tile at the bottom-right with the thumb. Recommendation: B; the mark is the one object the design asks the owner to recognise later on Fresh.

---

## Appendix: key measurements

| Measure | Value |
|---|---|
| `taste add` wall time, local PNG | 0.05 s, prints `kept · fresh <id> <path>` |
| Drop mark latency / Fresh update / mark duration | 72 ms / 72 ms / 3,272 ms; focus unchanged |
| Hook wall time (`taste hook claude-prompt`) | 140, 161, 124 ms for three prompts; sheet 3,235 chars |
| Design gate on the IA example prompt | fires; 0 frames above `min_score` 0.25; hook prints nothing |
| Search, "grainy dusk game menu" | notes: fox 0.514, WLPPR Home 0.366, Anchor Select 0.177; bare: fox 0.366 (tie), WLPPR Home 0.366 |
| Type-to-results on the Table | 1,077 ms from first keystroke (21 chars typed at 40 ms, 150 ms debounce) |
| Table at 1280, 33 frames, 0 pins | 2 frames visible, 6.7 percent imagery, 9 controls, 15 text blocks, 0 badges, min contrast 5.63 (light) 5.03 (dark) |
| Table at 1280, 2 pins (bare) | 17 frames, rows at 132 px, handle at y 937 |
| Lead geometry at 1280 | frame 169 x 300 at (37,125); words 392 wide at x 238; 613 px empty to the right |
| Sheets detail | 5 entries, 49 hex strings, 24 swatches, terminal 3,808 px wide in 878 px |
| Sweep | 10 cards, 30 radios, 10 keep preselected, frame rects 0 x 0, holder 204 px |
| Auto groups | bright and muted 11, cool and vivid 6, bright and cool 4; no dusk and grain |
| Tags | 2 to 7 per frame, `clean` on 28 of 33, tag set equals mood set on 29 of 33 |
| Style guide | palette `#ffffff #989898 #7c79ca #040608 #50adcd #ac6671`; mood `clean, cool, bright, muted`; avoid lists the three Anchor frames |
| Network calls during enrichment | 0 of 34 (`taste stats`) |
| Axe serious or critical | 0 on Table (1280, 390, light, dark), Loupe, Sheets |
| Horizontal scroll | none at 1280, 800, 390 on Table, Loupe, Deep, search, Sheets, Sweep |
| Console errors across all runs | 0 |

Screenshots: `verification/step8-{notes,bare,empty,one,twelve}-<screen>-<width>-<theme>.png`, plus `step8-notes-flow-*` (the three flows), `step8-bare-table-pinned-*` (the designed home), `step8-notes-sweep-edit-1280-light.png`, `step8-twelve-failed-loupe-1280-light.png`, `step8-one-daemon-down-1280-light.png`.
