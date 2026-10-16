# Gate A verification (M0-M2 plus M1)

Verifier: independent, read-only on source. Run 2026-10-01 17:38 to 18:10 on a snapshot of the repo (copy without node_modules, dist, .git; `bun install`; `scripts/build.sh` and `scripts/build-swift.sh` built from the snapshot). Seed folder used read-only. `scripts/gate-a.sh` does not exist, so each referenced acceptance command was run directly. No call to codex was made, and no Gate A check needs it (none SKIPped for that reason). Load average during runs: 2 to 14 (other builders active). File:line references are to the 17:38 snapshot; the live tree has moved since.

## Result table

| Check | Result | Evidence |
|---|---|---|
| A1 bun test, dr-audit | PASS | `bun test`: 378 pass, 1 skip, 0 fail, 35 files, 128 s. The skip is retry.test.ts:78 (needs `LW_SLOW=1`); run with it: 8 pass, 35 s. `dr-audit --through M2`: missing=0 covered=27 PASS (full run, not `--static`). `tsc --noEmit` strict: 0 errors |
| A2 add, dedupe, reindex, INDEX.md, round-trip | PASS | add_p95_ms=86 (<300); sequential duplicate=true; cache wiped then reindex gives 10 frames and identical search order; INDEX.md sha stable, regex-valid lines = 10 = frame count; `roundtrip PASS frames=15 diff=0`. Concurrent dedupe weakness: finding 3 |
| A3 doctor on corrupt frame | PASS | clean library exit 0; frame replaced by `lightwell: x`: names the file once, exit 6. Daemon still serves `/api/clips` 200 and `/api/doctor` reports invalid=1 |
| A4 degradation and recovery | PASS | `TASTE_VISION=/nonexistent PATH=/usr/bin:/bin`: ocr `skip:missing-lightwell-vision`, palette `skip:missing-magick`, thumb `ok` (sips), done true, state developing; `reindex --enrich-missing` gives ocr ok, state fixed |
| A5a fixtures, OCR, wordmark, --like, tags, ranking | PASS | light 15 pass, tags 9 pass, rank 15 pass. Independent CLI run of the mood table matches every row (dusk-grain grainy,dusk,warm T=0.97; cool-clean cool; rose-flat warm + `dusty rose`; night night; bright-muted bright; vivid vivid, not muted). OCR text-menu = 1; wordmark tagged; `--like` returns `dusk grain`; 8th owner tag exits 7; owner tags survive `enrich --uid`; GPS absent from thumb and frame (original keeps it, by design); vision p50 585 ms (<1500) |
| A5b search p95 | LOAD? | `bench-search --frames 5000` three runs: 259 ms (load 14), 154 (load 8.4), 161 (start load 2.3, rose to ~5 mid run), limit 150. All under 2x. Medians 110 to 120 ms, cached-query median 92 ms. Re-run on an idle machine; if still above 150 treat as FAIL (finding 4) |
| A6 network audit | PASS | `TASTE_NET=deny`: net_calls_total=0; 0 frames not done; `rg 'fetch\(' src` outside net/fetch.ts = 0. Independent: 5 adds (png, avif, mp4, m4a) under `sandbox-exec (deny network*)` (curl returned 000 in the same profile): all fixed, 0 not done. yt-dlp subprocess is gated by `netDenied` and counted |
| A7 seed retrieval | PASS | `SEED notes PASS`: imported=33 skipped=1, source hashes unchanged, 33 fixed, net 0, 3 keyframes on the mp4, Q1/Q2/Q3 rank 1, OCR 5/5 rank 1, PATCH avoid names 3 Anchor frames. `SEED bare PASS`: Q1 rank 1, Q2 rank 2, Q3 not ranked (informational), OCR 5/5 rank 1. No tuning round used (DECISIONS.md agrees) |
| A8 daemon | PASS | 401 / 421 / 200 / 403, token mode 600, one LISTEN on 127.0.0.1. Extra probes: wrong token 401, token in query 401, Origin evil 403, text/plain POST 415, preflight 401, three traversal forms 404, `/health` open and leaks only version, uptime, queue counts, token absent from logs, list responses have no `total`. launchd test label: install, `/health` ok, `state = running`, uninstall, `gone`; no plist in real `~/Library/LaunchAgents` |
| A9 ingest, watcher, retry | PASS | `ingest_p95_ms=22 dup_ok=true` (<150); watch.test.ts 10 pass (100 locked edits and 100 unlocked outside saves lose nothing); retry.test.ts 8 pass with `LW_SLOW=1` (35 s kept path) |
| A10 sheet | PASS | sheet.test.ts 19 pass (golden, fuzz cap, regex); `digest_daemon_p95_ms=7 digest_fallback_p95_ms=170` (<250, <700). A real sheet on the 33-frame seed library: 3167 chars, 5/5 frame lines match the regex |
| V-i / (b) thumb vs palette and mood | PASS (info) | 6 random plus 3 extra frames viewed; 4 clear disagreements, 3 weak. Table below |
| V-ii no `/Users/` in frames | PASS | `rg -c '/Users/'` on frames = none. Stronger: also none for `/private/tmp` (the sandbox root) in frames and strips. Absolute library path appears only in INDEX.md and README.md (by design) |
| V-iii no sqlite in library | PASS | `find "$TASTE_HOME" -name '*.sqlite*'` = 0; cache holds index.sqlite, -shm, -wal |
| V-iv 60 s soak | PASS | `SOAK seconds=60 writers=3 readers=20 sqlite_busy=0 lost_captures=0 failures=0 PASS`: 214 adds, 504 edits, 1261 CLI digests, 2248 HTTP digests, 414 frames on disk = 414 cached, integrity ok, doctor invalid 0 (real pipeline, not `--synthetic`) |
| X-a five seed adds and three queries | PASS (info) | Results below |
| X-c network and write audit | PASS | No network call outside net/fetch.ts. Writes stay under TASTE_* except lock files in `$TMPDIR/lightwell-locks-<uid>` and the launchd default dir when no `--plist-dir` is given (finding 7) |
| X-d em dashes | PASS | None in src, app, integrations, templates, seeds, scripts, swift, generated README/INDEX/sheets, or CLI output. Two pre-existing design docs contain some (finding 9) |
| X-e dead code, TODO/FIXME | PASS | 0 TODO/FIXME. Minor dead code only (finding 8) |

Counts: PASS 18, LOAD? 1, FAIL 0, SKIP 0.

## (a) Five seed adds, bare (no notes)

Added: The Little Fox Tips iPhone, Cosmos iOS 1, PANTONE Studio Home iPhone, Anchor Home iPhone, the mp4.

| Query | Top 3 |
|---|---|
| grainy dusk warm | 1 The Little Fox Tips iPhone (0.67); 2 PANTONE Studio Home iPhone (0.35); 3 tb5eg9vuXLi uox optimized (0.33) |
| dusty rose card | 1 PANTONE Studio Home iPhone (0.286); 2 tb5eg9vuXLi uox optimized (0.221, grey #a89fa2 "near dusty rose"); 3 The Little Fox Tips iPhone (0.191, "weak match") |
| bold grotesque wordmark | no results (expected: no local signal names a typeface; the empty output gives no hint) |

On the full 33-frame bare library: Q1 Little Fox, WLPPR Home, Screenshot 2023-07-10; Q2 Screenshot 2022-05-04 2.48.40 first, PANTONE Home second.

## (b) Thumb vs stored palette and mood

| Frame | Stored mood | What the thumb shows | Verdict |
|---|---|---|---|
| Screenshot 2022-05-04 2.49.16 PM (pet-shop web UI) | grainy, cool, muted | denim-blue border, white page, navy bag, peach button; clean and flat | grainy WRONG (0.53); peach accent missing from palette |
| tb5eg9 video (Notion attach sheet) | warm, muted, bright | white ground, grey phone, photo thumbnails | warm weak (T=0.61); tags `document, screenshot, consumer electronics, machine` on a video; OCR "Al" for "AI" |
| The Little Fox Tips | grainy, warm | pink/yellow grain, burgundy fox | agrees; no `dusk` (brightness 0.75), owner note covers it |
| G736 (crypto buy UI) | warm, muted, bright | white and grey UI, one orange card | warm weak; `machine` tag |
| MengHua Empty | night, cool, vivid | dark navy to violet, muted lavender pillow | night, cool agree; vivid WRONG (dark and subdued) |
| Zip iOS 41 | grainy, bright | flat lavender vector illustration | grainy WRONG (grain = 1.00) |
| Extra: Screenshot 2023-07-10 (food app) | grainy, warm, muted | clean pastel UI with photos | grainy WRONG (0.96), muted wrong |
| Extra: WLPPR Content (satellite photo) | grainy, night, cool | dark green aerial texture | plausible |
| Extra: Cosmos iOS 1 | warm, muted, bright | white ground, small photos | warm weak |

Six frames in the seed library carry `grainy`; of the five viewed, three are visibly clean.

## Findings, ranked

1. MEDIUM, grain metric fires on clean UI. Flat vector art scores grain 1.00, clean UI screenshots 0.53 to 0.96. It puts a food-app UI in the top 3 for "grainy dusk warm" and in a real sheet for "grainy dusk hero". File: `src/enrich/light.ts` (grain estimate) and the `g >= 0.45` test in `src/search/rank.ts:94-97`. Fix: estimate grain from low-gradient patches only (mask edges, text, photos) or raise the threshold; rule 6 allows up to 3 logged threshold rounds, keep Q1 rank 1 in both seed modes. Weak `warm` on white-ground UI (Cosmos, G736, Notion video) is the same family: weight temperature by non-neutral palette area.
2. MEDIUM, "near colour" claims are too loose. The why line says `palette near dusty rose` for neutral grey #a1a1a0 (dE 20.2), tan #d9a066 (23.4), grey-mauve #a89fa2 and hot pink #ff3b6b (16.7). File: `src/search/rank.ts:17` (`COLOUR.dEScale: 50`, `whyMin: 0.5`). Fix: dEScale near 25 to 30 and whyMin near 0.7 (dE <= ~10), plus a chroma gate for greys. Re-check seed Q2 (bare rank 2 uses dE 10.3).
3. MEDIUM, dedupe is not atomic. 8 simultaneous `taste add` of one new file made 6 frames (expected 1; 2 reported duplicate). Cause: ledger read at `src/core/ingest.ts:203` and written at `:271-272` without a lock. Affects hotkey plus extension double fire. Fix: hold `withPathLock(recentPath(paths))` (`src/core/lock.ts`) around read, check, and append. Distinct simultaneous adds (20 texts, 6 same-title) were fine and ids were unique.
4. MEDIUM (risk), search p95 has no headroom. Three runs 259 / 154 / 161 ms against 150, cached-query median already 92 ms. Files: CLI search path (`src/cli/commands/search.ts`, `semanticDeadline` in `src/search/rank.ts:34`). Fix if it stays above 150 on an idle Mac: lower the embedding deadline or skip the helper for queries with no free words; otherwise move the budget to p50.
5. LOW, `scripts/gate-a.sh` (and gate-b, gate-c) absent although plan section 11 and `dr-audit` expect `CHECK <id>` lines. `dr-audit` credits a DR when any file tagged with it passes, so coverage is file-level, not test-level. The harness must set `LW_SLOW=1` or A9's 35 s retry test is skipped silently.
6. LOW, INDEX.md and PATCH.md are not produced by the CLI-only flow. After `add --wait` neither exists; after `import` INDEX.md exists, PATCH.md does not, while INDEX.md points at PATCH.md. Files: `src/core/index-md.ts`, `src/cli/commands/import.ts`. Fix: write both together or write an empty PATCH.md stub.
7. LOW, writes outside the sandbox paths. `src/core/lock.ts:16-18` keeps lock dirs in `$TMPDIR/lightwell-locks-<uid>` (one stale empty entry from 17:09 remains). An empty `~/Library/Caches/lightwell/locks` (created 16:28 to 16:35 today) sits in the real home, left by an earlier iteration, not by this run. `withPathLock` runs the work unlocked after 3 s (`lock.ts:36-50`). Separately, the real `~/.claude/skills/lightwell` and `~/.claude/settings.json` were modified at 17:59:18, outside my runs (my tests ran 17:38 to 17:41 and 18:01 to 18:09); another builder did this. Check against Gate B (iii). No `~/Taste`, no real LaunchAgents plist, and the screencapture default is untouched.
8. LOW, dead code: unused top-level `interface Scored` `src/search/rank.ts:184` (shadowed at :200); `Gathered.scanned` never read; unused param `log` `src/hooks/claude.ts:26`; unused `_now` in `src/core/strips.ts:242`; eight unreferenced exports (`dbExists` cache/db.ts:88, `rgbToHex` search/color.ts:38, `queueDepth` core/queue.ts:149, `FrameState` core/schema.ts:8, `ensureDir` core/fsutil.ts:16, `tokenFileMode` daemon/auth.ts:135, `resolvedPhoneInbox` core/config.ts:71, `sheetExists` core/sheets.ts:168); unused test imports in watch, strips, reindex, meta tests. 109 empty `catch {}` blocks in src, most commented.
9. LOW, `tests/unit/no-dashes.test.ts` lacks an `@dr` tag (plan rule 5). `ux-steps/INDEX.md` (2) and `ux-steps/step-8-evaluation.md` (1) contain em or en dashes. Research files under `ux-steps/research` contain more.
10. LOW, label noise: videos and screenshots get `document`, `screenshot`, `consumer electronics`, `machine` tags (tb5eg9, G736). `src/enrich/stages/labels.ts` and `tags.ts`: drop labels that restate the frame type and a stoplist for generic classifier terms.

## Open owner-judgment items

1. Should `grainy` mean photographic film texture only? Today it also fires on crisp UI, so Q1 passes mostly through `warm`. Tuning it is a taste call and uses one of the 3 allowed rounds.
2. Colour tolerance: tighter "near" wording is more honest but lowers recall in bare mode (Q2 bare is rank 2 now). Which do you prefer for sheets that a model will quote?
3. Search latency budget: keep p95 under 150 ms with the semantic term, or accept ~160 to 200 ms on a loaded Mac and gate on p50?
