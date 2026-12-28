# Lightwell Implementation Plan

**For:** Sonnet-class builder agents. **Spec:** `PRD.md` (section numbers below refer to it). **Repo root:** `/Users/clementozemoya/ai-projects/taste-library` (`$LW_ROOT`).
**Milestones:** M0-M7, 73 tasks, 3 verification gates (A after M2, B after M4, C after M7). Risk spikes S1-S10 run first (Section 12).

## 0. Rules for every task

1. Toolchain: bun only (`bun add`, `bun test`, `bun build`); node 22 is used only to run Playwright UI tests (`node --test`). Swift via `swiftc`. No npm or yarn.
2. Runtime dependencies allowed: `@modelcontextprotocol/sdk`, `@mozilla/readability`, `linkedom`. Dev: `playwright-core`, `axe-core`, `@types/bun`. Anything else needs a dated line in `ux-steps/DECISIONS.md`.
3. Tests never touch the real `~/Taste`, `~/.claude`, `~/.codex`, `~/Library/LaunchAgents` or the real `com.apple.screencapture` domain. Every acceptance command starts from a fresh sandbox: `. scripts/sandbox.sh` (M0-T2) exports `TASTE_HOME TASTE_STATE TASTE_CACHE TASTE_LOGS FAKE_HOME` as new temp dirs, `TASTE_PORT` (free port), `TASTE_DAEMON_LABEL=com.lightwell.daemon.test`, prepends `$LW_ROOT/dist` to PATH and `cd`s to the repo root. The only exceptions are the live scripts in M4-T7, M5-T2 and M7-T6, which back up and restore.
4. Expected output notation: `# -> x` means stdout equals `x` (one value per line when several are listed with `/`); `(n < 300)` means a numeric bound on the printed value. `bun test <file>` passes when the summary shows `0 fail` and exit 0; `node --test` passes on `# fail 0`.
5. Done = acceptance passes twice from fresh sandboxes, `bun test` is green, every test file carries `// @dr DR-xx` tags for the DRs it covers, and no user-facing string or doc contains an em dash.
6. Tuning against the seed set (M1-T13) may change only thresholds in `src/enrich/light.ts` and weights in `src/search/rank.ts`, at most 3 rounds, each logged in DECISIONS.md. Expected sets and tolerances are never edited by a builder; a miss after 3 rounds goes to the owner.

## 1. Repo structure

```
taste-library/
  PRD.md  IMPLEMENTATION_PLAN.md  package.json  tsconfig.json  bunfig.toml  .gitignore
  ux-steps/                         design pipeline (existing); verification/build-gate-{a,b,c}.md written by verifiers
  src/
    cli/main.ts  cli/args.ts  cli/commands/*.ts
    core/ paths.ts config.ts ids.ts frontmatter.ts schema.ts frame.ts ingest.ts merge.ts edit.ts vocabulary.ts
          index-md.ts patch.ts strips.ts sheets.ts resurface.ts mark.ts queue.ts export.ts export-html.ts tools.ts
          import/{folder,raindrop,pocket}.ts
    cache/ db.ts indexer.ts
    enrich/ pipeline.ts queue.ts tools.ts light.ts stages/{meta,thumb,palette,ocr,labels,vector,transcript,tags,summary,cloud}.ts
    search/ query.ts lexicon.ts colornames.json color.ts rank.ts why.ts vectors.ts
    digest/ gate.ts lexicon.ts query.ts sheet.ts
    daemon/ server.ts auth.ts worker.ts watch.ts phone-inbox.ts launchd.ts routes/*.ts
    mcp/ server.ts text.ts
    hooks/ common.ts claude.ts codex.ts gemini.ts cursor.ts
    install/ claude.ts codex.ts gemini.ts cursor.ts agents-md.ts chrome.ts hotkey.ts raycast.ts finder.ts skill.ts merge-json.ts backup.ts manifest.ts
    native-host/host.ts   net/fetch.ts   log.ts   events.ts
  swift/ vision/{main.swift,Transcribe.swift,Info.plist}  app/{*.swift,Setup/*.swift,Info.plist}
  app/ index.html app.js router.js api.js base.css tokens.css grain.png views/*.js components/*.js
  extension/ manifest.json background.js lib/{message.js,mark.js} icons/
  integrations/ launchd/*.plist.tmpl  chrome/taste-native-host.sh  raycast/keep-in-lightwell.sh
                macos/Keep in Lightwell.workflow/  ios/{README.md,sidecar.schema.json}
  templates/ skill/SKILL.md  agents-block.md
  seeds/ design-inspirations.notes.json
  scripts/ sandbox.sh build.sh build-swift.sh build-app.sh lib-sign.sh make-signing-identity.sh make-fixtures.sh make-demo-library.ts
           bench-{add,ingest,search,digest,hook,vision}.ts roundtrip.ts seed-test.ts seed-real.sh
           live-claude.sh live-codex.sh manifest-lint.ts skill-lint.ts tokens-check.ts recipe-lint.ts
           gate-real-prompts.ts dr-audit.ts dr-map.json gate-a.sh gate-b.sh gate-c.sh spikes/*
  tests/ unit/*.test.ts  e2e/*.test.ts  ui/*.test.mjs  golden/  fixtures/{images,pages,audio,video,bin,home,projects,import}/
  dist/  (gitignored: taste, lightwell-vision, Lightwell.app)
```

## 2. Milestones

| M | Goal | Depends | Main DRs | Spikes first | Gate |
|---|---|---|---|---|---|
| M0 | File format, CLI add/list/get/search/reindex/export/doctor | none | DR-03, 07, 10, 11, 12, 18, 32, 35 | S1, S3, S4 | A |
| M1 | Enrichment with Swift helper, graceful degradation, seed retrieval | M0 | DR-13..17, 20 | S5, S6, S2 | A |
| M2 | Daemon, HTTP API, capture confirmation, queue, sheets engine | M1 | DR-08, 09, 21, 26, 28, 34 | S7 | A |
| M3 | Web app: Table, Loupe, Deep, Sheets, Sweep, Strip, Setup | M2 | DR-17..25 | none | B |
| M4 | Claude Code: hooks, skill, MCP, installer, `taste why` | M2 | DR-27..30, 33 | S3 locked, S8 | B |
| M5 | AGENTS.md block, Codex, Gemini CLI, Cursor installers | M4 | DR-31, 32 | S9 | C |
| M6 | Native host, Chrome MV3, Lightwell Agent hotkey, Raycast, Finder | M2 | DR-01, 02, 06, 08, 09 | S1, S10 | C |
| M7 | Voice notes, phone inbox, importers, real seed import | M1, M2 | DR-04, 05, 12 | S2 result | C |

M3, M4 and M6 can run in parallel after Gate A.

## 3. M0 Core file format and CLI

**M0-T1 Scaffold and build** (DR-26). Files: `package.json` (name `lightwell`, version `0.1.0`), `tsconfig.json` (strict), `bunfig.toml`, `.gitignore`, `src/cli/main.ts`, `src/cli/args.ts`, `scripts/build.sh` (`bun build --compile --minify src/cli/main.ts --outfile dist/taste`). Unknown command exits 2.
```
scripts/build.sh && dist/taste version                 # -> lightwell 0.1.0
dist/taste frobnicate >/dev/null 2>&1; echo $?         # -> 2
```

**M0-T2 Paths, config, sandbox** (DR-11). Files: `src/core/paths.ts`, `src/core/config.ts` (PRD 5.3 defaults), `scripts/sandbox.sh`, `tests/unit/paths.test.ts`. `taste doctor --json` exposes `paths`.
```
. scripts/sandbox.sh && dist/taste doctor --json | jq -r '.paths.library == env.TASTE_HOME, (.paths.cache|startswith(env.TASTE_HOME)|not), (.paths.state|startswith(env.TASTE_HOME)|not)'
# -> true / true / true
```

**M0-T3 Image fixtures, no text** (all tests). Files: `scripts/make-fixtures.sh --images`, `tests/fixtures/images/`, `tests/fixtures/SHA256SUMS`. magick with `-seed 7` only (no Freetype: never `-annotate` or `label:`): `dusk-grain.png` (600x400 `gradient:#d9a066-#2a1f2e`, `-attenuate 0.6 +noise Gaussian`), `cool-clean.png` (`#cfe3f0-#5a7fa0`), `rose-flat.png` (`#c48a8f` with a white 200x120 rectangle), `night.png` (`#0e0b16` with 2% noise), `bright-muted.png` (`#f2efe9-#d8d2c8`), `vivid.png` (`#ff3b6b` and `#00c2ff` halves), `dusk-grain-small.png` (dusk-grain at 50%), `-dash.png` (copy of night.png), `gps.jpg` (cool-clean as JPEG plus `exiftool -GPSLatitude=38.72 -GPSLatitudeRef=N -GPSLongitude=9.14 -GPSLongitudeRef=W`), `sample.avif` (copy of `~/ai-projects/design-inspirations/G61uRrYawAAk6KF.avif`).
```
scripts/make-fixtures.sh --images && (cd tests/fixtures && shasum -a 256 -c SHA256SUMS --quiet) && echo fixtures-ok   # -> fixtures-ok
```

**M0-T4 Frontmatter serializer, parser, validator** (DR-10). Files: `src/core/frontmatter.ts`, `src/core/schema.ts`, `tests/unit/frontmatter.test.ts`. Test asserts: 200 frames from a seeded PRNG round-trip byte-identical; key order equals PRD 5.5; strings with `: # " ' [ ] { } |`, emoji, accents and a leading `-` survive; unknown keys kept at the end; validator returns a field path for each of 12 invalid cases (missing uid, bad type, 8 tags, `#abc` palette, mood of 4 words, bad state, bad date, non-list strips, `light.grain` 1.5, unknown captured_via, empty title, `lightwell: 2`).
```
bun test tests/unit/frontmatter.test.ts                # -> 0 fail
```

**M0-T5 Ids and slugs** (DR-10). Files: `src/core/ids.ts`, `tests/unit/ids.test.ts`. Asserts `slug("The Little Fox Tips iPhone") = "the-little-fox-tips-iphone"`, `Volcán` folds to `volcan`, 40-char cap on a word boundary, empty title gives `<type>-<HHMM>`, second identical id gets `-2`, 1,000 ULIDs in one ms are strictly increasing.
```
bun test tests/unit/ids.test.ts                        # -> 0 fail
```

**M0-T6 Ingest and `taste add`** (DR-03, DR-07, DR-08, DR-35). Files: `src/core/ingest.ts`, `src/core/frame.ts`, `src/cli/commands/add.ts`, `scripts/bench-add.ts`, `tests/e2e/add.test.ts`. File, URL, `--text`, stdin `-`; originals copied; `state: latent`; dedupe on sha256 or URL within 5 min; never prompts; no count limit.
```
. scripts/sandbox.sh
dist/taste add tests/fixtures/images/dusk-grain.png --json | jq -r '.state, (.path|test("/frames/[0-9]{4}-[0-9]{2}-[0-9]{2}-dusk-grain\\.md$"))'   # -> latent / true
(cd tests/fixtures/images && taste add --json -- -dash.png) | jq -r .type         # -> image
echo "warm dusk menu idea" | dist/taste add - --json | jq -r .type             # -> text
dist/taste add tests/fixtures/images/dusk-grain.png --json | jq -r .duplicate   # -> true
bun scripts/bench-add.ts --n 30                                                # -> add_p95_ms=<n> PASS (n < 300)
```

**M0-T7 Cache, indexer, `taste reindex`** (DR-11). Files: `src/cache/db.ts` (DDL of PRD 6, WAL, busy_timeout 2000), `src/cache/indexer.ts`, `src/cli/commands/reindex.ts`, `tests/e2e/reindex.test.ts`.
```
. scripts/sandbox.sh && for f in tests/fixtures/images/*.png; do dist/taste add "$f" >/dev/null; done
dist/taste search dusk --json | jq -c '[.results[].uid]' > "$TASTE_STATE/a.json"
rm -rf "$TASTE_CACHE"/* && dist/taste reindex --json | jq -r .frames             # -> same number as: ls "$TASTE_HOME"/frames/*.md | wc -l
dist/taste search dusk --json | jq -c '[.results[].uid]' | diff - "$TASTE_STATE/a.json" && echo same   # -> same
```

**M0-T8 list, get, text search v0** (DR-20). Files: `src/search/{query,lexicon,rank}.ts`, `src/cli/commands/{list,get,search}.ts`, `tests/unit/query.test.ts`. Parser test: `dusty rose card` gives colour `["dusty rose"]` and free `["card"]`; synonym groups of PRD 5.12 apply in both directions; quotes in queries are escaped for FTS5.
```
. scripts/sandbox.sh && dist/taste add --text "grainy dusk menu for the game" --title "dusk note" >/dev/null
dist/taste search "grain dusk" --json | jq -r '.results[0].title'               # -> dusk note
bun test tests/unit/query.test.ts                                              # -> 0 fail
```

**M0-T9 INDEX.md and README.md** (DR-32). Files: `src/core/index-md.ts`, `tests/e2e/index-md.test.ts`.
```
. scripts/sandbox.sh && for f in tests/fixtures/images/*.png; do dist/taste add "$f" >/dev/null; done; dist/taste reindex >/dev/null
A=$(shasum "$TASTE_HOME/INDEX.md"); dist/taste reindex >/dev/null; [ "$A" = "$(shasum "$TASTE_HOME/INDEX.md")" ] && echo stable   # -> stable
rg -c '^- \d{4}-\d{2}-\d{2} \| [^|]+ \| (image|screenshot|page|video|audio|voice|text|file|prompt) \| [^|]* \| [^|]* \| [^|]* \| frames/[^|]+\.md$' "$TASTE_HOME/INDEX.md"   # -> frame count
```

**M0-T10 Owner edits and vocabulary** (DR-15, DR-17, DR-18, DR-33). Files: `src/core/{edit,vocabulary}.ts`, `src/cli/commands/{note,tag,strip,pin,feedback}.ts`, `tests/e2e/edit.test.ts`. Test asserts the 7-tag cap with owner precedence, exit 7 on an 8th owner tag, strip lists, feedback counters, and that owner keys survive `taste enrich --uid` re-merge.
```
. scripts/sandbox.sh && U=$(dist/taste add tests/fixtures/images/rose-flat.png --json | jq -r .uid)
dist/taste tag $U +card +rose >/dev/null; rg -c '^tags_owner: \[card, rose\]$' "$TASTE_HOME"/frames/*rose-flat*.md   # -> 1
bun test tests/e2e/edit.test.ts                                                # -> 0 fail
```

**M0-T11 Export and folder import** (DR-12, DR-10). Files: `src/core/export.ts` (`ditto -c -k`, `manifest.json` with uid, path, sha256), `src/core/import/folder.ts` (skips hidden files, copies), `src/cli/commands/{export,import}.ts`, `scripts/roundtrip.ts` (library A with fixtures and edits, export, `ditto -x -k` into library B, reindex B, compare `taste list --json` fields uid, title, tags, palette, note, strips and every asset sha256).
```
bun scripts/roundtrip.ts                                                       # -> roundtrip PASS frames=<n> diff=0
```

**M0-T12 Doctor v0** (T-05). Files: `src/cli/commands/doctor.ts`, `src/core/tools.ts` (probe magick, sips, ffmpeg, exiftool, yt-dlp, lightwell-vision, FTS5).
```
. scripts/sandbox.sh && dist/taste add tests/fixtures/images/night.png >/dev/null && dist/taste doctor >/dev/null; echo $?   # -> 0
F=$(ls "$TASTE_HOME"/frames/*.md | head -1); printf -- '---\nlightwell: x\n---\n' > "$F"; dist/taste doctor | rg -c "$(basename "$F")"; dist/taste doctor >/dev/null; echo $?   # -> 1 / 6
```

**M0-T13 DR audit tool** (gap audit, Section 11). Files: `scripts/dr-audit.ts`, `scripts/dr-map.json` (DR to F-id, milestone and MoSCoW from PRD Section 4).
```
bun scripts/dr-audit.ts --through M0                                           # -> DR audit M0: missing=0 ... PASS
```

## 4. M1 Enrichment

**M1-T1 `lightwell-vision` Swift helper** (DR-13, DR-20; spike S5). Files: `swift/vision/main.swift`, `swift/vision/Info.plist` (`NSSpeechRecognitionUsageDescription`), `scripts/build-swift.sh` (`swiftc -O ... -framework Vision -framework NaturalLanguage -framework Speech -framework AppKit -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker swift/vision/Info.plist`), `scripts/bench-vision.ts`. Subcommands, JSON on stdout: `version`, `ocr <img>` (`VNRecognizeTextRequest`, accurate, language correction; `{text, lines:[{text,conf,box}]}`), `classify <img>` (`VNClassifyImageRequest`), `featureprint <img>` (`VNGenerateImageFeaturePrintRequest`; `{dims, data_b64}`), `embed-text <text>` (`NLEmbedding.sentenceEmbedding(for: .english)`), `transcribe <audio>` (exit 5 `{"error":"unavailable"}` until M7), `render-text <text> <out.png> [--w 800 --h 300 --pct 12]` (CoreText, fixtures only). Exit 3 file not found, 5 framework unavailable.
```
scripts/build-swift.sh && dist/lightwell-vision version                        # -> lightwell-vision 0.1.0
. scripts/sandbox.sh && dist/lightwell-vision render-text "grainy dusk menu" "$TASTE_STATE/t.png" && dist/lightwell-vision ocr "$TASTE_STATE/t.png" | jq -r '.text|ascii_downcase|contains("grainy dusk menu")'   # -> true
dist/lightwell-vision featureprint tests/fixtures/images/dusk-grain.png | jq '.dims > 0'   # -> true
dist/lightwell-vision embed-text "warm dusk light" | jq '.dims > 0'            # -> true
dist/lightwell-vision ocr /nonexistent.png >/dev/null; echo $?                # -> 3
bun scripts/bench-vision.ts ~/ai-projects/design-inspirations                 # -> vision_p50_ms=<n> PASS (n < 1500, ocr+classify+featureprint)
```

**M1-T2 Remaining fixtures** (all tests). Extend `scripts/make-fixtures.sh`: text images via `render-text` (`text-menu.png` "grainy dusk menu", `wordmark.png` "COSMOS" at 15% height on white, `ui-copy.png` five lines at 3%); `video/cuts.mp4` (`ffmpeg` concat of three 2 s `color=` sources `#2a1f2e`, `#d9a066`, `#5a7fa0`); `audio/voice.m4a` (`say -o v.aiff "keep the dusk light for the game menu"` then `afconvert -f m4af -d aac`); `pages/og.html` (og:title "Dusk Poster", og:type, og:image `/img.png`, 600-word article), `pages/no-og.html`; `bin/fake-yt-dlp` (writes canned `info.json`, `.vtt`, `.jpg`); `hook-design.json`. Text images are added to SHA256SUMS; audio is checked for existence only.
```
scripts/make-fixtures.sh && (cd tests/fixtures && shasum -a 256 -c SHA256SUMS --quiet) && test -s tests/fixtures/audio/voice.m4a && echo fixtures-ok   # -> fixtures-ok
```

**M1-T3 Tool runner, pipeline, graceful degradation** (DR-13, DR-26, DR-09). Files: `src/enrich/{tools,pipeline}.ts`, `src/cli/commands/enrich.ts`, `tests/e2e/degrade.test.ts`. Missing tool gives `skip:missing-<tool>`; thumb falls back to `sips -Z 640` when magick is absent; `add --wait` runs the pipeline inline.
```
. scripts/sandbox.sh && U=$(dist/taste add tests/fixtures/images/text-menu.png --json | jq -r .uid)
TASTE_VISION=/nonexistent PATH=/usr/bin:/bin dist/taste enrich --uid $U --json | jq -r '.stages.ocr, .stages.palette, .stages.thumb, .done'
# -> skip:missing-lightwell-vision / skip:missing-magick / ok / true
dist/taste get $U --json | jq -r .state                                        # -> developing
dist/taste reindex --enrich-missing >/dev/null; dist/taste get $U --json | jq -r .enrich.stages.ocr   # -> ok
```

**M1-T4 Meta stage** (DR-13, DR-14). Files: `src/enrich/stages/meta.ts`, `src/net/fetch.ts`, `tests/fixtures/serve.ts`, `tests/e2e/meta.test.ts`. Test asserts: local `og.html` gives title "Dusk Poster", thumb from og:image, `## Page` non-empty and <= 2,000 chars; `no-og.html` uses `<title>`; with `TASTE_YTDLP=tests/fixtures/bin/fake-yt-dlp` a `https://www.youtube.com/watch?v=x` frame has type `video`, a `## Transcript`, and `assets/<id>/` holds only image files; `gps.jpg` frame has no GPS anywhere in its file.
```
bun test tests/e2e/meta.test.ts                                                # -> 0 fail
```

**M1-T5 Thumb stage** (DR-14, DR-16). Files: `src/enrich/stages/thumb.ts`.
```
. scripts/sandbox.sh && U=$(dist/taste add tests/fixtures/images/sample.avif --wait --json | jq -r .uid)
sips -g pixelWidth -g pixelHeight "$TASTE_HOME/$(dist/taste get $U --json | jq -r .assets.thumb)" | rg -o '\d+$' | sort -n | tail -1   # -> (n <= 640)
V=$(dist/taste add tests/fixtures/video/cuts.mp4 --wait --json | jq -r .uid); dist/taste get $V --json | jq '.assets.extra|length >= 2'   # -> true
G=$(dist/taste add tests/fixtures/images/gps.jpg --wait --json | jq -r .uid); exiftool -s3 -GPSLatitude "$TASTE_HOME/$(dist/taste get $G --json | jq -r .assets.thumb)" | wc -c   # -> 0
```

**M1-T6 Palette, light, mood, colour names** (DR-16). Files: `src/enrich/light.ts`, `src/enrich/stages/palette.ts`, `src/search/{color.ts,colornames.json}` (about 80 names incl. `dusty rose #c0868b`, `ochre`, `aubergine`, `sand`, `teal`, `lavender`), `tests/unit/light.test.ts`. Rules exactly as PRD 5.11, plus: if fewer than 2 mood words, append a brightness word (`dim` < 0.35, `soft` 0.35-0.7, `light` > 0.7), then a saturation word (`muted` < 0.35, `rich` otherwise). Asserted table:

| Fixture | mood includes | mood excludes | other |
|---|---|---|---|
| dusk-grain | warm, dusk, grainy | cool | temperature > 0.6; grain > cool-clean grain + 0.3 |
| cool-clean | cool | warm, grainy | |
| rose-flat | warm | grainy | palette_names includes `dusty rose` |
| night | night | bright | |
| bright-muted | bright | grainy, vivid | |
| vivid | vivid | muted | |
```
bun test tests/unit/light.test.ts                                              # -> 0 fail
```

**M1-T7 OCR, labels, big type** (DR-16, DR-20). Files: `src/enrich/stages/{ocr,labels}.ts`.
```
. scripts/sandbox.sh && U=$(dist/taste add tests/fixtures/images/text-menu.png --wait --json | jq -r .uid); dist/taste get $U --body | rg -ic 'grainy dusk menu'   # -> 1
W=$(dist/taste add tests/fixtures/images/wordmark.png --wait --json | jq -r .uid); dist/taste get $W --json | jq '.tags|index("wordmark") != null'   # -> true
```

**M1-T8 Vectors and `--like`** (DR-20). Files: `src/enrich/stages/vector.ts`, `src/search/vectors.ts`.
```
. scripts/sandbox.sh && for f in dusk-grain cool-clean rose-flat night vivid; do dist/taste add tests/fixtures/images/$f.png --wait >/dev/null; done
S=$(dist/taste add tests/fixtures/images/dusk-grain-small.png --wait --json | jq -r .uid); dist/taste search --like $S --json | jq -r '.results[0].title'   # -> dusk grain
```

**M1-T9 Tag merge** (DR-15, DR-17). Files: `src/enrich/stages/tags.ts`, `tests/unit/tags.test.ts`. Asserts: 20 candidates give 7; an owner-vocabulary term beats a 0.9 label; 6 leak strings rejected; on a synthetic 60-frame library a term present on 70% is rejected as runaway; owner tags never dropped; every auto tag has `tags_why`.
```
bun test tests/unit/tags.test.ts                                               # -> 0 fail
```

**M1-T10 Full ranking and why lines** (DR-20, DR-17). Files: `src/search/{rank,why}.ts`, `tests/unit/rank.test.ts`, `scripts/bench-search.ts`. Asserts over fixtures: "dusty rose card" ranks rose-flat first with why containing `palette near dusty rose`; "warm dusk" ranks dusk-grain first; "cool" ranks cool-clean first; a visual frame precedes a text frame of equal text score; absent components renormalise.
```
bun test tests/unit/rank.test.ts                                               # -> 0 fail
bun scripts/bench-search.ts --frames 5000                                      # -> search_p95_ms=<n> PASS (n < 150)
```

**M1-T11 Enrichment queue and retries** (DR-09, DR-26). Files: `src/enrich/queue.ts`, `tests/e2e/queue.test.ts`. Asserts: `TASTE_TEST_CRASH_AT=ocr` kills the run, the next run resumes at `ocr`; 3 attempts with backoff then `error:<reason>`, frame kept; bumping `enrich.version` reruns stages.
```
bun test tests/e2e/queue.test.ts                                               # -> 0 fail
```

**M1-T12 Network audit** (DR-13, P7). Files: `src/net/fetch.ts` (per-stage counter, `TASTE_NET=deny`), `src/events.ts`, `src/cli/commands/stats.ts`.
```
. scripts/sandbox.sh && export TASTE_NET=deny && for f in tests/fixtures/images/*.png tests/fixtures/audio/voice.m4a tests/fixtures/video/cuts.mp4; do dist/taste add "$f" --wait >/dev/null; done
dist/taste stats --json | jq .net_calls_total                                  # -> 0
dist/taste list --json --limit 100 | jq '[.items[]|select(.enrich.done != true)]|length'   # -> 0
rg -n 'fetch\(' src | rg -v '^src/net/fetch.ts' | wc -l                        # -> 0
```

**M1-T13 Seed data import and retrieval test** (DR-16, DR-20, URD-06, URD-21; spike S6). Files: `seeds/design-inspirations.notes.json`, `tests/fixtures/seed-queries.json`, `scripts/seed-test.ts`.
- Note map (owner's own words from DECISIONS.md): `Cosmos iOS 1.png`, `Cosmos iOS 118.png`: "Quiet white ground, imagery doing the talking, one bold grotesque wordmark." `PANTONE Studio Content 2 iPhone.png`, `PANTONE Studio Home iPhone.png`: "Large single-image cards, muted dusty rose, white heavy sans." `The Little Fox Tips iPhone.png`: "Grain, dusk light, soft polygon shapes, warm gradient." The three `Anchor * iPhone.png`: "Saturated purple gradient: loud, the thing to avoid." with owner tag `avoid`.
- `seed-test.ts --mode notes|bare` creates a fresh sandbox, records sha256 of every source file, runs `taste import ~/ai-projects/design-inspirations --from folder [--note-map seeds/design-inspirations.notes.json] --json` then `taste enrich --drain`, prints a rank table, and checks:
  - import: `imported=33`, `skipped=1` (`.DS_Store`), source hashes unchanged, all 33 `enrich.done: true`, the 3 AVIF frames have `thumb.jpg`, `-tb5eg9vuXLi_uox-optimized.mp4` has >= 1 keyframe.
  - Q1 "grainy dusk warm": expected `The Little Fox Tips iPhone.png`.
  - Q2 "dusty rose card": expected either PANTONE Studio file.
  - Q3 "bold grotesque wordmark": expected either Cosmos file.
  - OCR set: "favorite color is pink" -> `pool-guide-1-iphone.png`; "Volcan de Fuego" -> `WLPPR Content 2 iPhone.png`; "time to act is now" -> `Fabulous Guide 3 iPhone.png`; "spending power" -> `Zip iOS 41.png`; "import screenshots automatically" -> `pool-tutorial-7-iphone.png`.
  - notes PASS: Q1, Q2, Q3 each in top 5 (WARN if outside top 3); `PATCH.md` avoid line names an Anchor frame.
  - bare PASS: Q1 and Q2 in top 5; OCR set >= 4 of 5 in top 3; Q3 rank printed, informational (no local signal names a typeface; tolerance top 10, not gating).
```
bun scripts/seed-test.ts --mode notes                                          # -> last line: SEED notes PASS
bun scripts/seed-test.ts --mode bare                                           # -> last line: SEED bare PASS
```

## 5. M2 Daemon, HTTP API, capture confirmation

**M2-T1 Server, token, host and origin checks** (DR-26). Files: `src/daemon/{server,auth}.ts`, `src/daemon/routes/health.ts`, `src/cli/commands/daemon.ts`, `tests/e2e/auth.test.ts`.
```
. scripts/sandbox.sh && (dist/taste daemon run & echo $! > "$TASTE_STATE/pid"); sleep 1; T=$(cat "$TASTE_STATE/token"); B="http://127.0.0.1:$TASTE_PORT"
curl -s -o /dev/null -w '%{http_code}\n' "$B/api/clips"                                              # -> 401
curl -s -o /dev/null -w '%{http_code}\n' -H "Host: evil.example:$TASTE_PORT" -H "Authorization: Bearer $T" "$B/api/clips"   # -> 421
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $T" "$B/api/clips"               # -> 200
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "Authorization: Bearer $T" -H 'Content-Type: application/json' -d '{"kind":"text","text":"x"}' "$B/api/clips"   # -> 403
stat -f '%Lp' "$TASTE_STATE/token"; lsof -nP -iTCP:$TASTE_PORT -sTCP:LISTEN | rg -c '127\.0\.0\.1:'   # -> 600 / 1
kill $(cat "$TASTE_STATE/pid")
```

**M2-T2 launchd** (DR-26). Files: `src/daemon/launchd.ts`, `integrations/launchd/com.lightwell.daemon.plist.tmpl` (RunAtLoad, KeepAlive, `ProcessType Background`, `LowPriorityIO`, logs to `TASTE_LOGS`; `EnvironmentVariables` carries every `TASTE_*` variable set at install time).
```
. scripts/sandbox.sh && dist/taste daemon install --label $TASTE_DAEMON_LABEL --plist-dir "$TASTE_STATE/LaunchAgents" && sleep 2
curl -s "http://127.0.0.1:$TASTE_PORT/health" | jq -r .ok                                           # -> true
launchctl print gui/$(id -u)/$TASTE_DAEMON_LABEL | rg -c 'state = running'                          # -> 1
dist/taste daemon uninstall --label $TASTE_DAEMON_LABEL; launchctl print gui/$(id -u)/$TASTE_DAEMON_LABEL >/dev/null 2>&1 || echo gone   # -> gone
```

**M2-T3 API routes** (DR-17, DR-18, DR-20, DR-21, DR-33). Files: `src/daemon/routes/{clips,search,digest,sheets,feedback,strips,shelf,sweep,patch,assets,doctor}.ts`, `tests/e2e/api.test.ts`: one case per row of PRD 5.14 (status and shape), `GET /assets/../../etc/passwd` gives 400 or 404, list responses have no `total` key, PATCH writes the file.
```
bun test tests/e2e/api.test.ts                                                 # -> 0 fail
```

**M2-T4 Ingest latency and dedupe over HTTP** (DR-08, P2). Files: `scripts/bench-ingest.ts` (200 POSTs, 20 duplicates).
```
bun scripts/bench-ingest.ts --n 200                                            # -> ingest_p95_ms=<n> dup_ok=true PASS (n < 150)
```

**M2-T5 Watchers, external edits, race** (DR-10, DR-17, DR-03; risk A12). Files: `src/daemon/watch.ts`, `src/core/merge.ts`, `tests/e2e/watch.test.ts`. Asserts: an external write to `note:` shows in `GET /api/clips/:uid` within 2 s; a file dropped in `inbox/` becomes a frame within 3 s and leaves the inbox; 100 interleaved owner file writes and daemon re-merges lose 0 owner values.
```
bun test tests/e2e/watch.test.ts                                               # -> 0 fail
```

**M2-T6 Retry queue and failed state** (DR-09). Files: `src/core/queue.ts`, `tests/e2e/retry.test.ts`. Asserts: with `assets/` at mode 500, `taste add` exits 1, prints `not kept, retrying`, writes the payload to `state/queue/`; after mode 700 the daemon ingests it within 35 s; a frame whose stages all error has `state: failed` and appears in `taste list --state failed`.
```
bun test tests/e2e/retry.test.ts                                               # -> 0 fail
```

**M2-T7 Capture confirmation contract** (DR-08). Files: `src/core/mark.ts`. `taste add` and `POST /api/clips` return `mark: {label: "kept · Fresh", ledge: "fresh", thumb_data_url}`; the thumb is a 96 px desaturated JPEG from `sips -Z 96` when the capture holds pixels, else `null` (client draws the grey frame).
```
. scripts/sandbox.sh && dist/taste add tests/fixtures/images/dusk-grain.png --json | jq -r '.mark.label, (.mark.thumb_data_url|length < 33000)'   # -> kept · Fresh / true
dist/taste add --text "a line" --json | jq -r .mark.thumb_data_url                # -> null
bun scripts/bench-add.ts --n 30                                                   # -> add_p95_ms=<n> PASS (n < 300)
```

**M2-T8 Contact sheet engine** (DR-28, DR-30). Files: `src/digest/{query,sheet}.ts`, `src/core/sheets.ts`, `src/cli/commands/digest.ts`, `tests/unit/sheet.test.ts`, `tests/golden/sheet-5.txt`, `scripts/make-demo-library.ts` (`--n` frames with synthetic palette, mood, tags, 3 pinned strips; writes files then reindexes), `scripts/bench-digest.ts`. Test: golden output byte-equal; 300 fuzzed libraries with 120-char titles stay `< 8000` chars; every frame line matches `^\d\. [^|]+ \| [a-z]+ \| [^|]* \| [^|]* \| [^|]* \| /[^|]+\.md \| (/[^|]+|no image)$`; fields never contain `|`, `<`, `>`; OCR text never appears; fewer than 3 matches fill from pinned strips with why `general taste`.
```
bun test tests/unit/sheet.test.ts                                              # -> 0 fail
bun scripts/bench-digest.ts --frames 500 --n 50                                # -> digest_daemon_p95_ms=<a> digest_fallback_p95_ms=<b> PASS (a < 250, b < 700)
```

**M2-T9 Shelf and sweep selection** (DR-21). Files: `src/core/resurface.ts`, `tests/unit/resurface.test.ts` (injected clock): shelf returns a developed frame not opened for >= 14 days and not the previous day's; sweep returns <= 10, only on `sweep_weekday`, not within 6 days of the last; `let-go/` purge after the retention setting (default 30 days).
```
bun test tests/unit/resurface.test.ts                                          # -> 0 fail
```

**M2-T10 Strip cutting and PATCH.md** (DR-18, DR-19, DR-34). Files: `src/core/{strips,patch}.ts`, `tests/unit/strips.test.ts`: 3 planted 5-frame clusters give 3 auto strips with the expected two-term titles; a pinned strip keeps a member that loses its tag; PATCH.md `avoid` lists frames tagged `avoid`; the owner section survives regeneration byte-identical.
```
bun test tests/unit/strips.test.ts                                             # -> 0 fail
```

## 6. M3 Web app (no build step, served by the daemon)

UI tests use `playwright-core` with `/Applications/Google Chrome.app` headless and a sandbox daemon started by `tests/ui/_harness.mjs` over `make-demo-library.ts --n 120` plus the M1 fixtures.

**M3-T0 Design inputs** (DR-23). Files: `app/tokens.css`, `scripts/tokens-check.ts`. If `ux-steps/step-7-visual.md` no longer contains `run this step to fill in`, copy its token table verbatim and follow Step 6 Phase B; otherwise use PRD Section 7 placeholders and log that in DECISIONS.md.
```
rg -il 'space grotesk|instrument serif|geist|syne|fraunces|\binter\b|dm sans|satoshi' app/; echo $?   # -> 1
bun scripts/tokens-check.ts                                                    # -> tokens PASS source=step-7 (or source=placeholder)
```

**M3-T1 Shell, router, auth** (DR-22, DR-26). Files: `app/{index.html,app.js,router.js,api.js,base.css}`, `tests/ui/_harness.mjs`, `tests/ui/shell.test.mjs`: no cookie gives the 401 page naming `taste open`; `/auth?t=` lands on `[data-view=table]`; CSP header equals PRD 8; no request leaves 127.0.0.1.
```
node --test tests/ui/shell.test.mjs                                            # -> # fail 0
```

**M3-T2 Table** (DR-19, DR-20, DR-21, DR-23, DR-24). Files: `app/views/table.js`, `app/components/{frame,ledge,dials,shelf}.js`, `tests/ui/table.test.mjs`: no text matches `/\b\d+\s*(new|unread|items?|frames?|left)\b/i`; no element whose class or role contains `badge`; `[data-state=latent]` has computed filter containing `grayscale(1)` and no visible label; pinned ledge order identical over 3 reloads; temperature dial at 0 sets warm frames to opacity <= 0.3 within 150 ms and removes none; shelf shows note and source line.
```
node --test tests/ui/table.test.mjs                                            # -> # fail 0
```

**M3-T3 Loupe** (DR-13, DR-14, DR-17, DR-24). Files: `app/views/loupe.js`, `app/components/{tags,palette,note}.js`, `tests/ui/loupe.test.mjs`: a note edit reaches the file within 1 s; an 8th owner tag shows an inline refusal; "get full media" requires a confirm showing the rights note; `[data-cloud-mark]` reads "processed on this Mac"; opening records `seen.opened` and `seen.last_opened` on disk and never changes `state`; every swatch shows its hex as text.
```
node --test tests/ui/loupe.test.mjs                                            # -> # fail 0
```

**M3-T4 Deep** (DR-20, DR-23). Files: `app/views/deep.js`, `tests/ui/deep.test.mjs`: "dusk" puts a visual frame first; no total count text; page 2 loads on scroll; Enter opens the Loupe.
```
node --test tests/ui/deep.test.mjs                                             # -> # fail 0
```

**M3-T5 Sheets** (DR-30, DR-33, DR-34). Files: `app/views/sheets.js`, `tests/ui/sheets.test.mjs`: a sheet from `taste digest --for "warm poster" --save` shows its stamp line exactly; "used" writes `used: 1` into the frame file; the patch footer renders.
```
node --test tests/ui/sheets.test.mjs                                           # -> # fail 0
```

**M3-T6 Sweep** (DR-21). Files: `app/views/sweep.js`, `tests/ui/sweep.test.mjs`: <= 10 cards; let go moves frame and assets to `let-go/<id>/`; undo within 10 s restores; regroup opens the group picker; keep writes `sweep.decision: keep`.
```
node --test tests/ui/sweep.test.mjs                                            # -> # fail 0
```

**M3-T7 Strips** (DR-17, DR-18, DR-19, DR-24). Files: `app/views/strip.js`, `app/components/fixer.js`, `tests/ui/strip.test.mjs`: focus or hover on a ledge title shows the fixer note; edits write `strips/<slug>.md`; pin sets `pinned: true`; the move-up button changes `order` and the Table follows after reload.
```
node --test tests/ui/strip.test.mjs                                            # -> # fail 0
```

**M3-T8 Accessibility and motion** (PRD 9, DR-23). Files: `tests/ui/a11y.test.mjs`: axe-core on Table, Loupe, Deep, Sheets, Sweep reports 0 serious or critical; keyboard path `/`, type, Enter, ArrowRight, Enter opens a Loupe, Esc returns; with `reducedMotion: 'reduce'` no element has a transition duration > 0.
```
node --test tests/ui/a11y.test.mjs                                             # -> # fail 0
```

**M3-T9 Strip export page** (DR-25). Files: `src/core/export-html.ts`.
```
. scripts/sandbox.sh && bun scripts/make-demo-library.ts --n 30 >/dev/null && dist/taste export --strip "$(dist/taste list --json | jq -r '[.items[].strips[]][0]')" --html --out "$TASTE_STATE/page"
rg -c '<(script|link)[^>]+(src|href)="https?://' "$TASTE_STATE/page/index.html"; echo $?   # -> 1
```

**M3-T10 Setup page and performance** (T-05, DR-22). Files: `app/views/setup.js`, `tests/ui/perf.test.mjs`: with 1,000 demo frames the Table's first-contentful-paint is < 1,000 ms; Setup shows doctor results and opens automatically on first run only.
```
node --test tests/ui/perf.test.mjs                                             # -> # fail 0
```

## 7. M4 Claude Code integration

**M4-T1 Design gate** (DR-27; spike S8). Files: `src/digest/{gate,lexicon}.ts`, `tests/fixtures/prompts.jsonl` (60 labelled: 30 design such as "make the onboarding screen feel calmer", 30 non-design such as "fix the failing sql migration"), `tests/unit/gate.test.ts`, `scripts/gate-real-prompts.ts` (counts only over user prompts in `~/.claude/projects/**/*.jsonl`; stores no text).
```
bun test tests/unit/gate.test.ts                                               # -> gate recall=<r> fpr=<f> (r >= 0.95, f <= 0.15), 0 fail
bun scripts/gate-real-prompts.ts                                               # -> fire_rate=<x> PASS (0.05 <= x <= 0.45, else WARN)
```

**M4-T2 Hook commands** (DR-27, DR-28, DR-30). Files: `src/hooks/{common,claude}.ts`, `tests/e2e/hook-claude.test.ts`, `scripts/bench-hook.ts`.
```
. scripts/sandbox.sh && bun scripts/make-demo-library.ts --n 60 >/dev/null
echo '{"hook_event_name":"UserPromptSubmit","prompt":"design a warm landing page hero for the beat tape","session_id":"t1","cwd":"/tmp"}' | dist/taste hook claude-prompt | jq -r '.systemMessage, (.hookSpecificOutput.additionalContext|split("\n")[0]), (.hookSpecificOutput.additionalContext|length < 8000)'
# -> Lightwell: 5 references, run `taste why` / Lightwell: 5 references, run `taste why` / true
echo '{"hook_event_name":"UserPromptSubmit","prompt":"fix the failing sql migration in the users table","session_id":"t1","cwd":"/tmp"}' | dist/taste hook claude-prompt | wc -c   # -> 0
echo 'not json' | dist/taste hook claude-prompt; echo "exit=$?"                # -> exit=0
TASTE_STATE=/nonexistent dist/taste hook claude-prompt < tests/fixtures/hook-design.json; echo "exit=$?"   # -> exit=0
mkdir -p "$TASTE_STATE/ui" && touch "$TASTE_STATE/ui/app.css" && printf '{"hook_event_name":"SessionStart","source":"startup","session_id":"t2","cwd":"%s"}' "$TASTE_STATE/ui" | dist/taste hook claude-session | jq -r '.hookSpecificOutput.additionalContext|startswith("Lightwell:")'   # -> true
bun scripts/bench-hook.ts --n 50                                               # -> hook_p95_ms_up=<a> hook_p95_ms_down=<b> PASS (a, b < 1000)
```

**M4-T3 `taste why`** (DR-30, URD-26). Files: `src/cli/commands/why.ts`. After the design hook above:
```
dist/taste why | head -1                                                       # -> Lightwell: 5 references, run `taste why`
dist/taste why --json | jq -r '.harness, (.frames|length)'                     # -> claude-code / 5
ls "$TASTE_HOME"/sheets/*/*.md | wc -l                                          # -> (n >= 1)
```

**M4-T4 MCP server** (DR-29). Files: `src/mcp/{server,text}.ts` (PRD 5.16 text verbatim), `tests/e2e/mcp-client.ts` (spawns `dist/taste mcp`, initialize, tools/list, two calls, unknown id).
```
. scripts/sandbox.sh && bun scripts/make-demo-library.ts --n 60 >/dev/null && bun tests/e2e/mcp-client.ts
# -> init_ms=<n> (n < 1000) / tools=get_reference,search_references / desc_max=<n> (n < 2048) / instructions=491 / search_ok=true chars=<n> (n < 20000) / get_ok=true / unknown_isError=true / MCP PASS
```
Run once more with no daemon: last line `MCP PASS`.

**M4-T5 Skill file** (DR-27). Files: `templates/skill/SKILL.md` (PRD 5.17 verbatim), `src/install/skill.ts`, `scripts/skill-lint.ts`.
```
. scripts/sandbox.sh && dist/taste install claude --home "$FAKE_HOME" --mcp-mode direct >/dev/null && bun scripts/skill-lint.ts "$FAKE_HOME/.claude/skills/lightwell/SKILL.md"
# -> name=lightwell desc_chars=492 PASS  (desc < 1536; name matches ^[a-z0-9-]{1,64}$)
```

**M4-T6 Installer: merge, MCP, backups, reversal** (DR-27, DR-29, T-05). Files: `src/install/{claude,merge-json,backup,manifest}.ts`, `tests/fixtures/home/.claude/settings.json` (foreign UserPromptSubmit and SessionStart hooks, permissions, env), `tests/e2e/install-claude.test.ts`.
```
. scripts/sandbox.sh && cp -R tests/fixtures/home/. "$FAKE_HOME/" && jq -S . "$FAKE_HOME/.claude/settings.json" > "$TASTE_STATE/before.json"
dist/taste install claude --home "$FAKE_HOME" --mcp-mode direct && dist/taste install claude --home "$FAKE_HOME" --mcp-mode direct
jq '[.hooks.UserPromptSubmit[].hooks[]|select(.command|test(" hook claude-prompt$"))]|length' "$FAKE_HOME/.claude/settings.json"   # -> 1
jq -r '.mcpServers.lightwell.args[0]' "$FAKE_HOME/.claude.json"                # -> mcp
dist/taste uninstall claude --home "$FAKE_HOME" && jq -S . "$FAKE_HOME/.claude/settings.json" | diff - "$TASTE_STATE/before.json" && echo reverted   # -> reverted
dist/taste install claude --home "$FAKE_HOME" --dry-run | rg -c '^\+\+\+ '      # -> (n >= 1), and the test asserts no file mtime changed
```

**M4-T7 Live Claude Code smoke** (DR-27, DR-30; risk A4). Files: `scripts/live-claude.sh`: backs up `~/.claude/settings.json` and `~/.claude.json`, runs `taste install claude`, creates a temp dir with `poster.css`, runs `TASTE_HOME=<sandbox> claude -p "Design a warm poster for a beat tape. First quote, exactly, the first line of any Lightwell context you were given." --output-format stream-json --verbose --debug-file <log>`, checks the log for the hook command, the reply for the stamp, the stream for the `systemMessage`, and `claude mcp get lightwell`, then uninstalls and diffs the backups unless `--keep`.
```
scripts/live-claude.sh                                                         # -> live: hook_ran=true stamp_in_reply=true system_message_seen=true mcp_connected=true restored=true PASS
```

**M4-T8 Harness feedback in ranking** (DR-33). Files: `src/search/rank.ts` (feedback term), `tests/e2e/feedback.test.ts`: `taste feedback <uid> used --sheet <id>` sets `feedback.used: 1`; two `not-this` marks move that frame out of the top 5 for the same digest prompt.
```
bun test tests/e2e/feedback.test.ts                                            # -> 0 fail
```

## 8. M5 Other harnesses

**M5-T1 AGENTS.md block** (DR-31, DR-32). Files: `src/install/agents-md.ts`, `templates/agents-block.md` (PRD 5.18 verbatim), `tests/fixtures/projects/{none,claude-noimport,claude-import}/`, `tests/e2e/agents-md.test.ts`: insert; reinstall leaves exactly one `lightwell:start`; uninstall restores the original bytes; `@AGENTS.md` appended once, only when CLAUDE.md exists without it; `{lib}` substituted.
```
bun test tests/e2e/agents-md.test.ts                                           # -> 0 fail
```

**M5-T2 Codex** (DR-31; spike S9). Files: `src/install/codex.ts`, `src/hooks/codex.ts`, `tests/fixtures/home/.codex/{hooks.json,config.toml}`, `tests/e2e/install-codex.test.ts`, `scripts/live-codex.sh` (backup, install into real `~/.codex`, `codex exec` a design prompt asking for the first Lightwell line, check, uninstall, diff).
```
bun test tests/e2e/install-codex.test.ts                                       # -> 0 fail (hooks.json +1 entry per event, foreign hooks intact, Bun.TOML.parse(config).mcp_servers.lightwell.args[0] == "mcp", uninstall byte-identical)
scripts/live-codex.sh                                                          # -> live-codex: hook_ran=<b> context_seen=<b> trust_required=<b> restored=true; PASS needs hook_ran and context_seen
```
If `trust_required=true`, the installer prints the one-time trust step and doctor reports `codex: installed, hooks need trust`.

**M5-T3 Gemini CLI, file shape only** (DR-31). Files: `src/install/gemini.ts`, `src/hooks/gemini.ts`, `tests/e2e/install-gemini.test.ts`.
```
. scripts/sandbox.sh && dist/taste install gemini --home "$FAKE_HOME" >/dev/null && jq -r '.mcpServers.lightwell.args[0], (.hooks.BeforeAgent[0].hooks[0].command|test("hook gemini-before-agent$"))' "$FAKE_HOME/.gemini/settings.json"   # -> mcp / true
bun test tests/e2e/install-gemini.test.ts                                      # -> 0 fail (foreign keys kept, uninstall reverts, doctor status installed-unverified)
```

**M5-T4 Cursor, file shape only** (DR-31). Files: `src/install/cursor.ts`, `src/hooks/cursor.ts`.
```
. scripts/sandbox.sh && bun scripts/make-demo-library.ts --n 30 >/dev/null && dist/taste install cursor --home "$FAKE_HOME" >/dev/null
jq -r '.version, (.hooks.sessionStart[0].command|test("hook cursor-session$"))' "$FAKE_HOME/.cursor/hooks.json"   # -> 1 / true
mkdir -p "$TASTE_STATE/ui" && touch "$TASTE_STATE/ui/app.css" && printf '{"cwd":"%s"}' "$TASTE_STATE/ui" | dist/taste hook cursor-session | jq -r '.additional_context|startswith("Lightwell:")'   # -> true
```

**M5-T5 install all, uninstall all, doctor** (DR-31, T-05).
```
. scripts/sandbox.sh && cp -R tests/fixtures/home/. "$FAKE_HOME/" && mkdir -p "$TASTE_STATE/proj" && dist/taste install all --home "$FAKE_HOME" --mcp-mode direct --project "$TASTE_STATE/proj" >/dev/null
dist/taste doctor --json --home "$FAKE_HOME" | jq -r '[.integrations[].status]|unique|join(",")'   # -> installed,installed-unverified
dist/taste uninstall all --home "$FAKE_HOME" >/dev/null; rg -il lightwell "$FAKE_HOME" "$TASTE_STATE/proj"; echo $?   # -> 1
```

## 9. M6 Capture clients

Note (2026-12-24): the setup overhaul of 2026-10-11 replaced `Lightwell Agent.app`, `scripts/build-agent.sh` and `--screenshot-inbox` with `Lightwell.app` and `scripts/build-app.sh`. The tasks below record what was planned and built. See `HANDOFF.md`.

**M6-T1 Native messaging host** (DR-02, DR-26). Files: `src/native-host/host.ts`, `integrations/chrome/taste-native-host.sh`, `tests/e2e/native-host.test.ts`: length-prefixed (4-byte little-endian) page message to `dist/taste native-host chrome-extension://<id>/` gets `{"ok":true}` within 1,000 ms and a frame with `captured_via: extension`; another origin gets `{"ok":false,"error":"origin"}` and no frame; a 3 MB `shot_b64` is accepted; replies stay < 1 MB.
```
bun test tests/e2e/native-host.test.ts                                         # -> 0 fail
```

**M6-T2 Chrome MV3 extension** (DR-02, DR-08). Files: `extension/manifest.json` (with `key`), `extension/background.js` (exports `keepPage`, `keepContext` on `self`), `extension/lib/{message,mark}.js`, `extension/icons/`, `scripts/manifest-lint.ts`, `tests/unit/ext-message.test.ts` (message builder for 5 contexts; text capped at 20,000 chars).
```
bun scripts/manifest-lint.ts extension/manifest.json                            # -> MV3 PASS permissions=activeTab,contextMenus,nativeMessaging,scripting host_permissions=0 suggested_keys=1
bun test tests/unit/ext-message.test.ts                                        # -> 0 fail
```

**M6-T3 Chrome installer and extension id** (DR-02). Files: `src/install/chrome.ts` (id = first 32 hex chars of sha256(DER public key) mapped 0-f to a-p).
```
. scripts/sandbox.sh && dist/taste install chrome --home "$FAKE_HOME" --json | jq -r '.extension_id == .computed_from_key'   # -> true
M="$FAKE_HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.lightwell.taste.json"; jq -r '.allowed_origins[0]|test("^chrome-extension://[a-p]{32}/$")' "$M"; test -x "$(jq -r .path "$M")" && echo exec   # -> true / exec
```

**M6-T4 Extension end to end in Chromium** (DR-02, DR-08; spike S10). Files: `tests/ui/extension.test.mjs`. One-time `bunx playwright install chromium`; persistent context with `--disable-extensions-except` and `--load-extension`; host manifest written to `<profile>/NativeMessagingHosts/`; local fixture page; `keepPage` invoked through `serviceWorker.evaluate`. Asserts: frame within 1,000 ms with the page URL; `[role=status]` "kept · Fresh" visible within 300 ms of the host reply; a keep issued after 35 s idle (worker terminated) still lands.
```
node --test tests/ui/extension.test.mjs                                        # -> # fail 0
```

**M6-T5 Lightwell Agent hotkey app** (DR-01, DR-07, DR-08, DR-09). Files: `swift/agent/{main,Hotkeys,Capture,Mark}.swift`, `swift/agent/Info.plist` (`LSUIElement`), `scripts/build-agent.sh` (bundle, `codesign -s -`), `integrations/launchd/com.lightwell.agent.plist.tmpl`, `src/install/hotkey.ts`. The agent finds `taste` via `TASTE_BIN`, then `~/.local/bin/taste`, then PATH, and passes its environment through.
```
scripts/build-agent.sh && A="dist/Lightwell Agent.app/Contents/MacOS/lightwell-agent"
"$A" --self-test                                                               # -> hotkey ctrl+cmd+k registered status=0
. scripts/sandbox.sh && "$A" --simulate capture-region --file tests/fixtures/images/dusk-grain.png | jq -r '.kept, (.mark_ms < 300)'   # -> true / true
dist/taste list --json | jq -r '.items[0].captured_via'                        # -> hotkey
TASTE_TEST_FAIL_ADD=1 "$A" --simulate capture-region --file tests/fixtures/images/night.png | jq -r .mark   # -> not kept, retrying
nm -u "$A" | rg -c 'AXIsProcessTrusted|AXUIElement|CGEventTapCreate|CGPreflightScreenCaptureAccess|CGRequestScreenCaptureAccess|SCShareableContent|CGWindowListCreateImage|NSAppleScript' || echo 0   # -> 0
codesign -dv "dist/Lightwell Agent.app" 2>&1 | rg -c 'Signature=adhoc'         # -> 1
```

**M6-T6 Raycast and Finder** (DR-06). Files: `integrations/raycast/keep-in-lightwell.sh`, `integrations/macos/Keep in Lightwell.workflow/Contents/{Info.plist,document.wflow}`, `src/install/{raycast,finder}.ts` (`--bake-env` writes sandbox env into the workflow script for tests).
```
. scripts/sandbox.sh && bash integrations/raycast/keep-in-lightwell.sh "warm dusk idea from raycast"   # -> kept · Fresh
dist/taste list --json | jq -r '.items[0].captured_via'                        # -> raycast
plutil -lint "integrations/macos/Keep in Lightwell.workflow/Contents/document.wflow" | rg -c ': OK$'   # -> 1
dist/taste install finder --home "$FAKE_HOME" --bake-env && automator -i tests/fixtures/images/rose-flat.png "$FAKE_HOME/Library/Services/Keep in Lightwell.workflow" >/dev/null && dist/taste list --json | jq -r '.items[0].captured_via'   # -> finder
```

**M6-T7 System-screenshot inbox fallback** (DR-01; fallback for A1). Files: `src/install/hotkey.ts` (`--screenshot-inbox`: sets the screenshot save location to `<lib>/inbox`, restores the old value on uninstall; `TASTE_DEFAULTS_DOMAIN` overrides the domain in tests).
```
. scripts/sandbox.sh && export TASTE_DEFAULTS_DOMAIN=com.lightwell.test.screencapture && defaults write $TASTE_DEFAULTS_DOMAIN location /tmp/old
dist/taste install hotkey --screenshot-inbox --home "$FAKE_HOME" >/dev/null && defaults read $TASTE_DEFAULTS_DOMAIN location   # -> $TASTE_HOME/inbox
dist/taste uninstall hotkey --home "$FAKE_HOME" >/dev/null && defaults read $TASTE_DEFAULTS_DOMAIN location   # -> /tmp/old
```

## 10. M7 Voice, phone, importers, seed library

**M7-T1 On-device transcription** (DR-05, DR-13; spike S2 decides the API). Files: `swift/vision/Transcribe.swift` (`SpeechAnalyzer`/`SpeechTranscriber` on macOS 26 if S2 shows it needs no authorization, else `SFSpeechRecognizer` with `requiresOnDeviceRecognition = true`).
```
dist/lightwell-vision transcribe tests/fixtures/audio/voice.m4a | jq -r '(.text|ascii_downcase|contains("dusk light")), .on_device'   # -> true / true
```
`{"error":"speech-unavailable"}` with exit 5 is a Gate C FAIL but must never crash the pipeline (stage `skip:speech-unavailable`).

**M7-T2 Voice frames** (DR-05, URD-06).
```
. scripts/sandbox.sh && U=$(dist/taste add tests/fixtures/audio/voice.m4a --wait --json | jq -r .uid)
dist/taste get $U --json | jq -r '.type|test("^(audio|voice)$")'; dist/taste get $U --body | rg -ic 'dusk light'   # -> true / 1
dist/taste search "dusk light game menu" --json | jq -r '.results[0].uid == "'$U'"'   # -> true
```

**M7-T3 Phone inbox watcher** (DR-04; risk A10). Files: `src/daemon/phone-inbox.ts`, `tests/e2e/phone-inbox.test.ts` with `TASTE_PHONE_INBOX=$TASTE_STATE/phone`: image plus sidecar becomes a frame within 6 s with `captured_via: phone` and the sidecar note; a file appended over 3 s is ingested once; `x.png.icloud` calls the injected `brctl download` runner and is not ingested itself; processed files are removed.
```
bun test tests/e2e/phone-inbox.test.ts                                         # -> 0 fail
dist/taste doctor --json | jq -r '.phone_inbox.status|test("^(ok|missing|blocked)$")'   # -> true
```

**M7-T4 iOS Shortcut recipe** (DR-04). Files: `integrations/ios/README.md` (numbered actions: Receive URLs, Text, Images, Media, Safari web pages from Share Sheet; Save File to iCloud Drive `Lightwell Inbox` with Ask Where to Save off; Dictionary to sidecar JSON; Show Notification off), `integrations/ios/sidecar.schema.json`, `scripts/recipe-lint.ts`.
```
bun scripts/recipe-lint.ts integrations/ios/README.md                          # -> recipe PASS inputs=URLs,Text,Images,Media,Safari web pages
```

**M7-T5 Raindrop and Pocket CSV importers** (DR-12). Files: `src/core/import/{raindrop,pocket}.ts`, `tests/fixtures/import/{raindrop.csv,pocket.csv}` (5 rows each, tags and notes).
```
. scripts/sandbox.sh && TASTE_NET=deny dist/taste import tests/fixtures/import/raindrop.csv --from raindrop-csv --json | jq -r '.imported'   # -> 5
dist/taste list --json | jq -r '[.items[]|select(.enrich.stages.meta == "skip:net-denied")]|length'   # -> 5
```

**M7-T6 Seed the real library** (F-37). Files: `scripts/seed-real.sh`: installs the daemon (real label), imports `~/ai-projects/design-inspirations` into `~/Taste` with the note map, drains enrichment, runs the M1-T13 checks against `~/Taste`, verifies source hashes.
```
scripts/seed-real.sh                                                           # -> seed-real: frames=33 doctor=0 source_unchanged=true SEED notes PASS
```

## 11. Verification plan

An independent verifier agent (not the builder, no source edits) runs each gate from a clean checkout after `scripts/build.sh && scripts/build-swift.sh && scripts/build-app.sh`, and writes `ux-steps/verification/build-gate-<a|b|c>.md` with one row per check (PASS, FAIL, SKIP with reason). `scripts/gate-<x>.sh` prints `CHECK <id> PASS|FAIL|SKIP <detail>` per line and `GATE <X> PASS` only with zero FAIL. A FAIL blocks the next milestones; SKIP is allowed only where stated.

**Gate A (after M0-M2)**
| Check | Source |
|---|---|
| A1 `bun test` all green; `bun scripts/dr-audit.ts --through M2` missing=0 for Must DRs | M0-T13 |
| A2 add, dedupe, latency; reindex equality; INDEX.md stable and regex-valid; round-trip `diff=0` | M0-T6..T11 |
| A3 doctor exit 6 on a corrupted frame | M0-T12 |
| A4 degradation with stripped PATH, then `--enrich-missing` recovery | M1-T3 |
| A5 fixture light and mood table; OCR, wordmark, `--like`; tag cap and guards; ranking unit tests; search p95 | M1-T5..T10 |
| A6 network audit: 0 calls, all enriched, no stray `fetch(` | M1-T12 |
| A7 seed retrieval: `SEED notes PASS` and `SEED bare PASS` | M1-T13 |
| A8 daemon 401/421/403/200, token mode 600, loopback only; launchd test label up and gone | M2-T1, T2 |
| A9 ingest p95 and dedupe; watcher race 0 lost; retry queue and failed state | M2-T4..T6 |
| A10 sheet golden, fuzz cap, digest p95 | M2-T8 |
Verifier's own checks: (i) open the `thumb.jpg` of 6 random seed frames, compare with their `palette` and `mood`, record disagreements (informational); (ii) `rg -c '/Users/' "$TASTE_HOME"/frames` gives 0 (frontmatter paths are library-relative); (iii) `find "$TASTE_HOME" -name '*.sqlite*'` is empty; (iv) a 60 s concurrency soak (daemon worker plus 3 CLI writers plus 20 hook readers) logs 0 `SQLITE_BUSY` errors (risk A8).

**Gate B (after M3-M4)**
| Check | Source |
|---|---|
| B1 `node --test tests/ui/` (except extension) `# fail 0`; axe 0 serious or critical | M3-T1..T10 |
| B2 no counts or badges; banned fonts absent; tokens source logged | M3-T0, T2 |
| B3 Loupe edits reach files; Sheets feedback reaches files; sweep let-go and undo | M3-T3, T5, T6 |
| B4 gate recall and FPR; real-prompt fire rate (WARN allowed) | M4-T1 |
| B5 hook outputs, stamp, silence on non-design, fail-open, latency | M4-T2 |
| B6 `taste why` equals last sheet | M4-T3 |
| B7 MCP client PASS with daemon up and down | M4-T4 |
| B8 skill lint; installer idempotent and reversible on FAKE_HOME | M4-T5, T6 |
| B9 `scripts/live-claude.sh` PASS with `restored=true` | M4-T7 |
| B10 `dr-audit --through M4` missing=0 | M0-T13 |
Verifier's own checks: (i) for 3 sheets, every path exists and every hex appears in its frame file; (ii) Playwright screenshots of Table and Loupe, viewed by the verifier against DR-23 and the Step 4 sketches (imagery leads, no counts, latent frames matte); findings recorded, judgment items are not FAILs; (iii) `diff` of `~/.claude/settings.json` against the pre-gate backup is empty.

**Gate C (after M5-M7)**
| Check | Source |
|---|---|
| C1 AGENTS.md block tests | M5-T1 |
| C2 Codex file tests; `live-codex.sh` (hook_ran and context_seen, or `trust_required=true` documented) | M5-T2 |
| C3 Gemini and Cursor file shape; status `installed-unverified` (expected, not a FAIL) | M5-T3, T4 |
| C4 install all then uninstall all leaves no residue | M5-T5 |
| C5 native host round trip and origin rejection; manifest lint; extension E2E in Chromium | M6-T1..T4 |
| C6 agent self-test, simulate, failure mark, symbol audit, ad-hoc signature; screenshot-inbox fallback | M6-T5, T7 |
| C7 Raycast and Finder automator runs | M6-T6 |
| C8 transcription and voice retrieval | M7-T1, T2 |
| C9 phone inbox tests; doctor phone status | M7-T3 |
| C10 recipe lint; CSV importers | M7-T4, T5 |
| C11 `seed-real.sh` PASS; `taste doctor` on the real install exits 0 | M7-T6 |
| C12 `dr-audit --through M7`: every Must and Should DR covered or listed in PRD 4.1 | M0-T13 |
Verifier's own checks: (i) copy the real `~/.claude/settings.json`, `~/.claude.json` and `~/.codex/hooks.json` into a FAKE_HOME, install all, uninstall all, `diff` against the copies is empty; (ii) `taste stats --json` snapshot attached to the report. Owner-pending items, recorded as PENDING not FAIL: S1 region drag on the real hotkey, unpacked load in branded Chrome, one real phone share.

**Feature-gap audit method.** `scripts/dr-map.json` maps every DR to its F-id, milestone and MoSCoW (PRD 4). `scripts/dr-audit.ts --through <M>` scans `tests/**` and `scripts/gate-*.sh` for `@dr DR-xx` tags on passing tests and prints `covered`, `missing` and `deviated` (PRD 4.1) per DR; it exits 6 when a Must DR due by that milestone has no passing test.

## 12. Highest-risk assumptions, tested first

| # | Assumption | First test (when) | If false |
|---|---|---|---|
| A1 | `screencapture -i` launched by an ad-hoc-signed agent captures other apps' windows on macOS 26 without a Screen Recording dialog | S1, before M0 ends: `scripts/spikes/s1-region.sh` builds a 30-line agent, launches it via `open`, prints `CGPreflightScreenCaptureAccess` and the pixel variance of a capture over a Chrome window; the one human step is a single region drag; result logged in DECISIONS.md | Ship M6-T7 (system screenshot saved to `inbox/`, zero dialogs) as the default hotkey path |
| A2 | On-device speech transcription works from a CLI spawned by the launchd daemon, with an embedded Info.plist, without crashing or needing network | S2, in M1 week: `lightwell-vision transcribe voice.m4a` run from the shell and from a temporary launchd job; record exit code, text, and whether a dialog appeared, for both `SpeechTranscriber` and `SFSpeechRecognizer` | Transcribe inside Lightwell Agent.app (has its own bundle and usage string) via a local request; else `skip:speech-unavailable` with the audio kept |
| A3 | Deterministic local enrichment (palette, light, OCR, labels, NLEmbedding) meets the seed tolerances with no local LLM | S6 = M1-T13, before M2 starts | Up to 3 logged tuning rounds; then owner chooses: cloud tier on for seed frames, or accept notes-first retrieval |
| A4 | Claude Code 2.1.284 sends `additionalContext` from both hooks to the model and shows `systemMessage` to the owner | S3, M0 day 1: temp project with `.claude/settings.local.json` hook printing a code word in `additionalContext` and `Lightwell: spike` in `systemMessage`; `claude -p --output-format stream-json --verbose` must return the code word and contain the message | Plain stdout for context, and the stamp printed by the model on request via the skill (weaker DR-30) |
| A5 | A keyword gate reaches >= 95% recall and <= 15% false positives on the owner's real prompts | S8 = M4-T1 fire-rate scan of real history, then 60 sampled real prompts labelled by the verifier agent | Add a cheap second stage: NLEmbedding similarity to 20 design exemplars, still local, still < 50 ms |
| A6 | Compiled bun binary plus SQLite open keeps the hook under 1 s p95 on this M1 | S4, M0 day 1: 50 cold runs of `dist/taste version` and of a stub hook opening a 5,000-row db; p95 < 150 ms | Keep a daemon-only fast path and a tiny static digest cache file refreshed on every reindex |
| A7 | Vision OCR, classify, feature print and NLEmbedding are available offline and < 1.5 s per image | S5 = M1-T1 bench over the 33 seeds | Drop classify or feature print from the default path; queue them at idle |
| A8 | bun:sqlite in WAL mode serves daemon, CLI writers and hook readers concurrently without surfaced `SQLITE_BUSY` | S7, M2 start: 60 s soak (Gate A check iv) | Single-writer through the daemon; CLI writes files only and notifies |
| A9 | Codex runs `~/.codex/hooks.json` hooks in `codex exec` without an interactive trust step and accepts Claude-shaped JSON | S9 = `live-codex.sh` at M5 start | Emit plain stdout (documented as developer context, stream 5) and print the trust instruction |
| A10 | The launchd daemon can read an iCloud Drive folder without a privacy dialog and download placeholders with `brctl` | S7b, M2 week: temporary launchd job lists `~/Library/Mobile Documents/com~apple~CloudDocs`; exit code logged | Doctor guides one Full Disk Access grant for `taste`, or the owner picks a non-protected synced folder |
| A11 | An unpacked extension with a manifest `key` plus the native host works in branded Chrome as it does in Chromium (branded Chrome ignores `--load-extension`) | S10, M6 start: host round trip (automated) plus one owner load in Chrome; ChromeExtensionQA skill for regressions | Keep Chromium for automated E2E; branded Chrome verified once per release by the owner |
| A12 | Owner edits in external editors never lose to daemon writes | M2-T5 race test, before any UI writes files | Daemon pauses writes to a frame for 5 s after any external change and merges per key |

Top three by impact and uncertainty: A1, A2, A3.

## 13. M8: requirement gaps and a quieter interface (2026-12-25)

Source: Clement's message of 2026-12-25 and the gap report at commit a4d7416. The rules in section 0 apply. Nothing here is committed until Clement asks, and no builder installs anything on the real home folder.

### 13.1 From cause to fix

| Gap | Cause | Fix |
|---|---|---|
| P1 Claude Code gets references (DR-27) | The per-prompt hook spoke on every design-looking prompt, so Clement removed it. The same advice also sits in four places (CLAUDE.md block, skill, MCP instructions, session line). | Claude asks, Lightwell answers. The Claude install writes no prompt hook; `--every-prompt` is the opt-in, and a re-install without it never adds one. The block, skill and MCP texts say when to ask (deciding how something looks, once per task) and when not to (bugs, logic, small edits, a project with its own design system). The session card appears only for a folder that frames were kept for; the generic session line goes. Doctor calls this setup complete. |
| P1 What leaves the Mac (DR-13) | `askCli` starts `claude` without passing through the network module. | Cloud calls through the CLI obey `TASTE_NET=deny` and are counted under the stage `cloud`. The image page shows the sent mark outside the closed section. A group can say never or always. Settings shows how many images were sent and when the last one was. |
| P2 Search by meaning and likeness (DR-11, DR-20) | Vectors live only in the cache; `stuck` looks at frame files, which say the stage is done. | A vector-only backfill finds frames with no vector in the cache, after a rebuild and nightly. It never re-runs another stage, above all not the cloud one. Doctor warns while many are missing. |
| P2 "Add a line" (DR-07) | The link opens the image without saying why. | The link carries a note flag and the note field takes focus. |
| P2 For a project, source moment (DR-07, DR-24) | The API accepts both; no screen shows them. | One quiet "for" field and the context line on the image page. The hotkey records the front app's name as context, so the moment is kept without a question. |
| P2 Mark within 300 ms (DR-08) | To be confirmed in `swift/app`: drops and Finder draw the mark after `taste add` returns. | The tile appears at once with the file's own thumbnail and says "kept" only when the file is written. |
| P2 Type filter, all results (DR-20) | The API stops at 50 and has no offset. | `offset`, `total` and `types` on the search API; a type filter and endless scroll in Deep. |
| P2 Style guide (DR-34) | It averages area, so page backgrounds win; it ignores typography tags. | At most two neutrals, then the colours that recur across frames, weighted by chroma; type from typography tags; a line without evidence is left out. |
| P2 Prompt recognition (DR-27) | The 95% recall target rewards firing. | For the opt-in hook and the other tools, a false alarm costs more than a miss: at most 2% false alarms on the fixtures, at most one sheet per session, silence when nothing is close. |
| P3 Groups stay put (DR-19) | Every night the groups are cut again from nothing. | An automatic group keeps its place and name while at least 4 members still fit; new groups only fill free places. |
| P3 Tags, palette and mood explain themselves and can be edited (DR-17) | The reason stores the source; palette and mood have no owner key. | New tags store what was seen. Mood and palette accept owner edits that later enrichment keeps. |
| P3 Full media failure (DR-14) | The failure goes to the log only. | The frame reports fetching, failed with a reason, or kept. |

The three P3 items were picked because each is a Must requirement met on ordinary days: groups shape the home screen, tags drive search, and a silent failure breaks trust in "kept".

### 13.2 Contract between the core and the web app

- `GET /api/search?q&type&limit&offset` returns `{results, total, types}`. `limit` is 1 to 100. `total` counts every match for the query and type. `types` is `{type: count}` for the query without the type filter. Pages never overlap.
- `PATCH /api/clips/:uid` also accepts `mood: string[]` (at most 4) and `palette: string[]` (hex, at most 6). The frame then carries `mood_by: "owner"` or `palette_by: "owner"`. `null` returns the field to automatic.
- `GET /api/projects` returns `{items: string[]}`: the values of `for` in use, most recent first.
- Frame JSON gains `full_media: {status: "none"|"fetching"|"failed"|"kept", reason?: string}`. `reason` is a plain phrase that can be shown as is.
- Frame JSON `tags_why[tag]` is a phrase a person can read, such as "bold slab letters fill the poster" or, for older tags, "Claude chose this as the style".
- Groups gain `cloud: null | "on" | "off"`, set with `PATCH /api/strips/:slug {cloud}`. `off` always wins; `on` counts as on for the members; both need the cloud model on in Settings before anything is sent.
- `GET /api/doctor` gains `sent: {total: number, last_at: string|null}` and `vectors: {have: number, want: number}`.
- `#/loupe/<uid>?note=1` (and `#/f/<uid>?note=1`) opens an image with the note focused. Native clients link to it.

### 13.3 Work packages and file ownership

| WP | Files | Teammate |
|---|---|---|
| A, AI tools | `src/hooks`, `src/digest`, `src/install`, `src/mcp`, `templates`, their tests | engineer |
| B, core | `src/core`, `src/enrich`, `src/search`, `src/daemon`, `src/net`, `src/cache`, their tests | engineer |
| C, Mac capture | `swift`, `extension`, `src/native-host`, `src/cli/commands/add.ts`, their tests | engineer |
| D, interface | `ux-steps` steps 5 to 8 and the design system, then `app` and `tests/ui` | designer |

### 13.4 Done when

- The type check and the unit, end-to-end and browser tests pass. A failure that existed before is named as such.
- Before and after pictures exist for the Table, image page, Deep, search and Settings.
- `ux-steps/DECISIONS.md` records each changed decision, and PRD, README, HANDOFF and OWNER_STEPS agree with the code.
