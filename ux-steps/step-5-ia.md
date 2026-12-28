# Step 5: Information Architecture

**Product:** Lightwell (CLI `taste`, library folder ~/Taste; formerly Taste Library)  ·  **Type:** local-first reference library (app + clipper + CLI + MCP server) for creative inspiration  ·  **Audience:** creators and builders who work with AI harnesses and collect inspiration from everywhere  ·  **Domain:** personal creative reference management and AI context retrieval

> Inputs: step-4-ideation.md (Direction A, The Light Table: conceptual design, vocabulary, rapid sketch, key tension), step-3-problem-definition.md (DR-01..35, EG-01..09, T-01..08), step-2-waad-urd.md (URD-01..27, roles R1-R4, sequence models 1-2), DECISIONS.md (name, M1 8 GB, local enrichment via macOS frameworks). New rule ids defined here: LS (table stability), FR (Fresh), LF (lead frame), PG (pinned groups), DP (Deep), SW (sweep). Every other id exists upstream.

**Changes carried forward from Step 4**
1. "Fixed" now means enriched, not "enriched and seen". A frame's finish reflects the machine only; owner attention never changes how a frame looks, so there is no unread state anywhere (DR-23, URD-08).
2. The metaphor lives in layout and finish, not in words. UI labels use the owner's words: the UI says **group** and never "strip"; on disk and in code the word stays `strips` (`strips/<slug>.md`, `strips:` frontmatter, PRD canon). Frame, ledge, latent, fixer note and loupe stay internal (section 7).
3. The stamp is `Lightwell: N references, run \`taste why\`` (DR-30 with the new name). The style tokens file (DR-34, Step 4 "patch") is labelled **style guide**.
4. Enrichment is deterministic tools plus macOS Vision, Speech and NaturalLanguage via a Swift helper (DECISIONS.md). Ollama and whisper.cpp named in DR-05 and DR-13 are not assumed; the local-only promise (URD-18) is unchanged.

---

## 1. App Map

```
Lightwell
|
|-- HUMAN SURFACES
|   |-- Mac app (one window; app routes in brackets)
|   |   |-- Table, home [/]
|   |   |   |-- top bar: wordmark . search over the glass . dials (temperature, brightness) . Sheets . Settings
|   |   |   |-- lead frame "from the shelf" (one per visit)                         LF-01..03
|   |   |   |-- Fresh (one row; the only row that changes by itself)                 FR-01..06
|   |   |   |-- pinned groups (0 to 7, owner order)                                  PG-01..09
|   |   |   |   `-- group header: name . why here . tags . rename . regroup . unpin (hover or focus)
|   |   |   `-- Deep handle "deep" (on sweep day: "deep . this week's sweep is laid out")
|   |   |-- Loupe [/frame/:id] (over whatever opened it; Esc returns, focus restored)
|   |   |   |-- image | video poster (pointer only) | voice waveform + transcript | text
|   |   |   |-- note . source moment . kept date . palette (hex) . mood . words in it
|   |   |   |-- groups + why here . tags (seven at most)
|   |   |   |-- source link . get full media . file path . processed on this Mac . cloud model (off)
|   |   |   `-- handed out in (sheets, used / not this) . keep out of sheets . let go
|   |   |-- Group [/group/:slug]
|   |   |   `-- name . why here . tags . style guide . face on the table . all frames . pin . keep out of sheets
|   |   |-- Deep, a drawer over the Table [/deep]
|   |   |   |-- search + dials
|   |   |   |-- Search results [/deep?q=]: closest . groups that match . keep as a group
|   |   |   |-- groups not on the table (daemon groups, unpinned owner groups)
|   |   |   |-- months, newest first --> Month [/deep/month/:yyyy-mm]
|   |   |   `-- this week's sweep --> Sweep
|   |   |-- Sweep [/sweep] --> This week's edit [/sweep/edit]
|   |   |-- Sheets [/sheets] --> Sheet [/sheets/:id]
|   |   |-- Settings [/settings/:section]
|   |   |   `-- Library . Privacy . Capture . AI tools . Sweep . About (run checks = taste doctor)
|   |   `-- First-run setup [/setup/:step]
|   |       `-- folder . permissions . first keep . browser . phone . AI tools . bring things in . done
|   |-- Capture mark (system overlay, bottom-right of the screen holding the pointer)
|   |   `-- kept . add a line . listening . not kept, retrying . kept now
|   |-- Menubar item: keep clipboard . keep a region . speak a note . open the table . drop target . status line
|   |-- Chrome extension (MV3): toolbar button . context menu (keep page / image / link / selection)
|   |                           . one shortcut . status page (connected to this Mac or not)
|   `-- iPhone: share-sheet receipt . host app (choose the sync folder, nothing else)
|
`-- MACHINE SURFACES
    |-- taste CLI
    |   |-- add <url|file|text> [--note "..."] [--for <project>]
    |   |-- find <words> [--warm|--cool] [--dusk|--noon] [--json]
    |   |-- open <id|path>                          (opens the Loupe)
    |   |-- digest --for "<prompt>" [--harness <name>] [--max 3..7]  |  digest --session
    |   |-- why [<sheet-id>]
    |   |-- mark <n|path> used|not-this [--sheet <id>]
    |   |-- sheets [--harness <name>]
    |   |-- style [<group>]                         (prints a style guide)
    |   |-- install [<harness>|--all] [--dry-run]  .  uninstall <harness>
    |   |-- doctor [--json]
    |   |-- reindex
    |   |-- export [--to <path>]  .  import <folder|eagle|mymind|raindrop|pocket> <path>
    |   |-- privacy
    |   `-- daemon start|stop|status
    |-- MCP server "lightwell" (stdio, thin client to the daemon): search_references . get_reference
    |-- Hooks: SessionStart (stamp + style guide + index path) . UserPromptSubmit (contact sheet)
    |-- Skill folder lightwell/SKILL.md (shared by every harness that reads skills)
    |-- AGENTS.md managed block (+ @AGENTS.md import line in CLAUDE.md)
    |-- URL scheme lightwell://frame/:id . sheet/:id . sweep . deep?q=
    `-- ~/Taste (files are the truth)
        |-- INDEX.md                         stable headings, at most 16k chars at any size
        |-- frames/<yyyy-mm-dd>-<slug>.md    one frame = one file (DR-10)
        |-- assets/<yyyy-mm-dd>-<slug>/      thumb, shot, words.txt, transcript.txt, full media if asked
        |-- groups/<slug>.md                 name, why here, rule, face, pinned, order, private
        |-- style/library.md . style/<group>.md
        |-- sheets/<yyyy-mm-dd>-<hhmm>-<harness>.md
        |-- index/<yyyy-mm>.md               one line per frame
        `-- let-go/                          kept 30 days, then removed
    outside the folder: ~/Library/Application Support/Lightwell/ (FTS5, vectors, hook log; rebuildable, DR-11)
    phone drop: <sync folder>/Lightwell/from-phone/ (daemon moves arrivals into frames/, DR-04, T-01)
```

---

## 2. Table rules: stable place versus development movement

**The tension (Step 4).** Places must stay put so the owner can learn them (DR-19, URD-10), yet frames develop and move from Fresh to groups and Deep, and a visible "developing" state can read as pending work (DR-23, URD-08).

**Resolution.** The owner moves things; the daemon only adds, and only while the owner is away. Development is a change of finish in place, never a change of place.

### 2.1 Fixed order of the Table (top to bottom, never changes)

```
top bar     wordmark . search . dials . Sheets . Settings
lead        one frame "from the shelf"
Fresh       one row
pinned      0 to 7 rows, owner order
handle      deep
```

### 2.2 Table stability (LS)

| LS | Rule | Serves |
|---|---|---|
| LS-01 | Owner actions apply at once (pin, rename, reorder, drop a file on the window, let go). Daemon changes wait for a new visit. | URD-10, DR-19 |
| LS-02 | A visit begins at launch, at ⌘R ("lay the table again"), or when the window comes to the front after 60 min or more away. The table is composed once per visit. | URD-10, EG-02 |
| LS-03 | While the window is front, no frame changes position. Coming to the front within a visit may add frames at the left end of Fresh only; nothing leaves, nothing animates. | URD-10, URD-12 |
| LS-04 | Finish is not position. latent, developing, fixed change in place with a 400 ms cross-fade (instant under reduced motion). Finish reflects enrichment only. | URD-27, URD-03, DR-23 |
| LS-05 | A region with nothing in it is omitted, never shown as an empty label. The order of the regions that remain is unchanged. | URD-12, DR-23 |
| LS-06 | No duplicates across regions: the lead frame is not repeated in Fresh or a row; a Fresh frame is not repeated on pinned rows until it leaves Fresh. Outside Fresh a frame may sit on several pinned rows. | URD-11, DR-18 |
| LS-07 | Table height is bounded by structure (one lead, one Fresh row, up to seven pinned rows), never by library size. | URD-08, EG-03 |
| LS-08 | Search and dials are views. Search opens over Deep; dials dim out-of-range frames in place with no reflow. Neither changes membership or order. | URD-06, URD-10 |
| LS-09 | No numbers on human surfaces except dates, hex values, the stamp and the position numerals in a sheet's frame list (the order the model received them in). No dots, badges, progress bars, "new" labels or unread marks. | DR-23, URD-08, URD-13 |

### 2.3 Fresh (FR)

| FR | Rule | Serves |
|---|---|---|
| FR-01 | A frame enters Fresh when kept from any surface; newest at the left. It appears at the next front-return or visit (LS-03), or at once if dropped on the window (LS-01). | URD-02, DR-08 |
| FR-02 | It leaves at the next visit after it has been seen, or 7 days after it was kept, whichever comes first. Leaving is silent: the frame is then on its groups and in Deep. | URD-08, DR-23 |
| FR-03 | Seen = in the visible part of the Fresh row for 2 s while the window is front, or opened in the Loupe. Frames scrolled out of view are not seen. | URD-05 |
| FR-04 | One row, at most 24 frames. Overflow scrolls inside the row and ends with "earlier ones are in Deep" (link to the month). | URD-08, EG-03 |
| FR-05 | Fresh is never a queue: no "mark all seen", no clear button, nothing to finish. | URD-08, EG-03 |
| FR-06 | The capture mark always says "kept · Fresh", whether or not the window is open. | URD-02, EG-01 |

### 2.4 Lead frame, "from the shelf" (LF)

| LF | Rule | Serves |
|---|---|---|
| LF-01 | Chosen once per visit from fixed frames kept 14 days ago or more, not a lead in the last 60 days, not on the face of a pinned row. Prefer frames with an owner note, then frames never opened. | URD-05, URD-14, DR-21 |
| LF-02 | Young library (no candidate): the newest fixed frame, labelled "just developed". A library of one: that frame at its finish, labelled "the first one". | URD-08 |
| LF-03 | Two actions only: open, put back. No shuffle, no next. Put back hides it as a lead for 60 days; the slot keeps its size and reads "Put back. Another one next time." | URD-12, LS-03 |

### 2.5 Pinned groups (PG)

| PG | Rule | Serves |
|---|---|---|
| PG-01 | Exist only by owner action: pin from Deep, from a search ("keep as a group", then pin), from a sheet, or from the sweep's proposed group. | URD-10, DR-19 |
| PG-02 | A new pin goes to the bottom of the pinned run. Order changes only by owner drag or ⇧⌘↑ / ⇧⌘↓. | URD-10 |
| PG-03 | Seven at most on the table. An eighth pin is refused with "The table holds seven. Unpin one to make room." | URD-12, LS-07 |
| PG-04 | Face: the row shows the group's first frames in group order, as many as fit. Daemon additions append to the end of the group, beyond the face, and appear at the next visit. The face changes only when the owner reorders, removes or picks a face frame. | URD-10, DR-19 |
| PG-05 | The daemon may add, never remove. Additions are written to each frame's `groups:` list, so a re-index or a changed model cannot drop them. Only the owner removes: "not in this group", let go, unpin. | T-03, URD-07, DR-18 |
| PG-06 | Touching a group makes it the owner's: renamed, edited or pinned groups are never recut. | URD-10, DR-17 |
| PG-07 | Unpin returns the group to Deep. No file moves; other groups are unaffected. | URD-11, URD-17 |
| PG-08 | Every group has "why here" (under ten words) and its tags, shown on hover (300 ms) or focus of the header, editable inline; edits feed the owner vocabulary. | URD-10, DR-17, DR-15 |
| PG-09 | A pinned group with 4 or more fixed frames has a style guide (palette, type, mood, avoid), regenerated weekly at sweep time; it goes to the AI with sheets drawn from that group. | URD-21, DR-34 |

### 2.6 Deep drawer (DP)

| DP | Rule | Serves |
|---|---|---|
| DP-01 | Deep holds everything, including frames on the table. It is a drawer over the table: the table stays untouched underneath, and Esc returns focus to where it was. | URD-07, LS-08 |
| DP-02 | Layout: search and dials; "groups not on the table"; months, newest first, each one row face with "open the month". No list view, no sort menu, no counts. | URD-06, URD-12, DR-23 |
| DP-03 | Daemon groups form when 4 or more frames share a reading the daemon can state in under ten words, named from the owner vocabulary. Untouched daemon groups are recut at most once a week, at sweep time. | URD-09, DR-15, DR-17 |
| DP-04 | A frame's month is its kept date and never changes. Months only grow. | URD-10, DR-19 |
| DP-05 | Search results open in Deep, images first, closest first, then groups that match. Long sets end with "show more"; never "48 of 312". Each result can say why it matched on hover or focus. | URD-06, DR-20, EG-02 |
| DP-06 | "keep as a group" saves the search as an owner group (unpinned) whose rule is the query. | URD-11, DR-18 |
| DP-07 | The sweep is entered from Deep's header. On sweep day the handle reads "deep · this week's sweep is laid out" until done or the week ends. | URD-16, DR-21 |

### 2.7 Sweep ritual (SW)

| SW | Rule | Serves |
|---|---|---|
| SW-01 | Weekly on the owner's day (default Sunday), laid out at the first visit on or after it. | URD-16, DR-21 |
| SW-02 | At most ten frames; fewer is fine; none means no sweep that week and the handle says nothing. | DR-21, URD-08 |
| SW-03 | Selection: frames kept 30 days ago or more, never opened, never marked used; near-duplicates first (shown as one pair, "keep one"); then frames with runaway tags; plus at most one proposed group. | URD-16, URD-09, DR-15 |
| SW-04 | Every frame defaults to keep, so doing nothing loses nothing. Actions: keep (not swept again for 180 days), let go (file moves to ~/Taste/let-go for 30 days, restorable), regroup (pick or name a group, edit tags). | URD-07, URD-16, URD-17 |
| SW-05 | Proposed group: "These sit together: <why here>". Pin to the table, leave in Deep, or don't group these. Declining is free and remembered. | URD-10, DR-17 |
| SW-06 | Skipped sweeps do not stack: next week's selection replaces this week's. No reminder, no streak, no notification. | URD-08, URD-13, EG-03 |
| SW-07 | Done shows "this week's edit": the kept frames laid as a sheet, exportable as an image sheet. Undo for the whole sweep lasts until the next visit. | URD-15, EG-06, DR-25 |
| SW-08 | Sweep is the only place the daemon proposes structure unprompted. It never runs on the Table. | URD-12, T-03 |

### 2.8 Frame finish

| Finish | Machine state | Shown as (role, Step 7 styles it) | Screen-reader suffix |
|---|---|---|---|
| latent | file written, nothing enriched | matte frame at the source's aspect ratio, source domain lettered small | "developing" |
| developing | thumbnail present; palette, mood, words, tags pending | thumbnail at reduced contrast | "developing" |
| fixed | enriched (or gave up after 3 tries with what it has) | the image | none |
| sent out | at a cloud model by explicit opt-in (DR-13) | fixed + a small "sent out" mark, the only mark a frame can carry | "sent out to <provider>" |
| not kept | write failed | dark frame on capture surfaces only; never on the Table | announced, not a frame |

### 2.9 What is shown at 0, 1, 12 and 5,000 frames

| Surface | 0 frames | 1 frame | 12 frames (about day 9) | 5,000 frames |
|---|---|---|---|---|
| Table | Owner-voice line, three ways to keep, "bring in a folder I already keep". No search, dials, rows or handle. | That frame as the lead ("the first one") at its finish; owner-voice line beside it. Search shown; dials hidden (need 2 fixed frames). No handle. | Lead "just developed" (nothing is 14 days old). Fresh row. Pinned rows only if the owner pinned. If neither Fresh nor pins: "Everything I've kept is in Deep. When a group feels like mine, I pin it here." Handle shown. | Same shape as at 100: lead from the shelf, one Fresh row, up to seven stable faces, handle (LS-07). |
| Deep | absent | absent | Daemon groups only where 4 frames share a reading (often none or one); the current month. | Groups not on the table (recut weekly); months newest first, one row face each; results via "show more"; virtualised. |
| Search | hidden | available | available | primary path; if the index is rebuilding, it greps the files and says "searching the files directly while the index is rebuilt" |
| Sweep | none | none | none (nothing is 30 days old) | at most ten, same as always |
| Sheets | empty state | empty state or a sheet of 1 | sheets of up to 5 | same; list grouped by month |
| Hooks | `Lightwell: library is empty, nothing to hand over` on SessionStart and design prompts | sheet of 1 if it clears the relevance floor, else `Lightwell: no close references, run \`taste why\`` | sheets of up to 5; library style guide appears at 8 fixed frames | sheets of 5 (owner sets 3 to 7), under 8k chars regardless of size |
| INDEX.md | header, how to use, "No frames yet." | one line | Fresh and month lines | at most 16k chars: pinned groups with faces, group files, links to index/<yyyy-mm>.md |

---

## 3. User Flows

### Flow 1: Clip something in two seconds from anywhere (sequence model 1)

```
Trigger: owner sees something worth keeping (page, game frame, video, sentence, sound)
  |
  v
[1] Invoke, one gesture, nothing asked                                    URD-01 DR-07
    Mac, anything ........ tap ⌃⌘K: selection, else front-window URL, else window shot    DR-01
    Mac, region .......... ⌃⌘⇧K, drag                                                    DR-01
    Mac, voice ........... hold ⌃⌘K, speak, release (transcribed on this Mac)             DR-05
    Chrome ............... toolbar button, or right-click "keep image|link|selection|page" DR-02
    iPhone ............... Share > Lightwell                                              DR-04
    Terminal ............. taste add <url|file|text>                                       DR-03
    Finder, anything ..... drag onto the menubar item                                     DR-03
  |  the client hands off to the daemon and returns in under 1 s           DR-26 URD-27
  v
[2] Write: frames/<date>-<slug>.md with url, type, kept, source moment     DR-10 URD-17
  |  ("saved while playing The Little Fox" = front app or window title)    DR-24
  |---- fails? --> [F]
  v
[3] Mark, 300 ms or less: matte frame + "kept · Fresh", bottom-right      DR-08 EG-01
  |  sliver "add a line" for 2 s; ⌃⌘K again or a click opens one line;
  |  Enter keeps it, Esc closes. A second ⌃⌘K inside 2 s never double-keeps. URD-03 P2
  v
[4] Owner is back in what they were doing. Done.                           URD-03
  .
  .  later, queued and throttled, on this Mac                              DR-13 DR-26 URD-18
  v
[5] Develop: thumbnail > palette + mood words > words in it / transcript > tags (seven,
  |  owner vocabulary first) > groups. Finish goes latent > developing > fixed in place. DR-15 DR-16 LS-04
  v
[6] Lands: Fresh (next front-return), pinned groups whose rule matches (end of group,
    next visit), its month in Deep. Phone keeps develop on the Mac after sync.        FR-01 PG-04 T-01

[F] Failure paths, none silent                                            DR-09 URD-02
    write fails ........... dark frame "not kept, retrying" stays until it works, then "kept now"
    Chrome can't reach .... "not kept yet, held in Chrome until Lightwell answers" (retried)
    phone offline ......... "kept on this phone, it reaches your Mac when it syncs"
    page unreadable ....... fixes with link, title and a window shot; Loupe says what is missing
```

### Flow 2: Return and find a half-remembered thing (journey R2)

```
Trigger: owner wants "that grainy dusk game menu" for a task, or opens Lightwell to wander
  |
  v
[1] Open: Dock, ⌘Tab, menubar "open the table", lightwell://        new visit if away 60 min (LS-02)
  v
[2] Orient: lead frame, Fresh, pinned rows in the order he learned   URD-08 URD-10 EG-03
  |---- it sits on a row he knows ("dusk and grain") --------------------------> [5]
  v
[3] Type over the glass: "grainy dusk game" -> Deep opens with results, images first   URD-06 DR-20
  |   remembers words in the image ("press start") --> matched on words in it
  |   remembers colour, not words --> temperature warm, brightness dusk; others dim in place  LS-08
  |   remembers when --> open the month                                                      DP-04
  v
[4] Not close? Owner-voice line + "closest by colour" row; second query      EG-02 (2 queries)
  v
[5] Loupe: image, note, source moment, palette hex, mood, groups + why here, file path   URD-14 URD-21
  v
[6] Use it: ⌘C copies the absolute path / open source / add a line /
  |   "keep as a group" then pin                                             URD-11 URD-17 DR-18
  v
[7] Esc back to where he was; the table underneath has not moved             LS-03 DP-01
Leave: nothing to clear, no count left behind; calmer than arriving          URD-12 EG-04
```

### Flow 3: AI starts a task and pulls references; owner checks with `taste why` (sequence model 2)

```
Trigger: owner types "build the landing page for the sample flip engine" in Claude Code
  |
  v
[1] SessionStart (once): taste digest --session -> stamp + library style guide path
  |   + INDEX.md path, under 1.5k chars                                          DR-27 DR-34
  v
[2] UserPromptSubmit: taste digest --for "<prompt>" --harness claude-code         DR-27 T-02
  |   design, UI, visual, copy or creative work? (trigger words + daemon score)
  |---- no ............ prints nothing; decision logged locally for taste why
  |---- daemon silent 1 s ... "Lightwell: not consulted (Lightwell is not running), run `taste doctor`"  DR-09
  v
[3] Rank: FTS over files + image vectors + pinned groups + used / not-this history  DR-11 DR-33
  |   private frames and groups ("keep out of sheets") are skipped
  v
[4] Sheet: stamp, task line, 5 frames (title | type | mood | hex | why | absolute path),
  |   style guide path, "name the references you use"; under 8k chars           DR-28 DR-30 URD-24
  |   over the cap: drop to 4, then 3 frames; never cut mid-line
  |   written to ~/Taste/sheets/2026-10-01-1432-claude-code.md                  URD-26
  v
[5] Owner sees the stamp line in the harness (hook's user-visible message;
  |   the model gets the whole sheet as context)                                EG-09
  v
[6] Model works; may call search_references / get_reference or read paths     DR-29 DR-32
  |   MCP pulls are appended to the same sheet under "pulled later"
  v
[7] Output names the references it drew on                                    URD-22 EG-08
  v
[8] Owner checks: taste why
  |   when, harness, why it fired, task line, each frame with why and what it matched,
  |   what was left out, "see it with images: lightwell://sheet/<id>"           URD-26
  v
[9] Marks: taste mark 2 not-this, or "used" / "not this" in Sheets
      -> written to the frame's frontmatter; the next sheet ranks with it        DR-33 URD-05

Other harnesses: Cursor gets a sessionStart rule + AGENTS.md block (no per-prompt sheet);
Codex and Gemini CLI get their hooks + AGENTS.md; any agent can grep INDEX.md.   DR-31 DR-32 T-08 URD-25
```

**`taste why` (owner view)**

```
$ taste why
Last sheet   claude code · 1 Oct 14:32 · prompt hook
Task         build the landing page for the sample flip engine
Fired on     "landing page" (design work)
Handed over, closest first
  1  Little Fox menu       dusk gradient and soft polygons        matched: mood, palette, dusk and grain
  2  PANTONE Studio card   single large image card, muted rose    matched: "landing", style guide
  3  Cosmos wordmark       one bold grotesque, imagery talks      matched: quiet wordmarks
  4  ...
Left out     Cosmos poster, Anchor gradient (on the avoid list); the sheet holds 5
Pulled later get_reference "Cosmos wordmark" at 14:35
See it       lightwell://sheet/2026-10-01-1432-claude-code
Mark one     taste mark 2 not-this

$ taste why        (when nothing fired)
Last prompt  claude code · 1 Oct 15:02 · "fix the failing test in sampler.ts"
Nothing handed over: it did not read as design, UI, visual, copy or creative work.
Hand it over anyway: taste digest --for "<task>"   ·   add trigger words: Settings > AI tools
```

### Flow 4: First-run setup (T-05)

```
[1] Folder ......... "Everything I keep lives in one folder I own."  ~/Taste  (change)   URD-17 EG-07
[2] Permissions .... asked once each, with the reason, all skippable:                  DR-01
                     Screen Recording (region and window shots), Accessibility (selected
                     text), Automation per browser (front URL). Skipping one narrows the
                     hotkey and says how.
[3] First keep ..... "Press ⌃⌘K on anything." The real mark appears; the frame lands here. URD-02 EG-01
[4] Browser ........ install the Chrome extension; the handshake shows "Chrome is connected". DR-02
[5] Phone .......... optional: pick the sync folder, install on iPhone, share one thing;
                     it shows here as a matte frame.                                    DR-04 URD-04
[6] AI tools ....... detected harnesses listed; for each, the exact files and lines that
                     will be written. "Write these" is the only action; nothing is written
                     before it. Undo: taste uninstall <tool>.                           DR-31 T-05 URD-25
[7] Bring in ....... optional: a folder I already keep (e.g. design-inspirations), Eagle,
                     mymind, Raindrop or Pocket export.                                 DR-12 URD-19
[8] Privacy ........ "Everything is processed on this Mac. Cloud models are off."       DR-13 URD-18
[9] Done ........... "The table is set." -> Table. One line: "If something stops working: taste doctor."
Rules: every step skippable and resumable; nothing is promoted after setup (DR-22, T-05);
Settings > About > run setup again.
```

### Flow 5: `taste doctor` (T-05)

```
$ taste doctor
Lightwell doctor · 1 Oct 14:40

library   ok    /Users/you/Taste is writable; files are the source of truth
daemon    ok    running; capture answers in 42 ms
index     ok    in step with the files
helper    ok    Vision, Speech and NaturalLanguage available on this Mac
hotkey    ok    ⌃⌘K and ⌃⌘⇧K registered
access    look  Screen Recording is off, so region and window keeps are disabled
                fix: System Settings > Privacy & Security > Screen Recording > Lightwell
chrome    ok    extension answered 3 min ago
phone     look  nothing has arrived from the sync folder in 9 days
                fix: open Lightwell on the iPhone once, or choose another folder in Settings > Capture
claude    ok    hooks installed; last sheet 14:32, 6.1k chars (cap 8k); MCP answers in 0.4 s
          ok    CLAUDE.md imports AGENTS.md; managed block is current
cursor    look  AGENTS.md block is older than this version
                fix: taste install cursor
codex     --    not installed (taste install codex)
privacy   ok    processed on this Mac; no cloud models; no network calls while developing
let-go    ok    nothing older than 30 days

Look at the lines marked look. Nothing is lost: every keep is a file in /Users/you/Taste.
```
Exit 0 when all ok, 1 when any line says look; `--json` for scripts. The same checks render in Settings > About.

---

## 4. Machine surface contracts

| Surface | Content and limits | Source |
|---|---|---|
| Contact sheet (UserPromptSubmit) | Line 1 stamp `Lightwell: 5 references, run \`taste why\``; line 2 `For: <task first line>`; line 3 `Use these as concrete material. Name the ones you use.`; line 4 `Style guide: <abs path>`; then one line per frame `n. title \| type \| mood, mood \| #hex x5 \| why \| <abs path>`; last line `More: search_references, or grep <abs path>/INDEX.md`. 3 to 7 frames (default 5), under 8k chars, never cut mid-line. Stamp also sent as the user-visible message. | DR-27, DR-28, DR-30, URD-24 |
| SessionStart | Stamp `Lightwell: style guide loaded, run \`taste why\``, library style guide path and its one-line summary (palette, mood, avoid), INDEX.md path. Under 1.5k chars. | DR-27, DR-34 |
| Not consulted | `Lightwell: not consulted (Lightwell is not running), run \`taste doctor\`` within 1 s; hook never blocks the prompt. | DR-09, EG-09 |
| MCP `search_references` | In: query (mood, colour, subject, words, source), kind?, group?, limit 1 to 12 (default 5). Out: sheet-format lines + style guide path. Appends to the session's sheet. Name and description keyword-rich, under 2,048 chars. | DR-29, URD-23 |
| MCP `get_reference` | In: path or id, include? (note, words, transcript, style). Out: frontmatter, note, words in it, transcript, asset paths, groups + why, group style guide. Truncates at 20k tokens with a path to the rest (cap 25k). | DR-29, URD-24 |
| MCP instructions | Under 2,048 chars: what the library is, call search_references before design, UI, visual, copy or creative work, cite titles. | DR-29 |
| Skill | lightwell/SKILL.md, description under 1,536 chars with trigger phrases (design, UI, landing page, poster, palette, typography, moodboard, brand, copy). | DR-27 |
| AGENTS.md block | Between `<!-- lightwell:begin v1 -->` and `<!-- lightwell:end -->`: before design work run `taste digest --for "<task>"` or read INDEX.md; style guide path; MCP tool names; name the references you use. Replaced whole on upgrade; `@AGENTS.md` added to CLAUDE.md. | DR-31, URD-25 |
| INDEX.md | Fixed headings: `# Lightwell index`, `## How to use`, `## Style guide`, `## On the table` (each pinned group: name, why here, face lines), `## Fresh`, `## Groups`, `## Months` (links to index/<yyyy-mm>.md). Private frames omitted. At most 16k chars. | DR-32, URD-17 |
| Frame file | Frontmatter: title, url, type (page, image, screenshot, video, voice, text, file), kept, source_moment, note, tags (7 max), palette, mood, groups, words, transcript, assets, full_media, cloud, private, sheets (id + used / not this). Body: note, then words in it. | DR-10, DR-14, DR-33 |
| Sheet file | The sheet exactly as handed over + harness, time, trigger, task line, pulled later, left out, marks. | URD-26, DR-33 |

---

## 5. Navigation Schema

| Method | Trigger | Scope | Speed |
|---|---|---|---|
| Keep | tap ⌃⌘K | any app on the Mac | mark 300 ms or less; client returns under 1 s |
| Keep a region | ⌃⌘⇧K, drag | any app | one drag |
| Speak a note | hold ⌃⌘K, release | any app | release = kept |
| Add a line | ⌃⌘K again within 2 s, or click the sliver | the last keep | one line, Enter |
| Menubar | click, or drop onto it | keep clipboard, region, speak, open the table | 1 to 2 clicks |
| Chrome | toolbar button, context menu, one shortcut | current tab, element under the pointer | one gesture |
| iPhone | Share > Lightwell | any iOS app | 2 taps; receipt for 1.5 s |
| CLI | `taste add / find / open / why / doctor` | terminal | returns under 1 s |
| Open the app | Dock, ⌘Tab, menubar, lightwell:// | Table (new visit if away 60 min) | instant, no splash |
| Top bar | always visible: wordmark, search, dials, Sheets, Settings | whole app | one click |
| Type over the glass | any printable key on Table or Deep, `/`, ⌘F | whole library | results per keystroke, 150 ms debounce |
| Dials | drag, arrows when focused, ⌘⌥ arrows | the current view | instant dim, no reflow |
| Row header | click, Enter | Group view | one click |
| Frame | click, Enter, Space | Loupe | instant |
| Step in the Loupe | ← / → | frames of the row it was opened from | instant |
| Deep | handle, ⌘2 | drawer over the Table | 200 ms slide, instant with reduced motion |
| Month | "open the month" | Deep | one click |
| Sweep | Deep header; handle line on sweep day; lightwell://sweep | this week's ten or fewer | one click |
| Sheets | top bar, ⌘3, lightwell://sheet/<id> from `taste why` | all sheets | one click |
| Settings | top bar, ⌘, | app | one click |
| Back | Esc, ⌘[ | one level up; focus returns to the invoking element | instant |
| Lay the table again | ⌘R | starts a new visit | instant |

---

## 6. Content Inventory per Screen

| Screen | Elements | URD |
|---|---|---|
| Table | wordmark; search over the glass; dials (temperature, brightness); Sheets; Settings; lead frame with note, source moment, palette, two mood words, open, put back; Fresh row; pinned rows with header (name; why here, tags, rename, regroup, unpin on hover or focus); Deep handle with sweep line on sweep day | URD-05, 06, 08, 10, 11, 12, 13, 14, 21 |
| Loupe | back; row stepping; kept date; image, video poster or waveform + transcript; note (editable); source moment; palette with hex; mood; groups with why here; tags (seven at most, editable); words in it; source link; "link and thumbnail kept" + get full media; file path, copy path, show in Finder; processed on this Mac; cloud model (off); handed out in (sheet, used / not this); keep out of sheets; let go | URD-09, 10, 14, 17, 18, 19, 20, 21, 26 |
| Group | name and why here (editable); tags; style guide (palette, type, mood, avoid); face on the table marker; all frames in group order (drag to reorder); pin / unpin; keep out of sheets; cloud model for this group (off) | URD-10, 11, 21, 18 |
| Deep | back to the table; search; dials; this week's sweep; groups not on the table (one row each, why here, pin to the table); months with "open the month" | URD-06, 07, 10, 16 |
| Search results | query in the search field; closest frames, images first; why it matched on hover or focus; dimmed frames stay in place; show more; groups that match; keep as a group; no-match line + closest by colour | URD-06, 07, 11 |
| Month | month name; every frame of that month in kept order; back to Deep | URD-07, 10 |
| Sweep | back to Deep; owner-voice line; up to ten frames each with keep / let go / regroup (keep preselected); look-alike pair "keep one"; one proposed group; done | URD-15, 16, 10 |
| This week's edit | the kept frames as a sheet; export as image sheet; undo the sweep | URD-15 |
| Sheets | list by date: harness, time, task first line; selected sheet: stamp, harness, trigger, task line, frames with image, title, type, mood, hex, why, path, used / not this; style guide; pulled later; left out; copy as text; show the file | URD-21, 22, 24, 25, 26 |
| Settings: Library | folder path, show in Finder, move; export everything; import; rebuild index; INDEX.md path | URD-17, 19 |
| Settings: Privacy | "processed on this Mac" statement; network record while developing; cloud model (off) with per-group or per-clip opt-in; full media policy; what AI tools receive (sheets and the paths in them); keep out of sheets list | URD-18, 19, 20 |
| Settings: Capture | hotkeys (keep, region, voice hold); "offer a line after keeping"; Chrome status; phone sync folder and last arrival; menubar item | URD-01, 02, 04 |
| Settings: AI tools | per harness: what is installed, last sheet, install / remove; trigger words; sheet size 3 to 7 | URD-23, 25, 26 |
| Settings: Sweep | sweep day; let-go kept for 7, 30 or 90 days | URD-16 |
| Settings: About | version; run checks (doctor output); run setup again | T-05 |
| First-run setup | step rail (named steps, no numbers); one step per screen; skip; back | URD-01, 02, 04, 17, 18, 25 |
| Capture mark | matte frame; "kept · Fresh"; add a line sliver; listening; not kept, retrying; kept now | URD-02, 03, 27 |
| Menubar item | keep clipboard; keep a region; speak a note; open the table; drop target; status line ("keeping on this Mac" or "something is waiting to be kept, retrying") | URD-01, 02 |
| Chrome extension | toolbar button; context menu (keep page, image, link, selection); one shortcut; status page | URD-01, 27 |
| iPhone receipt | matte frame; "kept"; "it will develop on your Mac"; add a line; Done | URD-02, 04 |
| Hook output | stamp; sheet as in section 4 | URD-21, 23, 24, 26 |
| `taste why` | last sheet or last decision, why it fired, matches, left out, lightwell:// link, mark command | URD-26, 22 |
| `taste doctor` | one line per check, ok / look, one fix per look | URD-25, 27 |
| MCP tools | search_references, get_reference | URD-23, 24, 25 |
| INDEX.md, AGENTS.md block | as in section 4 | URD-17, 23, 25 |

---

## 7. Naming and Taxonomy

**Principle.** The metaphor lives in layout and finish; the words stay the owner's. Labels are lowercase plain verbs and nouns from how people talk about saving (WAN-003, WAN-007, WAN-012, WAN-215). No AI-forward words ("smart", "magic", "AI-powered", "insights"). First person appears only where the owner speaks: notes, the lead quote and empty states.

| User says | App label | NOT | Internal term |
|---|---|---|---|
| "save this", "clip it", "grab that" | keep / kept | save, bookmark, capture, add to board, collect | capture |
| "inspo", "my references", "stuff I saved" | no noun on the Table; "clip" in prose; "references" in sheets and the stamp | items, assets, cards, pins, entries | frame |
| "what I saved lately" | fresh (lowercase, ledge type) | Inbox, Unread, New, Recent, Queue, FRESH or any uppercase label | Fresh ledge |
| "board", "collection", "mood board", "folder" | group; pin to the table; unpin | board, collection, album, smart folder, strip | strip (disk and code: `strips/<slug>.md`, `strips:` frontmatter, `/api/strips`); ledge when pinned |
| "everything", "the pile" | Deep | Archive, All items, Library, Inbox | Deep drawer |
| "I forgot I had this" | from the shelf | Memories, On this day, Suggested, For you | lead frame |
| "why is this here?" | why here | AI insight, rationale, explanation | fixer note |
| "tags" | tags | labels, keywords, categories | tags |
| "colours" | palette | swatches, colour data | palette |
| "vibe", "mood", "feel" | mood | sentiment, emotion score, aesthetic | mood words |
| "a note", "why I saved it" | note; add a line | annotation, caption, comment, description | note |
| "where it came from" | source; "saved while ..." | origin, metadata, provenance | source, source moment |
| "the text in that screenshot" | words in it | OCR, extracted text | words |
| "clean up", "prune", "delete" | sweep; keep; let go; regroup. Let-go files move to `~/Taste/let-go/` | inbox zero, triage, review queue, trash, archive, discard, recut as a per-frame verb | sweep |
| "find" | search field "find by mood, colour, words or source" | query, filter, discover, explore | search |
| "warm or cool", "dark or bright" | warm, cool; dusk, noon | temperature filter, luminance, Kelvin | dials |
| "what did the AI use?", "did it read my refs?" | Sheets; `taste why`; the stamp | logs, context, history, injections, RAG results | contact sheet |
| "my style", "style guide" | style guide | patch, tokens, brand kit, design system | patch |
| "my folder", "my files" | library folder (~/Taste) | vault, workspace, database, cloud library | library root |
| "the AI tools" | AI tools | integrations, plugins, connectors, agents | harnesses |
| "is it private?" | processed on this Mac; sent out; keep out of sheets | AI-powered, cloud sync, secure mode | local-only, cloud opt-in, private |
| "download the actual file" | get full media | save offline, archive copy, rip | full media |
| "is it working?" | `taste doctor`; run checks | diagnostics, health score, status dashboard | doctor |
| "is it still loading?" | no label; the finish shows it; screen readers hear "developing" | processing, pending, queued, syncing, "3 left" | latent, developing |

**UI word and on-disk name.** The UI word is always **group**: labels, copy, routes (`/group/:slug`), screen-reader names and the specimen. The internal and on-disk name is always `strips`: `strips/<slug>.md`, the `strips:` frontmatter list, `/api/strips`, `strips` in INDEX.md and in the cache. "Recut" names only the daemon re-forming a group (DP-03), never a per-frame action; a frame's third sweep action is **regroup**. Fixed means enriched and nothing else.

**Group naming.** Daemon names are lowercase phrases of two to four words drawn from the owner vocabulary ("dusk and grain", "type that carries a page"). Owner names are kept verbatim. Slugs are stable once written; renaming changes the label, never the file name.

**Type taxonomy (frontmatter `type`).** page, image, screenshot, video, voice, text, file. Shown in the Loupe and in sheets, never as a filter on the Table.

**Next.** Step 6 wireframes these screens and states; Step 7 styles finish, rows and the owner voice without film skeuomorphism.

---

## M8, 2026-12-25: a quieter structure

Clement: "too much text in the UI looks amateurish even with a very good foundation" and "presently videos don't play on the home screen I think they should". His words win over the lines named here. Review and reasons: `step-8-evaluation.md`, M8. Pictures of the result: `step-6c-m8-mock.html`.

### Structure

```
Lightwell
|-- bar on every view: wordmark . search . colour and light [icon] . clips [icon, only when the view has one] . deep . sheets . settings
|-- Table [/]            lead + fresh as one block . pinned groups, one row each that scrolls sideways . sweep link, only on sweep day
|-- Image page [/loupe/:id]   covers the bar as well
|-- Deep [/deep]         groups not on the table . months . sweep
|   `-- Search [/deep?q=&type=]   kind filter . matching groups . keep as group . one endless wall
|-- Group [/group/:slug]
|-- Sweep, Sheets
|-- Settings [/settings]  one page: library . privacy . capture . AI tools . about
`-- Setup, empty table, gate
```

### Changed rules

| Rule | Was | Now | Reason |
|---|---|---|---|
| 1 app map, top bar | Search, two labelled sliders, Sheets, Settings | The sliders sit behind one icon, with the words "colour and light" beside it from 960 px (corrected 2026-12-27). Deep joins the bar. | The sliders were 6 words on every screen. Deep was only at the foot of the Table, so it took a full scroll to reach (URD-06, URD-07). |
| 2.1 fixed order | Lead, Fresh, pinned, Deep handle | Lead with Fresh beside it in a block of fixed height, then pinned (corrected 2026-12-27: the first group no longer joins the block, because it then moved with every keep). The handle goes. On sweep day the foot carries one link, "this week's sweep". | The handle repeated two bar links. Order is still fixed (LS-01 to LS-07 stand). |
| FR-04 | One row that scrolls sideways, ends with "earlier ones are in Deep" | Up to 24 frames, two rows that scroll sideways beside the lead. No end line. (Corrected 2026-12-27.) | What he kept this week is the reason to look; Deep is in the bar (URD-02, EG-03). |
| LF-01 to LF-03 labels | "from the shelf", "just developed", "the first one" as visible headings; "open" and "put back" as links | His note stands above the lead as its caption. The source moment stands under it, or alone when there is no note. The old labels stay as accessible names. The picture opens itself; put back is an icon that is always in view. | The note is the only line on the Table that is his (DR-24, EG-05). |
| PG-04 | As many frames as fit, plus a sideways scroll | One row that scrolls sideways, up to 24 frames, at the taller M8 height; the edge cuts the last print shown. A row keeps its place. Next and previous on the image page follow the whole row. The name opens the group. | Corrected 2026-12-25. M8 first made it one full row and cited DR-23, but DR-23 asks for no counts or badges and says nothing about rows. The full row left 8 to 10 frames in reach at 1440 px and 2 to 4 at 390 px, where 18 were in reach before, so browsing lost more than the edge gained (URD-06). |
| PG-08 | Why, tags, rename, regroup, unpin on hover | One pin icon, always in view; why on hover or focus. A pencil beside the pin renames in place (corrected 2026-12-27). Regrouping happens in the group: the name and the reason are edited by a click on them, and the pencil there only turns on the crosses that take images out. | Five items for one hover; three are done once (DR-17 kept). |
| 2.9, no pins | The two largest groups plus a 17-word note | The two groups with their pin icon visible, no note. | The icon is the invitation. Replaces the note chosen in `DECISIONS.md`, Step 8 taste call 1. |
| DP-02 | One row per month and "open the month" | Three full rows per month. The month name opens the rest, with a chevron when there is more. | Same action, no sentence. |
| DP-05 | "closest" heading, "show more", 50 results at most | No heading, endless scroll on `offset`, kind filter from `types`. | Order says closest first. Plan 13.2. |
| 6 Settings | Six sections, each a screen | One page. Sweep joins library. `/settings/:section` scrolls to that section. | 765 words over six screens for about twenty facts. |
| 7 naming | "back to the table", "about this frame", "keep as a group", "groups not on the table" | "table", "details", "keep as group", no heading | One word does the job in place. |
| 7 "Type ... never as a filter on the Table" | No type filter anywhere | A filter in search only: all, pictures, clips, pages, words, voice. Only kinds that are present, no counts. | DR-20; the Table still has none. |

### Where the plan's new controls live (section 13)

| Control | Place | Visible words |
|---|---|---|
| Type filter | Search bar row, only when more than one kind matches. `image` and `screenshot` are "pictures", `text` and `prompt` are "words". | 1 per kind |
| Endless results | Scroll. Two pages are fetched ahead; nothing is said at the end. | 0 |
| "For" project | Image page, under the name: "for beat tape". A click makes it a field, with suggestions from `/api/projects`. Empty: "for…". | 1 when empty |
| Context line | Image page, first part of the line under the name. On the Table, the lead's caption when it has no note. | the context itself |
| `?note=1` | The note takes focus with its line in the live colour. No message. | 0 |
| Sent to Claude | Image page, always outside details, icon and words. Three states: "goes to Claude" (on, waiting), "sent to Claude" (sent or returned), nothing (stayed here). | 3 |
| Group's Claude choice | Group, in details: "Send to Claude: when I choose, always, never". When it is always, the head shows the icon and "goes to Claude". | 0 in the head unless always |
| Sent images | Settings, privacy: "12 times, last on 24 Dec". Before the first: "nothing yet". | 6 |
| Tag reasons | Under the tag on hover, focus and click. Esc closes. | 0 at rest |
| Mood and palette editing | In place on the image page, with no mode. A mood word is a chip with its cross; a swatch shows its cross on hover or focus, always on touch. A plus at the end of the line opens the field there. An icon makes both automatic again when `mood_by` or `palette_by` is the owner. | 0 at rest |
| Tags and groups | The same: a tag is a chip with its cross, a group shows its cross on hover or focus, a plus ends each line. Removing offers undo for ten seconds. The mode of the first M8 build is withdrawn (Clement, 2026-12-25). | 0 at rest |
| Full media | On the picture: link, then "keep the video"; one rights line on click (DR-14); "fetching"; or the reason in the failed colour and "try again". Kept needs no words: it plays. | 2 at rest |
| Asking for references | Settings, AI tools, Claude Code: "asks when it needs references". With the every-prompt install: "gets references on every design prompt". | 5 |
