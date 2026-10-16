# Step 1: Web Research Sprint (consolidated)

**Product:** Taste Library  ·  **Type:** local-first reference library (app + clipper + CLI + MCP server) for creative inspiration  ·  **Audience:** creators and builders who work with AI harnesses and collect inspiration from everywhere  ·  **Domain:** personal creative reference management and AI context retrieval

> Prompt: UxPipeline PromptLibrary.md  ·  Schema: OutputSchemas.md  ·  Researched 2026-10-01. Stream 4 (industry reports) was not run; see Evidence Gaps.

## Stream index

| File | WAN range | Gist |
|---|---|---|
| research/stream-1-hci-research.md | WAN-001..015 | HCI and PIM literature: examples are thinking material, capture is cheap, re-finding fails, filing does not pay back, calm tech keeps the person in control |
| research/stream-2-app-reviews.md | WAN-101..115 | Reviews of Cosmos, Pinterest, mymind, Savee, Readwise, Pocket, Raindrop, Eagle, Are.na, Matter, Obsidian Clipper: calm is paid for, clutter and AI creep drive exits, saves must be instant, shutdown trauma set portability as a buying criterion |
| research/stream-3-forums-reddit-hn.md | WAN-201..215 | HN and Reddit: saved items are rarely reopened, local AI is a hard gate, auto-tag trusted only when bounded, AI design output is generic until hand-fed references, skills and MCP tools do not auto-trigger |
| research/stream-5-performance-technical.md | WAN-301..318 | Verified constraints: MCP control model and transports, Claude Code hook and description caps, grep beats RAG for Claude Code, local model sizes, MV3 worker lifetime, macOS hotkeys, YouTube ToS, bookmark-use data |

Total: 63 WANs. Affect-tagged: 36 (all of stream 1 except WAN-001/002/004/008/009/010; stream 2 except WAN-107; stream 3 except WAN-209/213/215; stream 5 only WAN-306).

## Cross-cutting patterns (merged)

- **Capture works, return fails.** Saving is quick and pleasurable (WAN-003, WAN-012) but items are rarely reopened (WAN-201, WAN-202, WAN-206, WAN-318) and people fear "this mess" (WAN-012, WAN-205). The stated failure is timing: nothing comes back when the task that needs it starts (WAN-202).
- **Filing effort does not pay back, and loud auto-filing is distrusted.** Classification is deferred (WAN-007), folders do not beat search (WAN-008), tags are barely used (WAN-009), yet a browsable place must remain (WAN-009, WAN-010). Auto-tagging is praised when quiet (WAN-205, WAN-206) and damned when it floods (WAN-209: 94 tags; WAN-208: "smarter graveyard"; WAN-104: tags too detailed).
- **A save is a promise that must be kept in under a second.** Delayed or silent saves cause doubt (WAN-110), board-picking friction and mobile gaps cause relays (WAN-106, WAN-114, WAN-207), and MV3 workers die after 30 s idle so a resident local process is needed behind thin clients (WAN-314, WAN-315).
- **Calm is what people switch tools for; emptiness reads as lonely.** Ads and AI slop drive Pinterest exits (WAN-102) toward sanctuaries (WAN-101, WAN-106); loud UI is a stated reason to leave (WAN-206); calm tech keeps control with the person (WAN-014); beauty buys tolerance of minor flaws only (WAN-015). Cosmos shows the failure mode: "super clean and soulless" (WAN-101).
- **Ownership is a hard gate.** Local-only AI is a condition (WAN-203, WAN-204), Pocket's shutdown made portability and offline access buying criteria (WAN-108, WAN-109, WAN-111), import lock-in and save caps are resented (WAN-105, WAN-106), and copyright and privacy favour pointer-first personal storage (WAN-317).
- **AI output is generic until fed the owner's references.** Averaged "AI look" (WAN-211, WAN-212, WAN-213) is fixed today by hand-written style guides and named references (WAN-215, WAN-210); the only agent hooks shipping are cloud, paid, pull-based MCP (WAN-107, WAN-108).
- **"Automatically knows" needs a deterministic path.** Tools are the only model-controlled MCP primitive (WAN-301), models skip voluntary tool calls (WAN-306, WAN-214), and every channel is capped (WAN-305, WAN-307, WAN-309), so retrieval must be injected as a short ranked digest with file paths via hooks and skills, with MCP as the on-demand deep path. Grep over plain files is Anthropic's own proven retrieval path (WAN-311).
- **Curation is identity and pruning is part of taste.** Users see themselves as curators (WAN-005), "removing blocks is the new editing" (WAN-113), hoarding brings distress (WAN-011), and active organisation increases enjoyment (WAN-011), so AI structure must stay inspectable and overridable.

## Evidence gaps

- **Stream 4 (industry reports and surveys) was not run.** No market-size, adoption or survey data; the owner is the primary user, so this is a tolerable gap for Steps 2-3 but should be noted in any PRD.
- **No study on AI agents retrieving a person's taste references.** Stream 5 covers mechanisms (hooks, MCP caps) but no user evidence of the experience; stream 3 harness evidence is from Claude Code and Codex forum posts only.
- **No community evidence for voice-note or video clipping specifically** (stream 3 limits). Multi-modal capture needs are inferred from screenshot piles (WAN-204, WAN-012) and the owner's brief.
- **Vendor and promotional sources:** WAN-107 (Savee MCP page), WAN-108 partly release notes, WAN-212 and WAN-215 promote rule or theme packs, WAN-213 relays an X post second-hand, the Cursor forum "brittle" quote in stream 5 comes from a proxy vendor.
- **Small or dated samples:** WAN-012 (N=4), WAN-005/006 (N=9), WAN-001 (N=11), WAN-007 (2005 draft chapter), WAN-013 (practitioner essay, not a study), WAN-304 (10 chats per cell), WAN-008 is about email not inspiration.
- **Access limits:** Reddit quotes came from search excerpts except WAN-211; no Designer News threads; Chrome Web Store and Play review text unavailable, so Notion Clipper, Milanote, Capacities, Heptabase, Freeform and Apple Notes have no first-hand reviews.
- **Unmeasured technicals:** no Mac latency for CLIP/SigLIP (phone figures only, WAN-313); personal-library clip count is an assumption; Portuguese private-copy law and Chrome Local Network Access for extension workers unverified; Cursor and Codex MCP facts read via a summarising fetch tool.
- **Cognitive load of dense boards is inferred** (WAN-006, WAN-010, WAN-012), not measured.
