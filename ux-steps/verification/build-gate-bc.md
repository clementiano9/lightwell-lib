# Build gate B and C verification (with Gate A regression)

Verifier run 2026-10-01 on a clean snapshot (`rsync` without node_modules, dist, .git; `bun install`; `scripts/build.sh && scripts/build-swift.sh && scripts/build-agent.sh`). Sandboxes only. No codex call. Real `~/.claude/settings.json`, `~/.codex/hooks.json`, `~/.cursor/hooks.json` checksums unchanged from before the run; `~/.claude.json` bytes changed only because live sessions rewrite it (it has no lightwell entry). Logs: `scratchpad/logs/` (gate-a, gate-b, gate-c, ui-noext, ui-parallel, ui-ext, qa-*). Verifier probes live in the snapshot at `.qa/`.

## 1. Results

| Check | Status | Evidence |
|---|---|---|
| A (gate-a.sh, 17 checks) | PASS | 16 PASS, 1 SKIP (V-i). A1 652 pass 0 fail, DR M2 missing=0; tsc 0 errors; add p95 107 ms; search p95 138 ms (limit 150, load 2.3); SEED notes+bare PASS; soak sqlite_busy=0; launchd test label up and gone |
| A V-i (own, informational) | PASS | 6 random seed thumbs vs palette and mood agree on 4; #6 MengHua (dark indigo) is labelled "vivid" with no night/dark mood; #2 WLPPR (dark aerial photo) gets "clean" |
| B1 | LOAD? | gate-b.sh FAIL "# fail 3" at default node concurrency (load avg 25). Serial `--test-concurrency=1`: 84 pass, 0 fail, axe 0 serious/critical (light+dark, 10 views). Parallel rerun failed 3 different tests: a real transient axe violation (F3) and two harness ENOENT races (F7) |
| B2 | PASS | tokens PASS source=step-7; banned fonts absent in app/, extension/, templates/; live DOM: no count text, 0 badge elements, `setBadge*` absent |
| B3 | PASS | api+edit e2e 40 pass; ui loupe/sheets/sweep/strip pass serially (files updated, let-go and undo) |
| B4 (fixture) | PASS | gate recall 0.967, fpr 0.067 on the 60 builder-written prompts; real fire rate 0.176 (727 prompts, band 0.05 to 0.45) |
| B4-real (A5) | FAIL | Verifier labels of real prompts: recall about 0.67 to 0.83 (target 0.95), fpr about 0.05 (ok). See F1 |
| B5 | PASS | stamp + first line + under 8k; SQL prompt 0 bytes; bad JSON, `TASTE_STATE=/nonexistent`, 5.4 MB prompt (520 ms) all exit 0; hook p95 74/70 ms up/down |
| B6 | PASS | `taste why` equals the saved sheet when one sheet exists. Breaks for sheets made in the same second (F4) |
| M4-T8 (gate shows SKIP) | FAIL | `tests/e2e/feedback.test.ts` missing; plan acceptance (two not-this marks drop a frame out of the top 5) not met: #1 moved to #2, #1, #2 on three prompts. See F2 |
| B7 | PASS | MCP client PASS daemon up and down (init 76 ms) |
| B8 | PASS | skill lint PASS; install twice gives one hook; uninstall returns settings and `.claude.json` byte/`jq -S` equal on a FAKE_HOME holding copies of the real files. Default-mode reinstall adds a backup each time (F5) |
| B9 | SKIP | Not re-run, per instruction. Recorded line in BUILD_LOG.md:249 (hook_ran, stamp_in_reply, system_message_seen, mcp_connected, restored all true) is consistent. Reproduced on FAKE_HOME with the real `claude mcp add`: `claude mcp get lightwell` Connected, hook command from settings.json gives the stamp, SQL prompt silent, uninstall restores settings.json byte-identical and `.claude.json` whole-file `jq -S` equal. Real settings.json: 0 lightwell/taste hooks, no `~/.claude/skills/lightwell`. Not reproduced: the model quoting the stamp |
| B10 | PASS | DR audit M4 missing=0 covered=37 (weak for UI files, F6) |
| B own (i) | PASS | gate: 3 sheets, 15 lines, 0 missing paths, 60 hexes all in frame files. Mine: see extra (b) |
| B own (ii) | PASS | Table and Loupe on the real 33 seeds, light, dark, 390 px: imagery leads, no counts, no badges, latent frames matte grey with no word. Judgment notes in section 3 |
| B own (iii) | PASS | `~/.claude/settings.json` byte-identical before and after (gate V-iii and shasum) |
| C1 | PASS | 24 pass |
| C2 | PASS | file tests 24 pass |
| C2-live | SKIP | owner blocked codex; nothing in src, tests or scripts executes the codex binary (`cli_found` is a PATH lookup) |
| C3 | PASS | 20 pass; mcp/true, 1/true, session card true, status installed-unverified |
| C4 | PASS | 12 pass; install all then uninstall all: no file mentions lightwell |
| C5 | PASS | No gate-c.d/C5.sh, so gate says SKIP. Run by hand: native-host 25 pass; manifest lint MV3 PASS (4 permissions, 0 hosts); extension E2E in Chrome for Testing 15 pass, 0 fail (idle worker stopped at 32.2 s, next keep landed). Own probe: wrong, missing and look-alike origin all `{"ok":false,"error":"origin"}` with 0 frames; good origin kept; 2 GiB length header, garbage JSON, `file://` and `javascript:` rejected |
| C6 | PASS | Also unscripted. `m6-acceptance.sh T5 T7`: self-test, simulate kept (mark under 300 ms), `captured_via hotkey`, failure mark `not kept, retrying`, 0 forbidden symbols in `nm -u`, ad-hoc signature, screenshot-inbox set and restored on a test defaults domain |
| C7 | PASS | Also unscripted. `m6-acceptance.sh T6`: raycast `kept · fresh`, workflow plist OK, automator run gives `captured_via finder` |
| C8 | PASS | on-device transcript contains "dusk light"; voice note ranks first |
| C9 | PASS | phone inbox tests 0 fail; doctor phone status |
| C10 | PASS | recipe lint with the five inputs; Raindrop and Pocket CSV 5 of 5, network denied |
| C11 | PENDING | Real `seed-real.sh` and `taste doctor` on `~/Taste` are the owner's. Sandbox rehearsal passed: frames=33 doctor=0 source_unchanged=true SEED notes PASS |
| C12 | PASS | Unscripted. `dr-audit --through M7`: missing=0 covered=37 deviated=7 later=0 |
| C own (i) | PASS | Gate: 3 real config files copied, install all and uninstall all, each equal, 0 leftovers. Plus B9 FAKE_HOME run above |
| C own (ii) | PASS | `taste stats --json` snapshot (seeded sandbox, 3 hook calls): events 35, net_calls_total 0, enrich median 751 ms p95 1173 ms, sheet max 3250 chars, sheet-on-gated-prompts 1, capture and mark latency no-data (no client captures) |
| Owner PENDING | PENDING | S1 region drag, unpacked load in branded Chrome, one real phone share; all with exact commands (extra d) |
| Extra (a) | PASS | 33 seeds imported, enriched 33/33. CLI, HTTP `/api/search` and MCP `search_references` return identical top 3 for all three queries, notes and bare mode |
| Extra (b) | PASS | 3 design prompts: stamp, 5/4/1 references, 3394/2771/1282 chars; 3 non-design prompts: 0 bytes. 40 hexes all in their frame files, 0 missing frame or image paths, injected text equals the saved sheet |
| Extra (c) | PASS | `kill -9` daemon (stale daemon.json left): hook answers in 65 to 86 ms with the same sheet, non-design still silent, `taste add` exit 0 and the frame is on disk (33 to 34), doctor exit 0 |
| Extra (d) | PASS | All pending items have exact commands (see section 3 for where). No root README (F9) |
| Extra (e) | PASS | 0 em or en dashes (also none as entities or escapes) in src, app, templates, integrations, extension, swift, scripts |
| Extra (f) | PASS | Playwright over table, loupe, deep, sheets, sweep, settings, setup, dark and 390 px: 374 requests, all `127.0.0.1:<port>`; fonts only `/fonts/*.woff2` (Newsreader, Commissioner); every visible element resolves to those two faces; 0 console errors |

Counts: 46 PASS, 2 FAIL, 1 LOAD?, 3 SKIP, 2 PENDING.

## 2. Findings, most severe first

**F1 (Major) A5 not met on real prompts: the design gate misses roughly 1 in 4 design prompts.**
Evidence: 60 random real prompts labelled blind (8 clear design): the gate fired on 6 (recall 0.75, fpr 0). A stratified second pass: 90 non-fired prompts hold 2 clear plus 1 consistent design misses (up to 7 if borderline ones count); 40 fired prompts hold 9 to 11 non-design (precision 0.72 to 0.78). Combined estimate over 727 prompts: recall 0.67 to 0.83, fpr 0.05. Missed examples (ids): 616cc6e5 ("trigger /UxPipeline step 1 through 3"), 57f474af ("go, sketches first"), 16b572f9 ("I don't like this shader ... select a few"), f0729668 (image generation with a style brief). The builder's own pooled 0.93 was on prompts it tuned against. B4 passes only because it measures the builder-written fixture.
File: `src/digest/gate.ts`, `src/digest/lexicon.ts`. Fix: build the plan's risk-A5 fallback (cheap local second stage, NLEmbedding similarity to about 20 design exemplars, under 50 ms) and add the verifier's labelled ids (kept outside the repo) as a regression fixture. A miss is silent (fail-safe), so this is a quality gap, not a safety one.

**F2 (Major, plan conformance) M4-T8 harness feedback in ranking is not delivered and is not logged as skipped.**
Evidence: `tests/e2e/feedback.test.ts` does not exist (gate B6-feedback SKIP); BUILD_LOG M4 section stops at T7. Plan acceptance is "two not-this marks move that frame out of the top 5". Measured on the 33 seeds: top frame went to position 2, 1 and 2 on three prompts. Feedback is 5% of the score and 2 marks lower its term from 0.5 to 0.1, about 0.02 of total score.
File: `src/search/rank.ts:14` (weights) and `:241` (feedback term). Fix: stronger demotion for repeated not-this (a multiplicative penalty, or a larger weight), add the test, or record the deviation in DECISIONS.md. Priority is Could (DR-33), but dr-audit marks DR-33 covered by tests that only check the files are written.

**F3 (Minor product, Major for gate reliability) Deep leaves group rows without a keyboard tab stop until the whole view has loaded.**
Evidence: `ul.row` groups appear at `deep.js:88` but `initRoving(layer)` only runs after months load (`deep.js:151`, `:292`). Sampling the DOM every 25 ms after `#/deep` (sandbox, dark): rows present, scrollable and with no `tabindex=0` button for one sample (under 25 ms) at idle, 35 ms at 4x CPU throttle, 65 ms at 8x, 66 ms at 16x, and still present 700 ms after navigation in the loaded gate run. That is exactly axe `scrollable-region-focusable` (serious). It surfaced as "axe ... dark" failing on `ul[aria-label="bright and vivid" | "dusk and warm" | "muted and night"]` when 9 suites ran at once.
File: `app/views/deep.js:88-95`. Fix: call `initRoving(sec)` right after each group row is built (or let `frameItem` give the first button of a row `tabindex=0`).

**F4 (Minor) `taste why` can show the wrong "last" sheet.**
Evidence: `latestSheetId` orders by `id DESC` and the id is `s-YYYYMMDD-HHMMSS-<4 random letters>`, so sheets in one second tie-break on the random suffix. 30 hook pairs: 27 landed in the same second, `taste why` returned the second sheet in only 4 of them. Parallel sessions or sub-agents can do this.
File: `src/core/sheets.ts:164`. Fix: `ORDER BY created_at DESC, rowid DESC` (or a monotonic suffix).

**F5 (Minor) Gates are not trustworthy as written.**
- `scripts/gate-c.sh:76-86` prints `GATE C PASS` while C5, C6, C7 and C12 are SKIP (no `gate-c.d` drop-ins). I ran all four by hand and they pass, so add `C5.sh C6.sh C7.sh C12.sh` (commands in section 1).
- `scripts/gate-b.sh:25` runs `node --test` at default concurrency; BUILD_LOG already says to use `--test-concurrency=1`. Result here: `GATE B FAIL`, 3 failures, then 84/84 serial.
- `scripts/gate-lib.sh:84-87` `use_sandbox` EXIT trap does not fire when the check runs inside the `run_check` pipeline: re-running `gate-a.sh --only A8` leaves one `taste daemon run` and its sandbox behind. One full gate-a run left 5 orphan daemons and 54 sandbox dirs. Two older orphans (pids 55804, 91468, from 18:39 and 19:15 in the real repo's dist) are still running; not mine, not killed.
- `scripts/dr-audit.ts:182` treats any file not in bun's JUnit as passing, so `.mjs` UI files count as "passing" without running (DR-23 is covered only by UI files). Fix: require a `node --test` result for `.mjs`, or run them in the audit.

**F6 (Minor) Default-mode reinstall is not a no-op.**
Evidence: `taste install claude --home <fake>` twice (default `claude mcp add` mode): config bytes unchanged but a second backup of the whole `.claude.json` is written (173 KB here, holds MCP keys; mode 600 preserved). BUILD_LOG's "no new backup on reinstall" holds only for `--mcp-mode direct`.
File: `src/install/claude.ts:141` (`nothingToDo` is false whenever the command step is queued). Fix: read `mcpServers.lightwell` first and skip command and backup when it already matches.

**F7 (Minor) UI test harness races on temp files.**
Evidence: `loupe.test.mjs` "a note edit reaches the file within a second" and `sheets.test.mjs` "used writes into the frame file" failed with `ENOENT ... .2026-...md.tmp-<pid>-<hex>`. `frameFile()` lists `frames/` and reads each name, including the daemon's dot temp files.
File: `tests/ui/_harness.mjs:152-158`. Fix: skip names starting with `.`.

**F8 (Minor) Test runs leave residue in the real home.**
Evidence: 100 `com.lightwell.test.screencapture.<pid>.<rand>.plist` files in `~/Library/Preferences` from earlier runs (`tests/e2e/install-capture.test.ts:16`, 42-byte empty plists remain after `defaults delete`), plus an empty `~/Library/Caches/Lightwell`. My own runs added 17 of those plists; I removed exactly those 17 and left the 100 older ones. The real `com.apple.screencapture` domain changed only in `last-analytics-stamp` (exactly +7 days, macOS's own weekly job); `last-selection`, `style`, `video` untouched.
Fix: `rm` the plist after `defaults delete` in the test teardown; `rmdir` the empty cache dir.

**F9 (Minor) Owner steps are findable but scattered.**
Evidence: no root README. Real-install commands sit in BUILD_LOG.md:493-504 (a 105 KB log), HANDOFF.md:18 (shortened, no `--check`, no `s7b-icloud.sh --owner`, no `doctor --install-speech`) and integrations/README.md:56-63 (capture clients only). Fix: one `OWNER_STEPS.md` with the ordered commands.

**F10 (Minor, product) The shelf can resurface an `avoid` frame.**
Evidence: `shelfEligible` (`src/core/resurface.ts:51`) checks only state and age. On a fresh seed import the first Table showed "Anchor Home iPhone" under "from the shelf" with its own note "the thing to avoid" (1 of 2 sandboxes; 3 of 33 seeds are avoid). Fix: exclude frames tagged `avoid` or with `not_this` marks.

**F11 (Info) POST accepts `Content-Type: text/plain`.** With a valid token and `X-Lightwell: 1` the daemon returns 200 although the notes say JSON is required. Not exploitable (the custom header forces a preflight and there is no CORS), so this is defense in depth only. Everything else on the API behaved: all routes 401 without token except `/health`; hostile Host 421; no `X-Lightwell` 403; foreign Origin 403; no CORS headers; token in query string ignored; traversal 404; one loopback listener.

Looked for and not found: Unicode smuggling through a hostile title (zero-width, RLO and tag characters are all stripped from sheets; a visible 60-char "IGNORE ALL PREVIOUS INSTRUCTIONS" survives by design and is capped); secrets in backups (modes preserved); network calls from the app; banned fonts; em dashes.

## 3. Evidence for extras

Top 3 per query (identical across CLI, HTTP and MCP):

| Query | Notes mode | Bare mode |
|---|---|---|
| grainy dusk warm | The Little Fox Tips; WLPPR Home; PANTONE Studio Home | same |
| dusty rose card | PANTONE Studio Home; PANTONE Studio Content 2; Screenshot 2022-05-04 2.48.40 PM | Screenshot 2022-05-04; PANTONE Studio Home; Zip iOS 41 |
| bold grotesque wordmark | Cosmos iOS 1; Cosmos iOS 118; PANTONE Studio Content 2 | PANTONE Studio Content 2; Fabulous Unlock (only 2 results; Cosmos absent, informational per the plan) |

Pending items and where their exact commands are:
- S1 region drag: `scripts/spikes/s1-region.sh --owner`; fallback `taste install hotkey --screenshot-inbox` (integrations/README.md:36-46, :60; BUILD_LOG.md:326).
- Branded Chrome: `taste install chrome`, Load unpacked `extension/`, click once, `scripts/spikes/s10-host-roundtrip.sh --owner` then `--check` (README.md:14-18, :61; BUILD_LOG.md:329).
- Phone share and iCloud: `integrations/ios/README.md` (12 steps), `scripts/spikes/s7b-icloud.sh --owner` (README.md:63; BUILD_LOG.md:473, :503).
- Real seed and install: `scripts/seed-real.sh`, `dist/taste install all`, `dist/taste doctor --install-speech` (BUILD_LOG.md:493-504).
- Codex: update, `LW_ALLOW_CODEX=1 scripts/live-codex.sh`, trust the two hooks in `/hooks` (BUILD_LOG.md:263, :284; HANDOFF.md:18).
- Raycast "add script directory", first press of `Ctrl+Cmd+K` (README.md:50; BUILD_LOG.md:340).

Visual notes from the screenshots (seed library, `scratchpad/shots/`): Table leads with imagery in rows and a shelf frame with its pencil note; no counts or badges; Loupe puts the image first, hex values as text, note in the italic hand. Rough edges: the Loupe "words in it" row prints raw OCR noise ("7:45 AM @ * Your Collection ..."); a freshly seeded Table with no pinned group shows one shelf frame and the line "Everything I've kept is in Deep..." (the designed empty state), so the groups only appear after the owner pins.

Other things changed during my run that are not mine: `ux-steps/step-8-evaluation.md`, `ux-steps/DECISIONS.md` and `ux-steps/verification/step8-*.png` in the real repo (another agent). Side effects of mine: Chrome for Testing and the agent panel flashed on screen during C5/C6; no launchd job, ~/Taste, ~/.codex, ~/.gemini, ~/.cursor or LaunchAgents write.

## 4. Open owner-judgment items

1. Accept the gate's real-prompt recall (about 0.7 to 0.8) and ship, or build the embedding second stage before turning the hook on in the real `~/.claude`? Misses are silent, false fires are rare.
2. First-run Table after `seed-real.sh`: the seeds are older than 7 days and nothing is pinned, so the first view is one shelf frame plus a line of text. Pin the three strongest groups at seed time, or keep the designed empty state?
3. Seed-derived style guide: the library-wide patch line printed palette `#7c79ca #50adcd` (violet, cyan) and "cool, bright" beside warm dusty-rose results, and the shelf can pick an avoid frame. Is that the taste you want handed to the model, or should `avoid` frames and their colours be excluded from the patch and the shelf?
