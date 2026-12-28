# Step 3: Problem Definition

**Product:** Taste Library  ·  **Type:** local-first reference library (app + clipper + CLI + MCP server) for creative inspiration  ·  **Audience:** creators and builders who work with AI harnesses and collect inspiration from everywhere  ·  **Domain:** personal creative reference management and AI context retrieval

> Inputs: step-2-waad-urd.md (URD-01..27, Themes 1-8). Every item below cites a URD; constraints cite a WAN or URD.

---

## Problem Statements

| P# | Statement |
|---|---|
| P1 | The Clipper needs a way to keep anything from any surface in one gesture, with no destination question, because URD-01, URD-04. |
| P2 | The Clipper needs a way to know within a second that the item is kept, because URD-02, URD-03. |
| P3 | The Returner needs a way to have references come back when a task starts, not when they remember to browse, because URD-05. |
| P4 | The Returner needs a way to find items by what they are (mood, colour, words in a screenshot), because URD-06, URD-07. |
| P5 | The Returner needs a way to open the library and feel calmer, not guilty or flooded, because URD-08, URD-12, URD-13, URD-14. |
| P6 | The Curator needs a way to have structure appear without filing, yet see and correct it, because URD-09, URD-10, URD-11, URD-16. |
| P7 | The Curator needs a way to own every clip as a plain local file with local-only processing, because URD-17, URD-18, URD-19, URD-20. |
| P8 | The AI-delegator needs a way for the harness to receive the right references automatically, within context caps, and to show that it did, because URD-21, URD-23, URD-24, URD-26. |
| P9 | The AI-delegator needs a way to get output that looks like their taste on the first pass, in any harness, because URD-22, URD-25. |

## HMW Questions

| P# | How might we... |
|---|---|
| P1 | ...make saving from a page, a game frame, a voice memo or a terminal the same single gesture, with every decision deferred to the daemon? (URD-01, URD-04) |
| P2 | ...make the confirmation so quick and quiet that the owner never re-saves or checks? (URD-02, URD-03) |
| P3 | ...let the library speak first, at task start, instead of waiting to be visited? (URD-05) |
| P4 | ...let the owner search the way they remember ("grainy dusk, warm") and get the right screenshot back? (URD-06, URD-07) |
| P5 | ...make the library a sanctuary that still feels inhabited by the owner? (URD-08, URD-12, URD-13, URD-14) |
| P6 | ...let the machine sort quietly while the owner stays the editor? (URD-09, URD-10, URD-11, URD-16) |
| P7 | ...make a clip as durable and portable as a markdown file, with AI that never leaves the Mac? (URD-17, URD-18, URD-19, URD-20) |
| P8 | ...guarantee the harness sees the top references on every relevant prompt, and prove it did? (URD-21, URD-23, URD-24, URD-26) |
| P9 | ...turn saved taste into concrete design decisions (hex, type, mood, examples) the model cannot average away, in every harness? (URD-22, URD-25) |

## Success Metrics

| HMW | Behavioural metric | Target |
|---|---|---|
| P1 | Median time from invoke to client return; share of clips that hit a save-time prompt | < 1 s; 0 prompts in default path (URD-01) |
| P1 | Share of clips originating from phone that used a native share sheet (not email/text/relay) | > 90% (URD-04) |
| P2 | Duplicate saves of the same URL/image within 5 min; confirmation render latency | < 1% duplicates; < 300 ms (URD-02, URD-03) |
| P3 | Share of clips opened by owner or cited by AI within 90 days; share of reopen events that were resurfaced (not searched) | > 40% touched; > 50% of reopens via resurfacing (URD-05) |
| P4 | Search success: query to open-item within 2 queries; screenshot OCR hit rate | > 80%; > 90% of text screenshots findable by their words (URD-06, URD-07) |
| P5 | Session length distribution (no long doom-scroll tail), return visits per week, voluntary notes added per 10 clips | median 3-8 min, p95 < 20 min; >= 2 visits/week; >= 1 note per 10 clips (URD-08, URD-12, URD-14) |
| P6 | Auto-tags per clip; share of auto-tags overridden; clips in more than one collection; prune cards acted on | 3-7 tags; < 15% overridden after month 2; > 30% multi-homed; > 60% cards answered (URD-09, URD-10, URD-11, URD-16) |
| P7 | Export round-trip works with zero loss; network calls during enrichment with cloud off | 100%; 0 (URD-17, URD-18, URD-20) |
| P8 | Live design tasks where Claude asked; other tasks where anything was injected; share of outputs naming >= 1 reference; digest size | > 95%; 0 of 8; > 80%; < 8k chars. Not met yet: Claude asked on 13 of 14 design tasks over all runs (target confirmed by Clement on 2026-12-28; URD-23, URD-24, URD-26) |
| P9 | Owner "re-paste references" events per task; owner acceptance rating on first pass | < 0.2 per task; first-pass accept > 50% (URD-21, URD-22, URD-25) |

## Design Requirements

| DR | Requirement | Source URD | MoSCoW |
|---|---|---|---|
| DR-01 | Global macOS hotkey captures selection, screenshot region, clipboard or front-window URL with no permission dialog | URD-01, URD-27 | Must |
| DR-02 | Chrome extension (MV3) clips page, selection, image or video URL and hands off to the daemon via native messaging within 1 s | URD-01, URD-27 | Must |
| DR-03 | `taste add <url|file|text>` CLI and drag-to-menubar accept anything the hotkey does | URD-01 | Must |
| DR-04 | iOS share extension accepts text, URL, web page, image and movie; syncs via the owner's chosen folder sync (iCloud Drive or similar) to the Mac daemon | URD-04 | Should |
| DR-05 | Voice-note capture (hotkey hold or share) transcribed locally with whisper.cpp | URD-01, URD-18 | Should |
| DR-06 | Raycast command and Finder service for selected text or files | URD-01 | Could |
| DR-07 | No destination, tag or name is required at save; an optional one-tap note or "for: project" is offered after confirmation, never before | URD-01, URD-03 | Must |
| DR-08 | Confirmation mark (thumbnail + "kept" + shelf name) renders within 300 ms and dismisses itself, after enough time to add a line (6 s, 2026-12-27) | URD-02, URD-03 | Must |
| DR-09 | Failed or deferred saves are shown explicitly and retried by the daemon; no silent drops | URD-02, URD-03 | Must |
| DR-10 | Each clip is a markdown file with frontmatter (url, type, tags, palette, mood, summary, captured_at, asset paths, source note) plus an assets folder; this is the source of truth | URD-17, URD-19 | Must |
| DR-11 | SQLite FTS5 and optional sqlite-vec live outside the synced folder as rebuildable caches; `taste reindex` rebuilds from files | URD-17, URD-06 | Must |
| DR-12 | `taste export` produces a zip of files and a JSON manifest; import accepts Eagle, mymind, Raindrop and Pocket exports | URD-17, URD-19 | Should |
| DR-13 | All enrichment (Readability, OG, yt-dlp metadata, OCR, whisper, CLIP/SigLIP, local LLM tagging via Ollama) runs on-device by default; a cloud model is opt-in per clip or per collection with a visible indicator | URD-18 | Must |
| DR-14 | Default store is pointer + metadata + thumbnail + captions + own notes; full media download is an explicit per-item action with a one-line rights note | URD-20 | Must |
| DR-15 | Auto-tagging is capped (max 7 tags), drawn first from the owner's existing vocabulary, with prompt-leak and runaway detection | URD-09 | Must |
| DR-16 | Auto palette (dominant hex swatches) and mood words extracted for every image, screenshot and video thumbnail | URD-09, URD-21 | Must |
| DR-17 | Every automatic tag, palette or grouping is inspectable (why this) and editable inline; edits feed the owner vocabulary | URD-10 | Must |
| DR-18 | Items can belong to several collections; collections are views over files (frontmatter lists), not moves | URD-11 | Must |
| DR-19 | Browsable shelves (location-based, imagery-led) coexist with search; shelves are stable so the owner can learn where things live | URD-10, URD-12 | Must |
| DR-20 | Search accepts natural phrasing (mood, colour, type, words seen in a screenshot) and returns images first | URD-06 | Must |
| DR-21 | Resurfacing: a small "from the shelf" card on open and a weekly keep/discard/regroup ritual of at most 10 items | URD-05, URD-16, URD-08 | Should |
| DR-22 | UI shows only the owner's material; no feeds, ads, suggestions of others' content, or AI-generated filler; new features ship off by default | URD-13 | Must |
| DR-23 | Visual language: imagery leads, chrome recedes, muted warm neutrals, grain allowed, generous whitespace, no counts or badges that imply backlog | URD-12, URD-08 | Must |
| DR-24 | Owner's voice is present: notes, source context ("saved while playing The Little Fox"), collection introductions in their words; empty states invite rather than instruct | URD-14 | Should |
| DR-25 | A shareable read-only view or export of a collection (image sheet or static page) for showing taste | URD-15 | Could |
| DR-26 | Resident local daemon owns capture, enrichment, index and digest; all clients are thin and return in under 1 s; enrichment is queued, never blocking | URD-27, URD-02 | Must |
| DR-27 | Claude Code asks for references when it is about to decide how something looks or reads: a Skill (description under 1,536 chars), one managed CLAUDE.md block and the MCP server say so, once per task. Nothing is injected into a prompt by default. A per-prompt hook is opt-in, and a session card appears only for projects that frames were kept for. Any hook speaks at most once per session and only when a frame is close (changed 2026-12-25). Wording before: "Claude Code: ship a Skill (description under 1,536 chars with trigger phrases) plus UserPromptSubmit and SessionStart hooks that inject a top-N digest under 10k chars on design, UI, visual, copy or creative prompts". The end of the per-prompt hook is Clement's decision; "once per session" for the other tools was approved on 2026-12-27 | URD-23, URD-24 | Must |
| DR-28 | Digest format: ranked list, each line = title, type, mood, palette hex, one-line why, absolute file path; total under 8k chars | URD-24, URD-21 | Must |
| DR-29 | Stdio MCP server as thin client to the daemon with two tools (`search_references`, `get_reference`), keyword-rich names and descriptions under 2,048 chars, instructions under 2,048 chars, outputs under 25k tokens | URD-23, URD-24, URD-25 | Must |
| DR-30 | Injected context begins with a visible marker line ("Taste Library: N references, run `taste why`") so the owner can see the trigger fired | URD-26 | Must |
| DR-31 | Harness installer writes a managed AGENTS.md block (and `@AGENTS.md` import into CLAUDE.md), installs the shared skill folder, and registers hooks or rules per harness (Codex, Gemini CLI, Cursor sessionStart) | URD-25 | Should |
| DR-32 | Zero-integration path: a stable `INDEX.md` at the library root plus greppable clip files so any agent can retrieve with file tools only | URD-23, URD-17 | Must |
| DR-33 | One-tap feedback from the harness ("used", "not this") written back to the clip's frontmatter to improve ranking | URD-22, URD-05 | Could |
| DR-34 | Library-wide and per-collection style tokens (palette, type, mood, anti-patterns) generated from clips and exposed as a style guide file the model can read | URD-21, URD-22 | Should |
| DR-35 | No save caps, no paywall on capture or retrieval | URD-19 | Must |

## Emotional Design Goals

| EG | Goal | Source URD | Moment won or lost | How observed |
|---|---|---|---|---|
| EG-01 | The Clipper should feel finished and unburdened the instant they save, instead of doubtful and tempted to re-save | URD-03 | The 300 ms after invoking the hotkey or share sheet: the quiet mark either appears or it does not | Duplicate-save rate < 1%; no re-open of the app within 2 min of a save; SAM arousal low, valence high after 5 clips in a think-aloud |
| EG-02 | The Returner should feel quiet confidence that nothing is lost, instead of anxiety about the mess | URD-07 | First search for a half-remembered item ("the grainy dusk game"); result in first two tries or the fear is confirmed | Search success within 2 queries > 80%; AttrakDiff2 pragmatic quality items (confusing vs clearly structured) |
| EG-03 | The Returner should feel they are opening a treasure chest, instead of a backlog that owes them work | URD-08 | The opening screen: if it shows counts, unread badges or a chronological flood, guilt wins; if it shows one resurfaced piece on a calm shelf, anticipation wins | Return visits per week; Reaction Cards picked after opening (target: calm, inviting, personal; failure: overwhelming, stressful) |
| EG-04 | The Returner should feel calmer leaving than arriving, with the interface receding behind their imagery | URD-12 | Any moment the chrome competes with the images: dense toolbars, loud accents, motion that demands attention | SAM arousal drop pre vs post session; PANAS negative affect down; session p95 < 20 min (no doom tail) |
| EG-05 | The Returner and Curator should feel the library is warm and inhabited by them, instead of sterile and lonely | URD-14 | An empty collection or a clip without context: if it reads as a blank database row, cold wins; if their note and source moment are present, warmth wins | Voluntary notes per 10 clips >= 1; Reaction Cards (personal, warm vs sterile, empty); AttrakDiff2 hedonic identification |
| EG-06 | The Curator should feel pride in their taste, as a curator not a hoarder, when reviewing or showing the library | URD-15 | The weekly prune and the shareable collection view: deleting should feel like editing, and the view should look like a publication | Prune cards answered > 60%; shares or exports of collections; AttrakDiff2 hedonic identification and attractiveness |
| EG-07 | The owner should feel the library is theirs for good, instead of wary about the next shutdown | URD-19 | First sight of the plain folder in Finder and the first `taste export`; any cloud indicator or cap shown during capture loses it | Export run at least once in first month; no network calls with cloud off; Reaction Cards (secure, trustworthy vs locked-in) |
| EG-08 | The AI-delegator should feel relief and recognition when output looks like theirs, instead of disappointment at the AI look | URD-22 | First render after a design prompt: does it carry their palette and grain, and name the reference it drew on | First-pass acceptance > 50%; re-paste events < 0.2 per task; semantic differential (generic vs mine) after each output |
| EG-09 | The AI-delegator should feel sure the library was consulted, instead of confused about whether the skill applied | URD-26 | The first line of the model's context after a design prompt: a visible "Taste Library: 5 refs" marker or nothing | Owner runs `taste why` or asks "did you use my refs" < 1 per 10 tasks; marker present on > 95% of relevant prompts |

## Design Principles

1. **Save first, decide never** (Themes 2, 4). Capture asks nothing; the daemon sorts; the owner edits later if they feel like it. URD-01, URD-07, URD-09.
2. **Speak at the start of work, not from a shelf** (Themes 3, 8). The library pushes a short digest when a task begins; browsing is a pleasure, not the retrieval path. URD-05, URD-23.
3. **Quiet structure the owner can see through** (Theme 4). Bounded tags, owner vocabulary, every grouping explains itself and yields to a tap. URD-09, URD-10, URD-16.
4. **Imagery leads, chrome recedes, voice remains** (Theme 5). Muted warm neutrals and grain are allowed; counts, badges and feeds are not; the owner's notes and context keep it from turning cold. URD-12, URD-13, URD-14.
5. **A clip is a file you own** (Theme 6). Markdown plus assets on disk, local models, pointer-first, one-command export; everything else is a cache. URD-17, URD-18, URD-19, URD-20.

## Constraints as Requirements

| Constraint | Type | Source | Conflicts with |
|---|---|---|---|
| Local-first: files on disk are the source of truth; SQLite is a rebuildable cache kept out of synced folders (mid-transaction copies corrupt) | Technical, privacy | WAN-311, WAN-312, URD-17 | Phone capture needs a sync path (URD-04); multi-device index freshness |
| AI processing on-device by default (Ollama, whisper.cpp, MobileCLIP/SigLIP); cloud opt-in only, visibly | Privacy | WAN-203, WAN-204, WAN-316, WAN-313, URD-18 | Tag and mood quality on non-article media (URD-09); Mac RAM when whisper medium (2.1 GB) and a vision model coexist (DR-26) |
| Pointer-first storage; no bulk download of platform media; YouTube ToS bars downloading except as permitted; EU private-copy exception is personal, non-commercial and nationally implemented (Portugal unchecked) | Legal (not legal advice) | WAN-317, URD-20 | Users' wish for full offline text of paywalled pages and durable copies after shutdowns (WAN-109, WAN-111, URD-19) |
| GDPR household exemption holds only while processing stays personal; any cloud sync or hosted AI step changes the position | Legal, privacy | stream 5 patterns (GDPR Art. 2(2)(c), Recital 18), URD-18 | Any future sharing or team feature (DR-25) |
| Claude Code caps: 2,048-char MCP descriptions and instructions, 10k-char hook injection (then file path + 2k preview), 1,536-char skill entry, 25k-token tool output, 30 s hook timeout, 30 s MCP connect timeout | Technical | WAN-305, WAN-307, WAN-309, URD-24 | Richness of injected references (URD-21); a daemon-less MCP server that loads models at start would miss the connect window (DR-26) |
| Tools are the only model-controlled MCP primitive; models skip voluntary tool calls; discovery is keyword matching on names and descriptions | Technical | WAN-301, WAN-303, WAN-306, URD-23 | "Automatically knows" (owner goal) unless hooks exist; see T-02 |
| Harness interop is uneven: Cursor has no per-prompt injection hook, config formats differ, Claude Code ignores AGENTS.md when CLAUDE.md exists unless imported, 2026-07-28 spec deprecates HTTP+SSE | Technical | WAN-310, WAN-308, WAN-302, URD-25 | Identical behaviour everywhere (URD-25); Claude-first priority means other harnesses get sessionStart or rules only |
| MV3 service worker dies after 30 s idle; native messaging 1 MB per message; extensions may suggest at most 4 shortcuts; web pages hitting localhost need Local Network Access | Technical | WAN-314, stream 5 patterns, URD-27 | Doing enrichment in the extension (not allowed; must be daemon) |
| macOS global hotkeys need no permission but Option-letter chords are unreliable; macOS 15.4+ alerts on programmatic clipboard reads unless user-initiated | Technical, platform | WAN-315, stream 5 patterns, URD-01 | Clipboard-watching auto-capture would trigger alerts (URD-12 calm); default to user-initiated capture |
| iOS share extensions are killed above ~120 MB; heavy media must be handed to the Mac daemon, not processed on phone | Technical | stream 5 patterns, URD-04 | Instant enrichment on phone (URD-02 confirmation can only be "received", not "sorted") |
| Mac performance: clients return in < 1 s; enrichment queued and throttled; CLIP Mac latency unmeasured | Performance | WAN-313, WAN-312, WAN-316, URD-27 | Immediate searchability of just-saved items (URD-06) |
| Auto-tag bounded: cap tag count, owner vocabulary first, detect prompt leakage | Quality | WAN-209, WAN-208, URD-09 | Recall on rare items that fall outside the vocabulary (URD-06) |
| No counts, badges, feeds, ads or AI filler; features off by default | Experience | WAN-102, WAN-115, URD-13, URD-12 | Discoverability of new capabilities; onboarding (T-05) |
| Stream 4 not run; owner is the sole confirmed user | Evidence | step-1 gaps | Generalising any requirement beyond the owner |

## Design Tensions

| T | Tension | Resolution direction |
|---|---|---|
| T-01 | Files-first durability (URD-17) vs fast visual search and multi-device freshness (URD-06, URD-04) | Files are truth; FTS and vectors are derived caches rebuilt by the daemon; phone clips land as files via folder sync and are enriched on the Mac |
| T-02 | "AI should automatically know" (URD-05, URD-23) vs models skipping voluntary tool calls and strict context caps (WAN-306, WAN-305) | Push a small digest deterministically via hooks; pull via MCP only for depth; never inject the whole library |
| T-03 | Invisible auto-organisation (URD-09, URD-12) vs the Curator's need to see, trust and override it (URD-10, URD-15) | Structure is quiet by default and fully revealed on hover or tap; bounded tags and owner vocabulary keep it legible |
| T-04 | Calm, sparse sanctuary (URD-12, URD-13) vs warmth and presence (URD-14) | Remove other people's content, keep the owner's own notes and source moments; empty states speak in the owner's voice |
| T-05 | Nothing pushed, features off by default (URD-13) vs the owner learning that capture surfaces, hooks and export exist | One-time setup walkthrough and a `taste doctor` command; no in-app promotion afterwards |
| T-06 | Durable personal copies after shutdown trauma (URD-19) vs copyright and platform terms (URD-20) | Pointer, metadata, captions and own notes by default; full copy as explicit per-item action with a rights note |
| T-07 | Local-only models (URD-18) vs tagging quality and Mac resources (URD-09, URD-27) | Small on-device models by default, staged enrichment, per-clip or per-collection cloud opt-in with a visible indicator |
| T-08 | Claude-first depth (URD-23) vs universal harness parity (URD-25) | Claude gets hooks plus skill plus MCP; others get AGENTS.md block, shared skill folder, MCP and whatever hook exists; greppable files are the floor for all |

## Decisions the evidence forces

| # | Decision | Evidence | Recommendation |
|---|---|---|---|
| 1 | Files-first vs database as source of truth | Pocket shutdown and import lock-in (WAN-108, WAN-109, WAN-105); Anthropic dropped RAG for agentic grep (WAN-311); SQLite corruption under sync (stream 5); URD-17, URD-19, URD-23 | Files first: one markdown file per clip plus assets folder and a root INDEX.md; SQLite FTS5 and sqlite-vec as rebuildable caches outside the synced folder. Any harness can retrieve with file tools alone. |
| 2 | Push (hook injection) vs pull (MCP tool) for AI retrieval | Models skip voluntary tool calls (WAN-306, WAN-214); tools are the only model-controlled primitive (WAN-301); hooks exist in Claude Code, Codex, Gemini CLI, not per-prompt in Cursor (WAN-309, WAN-310); caps (WAN-305); URD-05, URD-23, URD-24 | Push first: UserPromptSubmit and SessionStart hooks inject a ranked digest under 8k chars with a visible marker line; MCP `search_references` and `get_reference` as the pull deep path; AGENTS.md block and skill for the rest. |
| 3 | Auto-tag visibility: hidden, visible, or revealed on demand | Zero-filing calm is loved (WAN-103, WAN-206); over-detailed and runaway tags are hated (WAN-104, WAN-209); decorative tags are a "smarter graveyard" (WAN-208); AI-only organisation lowers enjoyment (WAN-011); URD-09, URD-10, URD-16 | Quiet by default, revealed on hover or tap, always editable: max 7 tags from the owner's vocabulary, palette and mood shown as swatches and two words, a "why here" line per grouping, and a weekly prune ritual so structure drives resurfacing, not decoration. |
| 4 | Capture surface priority | Hotkeys need no permission on macOS (WAN-315); MV3 workers need a daemon behind them (WAN-314); phone gaps cause relays (WAN-207, WAN-114, WAN-112); save lag kills trust (WAN-110); URD-01, URD-02, URD-04, URD-27 | Ship in order: (1) resident Mac daemon plus global hotkey (selection, region screenshot, clipboard, front URL) and `taste add`; (2) Chrome extension via native messaging; (3) iOS share extension landing files through folder sync; (4) Raycast and Finder service. No surface ships without the sub-300 ms confirmation. |
| 5 | Local-only AI vs cloud models for enrichment | Local is a hard gate for personal material (WAN-203, WAN-204); local tagging already works for users (WAN-205, WAN-209); whisper.cpp and MobileCLIP sizes fit a Mac (WAN-316, WAN-313); GDPR position changes with hosted steps (stream 5); URD-18, URD-19 | Local by default: Ollama vision model for tags, MobileCLIP or SigLIP for image vectors, whisper.cpp for voice, Readability and yt-dlp metadata for pages and video. Cloud models opt-in per clip or collection with a visible indicator; never for the digest path. |

## Changed on 2026-12-25 (M8)

Clement removed the per-prompt hook because the agent was "overstimulated by a lot of injections when it was not needed yet". Decision 2 above (push first) and the first half of T-02 no longer hold for Claude Code: it pulls when a design decision is near. The evidence behind the old choice, that models skip voluntary tool calls, was tested again on real runs with the new texts: Claude asked on 7 of 8 design prompts and on none of the 8 others; after the wording was tightened and a fault in the test was fixed, it asked on 6 of 6. A miss costs one question from the owner. An unneeded sheet costs attention in every session.
