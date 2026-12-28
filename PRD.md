# Lightwell PRD

**Product:** Lightwell (CLI `taste`, library folder `~/Taste`) · **Stage:** UxPipeline Step 9, build handoff · **Date:** 2026-10-01 · **Owner and sole confirmed user:** Clement
**Inputs:** `ux-steps/step-2-waad-urd.md` (URD-01..27, roles R1-R4), `step-3-problem-definition.md` (DR-01..35, EG-01..09, T-01..08), `step-4-ideation.md` (Direction A, The Light Table), `research/stream-5-performance-technical.md` (WAN-301..318), `DECISIONS.md`.
**Open inputs:** Steps 5-8 are done (`ux-steps/INDEX.md`). Screen specs are in `ux-steps/step-5-ia.md`, `step-6-wireframes.md`, `step-6b-wireframes.html` and `step-7-visual.md`; the design system and tokens are in `ux-steps/UX-DESIGN-SYSTEM.md` and `design-tokens.css`.
**Companion:** `IMPLEMENTATION_PLAN.md` (milestones M0-M7, acceptance tests, gates, risk spikes).

## 1. Overview and objectives

Lightwell is a local-first reference library for one creator on one Mac. Anything kept (page, screenshot, image, video link, voice note, text, prompt, file) becomes a **frame**: a markdown file plus an assets folder in `~/Taste`. A resident daemon develops each frame on the Mac (palette, light, mood, text seen, labels, vectors) and hands a short **contact sheet** of relevant frames to whoever starts work: the owner in a calm local web app, or an AI harness through hooks, a skill, an MCP server and plain files.

| # | Objective | Metric (Step 3) | Target |
|---|---|---|---|
| O1 | Keep anything in one gesture, nothing asked | invoke-to-return; prompts at save | < 1 s; 0 (P1, URD-01) |
| O2 | Owner knows it is kept | mark latency; duplicate saves within 5 min | < 300 ms; < 1% (P2, URD-02, URD-03) |
| O3 | Find by what it is | found within 2 queries; text screenshots findable by their words | > 80%; > 90% (P4, URD-06) |
| O4 | AI gets taste on every relevant prompt, visibly | Claude asks on design tasks; sheets on other tasks; sheet size; stamp present | > 95% of live design prompts; 0 of 8 live other prompts; < 8,000 chars; every sheet (P8, URD-23, URD-24, URD-26) |
| O5 | Files are the product | export round-trip loss; network calls with cloud off | 0; 0 (P7, URD-17, URD-18) |
| O6 | Calm, owned, inhabited | session p95; notes per 10 frames; auto-tag overrides after month 2 | < 20 min; >= 1; < 15% (P5, P6) |

**Platform facts (verified on the target Mac, 2026-10-01).** macOS 26.2, Apple M1, 8 GB RAM. bun 1.3.3 with `Bun.YAML.parse/stringify`; bun:sqlite on SQLite 3.51.0 with FTS5 (`porter unicode61` tested). Swift 6.2.3. ImageMagick 7.1.2 has JPEG and WebP but **no Freetype or Ghostscript** (text drawing and labelled montages fail) and **no AVIF/HEIC** (`sips` converts AVIF). ffmpeg, yt-dlp, exiftool, sips, screencapture, say, afconvert, automator, brctl, shortcuts, jq, ditto present. Claude Code 2.1.284; Codex CLI present with `~/.codex/hooks.json`; Gemini CLI and Cursor absent; Google Chrome and Raycast installed; no ollama, tesseract or whisper.

## 2. Work roles (Step 2)

| Role | v1 surfaces | URDs | EGs |
|---|---|---|---|
| R1 Clipper | hotkey region capture, Chrome extension, `taste add`, drop folder, Raycast, Finder Quick Action, phone Shortcut | URD-01..04, URD-27 | EG-01 |
| R2 Returner | Table, Deep search with dials, from the shelf, Loupe | URD-05..08, URD-12..14 | EG-02..05 |
| R3 AI-delegator | Claude Code hooks, skill and MCP; Codex, Gemini CLI, Cursor configs; AGENTS.md block; INDEX.md; `taste why`; Sheets | URD-21..26 | EG-08, EG-09 |
| R4 Curator | Loupe edits, groups and fixer notes, pin, Sweep, PATCH.md, export | URD-09..11, URD-15..17, URD-19 | EG-05..07 |

## 3. Vocabulary (Step 4)

| Term | Technical meaning |
|---|---|
| Frame | one `frames/<id>.md` plus `assets/<id>/` (DR-10) |
| Latent / developing / fixed / failed | `state`: written, not enriched / enriching / enriched (every stage ok or skipped; fixed means enriched and nothing else, so the owner opening a frame never changes it and there is no unread state) / ingest or all stages failed (DR-09, DR-26) |
| Ledge | fresh (developing frames since last visit), pinned group, Deep (drawer) (DR-19) |
| Group (disk and code: strip) | collection view. The UI word is always **group** and never "strip". The internal and on-disk name stays `strips`: `strips/<slug>.md`, the `strips:` frontmatter list, `/api/strips`, `## Strips` in INDEX.md. Membership lives in each frame's `strips:` list (DR-18) |
| Fixer note | "why here" line, max 10 words, per strip and per auto tag (DR-17) |
| Dials | temperature (cool to warm) and brightness (night to noon) filters (DR-16, DR-20) |
| Loupe | frame detail view (DR-14, DR-17) |
| Sweep | weekly keep / let go / regroup of at most 10 frames; let-go frames move to `~/Taste/let-go/` (DR-21) |
| From the shelf | one resurfaced frame on the Table (DR-21) |
| Contact sheet | ranked digest handed to a harness, < 8,000 chars (DR-27, DR-28) |
| Stamp | first line of every sheet: ``Lightwell: N references, run `taste why` `` (DR-30) |
| Patch | style tokens file: library `PATCH.md` and one per pinned strip (DR-34) |

## 4. Features

| F | Feature | DR | URD | M | MoSCoW |
|---|---|---|---|---|---|
| F-01 | Region-screenshot hotkey (default Ctrl+Cmd+K, the IA chord) in Lightwell.app; no permission dialog | DR-01, DR-07 | URD-01, URD-27 | M6 | Must |
| F-02 | Chrome MV3 extension: page, selection, image, video, link; native messaging to `taste native-host`; mark in page | DR-02, DR-08 | URD-01, URD-27 | M6 | Must |
| F-03 | `taste add <url or path or ->` and drop folder `~/Taste/inbox` | DR-03 | URD-01 | M0, M2 | Must |
| F-04 | Phone: iOS Shortcut in the share sheet saves to an iCloud Drive inbox the daemon watches | DR-04 | URD-04 | M7 | Should |
| F-05 | Voice notes transcribed on-device (Speech framework) | DR-05 | URD-01, URD-18 | M7 | Should |
| F-06 | Raycast script command and Finder Quick Action | DR-06 | URD-01 | M6 | Could |
| F-07 | Nothing asked at save; optional note and `for:` offered after the mark | DR-07 | URD-01, URD-03 | M0, M6 | Must |
| F-08 | Mark: matte thumbnail or grey frame within 300 ms, "keeping" until the file is written, then "kept · fresh", or "2 kept" when it answers for an earlier tile too; stays 6 s and while the pointer is on it; failure mark "not kept, retrying" stays | DR-08, DR-09 | URD-02, URD-03 | M2, M6 | Must |
| F-09 | Durable retry queue; failed frames listed, never dropped | DR-09 | URD-02 | M2 | Must |
| F-10 | Frame file format, source of truth | DR-10 | URD-17, URD-19 | M0 | Must |
| F-11 | Rebuildable cache outside the library; `taste reindex` | DR-11 | URD-17, URD-06 | M0, M1 | Must |
| F-12 | `taste export` (zip + manifest); `taste import` (folder, Raindrop CSV, Pocket CSV) | DR-12 | URD-17, URD-19 | M0, M7 | Should |
| F-13 | On-device enrichment; cloud model opt-in per frame or group with a visible mark | DR-13 | URD-18 | M1 | Must |
| F-14 | Pointer-first; "get full media" per frame with a one-line rights note | DR-14 | URD-20 | M1, M3 | Must |
| F-15 | Max 7 tags, owner vocabulary first, leak and runaway guards | DR-15 | URD-09 | M1 | Must |
| F-16 | Palette hex and names, light values, 2-3 mood words for every visual frame | DR-16 | URD-09, URD-21 | M1 | Must |
| F-17 | A "why" on every auto tag, group and search hit; inline edits feed the vocabulary | DR-17 | URD-10 | M1, M3 | Must |
| F-18 | Many-to-many groups, stored as `strips` frontmatter lists | DR-18 | URD-11 | M0, M2 | Must |
| F-19 | Table with Fresh, stable pinned ledges, Deep | DR-19 | URD-10, URD-12 | M3 | Must |
| F-20 | Natural-phrase search (mood, colour, type, words seen), images first | DR-20 | URD-06 | M0, M1 | Must |
| F-21 | From the shelf; weekly Sweep of at most 10 | DR-21 | URD-05, URD-16 | M2, M3 | Should |
| F-22 | Owner's material only; every new feature ships off | DR-22 | URD-13 | all | Must |
| F-23 | Imagery leads, muted warm neutrals, grain, no counts or badges | DR-23 | URD-08, URD-12 | M3 | Must |
| F-24 | Owner voice: notes, source context, group introductions, inviting empty states | DR-24 | URD-14 | M3 | Should |
| F-25 | Static read-only group page | DR-25 | URD-15 | M3 | Could |
| F-26 | Resident daemon; thin clients | DR-26 | URD-02, URD-27 | M2 | Must |
| F-27 | Claude Code asks when it needs references: skill, CLAUDE.md block and MCP; a session card only for projects that frames were kept for; the per-prompt hook is opt-in (`--every-prompt`) | DR-27 | URD-23, URD-24 | M4 | Must |
| F-28 | Contact sheet format, < 8,000 chars | DR-28 | URD-21, URD-24 | M4 | Must |
| F-29 | Stdio MCP server, two tools | DR-29 | URD-23..25 | M4 | Must |
| F-30 | Stamp shown to owner and model; `taste why` | DR-30 | URD-26 | M4 | Must |
| F-31 | Installers: AGENTS.md block, Codex, Gemini CLI, Cursor | DR-31 | URD-25 | M5 | Should |
| F-32 | `INDEX.md` and greppable frames | DR-32 | URD-17, URD-23 | M0 | Must |
| F-33 | used / not this feedback into frontmatter and ranking | DR-33 | URD-05, URD-22 | M3, M4 | Could |
| F-34 | Patch files | DR-34 | URD-21, URD-22 | M2 | Should |
| F-35 | No caps, no paywall | DR-35 | URD-19 | all | Must |
| F-36 | `taste doctor` and a one-time setup page | T-05 | URD-13 | M0, M3 | Must |
| F-37 | Seed library from `~/ai-projects/design-inspirations` (33 files) | DECISIONS.md | URD-21 | M1, M7 | Must |

### 4.1 Deviations from Step 3, decided here

| DR | v1 decision | Reason |
|---|---|---|
| DR-01 | Hotkey captures a region through the system `screencapture -i`; a clipboard hotkey exists but is off by default; selection and front-tab URL come from the Chrome extension and Raycast | Reading another app's selection needs Accessibility, its URL needs Automation, programmatic clipboard reads can alert on macOS 15.4+ (stream 5): each is a dialog |
| DR-04 | iOS Shortcut writing to an iCloud Drive folder, not a share extension | No iOS app target in v1; same landing path (T-01) |
| DR-05 | Speech framework on-device, not whisper.cpp | whisper absent; 8 GB RAM |
| DR-08 | Client renders the mark: matte thumbnail when it holds pixels, grey frame otherwise; shelf name is "Fresh" | Step 4: frames arrive latent; the daemon is not in the mark's path |
| DR-11 | Vectors stored as BLOBs in `index.sqlite`, brute-force cosine in TypeScript; no sqlite-vec | N < 20k; brute force is fast far beyond this (WAN-312) |
| DR-12 | Folder, Raindrop CSV, Pocket CSV in v1; Eagle and mymind later | Their formats are unverified |
| DR-13 | Vision (OCR, classify, feature print), NaturalLanguage (sentence embedding), Speech; deterministic tools first; Anthropic API opt-in | 8 GB RAM; frameworks are on-device and need no model download |

## 5. Architecture

### 5.1 Components

```
 capture clients (return < 1 s)                          harnesses
 Lightwell.app (Swift) --exec----+                       Claude Code: hooks, skill, MCP
 Raycast script ---------exec----+                       Codex / Gemini CLI / Cursor
 Finder Quick Action ----exec----+--> taste add          |  exec              | stdio
 Chrome ext --native msg--> taste native-host            v                    v
 phone Shortcut --> iCloud inbox (watched)          taste hook <h>       taste mcp
                    |                                     \___ HTTP or cache fallback ___/
                    v  file write first                                  |
  ~/Taste: frames/*.md, assets/, strips/, sheets/  <-- daemon (run by Lightwell.app, Bun.serve on 127.0.0.1)
                    ^                                  worker: lightwell-vision (Swift), sips,
                    +---------- fs watch ------------  magick, ffmpeg, exiftool, yt-dlp
  ~/Library/Caches/Lightwell/index.sqlite (FTS5, vectors)   web app served from app/
```

Rules. (1) Ingest is a file write by whichever process receives the capture, through the same `ingest()` code, so capture never waits on the daemon (DR-09, DR-26). (2) Only the daemon enriches. (3) Hooks, MCP and CLI fall back to the cache, then to files, when the daemon is down. (4) Harnesses receive sheets, never the library (T-02).

### 5.2 Binaries

| Binary | Built from | Role | Started by |
|---|---|---|---|
| `taste` | `bun build --compile src/cli/main.ts` | CLI, daemon, hooks, MCP server, native host | owner, Lightwell.app, harness, Chrome |
| `lightwell-vision` | `swiftc swift/vision/*.swift`, Info.plist embedded via `-sectcreate __TEXT __info_plist` | OCR, classify, feature print, text embedding, transcription, fixture text rendering | daemon worker |
| `Lightwell.app` | `scripts/build-app.sh` (`swift/app`, bundles `taste`, `lightwell-vision`, web app, extension), signed "Lightwell Local Signing" or ad-hoc, `LSUIElement=1` | Daemon supervisor, Carbon hotkey, `screencapture -i`, mark panel, Finder Service, menu icon drop, setup checklist | login item |
| `taste-native-host` | sh wrapper: `exec <abs>/taste native-host "$@"` | Chrome native messaging entry | Chrome |

### 5.3 Paths

| What | Default | Override |
|---|---|---|
| Library (truth; may be synced) | `~/Taste` | `TASTE_HOME` |
| State: `config.json`, `token`, `daemon.json`, `queue/`, `events.jsonl`, `backups/`, `install-manifest.json` | `~/Library/Application Support/Lightwell` | `TASTE_STATE` |
| Cache: `index.sqlite`, `tmp/`, `ytdlp/` | `~/Library/Caches/Lightwell` | `TASTE_CACHE` |
| Logs: `daemon.log`, `hook.log` | `~/Library/Logs/Lightwell` | `TASTE_LOGS` |
| Binaries | `/Applications/Lightwell.app` (holds `taste` and `lightwell-vision`), `~/.local/bin/taste` (shell shim), `~/.local/bin/taste-native-host` | `--prefix` (native host) |

Other overrides (tests and tooling): `TASTE_PORT`, `TASTE_BIN`, `TASTE_VISION` (helper path), `TASTE_YTDLP`, `TASTE_NET=deny`, `TASTE_PHONE_INBOX`, `TASTE_DAEMON_LABEL`, `TASTE_DEFAULTS_DOMAIN`, `TASTE_DEBUG`, and `TASTE_TEST_*` fault injectors (never read in release paths except to fail).

Invariant: state and cache are never inside the library (DR-11; a database copied mid-transaction by sync can corrupt, stream 5). `config.json` defaults: `{"library":"~/Taste","port":47821,"hotkeys":{"region":"ctrl+cmd+k","clipboard":null},"phone_inbox":"~/Library/Mobile Documents/com~apple~CloudDocs/Lightwell Inbox","digest":{"max":5,"min_score":0.25,"store_task_head":true,"session_card":true},"cloud":{"enabled":false,"model":null,"provider":"cli"},"capture":{"trash_original":false},"sweep_weekday":0}`. `capture.trash_original` moves a file added from the menu bar icon or Finder to the Trash once the library copy is verified byte for byte.

### 5.4 Library layout

```
~/Taste/
  README.md                    written once: what this folder is and how to grep it
  INDEX.md                     generated, deterministic (5.9)
  PATCH.md                     style tokens: generated block plus owner section (5.8)
  frames/<id>.md               one per frame (5.5); flat, greppable
  assets/<id>/                 original.<ext> (file captures only), thumb.jpg, key-01..06.jpg, full/ (explicit only)
  strips/<slug>.md             strip definitions (5.6)
  sheets/<YYYY-MM>/<sheet>.md  every sheet handed out (5.7)
  inbox/                       drop anything; ingested then removed
  let-go/<id>/                 let-go frame plus assets; purged after 30 days by default (Settings: 7, 30 or 90)
```

`<id>` = `YYYY-MM-DD-<slug>`: capture date plus slug of the title (lowercase ASCII words joined by `-`, max 40 chars; fallback `<type>-<HHMM>`); collisions append `-2`, `-3`. Ids never change. `uid` (ULID) is the stable key if the owner renames a file.

### 5.5 Frame file schema v1 (`frames/<id>.md`)

Keys are emitted in this order by Lightwell's own serializer (YAML subset: scalars, flow lists, one-level maps) and parsed with `Bun.YAML.parse`. Unknown keys are preserved after `sweep`. Owner-owned keys (O) are never overwritten by the daemon.

| Key | Type | Req | By | Rule |
|---|---|---|---|---|
| `lightwell` | int | yes | D | schema version, `1` |
| `uid` | ULID string | yes | D | immutable |
| `title` | string <= 120 | yes | D, then O | daemon proposes; owner edit sets `title_by: owner` |
| `title_by` | `auto` or `owner` | yes | D/O | |
| `type` | `image` `screenshot` `page` `video` `audio` `voice` `text` `file` `prompt` | yes | D | |
| `state` | `latent` `developing` `fixed` `failed` | yes | D | `fixed` when `enrich.done` is true (every stage ok or skipped); never depends on the owner opening the frame |
| `captured_at` | ISO 8601 with offset | yes | D | |
| `captured_via` | `hotkey` `extension` `cli` `drop` `phone` `raycast` `finder` `import` `mcp` | yes | D | |
| `source` | map: `url`, `app`, `context` | no | D; `context` O | `context` is the owner's line, e.g. "saved while playing The Little Fox" (DR-24) |
| `note` | string | no | O | owner's pencil note |
| `for` | string | no | O | project the frame is for (DR-07) |
| `assets` | map: `original`, `thumb`, `extra` (list), `full_media` (bool) | no | D | library-relative paths; `full_media: true` only after explicit action (DR-14) |
| `palette` | list of <= 6 `#rrggbb` | visual | D | ordered by area |
| `palette_names` | list | visual | D | nearest name per hex (5.11) |
| `light` | map: `temperature`, `brightness`, `grain`, `saturation` | visual | D | floats 0..1, 2 dp |
| `mood` | list of 2-3 words | visual | D | rules in 5.11 |
| `tags` | list, <= 7 | no | D/O | final tag set (DR-15) |
| `tags_owner` | list | no | O | subset the owner added or confirmed |
| `tags_why` | map tag to string <= 60 | no | D | fixer text per auto tag (DR-17) |
| `strips` | list of slugs | no | D/O | membership (DR-18); owner removals stick |
| `summary` | string <= 160 | no | D | one line |
| `cloud` | `off` `on` `sent` `returned` | yes | O sets on/off; D sets sent/returned | visible mark (DR-13) |
| `enrich` | map: `version`, `done`, `stages` (map stage to `ok`, `skip:<reason>`, `error:<reason>`) | yes | D | |
| `feedback` | map: `used`, `not_this`, `last` | no | D | from harness or Sheets (DR-33) |
| `seen` | map: `opened`, `last_opened` | no | D | open counter for the shelf and sweep only; written by `PATCH /api/clips/:uid` with `{opened: true}`; never affects `state` or how a frame looks |
| `sweep` | map: `last`, `decision` | no | D | |

Body: line 1 `# <title>`, then generated sections in this order, each optional and capped: `## Text seen` (OCR, 4,000 chars), `## Transcript` (4,000), `## Page` (Readability excerpt, 2,000). Any other heading is owner text, preserved verbatim. Writes are read-merge-write with atomic rename; if mtime changed between read and rename, re-read and re-merge (3 tries, then `error:conflict` in `enrich.stages`).

```yaml
---
lightwell: 1
uid: 01K6GZ4Q8V3M2N4P5R6S7T8V9W
title: "The Little Fox tips"
title_by: auto
type: screenshot
state: fixed
captured_at: 2026-07-02T19:37:04+01:00
captured_via: import
source: {url: null, app: "The Little Fox", context: "saved while playing The Little Fox"}
note: "Grain, dusk light, soft polygon shapes, warm gradient."
assets: {original: assets/2026-07-02-the-little-fox-tips/original.png, thumb: assets/2026-07-02-the-little-fox-tips/thumb.jpg, extra: [], full_media: false}
palette: ["#2a1f2e", "#7a4b5c", "#d9a066", "#f2d9b8", "#4b3a5e"]
palette_names: [aubergine, dusty plum, ochre, sand, slate violet]
light: {temperature: 0.71, brightness: 0.38, grain: 0.52, saturation: 0.41}
mood: [grainy, dusk, warm]
tags: [dusk, polygon, warm, illustration, game]
tags_owner: [dusk]
tags_why: {polygon: "vision label: polygon 0.71", illustration: "vision label: illustration 0.64"}
strips: [dusk-and-grain]
summary: "Illustrated screenshot; dusk palette; text: 'Tips'."
cloud: off
enrich: {version: 1, done: true, stages: {meta: ok, thumb: ok, palette: ok, ocr: ok, labels: ok, vector: ok, transcript: "skip:not-audio", tags: ok, summary: ok}}
feedback: {used: 0, not_this: 0, last: null}
seen: {opened: 1, last_opened: 2026-10-01T09:12:00+01:00}
sweep: {last: null, decision: null}
---
```

`cloud_by: owner` is written beside `cloud: off` when the owner pressed stop. That stop wins over a group that always sends (DR-13, URD-18).

### 5.6 Strip file (`strips/<slug>.md`)

Frontmatter: `lightwell: 1`, `slug`, `title`, `pinned` (bool), `order` (int, ledge order, stable), `by` (`auto` or `owner`), `fixer` (<= 10 words), `cloud` (`on`, `off` or absent), `rule` (auto strips: `{tags_any: [...], mood_any: [...]}`), `created_at`. Body: owner's introduction (DR-24), then optional `## Patch` (same block format as 5.8). Auto strips: nightly, candidates are tag or mood pairs shared by >= 4 frames, deduplicated at Jaccard >= 0.6, at most 8 unpinned; title = the two terms ("dusk and grain"); fixer = top 3 shared terms. Pinned strips never lose owner-confirmed members.

### 5.7 Sheet file (`sheets/<YYYY-MM>/<sheet>.md`)

Sheet id `s-YYYYMMDD-HHMMSS-<4 base32>`. Frontmatter: `lightwell: 1`, `sheet`, `harness` (`claude-code` `codex` `gemini-cli` `cursor` `mcp` `cli`), `event`, `session`, `cwd`, `task_head` (first 80 chars of the prompt, omitted if `store_task_head` is false), `created_at`, `frames` (uids in rank order), `scores`, `chars`. Body: the exact sheet text that was injected.

### 5.8 PATCH.md

```
# Patch
<!-- lightwell:patch:start (generated; edit below the end marker) -->
palette: #2a1f2e #d9a066 #f2d9b8 #c48a8f #ffffff #1c1c1c
mood: dusk, grain, quiet, muted
type: one bold grotesque wordmark; white heavy sans
avoid: saturated purple gradient (Anchor Home)
from: pinned strips and frames marked used; updated 2026-10-01
<!-- lightwell:patch:end -->
## Owner notes
```

palette: hex clusters counted by how many frames carry them, never by area: at most two neutrals, then the colours that recur, weighted by chroma; weight x2 for pinned strips and frames with `used > 0`. mood: top 4 mood words. type: typography tags, and phrases from owner notes and owner tags matching the type lexicon (grotesque, sans, serif, mono, slab, script, wordmark, heavy, light, condensed). avoid: titles of frames whose `tags_owner` include `avoid`, plus frames with `not_this >= 2`.

### 5.9 INDEX.md (deterministic: same files give byte-identical output)

```
# Lightwell index
<!-- lightwell:index v1. Generated by `taste reindex`. Edit frames, not this file. -->
Library: /Users/<you>/Taste. Frames: frames/<id>.md. Images: assets/<id>/. Style tokens: PATCH.md.
Search tips: rg -il "dusk" /Users/<you>/Taste/frames ; rg "^mood:.*warm" /Users/<you>/Taste/frames

## Strips
- dusk-and-grain (pinned) | soft light, polygon shapes, warm gradient | strips/dusk-and-grain.md

## Frames (newest first)
- 2026-07-02 | The Little Fox tips | screenshot | grainy, dusk, warm | #2a1f2e #7a4b5c #d9a066 | dusk-and-grain | frames/2026-07-02-the-little-fox-tips.md
```

Line regex: `^- \d{4}-\d{2}-\d{2} \| [^|]+ \| (image|screenshot|page|video|audio|voice|text|file|prompt) \| [^|]* \| [^|]* \| [^|]* \| frames/[^|]+\.md$`. Fields strip `|` and newlines. Over 2,000 frames, older lines move to `index/<YYYY>.md` with the same format.

### 5.10 Enrichment pipeline

Each stage is idempotent, records its result in `enrich.stages`, and degrades to `skip:missing-<tool>` when a tool is absent (`taste doctor` lists it; `taste reindex --enrich-missing` retries). Worker: one heavy job at a time (Vision, ffmpeg, magick), two network jobs; child processes run at `nice 10`; the plist from `taste daemon install` sets `ProcessType Background`.

| # | Stage | Tool | Output | Timeout |
|---|---|---|---|---|
| 0 | ingest (sync, in the capturing process) | none | frame `state: latent`, original copied (files), pointer (URLs); returns id | 300 ms budget |
| 1 | meta | `fetch` (8 s, 5 MB, local counter), HTMLRewriter for OG/meta, @mozilla/readability on linkedom, `exiftool -json` (GPS dropped), `yt-dlp --skip-download --write-info-json --write-thumbnail --write-subs --write-auto-subs --sub-langs "en.*"` for video hosts | title, source, `## Page`, `## Transcript` (captions), og:image | 60 s |
| 2 | thumb | `sips -s format png` (AVIF, HEIC), `magick -strip -resize 640x640>` to JPEG q82; video: `ffmpeg` frame at 1 s plus `select='gt(scene,0.4)'` keyframes, max 6 | `thumb.jpg`, `key-NN.jpg` | 30 s |
| 3 | palette and light | `magick thumb.jpg -resize 128x128 -depth 8 rgb:-` then TypeScript (5.11); `-colors 6 histogram:info:-` for hex | `palette`, `palette_names`, `light`, `mood` | 10 s |
| 4 | ocr | `lightwell-vision ocr` (accurate, language correction) on thumb source at full resolution | `## Text seen`; big-type candidates | 20 s |
| 5 | labels | `lightwell-vision classify`, keep confidence >= 0.3, max 10 | tag candidates | 10 s |
| 6 | vector | `lightwell-vision featureprint` (image), `lightwell-vision embed-text` (title, summary, note, mood, tags, first 500 OCR chars) | cache only | 10 s |
| 7 | transcript | `lightwell-vision transcribe` (audio, voice; on-device only) | `## Transcript` | 120 s |
| 8 | tags | TypeScript (5.11) | `tags`, `tags_why` | |
| 9 | summary | template: `<Type>; <mood> palette; text: '<first OCR line>'` | `summary` | |
| 10 | cloud (only if `cloud: on` on the frame, and `config.cloud.enabled`) | `config.cloud.provider`: `cli` (default) shells out to `claude -p --model <config.cloud.model, default haiku>`, the owner's own Claude Code auth, nothing to configure; `api` calls the Anthropic Messages API directly, key from env `ANTHROPIC_API_KEY` or Keychain item `lightwell-anthropic` | design tags from closed, defined lists (category, subcategory, domain, style, material, typography, layout, subject), seven tags in all with the owner's first and the 5.11 runaway rule applied, summary rewrite. `config.cloud.auto` sets `cloud: on` for every new image, screenshot or video at capture; `cloud: sent` then `returned`, or back to `on` on error or timeout | 30 s |
| 11 | index | bun:sqlite upsert; INDEX.md debounced 2 s | | |

Big-type rule: an OCR observation with box height >= 6% of image height and <= 3 words adds candidate `large type`; if it is the only such observation and has 1 word, add `wordmark`.

### 5.11 Light, palette, mood and tag rules (deterministic)

- Convert 128 px RGB to CIELAB (D65). `brightness = mean(L*)/100`. `saturation = clamp(mean(C*)/60)`. `temperature = 0.5 + 0.5 * (sum C*·warm - sum C*·cool) / (sum C* + 1e-6)`, warm when hue in [-30°, 100°], cool when hue in [150°, 300°].
- `grain`: 512 px grey image, residual = image minus its 3x3 median; std per 16x16 tile; `grain = clamp(median_tile_std / 6)`. Median over tiles ignores text edges.
- Mood, at most 3, first matches in this priority: `grainy` (grain >= 0.45), `night` (brightness < 0.2), `dusk` (0.2 <= brightness < 0.5 and temperature >= 0.55), `warm` (temperature >= 0.6), `cool` (temperature <= 0.4), `muted` (saturation < 0.2), `vivid` (saturation > 0.55), `bright` (brightness > 0.8), `soft` (0.5 to 0.8 brightness and saturation < 0.3), `clean` (grain <= 0.1). Thresholds live in `src/enrich/light.ts` and are tuned only against `tests/fixtures/images`.
- Palette names: nearest by CIEDE2000 in `src/search/colornames.json` (about 80 designer names, including "dusty rose", "ochre", "sand", "aubergine", "teal", "lavender").
- Tags (DR-15): candidates scored: owner-vocabulary term found in title, OCR, labels or URL 1.0; mood word 0.6; vision label confidence x 0.8; big-type 0.5; yt-dlp tags 0.4 and only if <= 2 words. Reject: > 3 words, contains `:` or the word `tag`, matches `/as an ai|here are|i cannot|sure,/i`, or already present on > 40% of frames once the library has >= 50 frames (runaway). Owner tags are kept first; auto tags fill to 7 total. Owner vocabulary = all `tags_owner` values plus mood words.

### 5.12 Search and ranking (DR-20)

1. Parse: lowercase; match multi-word colour names first ("dusty rose"), then basic colours; light and mood terms (`warm cool dusk night dark bright noon grainy grain clean muted vivid soft`); type terms (`screenshot page article video image photo voice audio text prompt`); everything else is free text. Synonyms expand free and mood terms (`grainy: grain, noise, film`; `dusk: sunset, twilight, evening`; `wordmark: logo, logotype`; `card: cards, tile`).
2. Candidates: FTS5 top 200 (`bm25` weights title 4, note 4, tags 3, mood 3, palette_names 3, summary 2, text_seen 1, page 1, transcript 1, source 1) unioned with a full scan when colour or light terms exist.
3. Score in 0..1: `0.40 text + 0.20 colour + 0.20 light + 0.10 semantic + 0.05 type + 0.05 feedback`, weights of absent components redistributed proportionally. colour = best `max(0, 1 - dE/50)` over query colours and palette, area-weighted. light = share of query light terms satisfied by `mood` or by the 5.11 thresholds. semantic = cosine of query and frame text embeddings mapped from [0.2, 0.8] to [0, 1] (skipped if vectors absent). feedback = `clamp(0.5 + 0.1 used - 0.2 not_this, 0, 1)`. Visual types get +0.02 so images lead ties.
4. Why line (<= 100 chars), up to 3 parts joined by `; `: `words: "dusk", "warm"`, `palette near dusty rose #c48a8f`, `light: warm, dusk`, `owner note`, `used 2x`, `pinned: dusk and grain`, `similar look`.
5. `--like <uid>`: feature-print distance, nearest first.

### 5.13 Contact sheet, stamp and hooks (DR-27, DR-28, DR-30)

**When references arrive (changed 2026-12-25).** Claude Code asks through MCP or the CLI, once per task, when it is about to decide how something looks or reads. Nothing is injected into a prompt by default. The per-prompt hook below is off for Claude Code unless the owner installs it with `taste install claude --every-prompt`; Codex and Gemini CLI use the same gate. A per-prompt hook speaks at most once per session and only when a frame is close; otherwise the owner and the model hear nothing and `taste why` explains it. False alarms are held to 2% on the fixtures; recall is reported, not targeted.

**Design gate (per-prompt hooks).** Fires when the prompt contains a term from `src/digest/lexicon.ts` (design, ui, ux, layout, landing, page, screen, component, style, css, theme, palette, colour, color, font, typography, type, logo, wordmark, icon, brand, poster, mockup, wireframe, figma, hero, card, animation, motion, illustration, image, visual, aesthetic, look, feel, vibe, moodboard, copy, headline, tagline, onboarding, dashboard, cover, thumbnail, banner and their plurals), or `#taste`; never with `#notaste`. A term only counts on word boundaries and outside fenced code blocks.

**Query from prompt.** Remove fenced code, URLs, stopwords and tokens with digits or path separators; keep the first 12 remaining tokens; add the cwd basename if it equals any frame's `for` or a strip slug. If fewer than 3 frames score >= `min_score`, a digest the owner or model asked for is filled from frames in pinned strips by `used` count, with those why fields marked `general taste`; a hook never fills.

**Sheet text (exact).** Lines are LF-separated. `{n}` = frame lines (default 5; the owner sets 3 to 7 in Settings, never more than 7).

```
Lightwell: {n} reference{s}, run `taste why`
Sheet {sheet_id} for "{task_head}"
These are the owner's saved design references, ranked for this task. Fields: title | type | mood | palette | why | frame file | image. The owner prefers work that reuses these hex values and moods and names the references it drew on.
{rank}. {title} | {type} | {mood} | {palette} | {why} | {frame_abs_path} | {image_abs_path or "no image"}
Patch: palette {hex up to 6} | mood {up to 4 words} | type {<= 80 chars} | avoid {<= 100 chars}
More: MCP server "lightwell" (search_references, get_reference), or read {library_abs}/INDEX.md
```

Field caps: title 60 chars (ellipsis "..."), mood 3 words joined by ", ", palette 4 hex joined by spaces, why 100 chars. Fields lose `|`, `<`, `>`, control characters and newlines. Untrusted page text, OCR text and transcripts never enter a sheet; they are reachable only through `get_reference`. Hard cap: if the text exceeds 7,800 chars, drop frame lines from the bottom; the renderer asserts `< 8,000`. The text is written as facts, not commands, because hook text framed as system commands can trigger prompt-injection defenses (Claude Code hooks reference).

**Claude Code hook output.** `taste hook claude-prompt` reads `{prompt, session_id, cwd, hook_event_name}` on stdin and prints `{"systemMessage":"<stamp>","hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"<sheet>"}}`, or nothing when the gate does not fire. `systemMessage` is the only hook field Claude Code shows to the owner; plain stdout and `additionalContext` reach the model without a transcript entry (verified in the hooks reference, 2026-10-01). `taste hook claude-session` reads `{source, session_id, cwd}` and, when frames were kept for the project (the cwd name matches a `for` value or a group slug), prints a session card: the stamp, the Patch line, up to 5 lines of those frames and the More line (<= 1,500 chars; frame lines drop from the bottom to fit), with no `systemMessage`. Both: overall guard 1,500 ms; daemon call timeout 700 ms, then cache fallback; any error prints nothing and exits 0 (fail open) with the reason in `hook.log`. Each sheet is saved (5.7) and logged as an event.

### 5.14 HTTP API (daemon)

Bind `127.0.0.1:<port>` (default 47821 or `TASTE_PORT`; if busy, the next free port, written to `daemon.json` where clients read it). Auth: `Authorization: Bearer <token>` or cookie `lw` (HttpOnly, SameSite=Strict) set by `/auth`. Host header must be `127.0.0.1:<port>` or `localhost:<port>` (else 421). Mutating requests also need `X-Lightwell: 1` and a same-origin or absent `Origin` (else 403). No CORS headers. JSON everywhere.

| Method and path | Body or query | Response |
|---|---|---|
| `GET /health` (no auth) | | `{ok, version, uptime_ms, queue}` |
| `GET /auth?t=<token>` | | sets cookie, 302 to `/` |
| `POST /api/clips` | `{kind: url or text or file or image_b64, url, text, path, data_b64, mime, title, note, for, via, source}`; header `Idempotency-Key` optional | 202 `{uid, id, path, state: "latent", mark: {label: "kept · Fresh"}}`; same URL or byte sha256 within 5 min gives 200 `{duplicate: true, uid}` |
| `GET /api/clips` | `ledge=fresh,pinned,deep`, `strip`, `type`, `state`, `cursor`, `limit<=100` | `{items, next}` (no totals) |
| `GET /api/clips/:uid` | | frame JSON with body sections and asset URLs |
| `PATCH /api/clips/:uid` | `{title, note, for, context, tags_add, tags_remove, strips_add, strips_remove, mood, palette, cloud, opened}` (`mood` up to 4 words and `palette` up to 6 hex are owner edits that enrichment keeps, `null` hands them back; `opened: true` records the open in `seen`; `state` is never writable here) | updated frame |
| `POST /api/clips/:uid/full-media` | `{confirm: true}` | 202; requires confirm (DR-14); the frame then reports `full_media: {status: none or fetching or failed or kept, reason}` |
| `GET /api/projects` | | `{items}`: the `for` values in use, most recent first |
| `DELETE /api/clips/:uid` | | let go: moves the frame and its assets to `let-go/<id>/` |
| `GET /api/search` | `q`, `type`, `temp`, `bright`, `like`, `limit<=100`, `offset` | `{results: [{uid, title, type, mood, palette, why, path, thumb, score}], total, types}` |
| `POST /api/digest` | `{prompt, harness, event, session, cwd, max}` | `{gated, text, sheet_id, frames, chars}` |
| `GET /api/sheets`, `GET /api/sheets/:id` | `limit` | sheets |
| `POST /api/feedback` | `{uid, verdict: used or not_this, sheet_id}` | frame feedback |
| `GET /api/strips`, `POST /api/strips`, `PATCH /api/strips/:slug` | `{title, pinned, order, fixer, intro, members, cloud}` (`cloud`: `on`, `off` or `null`; `off` always wins) | strips |
| `GET /api/shelf` | | one frame or `null` |
| `GET /api/sweep`, `POST /api/sweep/:uid` | `{decision: keep or let_go or regroup, strip}` | <= 10 frames |
| `GET /api/patch` | `strip` optional | patch text |
| `POST /api/reindex`, `GET /api/doctor` | | reports |
| `GET /assets/<id>/<file>` | | file; path must resolve inside `assets/` |
| `GET /`, `/app/*` | | web app (no build step) |

### 5.15 CLI (`taste`)

Global flags: `--json`, `--home <dir>`, `--quiet`, `--no-daemon` (work on files and cache directly). Exit codes: `0` ok, `1` error, `2` usage, `3` not found, `4` daemon required but down, `5` required tool missing, `6` validation failed, `7` conflict or refused, `10` partial success.

| Command | Flags | Notes |
|---|---|---|
| `add <url or path or -> [...]` | `--text`, `--note`, `--for`, `--title`, `--via`, `--wait`, `--` | `-` reads stdin; paths may start with `-` after `--`; prints `kept · Fresh  <id>  <path>` |
| `list` | `--ledge`, `--strip`, `--type`, `--state`, `--limit` | newest first; `--json` gives `{items}` |
| `get <uid or id or path>` | `--body` | |
| `search "<q>"` | `--limit`, `--type`, `--warm`, `--cool`, `--temp`, `--bright`, `--like <uid>` | |
| `digest --for "<prompt>"` | `--harness`, `--max`, `--save` | prints a sheet; `--save` writes it |
| `why` | `--sheet <id>`, `--last <n>` | latest sheet plus score breakdown per frame |
| `note`, `tag`, `strip`, `pin`, `feedback` | `tag <uid> +a -b`; `strip <uid> +s -s`; `pin <slug> [--order n]`; `feedback <uid> used or not-this [--sheet]` | 8th tag when all 7 are owner tags exits 7 |
| `enrich` | `--drain`, `--uid` | run the pipeline without the daemon |
| `reindex` | `--full`, `--enrich-missing` | rebuilds cache, INDEX.md, PATCH.md |
| `export` | `--out`, `--strip`, `--html` | zip via `ditto` plus `manifest.json` (uid, path, sha256) |
| `import <dir or file>` | `--from folder or raindrop-csv or pocket-csv`, `--note-map <json>`, `--dry-run` | skips hidden files; copies, never moves |
| `doctor` | `--json`, `--fix` | tools, daemon, token mode 600, schema of every frame, index consistency, installers |
| `daemon run or install or uninstall or start or stop or status or rotate-token` | `--label`, `--plist-dir` | launchd label default `com.lightwell.daemon` |
| `open [uid]` | | opens `/auth?t=` in the default browser |
| `install <target>` / `uninstall <target>` | `--home`, `--dry-run`, `--json`, `--project <dir>`, `--mcp-mode cli or direct`, `--bake-env` (finder) | targets: `claude codex gemini cursor agents-md shim chrome hotkey raycast finder all` (`hotkey` only removes an old install) |
| `hook <claude-prompt or claude-session or codex-prompt or codex-session or gemini-before-agent or cursor-session>` | | stdin JSON, stdout JSON, always exit 0 |
| `mcp` | | stdio MCP server |
| `native-host` | | Chrome native messaging |
| `stats` | `--json` | local metrics against Section 10 targets |

### 5.16 MCP server (DR-29)

`taste mcp`, stdio, `@modelcontextprotocol/sdk`, server name `lightwell`. Thin client: HTTP to the daemon, cache fallback; loads no models, so it connects well inside the 30 s window (stream 5). Every search call writes a sheet with `harness: mcp`. Outputs stay under 20,000 chars.

**instructions** (exact, 479 chars):
> Lightwell holds the owner's saved design references (palette hex, mood words). Call search_references when you are about to decide how something looks or reads (new screen, page, poster, logo, palette, type, illustration, motion, tone of copy), or when the owner mentions their taste or references. One search per task, before writing; no second search. Not for bug fixes, logic, refactors, small edits to an existing look, or when the project's design system already answers it.

**Tool `search_references`.** Description (exact): "Search the owner's saved design references by mood, colour, palette hex, type, words seen in screenshots, or project. Use when you are about to decide how something looks or reads, or the owner mentions their taste; one search per task, not for bug fixes, logic or small edits. Returns title, mood, palette hex, why it matched and file paths."

```json
{"type":"object","additionalProperties":false,"required":["query"],"properties":{
 "query":{"type":"string","minLength":1,"maxLength":300,"description":"Mood, colour, subject, type or remembered words, e.g. 'grainy dusk warm', 'dusty rose card', 'bold grotesque wordmark'"},
 "limit":{"type":"integer","minimum":1,"maximum":20,"default":5},
 "type":{"type":"string","enum":["any","image","screenshot","page","video","audio","voice","text","file","prompt"],"default":"any"},
 "warmth":{"type":"string","enum":["any","warm","cool"],"default":"any"},
 "light":{"type":"string","enum":["any","night","dusk","soft","bright"],"default":"any"}}}
```

Result: `content[0].text` = sheet text (5.13 format, `n` up to `limit`); `structuredContent` = `{sheet_id, results: [{uid, title, type, mood, palette, why, path, image, score}], patch}` matching a declared `outputSchema`.

**Tool `get_reference`.** Description (exact): "Get one reference from the owner's Lightwell taste library by uid, frame id or absolute file path: palette hex, mood words, tags, the owner's note and source URL, text seen in the image, transcript or page excerpt, and absolute paths to the image files so you can look at them." Input: `{"type":"object","additionalProperties":false,"required":["id"],"properties":{"id":{"type":"string","minLength":1,"maxLength":400}}}`. Result: frame frontmatter as JSON, body sections truncated so the whole result is <= 20,000 chars, and `images` (absolute paths). Unknown id: `isError: true`, text `not found: <id>`.

### 5.17 Claude Code integration (`taste install claude`)

1. Skill `~/.claude/skills/lightwell/SKILL.md` (exact):

```markdown
---
name: lightwell
description: The owner's saved design references (screenshots, images, pages, videos, notes) with palette hex values and mood words. Use when you are about to decide how something looks or reads (new screen, page, poster, logo, palette, type, illustration, motion, tone of copy), or when the owner says "my taste", "my references", "my moodboard", "taste library" or "Lightwell". Once per task. Not for bug fixes, logic, refactors, small edits to an existing look, or when the project's design system already answers it.
---
# Lightwell
1. Search once per task, before writing. No second search. A block starting with "Lightwell:" already in the context counts.
2. Ask with the MCP tool `search_references`, or run `taste digest --for "<the task in a few words>"`.
3. Look at the image paths with the Read tool before designing.
4. Use the palette hex values and mood words as constraints, including any "avoid" on the Patch line. Name the references used.
5. Owner feedback: `taste feedback <uid> used` or `taste feedback <uid> not-this`.
6. The library is private: never send its files or paths to external services.
```

2. Hook merged into `~/.claude/settings.json` (entries identified by a command containing ` hook claude-`). A plain install writes only `SessionStart`, and removes a Lightwell `UserPromptSubmit` entry left by an older one. `--every-prompt` adds `{"hooks":[{"type":"command","command":"/Users/<you>/.local/bin/taste hook claude-prompt","timeout":5}]}` under `UserPromptSubmit`:

```json
{"hooks":{
 "SessionStart":[{"matcher":"startup|resume|clear|compact","hooks":[{"type":"command","command":"/Users/<you>/.local/bin/taste hook claude-session","timeout":5}]}]}}
```

3. MCP: `claude mcp add --scope user lightwell -- <abs>/taste mcp` when `claude` is on PATH (`--mcp-mode cli`, default); `--mcp-mode direct` merges `mcpServers.lightwell = {"type":"stdio","command":"<abs>/taste","args":["mcp"]}` into `<home>/.claude.json` (tests only).
4. Every touched file is copied to `state/backups/<timestamp>/` first; changes are recorded in `install-manifest.json`; `--dry-run` prints a unified diff and writes nothing. Re-running replaces Lightwell entries in place (idempotent). `taste uninstall claude` removes only Lightwell entries and arrays it created, works without the manifest, and leaves foreign keys byte-identical after `jq -S`.

### 5.18 AGENTS.md block and other harnesses (DR-31)

Managed block (exact; `{lib}` is the absolute library path):

```markdown
<!-- lightwell:start v1 (managed by `taste install agents-md`; edits inside are replaced) -->
## Lightwell taste library
The owner keeps design references in a local Lightwell library at {lib}.
- Ask when you are about to decide how something looks or reads (new screen, page, poster, logo, palette, type, illustration, motion, tone of copy), or when the owner mentions their taste or references. Search once per task, before writing, with no second search; a block starting with `Lightwell:` already in your context counts.
- Do not ask for bug fixes, logic, refactors, small edits to an existing look, or when the project's design system already answers it.
- To ask: run `taste digest --for "<task>"`, or call the MCP tool `search_references` (server `lightwell`), or `rg -il "<mood or colour word>" {lib}/frames`.
- Each frame is a markdown file whose frontmatter holds palette (hex), mood, tags, note and source; images are in {lib}/assets/<id>/.
- Use the palette hex values and mood words as constraints and name the references you used.
- Style tokens: {lib}/PATCH.md. Index: {lib}/INDEX.md.
<!-- lightwell:end -->
```

| Target | Writes | Status on this Mac |
|---|---|---|
| `agents-md --project <dir>` | block into `<dir>/AGENTS.md`; if `<dir>/CLAUDE.md` exists without `@AGENTS.md`, appends that line (WAN-308) | testable |
| `codex` | `~/.codex/hooks.json`: `UserPromptSubmit` and `SessionStart` command hooks (`taste hook codex-prompt`, `codex-session`, timeout 5), same JSON output as Claude; `~/.codex/config.toml` managed block `[mcp_servers.lightwell]` with `command`, `args = ["mcp"]`, validated with `Bun.TOML.parse`; skill copy in `~/.codex/skills/lightwell/`; block in `~/.codex/AGENTS.md` | Codex installed: live-tested in M5 |
| `gemini` | `~/.gemini/settings.json`: `mcpServers.lightwell`, `hooks.BeforeAgent` command `taste hook gemini-before-agent` (output `hookSpecificOutput.additionalContext`); block in `~/.gemini/GEMINI.md` | not installed: file shape only, flagged unverified |
| `cursor` | `~/.cursor/hooks.json` `{"version":1,"hooks":{"sessionStart":[{"command":"<abs>/taste hook cursor-session"}]}}` (output `{"additional_context": "..."}`); `~/.cursor/mcp.json` `mcpServers.lightwell`; Cursor reads `.claude/skills` (stream 5) | not installed: file shape only, flagged unverified |

Cursor has no per-prompt injection hook (WAN-310), so it gets the session card plus MCP plus AGENTS.md.

### 5.19 Capture clients

- **Lightwell.app** (DR-01, DR-08). Carbon `RegisterEventHotKey` (no permission dialog, WAN-315; the default chord uses no Option key). Ctrl+Cmd+K runs `/usr/sbin/screencapture -i -x <tmp>.png` (macOS asks for Screen Recording once); on a non-empty file it runs `taste add --via hotkey --json -- <file>`, then shows the mark (target 300 ms; greyscale 96 px thumbnail plus "kept · fresh", bottom-right, non-activating `NSPanel`, fades after 6 s, `NSAccessibility` announcement "Kept"). Exit code != 0: dark mark "not kept, retrying" that stays until clicked, file moved to `state/queue/`, retried every 30 s by the daemon. Clicking the mark's "add a line" opens the Loupe with the note field focused (as built on 2026-12-24 it opens the Loupe without that focus). Flags: `--self-test` (register, print `hotkey ctrl+cmd+k registered status=0`, exit), `--simulate capture-region --file <png>` (skips `screencapture`). Links no Accessibility, event-tap, ScreenCaptureKit, CGWindowList or AppleScript symbols.
- **Chrome extension** (DR-02). MV3; permissions exactly `nativeMessaging`, `contextMenus`, `activeTab`, `scripting`; no host permissions; fixed `key` gives a stable extension id. Context menus: Keep page, Keep image, Keep selection, Keep link, Keep video. Toolbar click and one command (`Ctrl+Shift+L` suggested) keep the page with a `captureVisibleTab` JPEG as its thumbnail. Message to host: `{"v":1,"kind":"page","url","title","text","src","page_url","og_image","shot_b64"}`. Reply `{"ok":true,"uid","id","label":"kept · Fresh"}` within 1 s. The mark is a shadow-DOM element with `role="status"` injected via `scripting`; on pages that refuse injection the action icon switches to a "kept" icon for 2 s (no text badge, DR-23). Host replies stay under the 1 MB native-messaging cap.
- **Native host**. Manifest `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.lightwell.taste.json` with `path` = absolute `taste-native-host`, `type: stdio`, `allowed_origins: ["chrome-extension://<id>/"]`; the host rejects any other origin argument.
- **Raycast**. Script command `keep-in-lightwell.sh` (`@raycast.mode silent`, optional text argument; empty means clipboard via `pbpaste`, which the owner invokes) printing `kept · Fresh`; installed into `state/raycast/`, which the owner adds once in Raycast settings (doctor reminds).
- **Finder Quick Action**. `~/Library/Services/Keep in Lightwell.workflow` (Run Shell Script, input: files) calling `taste add --via finder "$@"`.
- **Phone** (DR-04). Shortcut recipe in `integrations/ios/README.md`: share-sheet input (URLs, text, images, media, Safari pages) saved to iCloud Drive `Lightwell Inbox/` plus sidecar `<name>.lightwell.json` `{url, text, note, captured_at}`. The daemon watches the folder, runs `brctl download` on `.icloud` placeholders, ingests a file after its size is unchanged across two 2 s polls, sets `captured_via: phone`, then deletes it.

## 6. Data model

Entities: Frame 1..n Asset; Frame n..m Strip (via `strips`); Sheet n..m Frame (ordered); Frame 0..n Feedback (aggregated in frontmatter); Vocabulary derived from frames. Files are truth; the cache is derived and disposable.

```sql
CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);            -- schema_version, enrich_version, last_reindex
CREATE TABLE frames(uid TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, path TEXT NOT NULL, type TEXT NOT NULL,
  state TEXT NOT NULL, enrich_done INTEGER, title TEXT, captured_at TEXT, captured_via TEXT, url TEXT,
  temperature REAL, brightness REAL, grain REAL, saturation REAL, palette TEXT, palette_lab BLOB,
  mood TEXT, tags TEXT, tags_owner TEXT, strips TEXT, for_project TEXT, cloud TEXT,
  used INTEGER DEFAULT 0, not_this INTEGER DEFAULT 0, opened INTEGER DEFAULT 0, last_opened TEXT,
  sweep_last TEXT, mtime_ms INTEGER, sha256 TEXT);
CREATE VIRTUAL TABLE frames_fts USING fts5(uid UNINDEXED, title, note, tags, mood, palette_names, summary,
  text_seen, page, transcript, source, tokenize='porter unicode61 remove_diacritics 2');
CREATE TABLE vectors(uid TEXT, kind TEXT CHECK(kind IN ('image','text')), model TEXT, dims INTEGER, v BLOB,
  PRIMARY KEY(uid, kind));
CREATE TABLE strips(slug TEXT PRIMARY KEY, title TEXT, pinned INTEGER, ord INTEGER, by TEXT, fixer TEXT, path TEXT);
CREATE TABLE sheets(id TEXT PRIMARY KEY, created_at TEXT, harness TEXT, event TEXT, session TEXT, path TEXT,
  frames TEXT, chars INTEGER);
CREATE TABLE jobs(uid TEXT, stage TEXT, status TEXT, attempts INTEGER, next_at TEXT, error TEXT,
  PRIMARY KEY(uid, stage));
CREATE TABLE vocab(term TEXT PRIMARY KEY, owner INTEGER, auto INTEGER, overridden INTEGER);
```

SQLite runs in WAL mode with `busy_timeout = 2000`. Lost jobs are re-derived from `enrich.stages` on reindex.

## 7. Screen specs (from Step 4 sketches; Step 6 and 7 supersede)

All views carry stable test hooks: `[data-view]`, `[data-ledge=fresh|pinned|deep]`, `[data-strip=<slug>]`, `[data-frame=<uid>][data-state=<state>]`, `[data-dial=temperature|brightness]`, `[data-shelf]`, `[data-fixer]`, `[data-tag]`, `[data-note]`, `[data-sheet=<id>]`, `[data-feedback=used|not_this]`, `[data-sweep-card]`, `[data-cloud-mark]`.

| View | Route | Content | Rules | DR |
|---|---|---|---|---|
| Table | `#/` | search "over the glass", two dials behind one button, from the shelf (one frame, owner note, source moment), Fresh beside it in a block of fixed height that scrolls sideways, pinned ledges in `order` with pin and rename | no numbers next to ledges, no badges; latent frames matte grey with the source domain lettered small (hidden from assistive tech); a frame turns from developing to fixed when enrichment completes, never because it was viewed; dials dim out-of-range frames to 0.25 opacity, never hide; movement only on open, never animated live | DR-19, DR-21, DR-23, DR-24 |
| Loupe | `#/f/<uid>` | image, pencil note, source line, date, palette swatches with hex text, mood, groups, tags (max 7, editable), why here, source pointer, "get full media" with rights note, project ("for"), file path with copy, "sent to Claude" in plain view when it was, cloud toggle (off) | edits write the file within 1 s; opening records the open for the shelf only and never changes the finish | DR-13, DR-14, DR-17, DR-24 |
| Deep | `#/deep?q=` | search results images first, type filter, dials | no totals; infinite scroll in pages of 60 | DR-20, DR-23 |
| Sheets | `#/sheets`, `#/sheets/<id>` | every sheet: stamp, harness, date, task line, frames with why and path, used / not this, patch | read-only except feedback | DR-30, DR-33, DR-34 |
| Sweep | `#/sweep` | at most 10 cards: keep, let go (file to `~/Taste/let-go/`, undo 10 s), regroup (pick a group) | offered once a week on `sweep_weekday`; never a counter | DR-21 |
| Group | `#/group/<slug>` | owner introduction, frames, fixer note, patch, pin, rename, regroup, export page | pinned order changed by buttons, keyboard accessible | DR-17, DR-18, DR-25 |
| Setup | `#/setup` | doctor results, integrations installed, one-time walkthrough | shown on first run only, then reachable from the footer | T-05 |

Tokens: `ux-steps/design-tokens.css` and `ux-steps/UX-DESIGN-SYSTEM.md` (Step 7) are authoritative and replace the placeholder palette that used to be listed here. Fonts on the DECISIONS.md avoid-list (Space Grotesk, Instrument Serif, Geist, Syne, Fraunces, Inter, DM Sans, Satoshi) are banned.

## 8. Security and privacy

- Local only: daemon binds 127.0.0.1; 32-byte random token in `state/token` (mode 600), rotatable; Host allowlist against DNS rebinding; SameSite=Strict cookie plus `X-Lightwell` header against CSRF; no CORS; CSP `default-src 'self'; img-src 'self' data: blob:; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'`.
- Asset paths are resolved and prefix-checked; uploads go through `ingest()` only.
- Native host accepts only the computed extension origin; MCP and hooks run as the owner over stdio.
- Network: only URL frames fetch the saved page and its og:image; yt-dlp never downloads media by default (DR-14, WAN-317); all requests pass `src/net/fetch.ts`, which counts calls per stage and refuses everything when `TASTE_NET=deny`; the `claude` command used for cloud tagging passes the same gate and count. With cloud off, local-file enrichment makes zero calls (P7).
- Cloud tier: off globally and per frame; provider `api`'s key stays in env or Keychain, never in files; provider `cli` has no key at all, authenticating through the owner's own Claude Code install instead; frames show `cloud: sent` while away (DR-13, URD-18). The GDPR household position changes if this is on (stream 5); the setup page says so in one line.
- Privacy in files: EXIF GPS never copied into frontmatter; thumbnails stripped of metadata; yt-dlp `info.json` stays in the cache (it may contain personal data, stream 5); `task_head` storage can be turned off.
- Prompt-injection hygiene: sheets contain only generated fields and capped titles (5.13).
- Installers back up every file they touch and are reversible.

## 9. Accessibility

WCAG 2.2 AA. Text contrast >= 4.5:1 (`--ink-2` on `--paper` is 5.97:1 light, 7.49:1 dark), UI contrast >= 3:1. Every frame has alt text: title, mood words, summary. Latent, developing and failed states are stated in text for assistive tech, never by colour alone. Keyboard: `/` search, arrow keys move within a ledge, Enter opens the Loupe, Esc returns, `[` and `]` step the focused dial, `u` and `n` mark used / not this in Sheets. Visible focus ring in `--accent`. `prefers-reduced-motion` removes fades in the app, the extension mark and the agent mark. Marks announce "Kept" (`role="status"`, NSAccessibility). The 2 s "add a line" sliver always has a permanent equivalent in the Loupe. Gate check: axe-core reports 0 serious or critical violations on Table, Loupe, Deep, Sheets and Sweep.

## 10. Metrics and instrumentation

Events append to `state/events.jsonl` and never leave the Mac. `taste stats` compares them with targets.

| Metric (Step 3) | Event | Target |
|---|---|---|
| invoke to client return | `capture {via, ms}` | p95 < 1,000 ms |
| mark latency | `mark {via, ms}` (tile on screen), `kept {via, ms}` (file written) | p95 < 300 ms for the tile |
| duplicate saves | `capture {duplicate}` | < 1% |
| search success within 2 queries | `search`, `open {via: search, query_index}` | > 80% |
| reopens via resurfacing | `open {via: shelf or sweep or sheet}` | > 50% of reopens |
| notes per 10 frames | `note_added` | >= 1 |
| auto-tag overrides | `tag_removed {by_auto}` / auto tags shown | < 15% after month 2 |
| sweep cards answered | `sweep {decision}` | > 60% |
| references only when needed | `scripts/live-trigger.ts`; `digest {gated, injected, chars, harness}` for hooks | asks on > 95% of design prompts, 0 of 8 others; hook false alarms <= 2% |
| sheet size | `digest {chars}` | max < 8,000 |
| re-paste events | `why_run` and `feedback` per session (proxy) | < 1 `why` per 10 tasks |
| network calls with cloud off | `net {stage, count}` | 0 for local files |
| export run | `export` | >= 1 in month 1 |

## 11. Performance budgets (M1, 8 GB)

`taste add` p95 < 300 ms including binary start; API ingest p95 < 150 ms; search p95 < 150 ms at 5,000 frames; digest via daemon p95 < 250 ms, cache fallback < 700 ms; hook end to end < 1,000 ms; enrichment median < 4 s per image; Table first paint < 1 s at 1,000 frames; daemon RSS < 300 MB steady; MCP initialize < 1 s.

## 12. Risks (tested list with first tests in IMPLEMENTATION_PLAN Section 12)

Top risks: no-dialog region capture on macOS 26; Speech framework authorization from a CLI or daemon process; deterministic local enrichment failing the seed retrieval tolerances; Claude Code hook output shape; design-gate precision on real prompts; Codex hook trust; iCloud folder access from launchd.

## 13. Non-goals (v1)

Multi-user, sharing service, accounts or sync service; Windows or Linux; a native iOS app; Safari or Firefox extensions; large local models (Ollama, whisper, CLIP) on this Mac; bulk media download; archiving paywalled pages; feeds, suggestions or any content not saved by the owner (DR-22); image editing; Windsurf and Copilot installers (they read AGENTS.md); counts, streaks or badges in the UI (DR-23); sqlite-vec.

## 14. Future expansion

iOS share extension when an iOS target exists (DR-04); Eagle and mymind importers (DR-12); sqlite-vec or an ANN index past 20k frames; hold-to-record voice hotkey (DR-05, needs microphone permission); Safari extension; per-group published pages with a hosted option (changes the GDPR position, stream 5).
