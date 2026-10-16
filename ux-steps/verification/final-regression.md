# Lightwell final regression (after the Step 8 and Gate B/C fix passes)

Verifier: independent, refutation-biased, did not build or fix. Date: 2026-10-02 (run started 2026-10-01 23:19 WEST).
Method: fresh copy of the repo (no node_modules, dist, .git) in the scratchpad, `bun install`, `scripts/build.sh && scripts/build-swift.sh && scripts/build-agent.sh`.
All sandboxes used `scripts/sandbox.sh` (TASTE_* and FAKE_HOME inside the scratchpad). `~/ai-projects/design-inspirations` was read only (source hashes identical before and after, 34 files). `codex` was never called. No source file in the repo was edited.

## 1. Result table

| # | Check | Result | Evidence |
|---|---|---|---|
| 1a | `scripts/gate-a.sh` | PASS | 16 PASS, 1 SKIP (V-i, needs a person), 0 FAIL. A1 `695 pass 0 skip 0 fail`, tsc 0 errors, A7 SEED notes and bare PASS, A8-launchd test label up and gone |
| 1b | `scripts/gate-b.sh --no-live` | PASS | 13 PASS, 2 SKIP (B9 live claude, V-ii needs a person), 0 FAIL. B1 `node --test --test-concurrency=1`, 10 files, 110 tests, 0 fail, axe included. B4 `gate recall=0.967 fpr=0.067`, pooled with stage two 0.619. B5 hook p95 59 ms (daemon up), 61 ms (down) |
| 1c | `scripts/gate-c.sh --no-live` | FAIL on run 1, PASS on run 2 | Run 1: 13 PASS, 2 SKIP (C2-live, C11), 1 FAIL (C5: extension E2E `# fail 1`). Run 2: 14 PASS, 2 SKIP, 0 FAIL. C5 is a flaky test, not a product fault (finding 4) |
| 1d | `bun test tests/unit tests/e2e` | PASS | `695 pass, 0 fail, 23765 expect() calls, 62 files, 231 s` |
| 1e | gate-c really runs C5, C6, C7, C12 | PASS with a caveat | Not SKIP. C5: `native-host 25 pass; MV3 PASS ...; extension E2E in Chrome for Testing 15 pass 0 fail`. C12: `DR audit M7: missing=0 covered=37`. C6 and C7 run `scripts/m6-acceptance.sh`, but its exit code ignores FAIL lines raised inside subshells, so they can print PASS over a failed check (finding 2) |
| 2a | Sweep frames about 200 px tall | PASS | Playwright, 10 cards. 1280 px: portrait and square cards 200 px tall (88x200, 200x200), landscape 163 to 168 px (222 px wide, capped by the card). 800 and 390 px the same pattern, no frame 0 px, no horizontal scroll. `final-sweep-1280-light.png`, `final-sweep-390-light.png` |
| 2b | No close match: stamp and `taste why` | PASS | Prompt "build the landing page for the sample flip engine": hook prints `systemMessage` "Lightwell: no close references, run `taste why`" and context "no close references for this task. Library index: ...". `taste why` prints "Fired on "landing" (design work)" and "Nothing handed over: no saved frame was close enough to this task." `taste why --json` has `nothing_handed_over: true`. Then a matching prompt gives "5 references" and `taste why` shows the sheet, a later unmatched prompt flips it back |
| 2c | Style guide lists no Anchor `avoid` colour | PASS | PATCH.md palette `#fcfcfc #989898 #040608 #7c79ca #dcc7b7 #ac6671`; 0 exact matches against the three Anchor palettes; every colour traces to a non-avoid frame (dE 0.0). Closest is `#7c79ca` (Reflectly) at dE76 12.8 from Anchor Home `#8c98f4` |
| 2d | Shelf never picks an avoid frame in 20 re-rolls | PASS | Real `pickShelf` over the sandbox cache for 20 consecutive days: 0 avoid picks, 18 distinct frames. Over 365 days: 0 avoid picks, 30 distinct (33 minus the 3 Anchor). Live `/api/shelf` returns a non-avoid frame |
| 2e | Loupe tags no longer repeat mood words | PASS | 33 frames: 0 tags are mood words, 0 tag sets equal the mood set, 0 tagged `clean` (was 28, and 29 equal sets). Summaries no longer contain "palette". Loupe text shows the mood once (the doubled "grainy" and "warm" I measured came from the "handed out" line quoting my prompt). Side effect in finding 9 |
| 2f | Unpinned library: two groups with `pin to the table` | PASS | Table at 1280: lead plus "bright and muted" and "cool and vivid", each with a `pin to the table` link, 17 frames visible (was 2), the quiet note present. `final-table-unpinned-1280-light.png`. Groups only exist after the nightly cut, see finding 7 |
| 2g | Two frames marked not-this leave the top 5 on 3 seed prompts | PASS after two marks each, partial after one | Frames: PANTONE Studio Content 2 and PANTONE Studio Home. One mark each: both left the "grainy dusk warm" digest, Content 2 left the "bold grotesque wordmark" digest, but on "design a dusty rose card" they fell from rank 1 and 2 (0.794, 0.678) to rank 2 and 3 (0.312, 0.266) and stayed. Two marks each: gone from all three digests. `taste search "dusty rose card"` still lists them at rank 3 and 4 (finding 8) |
| 2h | Daemon killed: hook answers, `taste add` keeps | PASS | Daemon stopped, `/health` returns 000. Design prompt: "Lightwell: 3 references, run `taste why`" with the full sheet. Non-design prompt: 0 bytes. `taste add rose-flat.png`: `kept · fresh`, exit 0, 33 to 34 frame files |
| 3 | Hook recall on 30 new design and 30 non-design prompts | FAIL against the 0.9 target | Keyword stage only (daemon down): recall 25/30 = 0.833, false-fire 1/30 = 0.033. With the daemon (stage two): recall 26/30 = 0.867, false-fire 1/30 = 0.033. The 60 prompts and my labels are in section 4 |
| 3b | SessionStart card names `search_references` | PARTIAL | The card does, in its last line, but it is printed only for a UI-looking folder when something is pinned or kept for that project. On the OWNER_STEPS library (nothing pinned) the hook printed 0 bytes in a folder with a `.css` file. Details in finding 6 |
| 4 | Safety | PASS | Real `~/.claude/settings.json` sha1 `14bdf8a1...` unchanged start to end, no "lightwell" or "taste" text. Real `~/.claude.json`: no "lightwell"; only "taste" hit is `skillUsage.DesignTaste`; its hash differs from my start value because the running Claude Code writes it continually, `mcpServers` has 7 entries, none ours. No `~/Taste`, no `~/Library/Application Support/Lightwell`, no `~/Library/Logs/Lightwell`, no `com.lightwell*` in `~/Library/LaunchAgents`, `launchctl list` shows no lightwell job. `~/.codex/hooks.json` and `config.toml` have no lightwell text. `find ~ -newermt "2026-10-01 18:00"` in the seven folders: see section 5 |
| 5 | OWNER_STEPS first three commands against a FAKE_HOME | PASS, 2 doc mismatches | Section 6 |
| 6 | Cleanup | PASS | `ps` shows 0 `taste daemon run`, 0 `embed-text`, no launchd lightwell job; remaining Chrome headless processes are hyperframes' own (days old) |

## 2. Findings, ranked

### Major

**1. Session card and "general taste" fill hand the model frames the owner marked avoid or not-this, while the same text lists them under `avoid`.**
Files: `src/hooks/session.ts:92-104` (`pinnedRows`: no `not_this < 2`, no avoid-tag filter), `src/digest/sheet.ts:143-148` (`pinnedFill`: has `not_this < 2`, no avoid-tag filter).
Evidence (sandbox, notes seed): with "bright and muted" and "cool and vivid" pinned and PANTONE Studio Content 2 marked not-this twice, the rows the session card is built from are `PANTONE Studio Content 2 (not_this=2)`, `MengHua Empty`, `Anchor Home (tags_owner [avoid])`, two Reflectly frames, and the same card's Patch line reads `avoid Anchor Content iPhone; Anchor Home iPhone; Anchor Select iPhone; PANTONE Studio Content 2 iPhone`. `taste digest --for "design a poster layout for a quantum computing conference"` with that group pinned returns Anchor Home with why "general taste". The Table now offers "cool and vivid" as one of two groups to pin, and it contains Anchor Home, so the natural first pin leads here.
Fix: in both queries add `AND f.not_this < 2 AND NOT EXISTS (SELECT 1 FROM json_each(f.tags_owner) WHERE value = 'avoid')`; add a unit case with one avoid frame and one not-this-twice frame in a pinned group. Consider the same filter for auto-group faces (`src/core/strips.ts`).

**2. `scripts/m6-acceptance.sh` cannot fail inside T3, T5, T6 or T7, so gate C checks C6 and C7 pass on a failed check.**
File: `scripts/m6-acceptance.sh:12-14` (`report` increments `FAILS` in a subshell) and `:34-84` (each block runs in `( ... ) || FAILS=...`, whose last command, `report`, returns 0). `scripts/gate-c.d/C6.sh` and `C7.sh` decide on the exit code.
Evidence: my run printed `FAIL T5 simulate kept: expected 'true/true' got 'true/false'` and then `M6 ACCEPTANCE PASS`. A 4-line bash copy of the structure reproduces it (`exit would be 0`). The failing value was `mark_ms`: first keep after idle 450 ms, the next eleven 152 to 230 ms (limit 300), so the check is also sensitive to a cold process start that the resident hotkey agent does not have.
Fix: have `report` append failures to a file (or return 1 and end each subshell with `|| exit 1`) and make the final test read that file. Decide whether T5's 300 ms limit applies to a cold `--simulate` process or to a warm one, and warm it up once if warm.

### Minor

**3. OWNER_STEPS.md promises a first-run stamp the seeded library does not produce.** `OWNER_STEPS.md:48-49` says that for "design a quiet landing page for the beat tape" the first line is `Lightwell: 5 references, run taste why`. On a pristine seeded library (daemon up) it prints `Lightwell: no close references, run taste why`. "design a warm landing page hero for the beat tape" gives 5 references. The honest stamp appears, but the owner's first test will contradict the guide. Fix: use a prompt verified to hit (for example "design a warm landing page hero for the beat tape" or "design the menu screen with a grainy dusk warm palette like my references"), or say both stamps are normal.

**4. Gate C check C5 is flaky: `tests/ui/extension.test.mjs:238-254` races the tab URL.** It does `page.goto("http://127.0.0.1:1/refused").catch(() => {})` and immediately asks `chrome.tabs.query` for the active tab. In about 5 of 12 runs (gate run 1, 2 of 5 standalone, 2 of 6 instrumented) the tab still reported the previous page (`?n=8`), the keep correctly returned "already kept" for it, and no `/refused` frame appeared within 2 s, so the assertion at line 251 failed. When it passes, a frame with captured_via extension lands and its title varies (`127.0.0.1` or `127.0.0.1:1/refused`). Product behaviour was right in every run; the test is wrong. Fix: wait until the tab's `url` starts with the target (or is a chrome-error page) before `keepPage`, and assert on the frame for that tab's own URL.

**5. Hook recall remains below the 0.9 target on a fresh set.** 0.833 keyword only, 0.867 with the daemon, 0.619 on the builders' pooled fixtures. Stage two added one of my five misses ("can you make the header less heavy"). Still missed: "go, sketches first", "pick a type pairing for the newsletter", "redo the checkout so it feels trustworthy, not corporate", "generate a prompt for midjourney: neon alley, rain, 35mm". One false fire: "the layout of this yaml config is confusing, reorganise the keys" (I wrote it as a hard negative; "design the database schema for the orders service" stayed silent). "go, sketches first" cannot be judged without the session, which the hook does not see. My set is easier than the pooled one (many prompts carry nouns like landing page, logo, CSS), so 0.87 should not be read as the real figure. Documented in `ux-steps/DECISIONS.md`; the target is not met and the pull path in finding 6 matters more as a result.

**6. The SessionStart card is the only place that names `search_references`, and it is absent on a fresh library.** Evidence: UI-looking folder, library unpinned: 0 bytes. After `taste pin bright-and-muted`: card printed, last line `More: MCP server "lightwell" (search_references, get_reference), or read <library>/INDEX.md`, and that line survives the 1,500-character cap (only frame lines drop; in my deep sandbox path the card kept 1 of 5 frames). Non-UI folder with a pinned library: 0 bytes. `taste install claude` writes hooks, SKILL.md and the MCP entry but no CLAUDE.md block; the skill description does not name the tool (its step 2 does, after it loads); Codex gets `~/.codex/AGENTS.md` and Gemini `GEMINI.md` naming it. A missed prompt in Claude Code therefore relies on the model choosing to load the skill or call a tool it can see in its tool list. Fix: when the folder looks like UI work and the library has frames but nothing pinned, still emit a one-line card (`Lightwell library: <path>. Pull references with MCP search_references or taste digest --for "<task>"`), or add a short CLAUDE.md block in `install claude`.

**7. Groups, and so the fix for the opening Table, do not exist until the nightly job runs, and that job is gated to after 03:00.** `src/daemon/timers.ts:15,121` (`getHours() < NIGHTLY_HOUR`), `:163` (first tick 5 s after start). At 00:1x my fresh daemon left `/api/strips` empty and the Table showed one frame plus the quiet note; running the production `cutStrips` on the sandbox then produced the three groups seen in 2f. By code, a seed run in daytime gets groups about 5 s after the daemon starts (not run, the clock was 00:xx). A seed between 00:00 and 03:00 opens on the near-empty Table for the first day. Fix: also cut groups after the first drain when the library has frames and zero groups, regardless of hour.

**8. One "not this" does not remove a frame from a digest, and the owner needs two verdicts from two different sheets.** `src/core/edit.ts` / `src/cli/commands/feedback.ts:7-9` ("two not this take a frame out"), `src/search/rank.ts:18` (factor 0.4 per mark). In the Sheets UI a verdict counts once per frame per sheet. The frame stays handed over when it is still the best match (2g). Not a defect against the design, but the owner's mental model ("not this" means gone) differs. Fix: either apply the factor so one mark clears the 0.25 floor for close matches, or say "twice" in the control's confirmation text.

**9. Tags are now nearly empty.** After the fix only 9 of 33 frames carry any tag (16 tags in all, 3 of them the owner's `avoid`), so group fixers are short or mood words ("fixer: clean" for "cool and vivid", "muted" for "bright and cool"). It removes the duplication, but gives search, groups and the Loupe little to use. Fix, if wanted: let the vision labels contribute more non-mood tags (`src/enrich/stages/tags.ts`).

**10. `scripts/seed-real.sh --help` prints a stray line.** `scripts/seed-real.sh:26` (`sed -n '2,15p'`) includes line 15, `set -uo pipefail`. Use `2,14p`.

**11. A dead embedding helper blinds stage two for 5 s.** `src/search/embed-server.ts:16,85-87,95-96` (`RESTART_AFTER_MS`). After I killed the helper, three consecutive hook calls over about 4 s printed nothing for a prompt that fires warm; the fourth fired. The 30-minute idle stop does not set `retryAt`, and a cold daemon's first call fired in 332 ms, so the idle path looks fine (not waited out).

**12. OWNER_STEPS.md:46 says each tool gets "a short block in each tool's instructions file".** True for Codex (`~/.codex/AGENTS.md`) and Gemini (`GEMINI.md`); Claude Code gets none, Cursor only with `--project`.

## 3. Ready to install?

Conditionally yes. The installer, seeding and uninstall paths hold: gates A and B are green, gate C is green on the second run, 695 tests pass, nothing real was touched, `install all` and `seed-real` behave on a fake home, and the daemon-down paths keep working. Conditions before the owner relies on it:

1. Do not pin "cool and vivid" (it contains Anchor Home) until finding 1 is fixed; it is a two-line SQL change.
2. Change the example prompt in OWNER_STEPS.md (finding 3), or the first test will print "no close references" and read as a failure.
3. Treat gate C6 and C7 as unproven until `m6-acceptance.sh` can fail (finding 2), and C5 as a coin flip until its race is fixed (finding 4).
4. Expect recall around 0.8 to 0.9 on design prompts and no SessionStart card on a fresh library; the stamp, skill and MCP tool are the pull paths (findings 5 and 6).

## 4. Hook recall: the 60 prompts and my labels

The label is mine, set before running. "silent" means the real `dist/taste hook claude-prompt` printed 0 bytes. Library: 33 seed frames, notes mode, sandbox. "keyword only" is the daemon stopped; "with daemon" adds the sentence-vector stage.

Totals: design 25/30 and 26/30 fire (recall 0.833 and 0.867); other 1/30 and 1/30 fire (false-fire 0.033 and 0.033).

| Label | Prompt | Keyword only | With daemon |
|---|---|---|---|
| design | go, sketches first | silent | silent |
| design | restyle this shader so it feels like dusk instead of noon | fires | fires |
| design | write a style brief for an image model: grainy, warm, late afternoon street | fires | fires |
| design | build the pricing page for the beat tape, calm and spacious | fires | fires |
| design | the settings screen feels cramped, give it more air | fires | fires |
| design | what colors should the onboarding use? I want it to feel like a quiet record shop | fires | fires |
| design | mock up the empty state for the playlist view | fires | fires |
| design | can you make the header less heavy | silent | fires |
| design | pick a type pairing for the newsletter | silent | silent |
| design | lay out a poster for the Lisbon show, 24 by 36 | fires | fires |
| design | the hero is boring, rework it | fires | fires |
| design | try a darker theme for the dashboard, keep the teal accent | fires | fires |
| design | sketch three directions for the app icon | fires | fires |
| design | redo the checkout so it feels trustworthy, not corporate | silent | silent |
| design | give me a moodboard direction for the album art: dusty, film-like | fires | fires |
| design | make the cards feel tactile, like paper | fires | fires |
| design | what would a brutalist version of this landing page look like | fires | fires |
| design | iterate on the logo, the wordmark is too thin | fires | fires |
| design | design a loading animation that matches the brand | fires | fires |
| design | polish the typography in the blog template | fires | fires |
| design | this button style is off, it doesn't match the rest of the screen | fires | fires |
| design | put together a landing page for my podcast | fires | fires |
| design | draft a color palette from this photo | fires | fires |
| design | I need a visual identity for a coffee roaster, three options | fires | fires |
| design | rework the spacing on the mobile nav | fires | fires |
| design | update the CSS so the sidebar looks less like bootstrap | fires | fires |
| design | generate a prompt for midjourney: neon alley, rain, 35mm | silent | silent |
| design | let's do the splash screen next, same mood as the last one | fires | fires |
| design | the gradient on the card looks cheap, fix it | fires | fires |
| design | SwiftUI: make the onboarding carousel feel more playful | fires | fires |
| other | the migration fails on a duplicate key, find out why | silent | silent |
| other | rebase my branch onto main and resolve the conflicts | silent | silent |
| other | write a python script that renames these files by date | silent | silent |
| other | draft a reply to Marta saying I can do Thursday at 3 | silent | silent |
| other | what's the difference between a mutex and a semaphore | silent | silent |
| other | plan my week: gym three times, two deep work blocks, dentist on Friday | silent | silent |
| other | why is my docker build so slow | silent | silent |
| other | add a retry with exponential backoff to the fetch wrapper | silent | silent |
| other | summarise this meeting transcript in five bullets | silent | silent |
| other | git log shows a merge commit I don't recognise, who made it | silent | silent |
| other | write unit tests for the parser module | silent | silent |
| other | how do I check which process is using port 8000 | silent | silent |
| other | cancel the 4pm and move standup to 10 | silent | silent |
| other | design the database schema for the orders service | silent | silent |
| other | explain what this regex does | silent | silent |
| other | give me a packing list for four days in Porto | silent | silent |
| other | the CI is red on the lint step, can you look | silent | silent |
| other | translate this email into Portuguese, keep it formal | silent | silent |
| other | bump the dependencies and run the tests | silent | silent |
| other | what's a reasonable rent for a one bedroom in Lisbon | silent | silent |
| other | optimise this query, it does a full table scan | silent | silent |
| other | squash the last three commits into one | silent | silent |
| other | set up a cron job that runs the backup at 2am | silent | silent |
| other | review my pull request description for clarity | silent | silent |
| other | write the release notes for 1.4 | silent | silent |
| other | the layout of this yaml config is confusing, reorganise the keys | fires | fires |
| other | help me prepare questions for tomorrow's interview | silent | silent |
| other | rename the variable foo to userCount across the repo | silent | silent |
| other | the websocket drops after 60 seconds, what timeout is that | silent | silent |
| other | write a SQL query that returns the top 10 customers by revenue | silent | silent |

## 5. Real-home file changes since 2026-10-01 18:00 (names only)

`find ~ -newermt "2026-10-01 18:00"` in the seven folders. Nothing named lightwell or taste except the two Claude Code cache and history folders below, which belong to the Claude Code sessions run in this repo's folder and to the earlier live run, not to an install.

- `~/Library/LaunchAgents`: none. `~/.codex`: none. `~/Taste`: does not exist.
- `~/Library/Preferences`: macOS and app plists only (CleanMyMac4, Raycast, `com.clementozemoya.galley`, many `com.apple.*`); no lightwell plist.
- `~/Library/Caches`: `Google/Chrome`, `com.apple.*`, `com.raycast.macos`, `GeoServices`, `com.theoasis.TalkTastic`, `org.Zellij-Contributors.Zellij`, and `claude-cli-nodejs/` folders for `-Users-clementozemoya-ai-projects-taste-library`, `-Users-clementozemoya-ai-projects`, `-Users-clementozemoya-ai-projects-tiny-viewer`, `-Users-clementozemoya-AndroidStudioProjects-pocket-casts-android-fork`, and `-private-var-folders-w3-t3hsxrzd3h5cdygdh8lj4bl40000gn-T-lightwell-sbx-wA22p9-poster-work` (files dated 17:59 to 18:01, the earlier live `claude -p` run).
- `~/.claude`: `settings.json` (mtime 18:01:35, before this pass; byte-identical during it), `skills/synced/...`, `projects/-Users-clementozemoya-ai-projects-taste-library` and `.../memory`, other `projects/*` jsonl files, `history/`, `state/` (relearning, reflections, protocol-embeddings, reflect-markers), `sessions/`, `logs/` (signal-capture, session-reflect), `mcp-needs-auth-cache.json`.
- `~/.config`: `shared-claude-memory/` (memory.jsonl, embeddings.idx, consolidation files).

## 6. OWNER_STEPS, first three commands, against a FAKE_HOME

| Step | Command | Result |
|---|---|---|
| 1 | `bun install`, `scripts/build.sh && scripts/build-swift.sh && scripts/build-agent.sh` | Ran at the start of this pass in the fresh copy: `dist/taste`, `dist/lightwell-vision`, `dist/Lightwell Agent.app` built, no error |
| 1 | `dist/taste doctor` before any library exists (fresh sandbox, `--home FAKE_HOME`) | exit 0, "library ... (not created yet)", `frames 0 valid`, last line `all good`, nothing created |
| 2 | `scripts/seed-real.sh --help` | exists, exit 0 (stray `set -uo pipefail` line, finding 10) |
| 2 | `scripts/seed-real.sh --sandbox` (the doc's dry-run equivalent, test launchd label) | exit 0. import 33 imported 1 skipped, develop 33 fixed, daemon running=true, Q1 to Q3 rank 1, OCR set 5 of 5, PATCH.md avoid names the three Anchor frames, last line `seed-real: frames=33 doctor=0 source_unchanged=true SEED notes PASS` (identical to the doc). Test label removed afterwards (`launchctl list` shows no lightwell job) |
| 3 | `dist/taste install all --dry-run --home FAKE_HOME` (cwd = repo root) | exit 0, "nothing was written" for claude, codex, gemini, cursor, 0 files created, no AGENTS.md block without `--project` |
| 3 | `dist/taste install all --home FAKE_HOME` | exit 0. Files: `.claude/settings.json` (two hooks), `.claude/skills/lightwell/SKILL.md`, `.claude.json` (MCP entry), `.codex/hooks.json`, `.codex/config.toml`, `.codex/AGENTS.md`, `.agents/skills/lightwell/SKILL.md`, `.gemini/settings.json`, `.gemini/GEMINI.md`, `.cursor/hooks.json`, `.cursor/mcp.json`. Nothing written into the repo copy |
| 3 | `dist/taste doctor --home FAKE_HOME` | exit 0, `claude installed (hooks, skill, mcp)`, codex, gemini, cursor `installed-unverified`, `frames 33 valid`, `all good` (matches the doc) |

Order: build, then seed, then install is right. Seeding first matters because the hooks and the AGENTS.md block bake in the library path, and `install all` reads the library. Doc mismatches: finding 3 (first-run stamp) and finding 12 (instruction blocks).

Screenshots kept next to this file: `final-table-unpinned-1280-light.png`, `final-sweep-1280-light.png`, `final-sweep-390-light.png`, `final-loupe-fox-1280-light.png`.
