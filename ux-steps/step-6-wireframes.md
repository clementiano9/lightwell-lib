# Step 6: Wireframing

**Product:** Lightwell (CLI `taste`, library folder ~/Taste)  ·  **Type:** local-first reference library (app + clipper + CLI + MCP server) for creative inspiration  ·  **Audience:** creators and builders who work with AI harnesses and collect inspiration from everywhere  ·  **Domain:** personal creative reference management and AI context retrieval

> Inputs: step-5-ia.md (app map, rules LS, FR, LF, PG, DP, SW, flows 1-5, naming), step-3 (DR, EG, T), step-2 (URD). Mid-fidelity skeleton: step-6b-wireframes.html (double-click to open). Greyscale and layout only; Step 7 owns colour, type and grain.

Reading the wireframes: `[ ]` swatch, `:.:.` developing frame, `....` latent frame (source domain lettered), `####` failed frame, `o--|--o` dial, `(n)` callout. Labels in quotes are final copy candidates.

---

## Phase A: Paper Prototype

### A1. Table (home), desktop, mature library on sweep day

```
+------------------------------------------------------------------------------------------+
| (1) Lightwell  (2)[ find by mood, colour, words or source        ]  (3) warm o--|--o cool  |
|                                                                         dusk o--|--o noon  |
|                                                                 (4) Sheets   (5) Settings  |
+------------------------------------------------------------------------------------------+
|                                                                                          |
|  (6) from the shelf                                                                      |
|  +------------------------------------------+                                            |
|  |                                          |   (7) "that dusk light, keep for the      |
|  |                                          |        game menu"                         |
|  |           lead frame, large              |                                            |
|  |           image at its own aspect        |   (8) saved while playing The Little Fox  |
|  |                                          |       kept 12 Sep 2025                    |
|  |                                          |   (9) [ ][ ][ ][ ][ ]  grainy · warm      |
|  +------------------------------------------+   (10) open      put back                |
|                                                                                          |
|  (11) Fresh                                                                              |
|  +----+ +--------+ +-----+ +------+ +----+ +--------+ +-----+ +----+  (12) earlier ones  |
|  |....| | image  | |:.:.:| | image| |....| | image  | |image| |img |       are in Deep  |
|  |lfox| |        | |:.:.:| |      | |are.| |        | |     | |    |                    |
|  +----+ +--------+ +-----+ +------+ +----+ +--------+ +-----+ +----+                    |
|  (13) latent  (14) developing                                                            |
|                                                                                          |
|  (15) dusk and grain   (16) why here: soft light, polygon shapes, warm gradient          |
|                             tags: dusk, grain, polygon     rename . regroup . unpin      |
|  +-------+ +----+ +--------+ +-----+ +-------+ +----+ +------+                           |
|  | image | |img | | image  | |image| | image | |img | | image|                           |
|  +-------+ +----+ +--------+ +-----+ +-------+ +----+ +------+                           |
|                                                                                          |
|  type that carries a page                                                                |
|  +----+ +--------+ +-------+ +-----+ +----+ +--------+                                   |
|  |img | | image  | | image | |image| |img | | image  |                                   |
|  +----+ +--------+ +-------+ +-----+ +----+ +--------+                                   |
|                                                                                          |
|  game menus . quiet wordmarks . ...               (up to seven rows, same shape)         |
|                                                                                          |
|  ================== (17) deep  .  this week's sweep is laid out ======================   |
+------------------------------------------------------------------------------------------+
```

- (1) Wordmark. Returns to the Table from anywhere. [URD-10]
- (2) Search over the glass. Typing anywhere on the Table lands here and opens Deep with results; the Table underneath does not move. [URD-06] [URD-07] DR-20, LS-08
- (3) Dials, temperature and brightness. Centre is off. Out-of-range frames dim in place, no reflow; current value written beside each dial for screen readers. [URD-06] LS-08
- (4) Sheets: what each AI was handed. Always present so the owner learns it exists without being told. [URD-26] T-05
- (5) Settings. [URD-18] [URD-19]
- (6) Lead frame, one per visit, never re-rolled. Label is "from the shelf", "just developed" or "the first one". [URD-05] [URD-08] DR-21, LF-01..03
- (7) The owner's note, set as a quote in the owner-voice role. Absent if there is no note; nothing nags for one. [URD-14] DR-24
- (8) Source moment and kept date, meta role. [URD-14]
- (9) Palette swatches (hex on hover or focus) and two mood words. [URD-21] [URD-09] DR-16
- (10) open (Loupe); put back (hidden as a lead for 60 days; slot keeps its size). [URD-05] [URD-12]
- (11) fresh: one row, newest left, at most 24, no count, no "new" marks. The label is lowercase row-label type like every other row, never uppercase. [URD-02] [URD-08] FR-01..06
- (12) End-of-row link to the current month in Deep. [URD-07]
- (13) Latent frame: matte, source domain lettered small; screen readers hear "developing". [URD-03] [URD-27] LS-04
- (14) Developing frame: thumbnail at reduced contrast. Finish, not a badge. [URD-27] DR-23
- (15) Pinned group name; click opens the Group view. Order is the owner's. [URD-10] [URD-11] DR-19, PG-02
- (16) Revealed on hover (300 ms) or focus of the header: why here, tags, rename, regroup, unpin; inline edit feeds the vocabulary. [URD-10] DR-17, PG-08
- (17) Deep handle. On sweep day it carries one plain line, no dot, no number. [URD-16] DR-21, DP-07
- Absent by rule: counts, unread dots, badges, suggestions, feeds, other people's content. [URD-13] DR-22, DR-23

### A2. Loupe

```
+------------------------------------------------------------------------------------------+
| (1) <- back to the table         (2) <   dusk and grain   >              (3) kept 12 Sep |
+------------------------------------------------------------------------------------------+
|                                                                                          |
|  +--------------------------------------------------------+   (4) "that dusk light,     |
|  |                                                        |        keep for the game     |
|  |                                                        |        menu"        (edit)   |
|  |                                                        |                              |
|  |              (5) image, fit to height                  |   (6) saved while playing    |
|  |              video: poster + play at source            |       The Little Fox         |
|  |              voice: waveform + transcript              |                              |
|  |                                                        |   (7) [ ] 2a1f2e  [ ] 7a4b5c |
|  |                                                        |       [ ] d9a066  [ ] f2d9b8 |
|  |                                                        |       [ ] 4b3a5e             |
|  +--------------------------------------------------------+       grainy · warm          |
|                                                                                          |
|  (8)  groups     dusk and grain   why here: soft light, polygon shapes, warm gradient    |
|                  game menus       why here: title screens with one call to action        |
|                  + add to a group                                                        |
|  (9)  tags       dusk  grain  polygon  menu  warm  [+]                 seven at most     |
|  (10) words in it   "PRESS START . OPTIONS"                                              |
|                                                                                          |
|  (11) source     thelittlefox.game/menu  (open)     (12) link and thumbnail kept         |
|                                                          get full media                  |
|  (13) file       /Users/you/Taste/frames/2026-09-12-little-fox-menu.md                   |
|                  copy path   show in Finder                                              |
|  (14) processed on this Mac                         (15) cloud model: off   (change)     |
|  (16) handed out claude code . 1 Oct . "landing page for the sample flip engine" . used  |
|                                                                                          |
|  (17) keep out of sheets                                                    (18) let go  |
+------------------------------------------------------------------------------------------+
```

- (1) Back; Esc does the same and returns focus to the frame that opened it. [URD-10] LS-03
- (2) Row it was opened from; ← and → step within that row. [URD-10]
- (3) Kept date only; no state word. [URD-02] DR-23
- (4) Note, inline edit, autosaves to the file. [URD-14] DR-24
- (5) The material at its own aspect. Video and audio stay pointers unless full media was taken. [URD-12] [URD-20] DR-14
- (6) Source moment. [URD-14]
- (7) Palette with hex text, copyable. [URD-21] DR-16
- (8) Groups with why here; a frame can sit in several. [URD-10] [URD-11] DR-17, DR-18
- (9) Tags, seven at most, suggestions only from the owner vocabulary; an eighth is refused with "seven at most". [URD-09] DR-15
- (10) Words read from the image or transcript, so it can be found by them. [URD-06]
- (11) Source link. [URD-17]
- (12) Pointer-first statement and the explicit full-media action with a one-line rights note. [URD-20] DR-14, T-06
- (13) Absolute file path; ⌘C copies it. [URD-17] [URD-19] DR-10
- (14) Local-processing indicator, the same glyph as Settings > Privacy. [URD-18] DR-13
- (15) Cloud model per frame, off by default, opt-in with a confirmation. [URD-18] DR-13
- (16) Sheets this frame went out in, with the mark; links to the sheet. [URD-26] [URD-22] DR-33
- (17) Keep out of sheets: never handed to an AI tool, omitted from INDEX.md. [URD-18]
- (18) Let go: file moves to ~/Taste/let-go for 30 days; undo for 10 s in place. [URD-16] [URD-07]

### A3. Deep drawer at rest

```
+------------------------------------------------------------------------------------------+
| Lightwell  [ find by mood, colour, words or source  ]   warm o--|--o cool  dusk o--|--o noon |
+===================================== deep ===============================================+
| (1) <- the table                                              (2) this week's sweep      |
|                                                                                          |
| (3) groups not on the table                                                              |
|   game menus        why here: title screens with one call to action  (4) pin to the table|
|   +-----+ +-------+ +----+ +-------+ +-----+ +----+                                       |
|   |     | |       | |    | |       | |     | |    |                                       |
|   +-----+ +-------+ +----+ +-------+ +-----+ +----+                                       |
|   quiet wordmarks   why here: one bold sans on a white ground           pin to the table |
|   +----+ +-----+ +-------+ +----+ +-----+                                                 |
|   +----+ +-----+ +-------+ +----+ +-----+                                                 |
|                                                                                          |
| (5) September 2026                                              (6) open the month       |
|   +----+ +-------+ +----+ +-----+ +-------+ +----+ +-----+ +----+                         |
|   +----+ +-------+ +----+ +-----+ +-------+ +----+ +-----+ +----+                         |
| August 2026                                                         open the month       |
|   +-----+ +----+ +-------+ +----+ +-----+ +-------+                                       |
| July 2026 . June 2026 . ...                                                              |
+------------------------------------------------------------------------------------------+
```

- (1) Back to the Table; Esc does the same. The Table is untouched underneath. [URD-10] DP-01
- (2) Sweep entry, always here; on sweep day the Table's handle also says so. [URD-16] DP-07
- (3) Daemon groups and unpinned owner groups, one row each, why here visible. Recut at most weekly. [URD-09] [URD-10] DP-03
- (4) Pin to the table: joins the bottom of the pinned run at once (owner action). [URD-10] PG-01, PG-02, LS-01
- (5) Months, newest first; a frame's month never changes. [URD-07] [URD-10] DP-04
- (6) Open the month: every frame of that month in kept order. [URD-07]

### A3b. Deep with search results

```
+------------------------------------------------------------------------------------------+
| Lightwell  [ grainy dusk game_           x ]   warm o-|---o cool   dusk o-|---o noon      |
+===================================== deep ===============================================+
| (1) <- the table                                                                         |
|                                                                                          |
| (2) closest                                                                              |
|  +-----------+ +------+ +---------+ +-----+ +---------+ +------+ +-------+               |
|  |   image   | | img  | |  image  | | img | |  image  | | img  | | image |               |
|  +-----------+ +------+ +---------+ +-----+ +---------+ +------+ +-------+               |
|  (3) matched: words in it "dusk" . mood grainy . palette warm . source thelittlefox.game |
|  +------+ +---------+ +-----+ +-------+ +----+                                           |
|  | .  . | |  . . .  | |     | | . . . | |    |    (4) dimmed by the dials, still in place |
|  +------+ +---------+ +-----+ +-------+ +----+                                           |
|                                                                 (5) show more            |
| (6) groups that match                                                                    |
|   dusk and grain (on the table)  .  game menus                                           |
|                                                                                          |
| (7) keep as a group                                                                      |
+------------------------------------------------------------------------------------------+
 no match (8):  "I don't have anything I called that. Closest by colour:"  + one row
```

- (1) Back; Esc first clears the query, a second Esc closes Deep. [URD-10]
- (2) Results, images first, closest first, wrapped rows at row height; no count. [URD-06] DR-20, DP-05
- (3) Why it matched, on hover or focus of a result (shown here for one). [URD-07] [URD-10] DR-17
- (4) Dial-dimmed results keep their place. [URD-06] LS-08
- (5) Show more, never "n of m". [URD-08] DR-23
- (6) Groups whose why here or tags match. [URD-10] [URD-11]
- (7) Saves the query as an owner group in Deep; pin it from there. [URD-11] DR-18, DP-06
- (8) No-match line in the owner voice plus nearest by colour, so the second query has a starting point. [URD-07] EG-02

### A4. Sheets (what the AI was handed), with the terminal views

```
+------------------------------------------------------------------------------------------+
| Lightwell  [ find ... ]  dials                                         Sheets   Settings  |
+------------------------------------------------------------------------------------------+
| (1) Sheets                    | (3) Lightwell: 5 references, run `taste why`             |
|     what each AI was handed   |     claude code . 1 Oct 14:32 . fired on "landing page"  |
|                               | (4) "build the landing page for the sample flip engine" |
| (2) today                     |                                                          |
| > claude code  14:32          | (5) +------+  1  Little Fox menu . screenshot            |
|   landing page for the sam... |     | img  |     grainy . warm                           |
| 28 Sep                        |     +------+     [ ][ ][ ][ ][ ] 2a1f2e 7a4b5c d9a066 ...  |
|   cursor  settings screen     |                  why: dusk gradient and soft polygons     |
| 21 Sep                        |                  /Users/you/Taste/frames/2026-09-12-...md |
|   claude code  poster for the |                               (6) used     not this      |
|   beat tape                   |     +------+  2  PANTONE Studio card . page              |
|                               |     | img  |     dusty . heavy sans  ...                  |
|                               |     ( 3, 4 and 5 follow the same shape )                 |
|                               | (7) style guide  palette [ ][ ][ ][ ][ ]                 |
|                               |     type: one bold grotesque . mood: dusk, grain, quiet  |
|                               |     avoid: saturated purple gradients                    |
|                               |     /Users/you/Taste/style/library.md                    |
|                               | (8) pulled later  get_reference "Cosmos wordmark" 14:35  |
|                               | (9) left out  Cosmos poster, Anchor gradient (avoid)     |
|                               | (10) copy as text   show the file                        |
+------------------------------------------------------------------------------------------+

 (11) what the model received (the owner sees line 1 in the harness)
 Lightwell: 5 references, run `taste why`
 For: build the landing page for the sample flip engine
 Use these as concrete material. Name the ones you use.
 Style guide: /Users/you/Taste/style/library.md
 1. Little Fox menu | screenshot | grainy, warm | #2a1f2e #7a4b5c #d9a066 #f2d9b8 #4b3a5e | dusk gradient and soft polygons | /Users/you/Taste/frames/2026-09-12-little-fox-menu.md
 2. PANTONE Studio card | page | dusty, heavy | ... | single large image card, muted rose ground | /Users/you/Taste/frames/2026-08-30-pantone-studio.md
 ...
 More: search_references, or grep /Users/you/Taste/INDEX.md

 (12) $ taste why   (full output in step-5-ia.md, Flow 3)
```

- (1) Heading and one-line explanation. [URD-26]
- (2) Sheets by date: harness, time, task first line; selected one marked; ↑ ↓ moves. [URD-25] [URD-26]
- (3) The stamp exactly as the harness showed it, machine role; harness, time, trigger. [URD-26] DR-30, EG-09
- (4) The task line. [URD-26]
- (5) Each frame: image (opens the Loupe), title, type, mood, hex, why, absolute path. [URD-21] [URD-24] DR-28
- (6) used / not this toggles, written to the frame's frontmatter; U and N on a focused frame. [URD-22] [URD-05] DR-33
- (7) The style guide that went with the sheet. [URD-21] DR-34
- (8) MCP pulls made later in the same session. [URD-23] [URD-26] DR-29
- (9) Next-closest frames that were left out, named, not counted. [URD-26]
- (10) Copy as text; show the sheet file in Finder. [URD-17]
- (11) Text form of the same sheet, under 8k chars, one line per frame. [URD-24] DR-28
- (12) `taste why` prints the same sheet plus why it fired and a lightwell:// link back here. [URD-26]

### A5. Capture confirmation and failure

```
 (1) kept, t = 0.3 s                    (2) add a line                      (3) not kept
 +-------------------------------+     +-------------------------------+   +-------------------------------+
 |  +-----+                      |     |  +-----+  [ for the game m_ ] |   |  +-----+                      |
 |  |.....|  kept . Fresh        |     |  |.....|  Enter keeps it     |   |  |#####|  not kept, retrying  |
 |  |lfox |                      |     |  |lfox |  Esc closes         |   |  |#####|  (why)               |
 |  +-----+   . . add a line . . |     |  +-----+                      |   |  +-----+                      |
 +-------------------------------+     +-------------------------------+   +-------------------------------+
  bottom-right of the screen holding    one line, never a form; the       stays until the daemon succeeds,
  the pointer; never takes focus        mark waits while it is open       then (4) "kept now" and fades

 (5) listening (hold ⌃⌘K)               (6) deferred
 +-------------------------------+     Chrome: "not kept yet, held in Chrome until Lightwell answers"
 |  ~~~~~~~~~~~~  listening      |     iPhone offline: "kept on this phone, it reaches your Mac when it syncs"
 |  release to keep              |
 +-------------------------------+

 Timeline   t0 press . t <= 0.3 s mark . 0.3 to 2.3 s sliver . 2.6 s fade . nothing else

 (7) iPhone share-sheet receipt
 +-----------------------------------+
 |  Lightwell                  Done  |
 |                                   |
 |  +-----------+                    |
 |  |  matte    |   kept             |
 |  |  frame    |   it will develop  |
 |  +-----------+   on your Mac      |
 |                                   |
 |  [ add a line                   ] |
 +-----------------------------------+
  closes itself after 1.5 s unless the line is touched
```

- (1) Matte frame of what was kept, "kept · Fresh", 300 ms or less, no question, no focus theft. [URD-02] [URD-03] DR-07, DR-08, EG-01
- (2) Optional line after confirmation, by click or a second ⌃⌘K within 2 s; Enter writes it to the note. [URD-14] DR-07
- (3) Failure is explicit and persistent; (why) opens the reason and "run taste doctor". [URD-02] DR-09
- (4) Success after retry is announced once. [URD-03]
- (5) Voice keep, transcribed on this Mac. [URD-01] [URD-18] DR-05
- (6) Deferred states say where the item is waiting. [URD-02] [URD-04] DR-09
- (7) The phone shows a receipt only; development happens on the Mac. [URD-04] DR-04, T-01

### A6. Sweep ritual

```
+------------------------------------------------------------------------------------------+
| (1) <- deep                        this week's sweep                          (2) done   |
|   (3) "Ten or fewer, then I'm done. Anything I don't touch stays."                       |
+------------------------------------------------------------------------------------------+
|  +----------+  +----------+  +----------+  +-----------------+  +----------+             |
|  |  image   |  |  image   |  |  image   |  |  image | image  |  |  image   |             |
|  +----------+  +----------+  +----------+  +-----------------+  +----------+             |
|  kept 3 Jul    kept 11 Jun   kept 2 Aug    (5) these two look   kept 9 May               |
|  (4) (o) keep  (o) keep      (o) keep          alike, keep one  (o) keep                 |
|      ( ) let go ( ) let go   ( ) let go     (o) both ( ) left   ( ) let go               |
|      ( ) regroup ( ) regroup ( ) regroup    ( ) right           ( ) regroup              |
|                                                                                          |
|  ... up to ten ...                                                                       |
|                                                                                          |
|  (6) These sit together: "soft light, polygon shapes"                                    |
|      +----+ +----+ +----+ +----+    name [ dusk and grain        ]                       |
|      +----+ +----+ +----+ +----+    pin to the table . leave in Deep . don't group these |
+------------------------------------------------------------------------------------------+

 after done:
+------------------------------------------------------------------------------------------+
|  (7) this week's edit                        export as image sheet    undo the sweep     |
|  +------+ +--------+ +----+ +------+ +--------+ +----+ +------+                          |
|  "Let go of the rest. They wait in ~/Taste/let-go for 30 days."  (8)                     |
+------------------------------------------------------------------------------------------+
```

- (1) Back to Deep; leaving keeps the marks made so far until the next visit. [URD-16]
- (2) Done applies all marks. [URD-16] DR-21
- (3) Owner-voice framing: bounded, safe by default. [URD-08] [URD-15] SW-02, SW-04
- (4) keep is preselected; K, L, R on the focused frame. Regroup opens a group picker and tag edit in place. [URD-16] [URD-07] [URD-10]
- (5) Look-alikes as one pair: keep both, left or right. [URD-16] SW-03
- (6) At most one proposed group a week, with its why here and an editable name. [URD-10] [URD-09] SW-05, DR-17
- (7) This week's edit: the kept frames as a sheet, exportable. [URD-15] EG-06, DR-25, SW-07
- (8) Let go is recoverable; the path is stated. [URD-07] [URD-17] [URD-19]

### A7. First-run setup

```
+------------------------------------------------------------------------------------------+
| (1) folder . permissions . first keep . browser . phone . [AI tools] . bring in . done    |
+------------------------------------------------------------------------------------------+
|                                                                                          |
|  (2) AI tools                                                                            |
|  "When I start design work in these, they get a short sheet of my references."           |
|                                                                                          |
|  (3) [x] Claude Code   found       hooks . skill . MCP . AGENTS.md import                |
|      [x] Cursor        found       session rule . AGENTS.md block                        |
|      [ ] Codex         not found                                                         |
|      [ ] Gemini CLI    not found                                                         |
|                                                                                          |
|  (4) what will be written                                                  (show lines)  |
|      ~/.claude/settings.json        2 hooks: SessionStart, UserPromptSubmit              |
|      ~/.claude/skills/lightwell/    SKILL.md                                             |
|      ~/.claude.json                 mcpServers.lightwell                                 |
|      ~/.claude/CLAUDE.md            @AGENTS.md                                           |
|      AGENTS.md (per tool)           block between lightwell markers                      |
|                                                                                          |
|  (5) Write these          Skip for now               (6) undo any time: taste uninstall  |
+------------------------------------------------------------------------------------------+

 other steps, same frame:
 folder       "Everything I keep lives in one folder I own."  /Users/you/Taste  (change)   (7)
 permissions  Screen Recording . Accessibility . Automation (Chrome, Safari), each with
              one line of why and "skip"; skipping says what the hotkey will not do     (8)
 first keep   "Press ⌃⌘K on anything." The real mark appears; the frame lands below.   (9)
 done         "The table is set."  If something stops working: taste doctor           (10)
```

- (1) Step rail with names, no numbers; any step can be skipped and resumed. [URD-01] T-05
- (2) Owner-voice purpose line. [URD-23] [URD-26]
- (3) Detected harnesses; each row says what it gets (Claude-first depth, others what exists). [URD-25] DR-31, T-08
- (4) Exact files and lines before anything is written; "show lines" expands the diff. [URD-17] [URD-19] T-05
- (5) The only write action; skip leaves nothing behind. [URD-13] DR-22
- (6) Reversal stated up front. [URD-19]
- (7) Folder ownership first. [URD-17] [URD-19] EG-07
- (8) macOS permissions asked once, in context. [URD-01] DR-01 (see open question 1)
- (9) A real first keep teaches the mark. [URD-02] [URD-03] EG-01
- (10) Doctor named once, never promoted again. T-05

### A8. Settings: Privacy

```
+------------------------------------------------------------------------------------------+
| <- the table                          Settings                                           |
+------------------------------------------------------------------------------------------+
| (1) Library        | (2) [on this Mac]  Everything is processed on this Mac.             |
|     Privacy   <    |     Nothing I keep leaves it unless I send it out myself.           |
|     Capture        |                                                                     |
|     AI tools       | (3) No network requests while developing frames in the last 30 days.|
|     Sweep          |     (show the record)                                               |
|     About          |                                                                     |
|                    | (4) Cloud model                                              off    |
|                    |     Only for groups or clips I choose. Sends the thumbnail and      |
|                    |     its text, never the file. A "sent out" mark shows while away.   |
|                    |     (choose groups or clips)                                        |
|                    |                                                                     |
|                    | (5) Full media                                                      |
|                    |     I keep the link, a thumbnail, captions and my notes. Full files |
|                    |     only when I ask, one at a time, with the source's terms.        |
|                    |                                                                     |
|                    | (6) What AI tools receive                                           |
|                    |     A sheet of a few references (titles, hex, mood, why, paths)     |
|                    |     goes to the tool's model when it starts design work. The tool   |
|                    |     can open the files those paths point to.  (see Sheets)          |
|                    |     keep out of sheets: 2 groups, 5 clips . (manage)                |
|                    |                                                                     |
|                    | (7) files /Users/you/Taste (show in Finder) . export everything     |
+------------------------------------------------------------------------------------------+
```

- (1) Sections: Library, Privacy, Capture, AI tools, Sweep, About. [URD-17] [URD-18]
- (2) Local-only indicator, the same glyph the Loupe uses. [URD-18] [URD-19] DR-13, EG-07
- (3) Evidence, not a promise: the network record during enrichment. [URD-18] P7 metric
- (4) Cloud opt-in, off, scoped to chosen groups or clips, with the "sent out" mark. [URD-18] DR-13, T-07
- (5) Pointer-first policy in plain words. [URD-20] DR-14, T-06
- (6) Honest statement that harnesses send sheets to their own model provider; keep-out list. The "2 groups, 5 clips" is a settings summary, not a backlog count. [URD-18] [URD-26] T-02
- (7) Ownership shortcuts. [URD-17] [URD-19] DR-12

### A9. Empty states, in the owner's voice

```
 Table, 0 frames                                   Table, 1 frame (latent)
+-------------------------------------------+     +-------------------------------------------+
| Lightwell                Sheets  Settings |     | Lightwell  [ find ... ]  Sheets  Settings |
+-------------------------------------------+     +-------------------------------------------+
|                                           |     |  the first one                            |
|   Nothing on the glass yet.               |     |  +----------------+                       |
|   The next thing I like, I keep, and it   |     |  |................|  The first one is in. |
|   waits for me here.                      |     |  |  thelittlefox  |  It will have its     |
|                                           |     |  |................|  colour by the time I |
|   ⌃⌘K anywhere on this Mac                |     |  +----------------+  look again.          |
|   the Lightwell button in Chrome          |     |                                           |
|   taste add <link or file> in a terminal  |     |                                           |
|                                           |     |                                           |
|   bring in a folder I already keep        |     |                                           |
+-------------------------------------------+     +-------------------------------------------+
```

| Where | Line (owner voice, first person, no exclamation marks) | Action offered |
|---|---|---|
| Table, 0 frames | "Nothing on the glass yet. The next thing I like, I keep, and it waits for me here." | three ways to keep; bring in a folder |
| Table, 1 latent frame | "The first one is in. It will have its colour by the time I look again." | none |
| Table, no Fresh and no pins | "Everything I've kept is in Deep. When a group feels like mine, I pin it here." | deep |
| Lead put back | "Put back. Another one next time." | none |
| Search, no match | "I don't have anything I called that. Closest by colour:" | one row |
| Dials dim everything | "Nothing this warm yet." (or "this cool", "this dark", "this bright") | reset dials |
| Sheets, none | "No AI has asked yet. When one starts design work, what I handed it shows up here." | none |
| Sweep, nothing this week | "Nothing to sweep this week." | back to Deep |
| Group emptied | "Empty for now. Things will settle here." | unpin |
| Loupe, no note | placeholder "add a line" in the note slot | inline edit |

[URD-14] [URD-08] DR-24, T-04, EG-05

---

## Phase B: Mid-Fidelity

### B1. Core Interaction Specs

| Interaction | Trigger | Behavior | URD |
|---|---|---|---|
| Keep | tap ⌃⌘K | Selection, else front URL, else front-window shot; client returns under 1 s; mark 300 ms or less; sliver 2 s; fade 2.6 s | URD-01, 02, 03, 27 |
| Keep a region | ⌃⌘⇧K, drag | Crosshair; release keeps; Esc cancels with no mark | URD-01 |
| Speak a note | hold ⌃⌘K for 0.6 s | Mark shows "listening"; release keeps; transcribed on this Mac | URD-01, 18 |
| Add a line | second ⌃⌘K within 2 s, or click the sliver | One-line field takes focus; Enter writes the note; Esc closes; never double-keeps | URD-14, 03 |
| Keep from Chrome | toolbar button, context menu, shortcut | Same mark via the daemon; if no host, held in extension storage and retried | URD-01, 02, 27 |
| Keep from iPhone | Share > Lightwell | Receipt 1.5 s; file to sync folder; develops on the Mac | URD-04 |
| Drop on the window | drag files or links onto the Table | Owner action: appears at the left of Fresh at once (LS-01) | URD-01 |
| New visit | launch, ⌘R, front after 60 min | Table composed once: lead chosen, Fresh updated, row additions appended | URD-08, 10 |
| Finish change | enrichment step completes | In place, 400 ms cross-fade; no reflow; instant with reduced motion | URD-27, 03 |
| Type over the glass | printable key on Table or Deep, `/`, ⌘F | Search field takes the key; Deep opens; results per keystroke, 150 ms debounce | URD-06, 07 |
| Dials | drag, arrows when focused, ⌘⌥ arrows | Out-of-range frames dim to low contrast in place; value text updates; centre = off | URD-06 |
| Reveal why here | hover 300 ms or focus a row header | Why here, tags, rename, regroup, unpin; stays while hovered or focused; Esc hides | URD-10 |
| Edit why here or tags | click text, Enter | Inline edit; Enter saves to the file; feeds the vocabulary; group becomes the owner's | URD-10, 09 |
| Open Loupe | click, Enter, Space on a frame | Opens over the origin; ← → step within the origin row; Esc returns focus | URD-10, 14 |
| Copy path | ⌘C on a frame or "copy path" | Absolute path on the clipboard; quiet "copied" for 1 s | URD-17, 21 |
| Pin | "pin to the table", ⇧⌘P on a group | Appended as the last pinned row at once; eighth refused with a line | URD-10 |
| Reorder rows | drag a header, ⇧⌘↑ / ⇧⌘↓ | Moves at once; order persists in groups/<slug>.md | URD-10 |
| Put back lead | "put back" | Slot keeps its size and shows the put-back line | URD-05, 12 |
| Let go | Loupe button, ⌘⌫, sweep L | File to let-go; "let go · undo" for 10 s; no reflow until the next visit | URD-16, 07 |
| Get full media | Loupe button | One-line rights note, confirm, download; path added to the file | URD-20 |
| Cloud model | toggle in Loupe, Group or Privacy | Confirm names provider and what is sent; "sent out" mark while away | URD-18 |
| used / not this | Sheet toggles, U / N, `taste mark` | Writes to frontmatter; affects the next ranking | URD-22, 05 |
| Sweep marks | radio per frame, K / L / R | Keep preselected; done applies; undo until next visit | URD-16 |
| Open a sheet from the terminal | cmd-click lightwell://sheet/<id> | App opens that sheet | URD-26 |
| Drawer | handle, ⌘2 | Deep slides up over the Table in 200 ms; instant with reduced motion | URD-07 |

### B2. Responsive Breakpoints

| Breakpoint | Window width | Table | Loupe | Deep and search | Sheets | Sweep |
|---|---|---|---|---|---|---|
| Wide | 1280 px and up | lead image 5/12 with text to its right; row height 160 | image 2/3, details 1/3 | rows 160 | list 280 px + sheet | 5 per row |
| Desktop | 960 to 1279 | as wide; row height 140 | as wide | rows 140 | list 240 px | 4 per row |
| Narrow window | 600 to 959 | lead text below its image; dials fold into one "light" button with a popover; row height 120 | details below image | rows 120 | list becomes the first screen; sheet opens over it | 3 per row |
| Slim (split view) | under 600 | top bar: wordmark, search, menu (Sheets, Settings, light); rows 104 | stacked | stacked | stacked | 2 per row |
| Phone | iOS share sheet | no Table on the phone; receipt only (A5.7) | none | none | none | none |
| Capture mark | any screen | fixed 280 x 76 pt, 24 pt from the bottom-right of the screen holding the pointer, above the Dock | | | | |

Minimum window 480 x 560. Rows scroll horizontally inside themselves at every width; the page never scrolls sideways. Frames vary by aspect ratio only, never by importance.

### B3. Empty and Error States

| State | Display | Action |
|---|---|---|
| Library empty | Table 0-frame layout (A9) | three ways to keep; bring in a folder |
| One latent frame | Lead slot with matte frame + owner line | none |
| Fresh empty | Row omitted (LS-05) | none |
| Search, no match | Owner line + closest by colour | edit query |
| Dials exclude all | All frames dimmed in place + "Nothing this warm yet." | reset dials (⌘⌥0) |
| Sheets empty | Owner line | none |
| Sweep empty | Owner line; handle shows no sweep line | back |
| Save failed | Dark mark "not kept, retrying", persistent | (why) > reason + taste doctor |
| Chrome cannot reach Mac | In-page mark "not kept yet, held in Chrome until Lightwell answers" | retried automatically; status page |
| Phone offline or no folder | "kept on this phone, it reaches your Mac when it syncs" / "not kept: choose a sync folder in Lightwell on this phone" | open host app |
| Enrichment gave up | Frame fixes with what exists; Loupe says "couldn't read the page; kept the link, title and a window shot" | open source |
| Index rebuilding | Search greps files; line "searching the files directly while the index is rebuilt" | none |
| Library folder missing | Table: "I can't find /Users/you/Taste." | find it . make a new one |
| Daemon not running | Menubar item dark; app line "Lightwell isn't running on this Mac." Hook prints the not-consulted stamp | start it . taste doctor |
| Permission skipped | Hotkey does what it can; mark says "kept the link; turn on Screen Recording for shots" once | open System Settings |
| Cloud model failed | "sent out" mark clears; Loupe: "came back unchanged" | none |
| Eighth pin | "The table holds seven. Unpin one to make room." | unpin |
| Eighth tag | "seven at most" beside the field | remove one |

### B4. Keyboard Map

| Key | Where | Does |
|---|---|---|
| ⌃⌘K (tap / hold / again within 2 s) | anywhere on the Mac | keep / speak / add a line |
| ⌃⌘⇧K | anywhere on the Mac | keep a region |
| any printable key, `/`, ⌘F | Table, Deep (focus not in a field) | search over the glass |
| Tab / ⇧Tab | app | top bar, lead, Fresh, each row header, each row, handle |
| ← → | in a row | previous / next frame (one tab stop per row) |
| ↑ ↓ | in a row | nearest frame in the row above / below |
| Home / End | in a row | first / last frame |
| Enter, Space | frame | open Loupe |
| ← → | Loupe | previous / next in the origin row |
| Esc | anywhere in the app | close Loupe, clear search, close Deep, back; focus returns |
| ⌘C / ⌥⌘C | focused frame | copy path / copy image |
| ⌘⌫ | focused frame, Loupe | let go (undo ⌘Z) |
| ⌘⌥← ⌘⌥→ / ⌘⌥↑ ⌘⌥↓ / ⌘⌥0 | app | temperature / brightness / reset dials |
| ⇧⌘P | focused group header | pin or unpin |
| ⇧⌘↑ ⇧⌘↓ | focused pinned header | move the row |
| ⌘1 ⌘2 ⌘3 ⌘, | app | Table, Deep, Sheets, Settings |
| ⌘R | Table | lay the table again (new visit) |
| K / L / R, ⌘↩, ⌘Z | Sweep | keep / let go / regroup, done, undo |
| U / N | Sheets, focused frame | used / not this |

The HTML skeleton maps ⌘1..⌘, to Alt+1..5 because browsers reserve them.

### B5. Accessibility

- **Landmarks.** banner (wordmark, search form with role search, dials group, places nav), main (the current screen), each row a region named by its heading. Skip link "Skip to the table".
- **Focus.** Every frame, header, dial and action is reachable by keyboard. Rows use a roving tab stop. Focus indicator: 3 px solid ring with a 2 px light halo, offset outside the frame so it reads over any image (WCAG 2.4.7, 2.4.13). Focus returns to the invoking element on every Esc.
- **Hover reveals.** Why here, swatch hex and "matched" lines appear on hover and on focus, persist while hovered, and dismiss with Esc (WCAG 1.4.13).
- **Screen-reader names.** Frame: "<title>, <type>, <mood>, kept <date>" plus ", developing", ", sent out to <provider>", ", dimmed by the dials" when they apply. Rows: "Fresh, kept since my last visit"; "<name>, pinned group"; "from the shelf". Dials: sliders "Colour temperature" and "Brightness" with value text (off, a little warm, warm; dusk, noon). Handle: "Deep, everything I have kept" plus ", this week's sweep is laid out". Swatch: "colour 2a1f2e". Sheet toggles: buttons "used" and "not this" with pressed state.
- **Announcements.** Capture mark: polite "kept"; failure assertive "not kept, retrying". Search: polite "results laid out, closest first" (the list itself conveys its length).
- **Reduced motion.** No drawer slide, no cross-fades, no mark slide; states switch instantly. Honour the system setting and an in-app override.
- **Contrast.** Text 4.5:1 minimum, including meta; latent frame outlines and dial tracks 3:1 against the ground (WCAG 1.4.11). Dimmed frames are intentionally low contrast and carry the "dimmed" name. Colour is never the only carrier: swatches have hex text, dials have value text.
- **Targets.** Actions at least 24 x 24 px (WCAG 2.5.8); frames are far larger.

### B6. Typography Roles (no typefaces; Step 7 picks them within the DECISIONS.md avoid-list)

| Role | Used for | Size (relative to UI text = 1) | Weight | Tone |
|---|---|---|---|---|
| Wordmark | "Lightwell" in the top bar | 1.25 | one heavy weight | strongest ink |
| Screen heading | Sheets, Settings, this week's sweep | 1.125 | medium | strong ink |
| Row label | Fresh, group names, months, "from the shelf" | 0.875, slight tracking, lowercase | medium | strong ink |
| Owner voice | notes, the lead quote, empty states, setup purpose lines | 1.375 for the lead quote, 1.0 elsewhere; line length 45 to 70 characters | regular | strong ink; the warmest face of the set |
| Why line | why here, matched, left out | 0.875 | regular, a lighter or italic cut | medium ink |
| UI text | buttons, links, settings, rail | 1.0 (desktop base about 15 px) | regular, medium for the one action that matters | medium ink |
| Meta | dates, source moment, "kept · Fresh" | 0.8125 | regular | lightest ink that still passes 4.5:1 |
| Machine | hex, file paths, the stamp, CLI and sheet text | 0.8125, monospaced, tabular figures | regular | strong ink |

Rules: three faces at most (UI, owner voice, machine); the owner-voice face may be a cut of the UI family. No all-caps labels. Numerals tabular in the machine role only.

**Superseded in part by Step 7 (UX-DESIGN-SYSTEM.md).** The app uses two faces: Newsreader for the owner's voice and Commissioner for the UI, meta and the machine role (hex, paths, the stamp). A monospace appears only in the terminal contact sheet, never in the app, so "machine role monospaced" above applies to the terminal and to this greyscale skeleton only. The "no all-caps labels" rule stands and now covers the stamp and the Fresh label too: nothing in the app is uppercase, and italic is reserved for the owner's pencil notes. The "why line ... italic cut" is upright ink-2 in Step 7.

### B7. Mid-fidelity skeleton (step-6b-wireframes.html)

- Screens: Table, Loupe, Deep at rest, Deep with search, Sheets (list + sheet + terminal text), Sweep (+ this week's edit), plus a Settings: Privacy stub so no link is dead.
- Routes: `#/table`, `#/loupe/<id>`, `#/deep`, `#/deep?q=<words>`, `#/sheets`, `#/sheets/<id>`, `#/sweep`, `#/settings`.
- Prototype controls (outside the design, labelled as such): library size 0, 1, 12, 5,000; simulate a keep; simulate a failed keep; lay the table again (new visit); reduced motion.
- What it demonstrates: LS-03 (a simulated keep does not appear on Fresh until a new visit), LS-05 (empty regions omitted), LS-08 (dials dim without reflow), FR-04 (one row and the Deep link), PG-04 (stable faces), SW-04 (keep preselected), DR-28 (sheet text), roving focus and type-to-search.
- Greyscale tokens on `:root`; font stack `system-ui, sans-serif` (no named typeface, Roboto removed) plus the system monospace for the machine role; no external requests; opens from the file system. The Deep layer clips horizontal overflow and the "matched" lines wrap inside the viewport, so Deep with search does not scroll sideways at 390 px.

---

## Open questions for Step 7 and build

1. **macOS permissions vs DR-01.** Selected text needs Accessibility, region and window shots need Screen Recording, and the front URL needs Automation per browser. "No permission dialog" holds only for registering the hotkey. Setup asks once (A7); the build must confirm what a hotkey keep can do with each permission skipped, and whether reading the clipboard on a hotkey triggers the macOS 15.4+ paste alert.
2. **Local enrichment quality on an M1 with 8 GB.** Mood words, group "why here" lines under ten words, and the design-work trigger for the prompt hook all depend on Vision labels, feature prints and NaturalLanguage, with no local LLM. If why here reads as noise, T-03 fails and the pinned groups lose trust; if the trigger misses, EG-09 fails silently. Prototype both against the design-inspirations seed before Step 7 commits copy.
3. **Finish as calm, not pending.** Step 7 must render latent and developing frames so they read as material (paper, exposure) and not as loading or unread, without film borders or sprockets, and the frozen row faces (PG-04) must not feel stale. Test with the owner on real frames early; judge the real artifact, not a proxy score.

Also to verify in build: the Claude Code hook field that shows the stamp to the owner while the sheet goes to the model; per-harness file paths written by `taste install`; MV3 native-messaging behaviour when the service worker is asleep.

---

## M8, 2026-12-25: changed screens

Working mock: `step-6c-m8-mock.html` (Table, image page, search, Deep, Settings; light and dark; clips play). Pictures of the build: `verification/m8-after-*.jpg`, next to `m8-before-*.jpg` on the same library. This section replaces A1, A2, A3, A3b, A6, A8 and the matching rows of A9, B1, B2, B3 and B4. `<i>` is an icon with an accessible name and a tip.

### M8.1 Table

```
+--------------------------------------------------------------------------------------------+
| Lightwell  <search> search________   <sliders> <pause>               deep  sheets  settings |
|                                                                                            |
|  his note, in pencil                               fresh                                   |
|  +-----------------------------------------------+ +------------------------+ +---------+  |
|  |                                               | | clip, playing          | | image   |  |
|  |                                               | +------------------------+ +---------+  |
|  |     lead                                      | +-----------+ +----------------------+  |
|  |                                               | | clip      | | image                |  |
|  +-----------------------------------------------+ +-----------+ +----------------------+  |
|  +---------+ +------+ +---------+ +-------------------+ +------+ +-----------------------+ |
|  | image   | |      | |         | |                   | | clip | |                       | |
|  +---------+ +------+ +---------+ +-------------------+ +------+ +-----------------------+ |
|  dusk and grain <pin>  (hover: why)                                                        |
|  +---------+ +------+ +---------+ +-------------------+ +------+ +---------------+ +-------|
|  | image   | |      | |         | |                   | | clip | |               | | cut by|
|  +---------+ +------+ +---------+ +-------------------+ +------+ +---------------+ +-------|
+--------------------------------------------------------------------------------------------+
```

- Corrected 2026-12-27: the lead and two rows of Fresh share their top and bottom edges, and Fresh goes on sideways past the edge of the page. No row of Fresh runs under the lead, as the drawing above still shows.
- The block holds for any lead: tall or wide, with a note, a source moment or neither. One to three fresh frames stand at the lead's height. When something arrives while the Table is open, it comes in at the left of Fresh and nothing else moves.
- A group is one row that scrolls sideways: trackpad, shift and wheel, touch, arrow keys. Its height is set so that the edge of the page cuts the next print, which is the only sign that it goes on. The page never scrolls sideways. (Corrected 2026-12-25; the first M8 build stopped the row at the edge.)
- In the months, full rows end on the right edge. The last row is stretched when that makes it at most 1.4 times the target height; otherwise it keeps the target height and stops short.
- Under 760 px: caption, lead at full width, "fresh", then one row that scrolls sideways.
- A frame that failed keeps its veil, red foot rule and the words "couldn't develop" (DR-09). A latent frame keeps its source domain.

### M8.2 Image page

```
| < table                                                                      <prev> <next> |
|                                                                                            |
|  +--------------------------------------------------------+   his note, or "add a line"    |
|  |                                                        |   Name                         |
|  |        picture or clip, as large as the window lets it |   context . 14 Nov . site      |
|  |                                                        |   for beat tape                |
|  |                                                        |   <sent> sent to Claude        |
|  |                                                        |   [][][][][][]  <plus>         |
|  |                                                        |   [grainy x] [warm x]  <plus>  |
|  |                                              <pause>   |   dusk and grain  <plus>       |
|  +--------------------------------------------------------+   [game x] [polygon x]  <plus> |
|                                                               details  let go              |
```

- Picture and column are centred as a pair. The column is 300 px. Under 960 px it goes below.
- There is no edit mode (withdrawn 2026-12-25: it put a step before every correction, and URD-10 asks that he can correct the structure). A border means you can change this: tags and mood words are chips with a cross. A plus ends each line and opens the field in its place; it closes on Esc, on Enter with nothing typed, or when it is left empty. The project line and the note are edited by a click on them.
- A swatch and a group show their cross on hover or focus, always on touch. Whatever is removed can be undone for ten seconds from the quiet line.
- A group is set in the voice face, a tag in the machine face, so neither needs a heading. The reason for either sits under the word on hover, focus or click.
- Details: words in it, file with copy, Claude (tagged when, stop or send), kept file, handed to.
- A link with no file: the site and "keep the video" on the picture. A file the browser cannot play: "can't play here" and "copy path".

### M8.3 Search and Deep

```
| Lightwell  <search> warm poster   <x>   <sliders> <pause>            deep  sheets  settings |
|--------------------------------------------------------------------------------------------|
| < table   [all] pictures clips   dusk and grain >                      <group> keep as group |
| one wall, closest first, until there is no more                                            |
```

- Why a result matched is a tip on hover and focus: the matching words only.
- No match: "Nothing like that yet." and, when there is one, a row of the nearest.
- Deep: `< table` left, `<sweep> sweep` right. Each group has its name and a visible pin. Each month has its name and up to three rows.

### M8.4 Group

`< table` left; pin, and move up and down when pinned, as icons at right. Name as title, edited by a click on it. One line under it: why here, edited the same way; a plus stands there while the reason or the line about the group is missing. The pencil beside the name only turns on a cross on every frame, to take images out. Swatches and mood words come from the images, so they have no border and no cross. Then the wall. Details: type, avoid, Send to Claude, copy the export command. The headings "why here", "style guide" and "all of it" go, and so does the tags line.

### M8.5 Sweep

Title "this week's sweep", his line shortened to "Anything I don't touch stays.", "done" at right. Under each picture two icons, let go and regroup. Neither pressed means keep, so the "keep" radio goes. Pressing let go turns the picture to the latent grey and writes "let go" on it, so the destructive state is always in words. K, L and R still work; the tips name the key. Title and date move to the frame's accessible name.

### M8.6 Sheets

The page name and its explanation go (the bar marks the place). The stamp stays word for word (DR-30, EG-09). The line under the task goes on a wide window, where the list beside it says the same. An entry is picture, name, why, swatches, and used and not this as icons. Type, mood and rank go. "what the model received" becomes "exact text". Clips stay still here: the sheet shows what was handed over, and that was a still.

### M8.7 Settings

One page. The line under "Send to Claude" says exactly what a request carries: "A small copy, or one still of a clip, with its title, tags and mood, and the tag words I use." The third choice is "every new picture and clip". An icon that copies a command says so: "Copy the install command". The section name in the voice face at left; rows of name and value at right; the action sits next to its value as an icon. No rules between rows, no description under a row, with two exceptions: what is sent to Claude, and anything that moves a file to the Trash ("Files added from Finder or the menu bar go to the Trash once copied.", shown when that choice is on). Checks shows "all good", or only the lines that need a look, in full.

### M8.8 Setup and empty states

| Screen | Now |
|---|---|
| folder | "Everything I keep lives in one folder I own." and the path. Checks appear only when one needs a look. |
| first keep | "Keep something and it lands here." and `⌃⌘K` |
| AI tools | "Claude asks for references when it needs them." Each tool, connected or not; "open the checklist" |
| bring in | "A folder I already keep can come in." and the command |
| done | "The table is set." and "table" |
| Table, empty | "Nothing on the glass yet." and "⌃⌘K keeps anything. Or drop it here." |
| Table, one latent frame | "The first one is in." |
| Group, empty | "Empty for now." |
| Sheets, empty | "No AI has asked yet." |
| Sweep, empty | "Nothing to sweep this week." |

The invitation stays (DR-24, EG-05). What goes is the second sentence that explained it.

### M8.9 Keys

As B4, plus: Esc closes the sliders first and returns to their icon. The clips control is an ordinary button in the bar, the second stop after search. There is no letter key for it, because typing on the Table is search.
