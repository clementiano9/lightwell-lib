# Lightwell final UI verification (after the four UI passes)

Verifier: independent, refutation-biased, did not build or fix. Date: 2026-10-06. No source or design file was edited. Sandbox: `scripts/seed-real.sh --sandbox --keep` (33 seed images, test launchd label, removed by the script) with my own `dist/taste daemon run` on a fixed port, killed afterwards. Playwright (branded Chrome, temporary profile) at 1280 and 390 px, light and dark. `codex` was not called. Screenshots and scripts stayed in the session scratchpad, not in the repo.

## Result table

| # | Check | Result | Evidence |
|---|---|---|---|
| 1a | `scripts/build.sh && scripts/build-swift.sh` | PASS | both exit 0, `dist/taste` and `dist/lightwell-vision` rebuilt |
| 1b | `bun test tests/unit tests/e2e` | PASS | 716 tests: 715 pass, 1 skip, 0 fail, 65 files, 218 s |
| 1c | `node --test --test-concurrency=1 tests/ui/*.test.mjs` | FAIL | 192 tests: 191 pass, 1 fail. `loupe.test.mjs:218` "adding to a group and taking it out still work from the quiet tier" (times out at line 228). Rerun of `loupe.test.mjs` 3 times: 19 of 20 pass each time, same failure, so 0 of 3 reruns pass. Not flaky, see finding 1 |
| 1d | `bun scripts/tokens-check.ts` | PASS | `type PASS roles=9 css=5 exceptions=1`, `tokens PASS source=step-7` |
| 1e | `scripts/gate-a.sh` | PASS | 16 PASS, 1 SKIP (V-i), 0 FAIL. A1 716 pass 0 fail, tsc 0 errors, A5-search p95 126 ms |
| 1f | `scripts/gate-b.sh --no-live` | FAIL | 12 PASS, 2 SKIP (B9, V-ii), 1 FAIL: B1 `node --test # fail 1` (the same loupe test, matches the direct runs). B4 recall 0.967 fpr 0.067, B5 hook p95 59 ms |
| 1g | `scripts/gate-c.sh --no-live` | PASS | 14 PASS, 2 SKIP (C2-live, C11), 0 FAIL. C5 extension E2E 15 pass, C6 and C7 pass |
| 2a | Copy path off the sheet action column, hover or focus only | PASS | `.entry-side` holds only `used` and `not this` on all 5 entries. `copy path` ends the meta line (`image · grainy · warm · copy path`). At rest opacity 0 and pointer-events none; hover 1; keyboard focus inside the entry 1; after a mouse click on `used` and leaving it is 0 again. 1280 and 390. With touch emulation `display: none`. Loupe keeps it under "about this frame" |
| 2b | Sheet headline in the title role | PASS | `.sheet-task-line` computes normal 400 26px/32px Newsreader, tracking -0.13px; the only text of 26 px or more on Sheets |
| 2c | Every text element maps to the nine roles plus the Loupe note | PASS with note | Audit of every text node, field, placeholder and pseudo-element on Table, Deep, Loupe, Sheets, Sweep (with content), Group, Settings (3 sections), Setup, with disclosures opened, 1280 and 390, light and dark. All map to the 9 roles or the 26/32 italic exception. One extra computed combination: the Places links (label plus `text-transform: lowercase`), finding 3. Display role seen on the empty Table (40/44, 300). Loupe note computes 26px/32px italic 400, -0.13px, the only text of 17 px or more in the Loupe on 3 frames (note, no-note placeholder, grouped frame) |
| 2d | No left or right border as a selection marker | PASS | Computed audit of every element and `::before`/`::after` on 10 views in 4 conditions, plus hover and focus states of Sheets list, Settings nav and Table frames: 0 side borders, 0 side-offset shadows, 0 narrow bars. `rg` for border-left, border-right, border-inline in `app/` finds nothing. Selected list item is the ledge fill (rgb 232 218 210) with ink text, same computed style on Sheets and Settings |
| 2e | Back control: same position and style, chevron on the content edge, no ring for mouse | PASS with note | Hint dismissed: Loupe, Sweep, Group, Settings all at x 37, y 95, h 34 (1280) and x 16, y 116 (390), both themes; same type (500 13/18), colour, no border, fill or padding. Chevron ink starts at 37.0 and 16.0 (4x pixel measure) which is the content edge, in all four views, light and dark. Hit area 44 px high (hit-tested). Mouse open, mousedown and click: focus on `H1`/`A.back`, outline none, `:focus-visible` false. First Tab: solid 2px ring, offset 2px. Note: finding 2 |
| 2f | Colour and light sliders: labels, tooltip, first-use hint, reset | PASS | "colour" (warm, cool) and "light" (dusk, noon); `title` on control and input; aria-labels and valuetext ("any colour", "a little cool"). Hint shows first, fades on the first slide, stays gone after reload (`lw-dial-hint-seen`). `reset` appears when off centre and restores "any colour" and "any light". Frames fade (9 of 16 at the cool end, 13 at the warm end). At 390 the same sit behind a "colour and light" button (`aria-expanded`), hint and reset work |
| 2g | Loupe and Sheets hierarchy, one focal element each | PASS | Loupe: the note (26 italic) beside the print is the only large text; swatch line 22 px, quiet tier 12 px, one closed "about this frame", `let go` 13 px ink-3 at the foot. Sheets: one 26 px headline, entry titles 17/600, selected list item by fill and ink only |
| 3a | Type roles table and Components agree with `tokens.css` and `type.css` | PASS with 2 doc nits | All 9 role rows equal the tokens (weight, size/line, family, tracking). All 26 colour hex values equal. Spot-checked "Used for" against `type.css` selectors, no conflict. Measured against the Components text: Back 34 px, 44 px hit, hover underline 3 px ink-3, focus 2px/2px; list item 47 px, 4 px gaps, day label 8 px, heading to sub line 4 px; swatches 22 px (Loupe) and 16 px (Sheets); key column 72 px; Loupe gap 48 px and stacking at 959 px (1 column) vs 960 px (2); slider track 88 px, thumb 16 px. Nits: findings 4 and 5 |
| 3b | `design-tokens.css` regenerates `app/tokens.css` with no diff | PASS | `tail -n +4 app/tokens.css` equals `design-tokens.css` (7069 bytes). `tokens-check --write` on a scratch copy of `app/` gives a byte-identical `tokens.css` |
| 4a | OWNER_STEPS commands exist and parse | PASS | all scripts present, executable, `bash -n` clean. `scripts/build-agent.sh <scratch>` builds and signs. `scripts/seed-real.sh --help` exit 0, no stray line. `--owner` spike scripts and `doctor --install-speech` read, not run (they touch the real Mac); flag exists in `doctor.ts`. `live-codex.sh` exits 0 with SKIP unless `LW_ALLOW_CODEX=1`, not run. Extension id derived from the manifest key equals the one in the doc |
| 4b | Install against FAKE_HOME | PASS | `install all --dry-run --home FAKE_HOME` exit 0, 4 targets "nothing was written", 0 files created. `install all` writes the expected 11 files (Claude hooks, skill, MCP, CLAUDE.md block; Codex, Gemini, Cursor files). `doctor` ends `all good` (claude installed, others installed-unverified). `uninstall all` leaves no Lightwell text. `install chrome`, `hotkey`, `hotkey --screenshot-inbox`, `raycast`, `finder` with `--dry-run` all exit 0 and list paths inside FAKE_HOME or the sandbox state. The doc's example prompt "design a warm landing page hero for the beat tape" gives `Lightwell: 5 references, run taste why`; `taste why`, `stats`, `reindex --enrich-missing` run |
| 4c | Real home has no Lightwell files, hooks or LaunchAgent | PASS | Listings of `~/.local/bin`, Chrome NativeMessagingHosts, `~/Library/LaunchAgents`, `~/Library/Services`, `~/.claude`, `~/.codex`, `~/.gemini`, `~/.cursor`, `~/.agents` identical before and after. No `~/Taste`, `Application Support/Lightwell`, `Logs/Lightwell`, lightwell skill, launchd job, cache, preference or screencapture location. 0 lightwell mentions in settings.json, .claude.json, CLAUDE.md, codex and cursor configs. No daemon or helper process left |

## Findings, ranked

### Major

**1. The Loupe leaves the last group or last tag on screen after the owner removes it.** Files: `app/views/loupe.js:105` and `:127` (`Object.assign(f, next)`), `app/components/tags.js:39` (`cur = { ...cur, ...next }`), `app/views/loupe.js:301`.
Evidence: `tests/ui/loupe.test.mjs:218-228` fails every time (full UI run, 3 reruns, gate B check B1). On the seed library, PANTONE Studio Content 2 in "bright and muted": click "not in this group", the PATCH returns 200 with no `strips` key, the chip is still there after 1.5 s and gone only after a reload. Zip iOS 41: removing the last of its 3 tags leaves the "printed page" chip, which also survives a re-render (adding a group), and is gone after a reload. The file on disk is right, so only the screen is wrong, but the owner sees "not in this group" do nothing.
Cause: the API leaves an empty list out of the frame JSON, and the UI merges the response over the old frame, so the old list survives.
Fix: after each PATCH treat the omitted list keys (`strips`, `tags`, `tags_owner`, `tags_removed`) as `[]` (or replace the frame instead of merging) in the three places above.

### Minor

**2. Back sits lower on Sweep, Group and Settings than on the Loupe while the first-use slider hint is showing.** 38 px lower at 1280, 64 px at 390 (`.dial-hint` row sits between header and stage, `app/base.css:265`, and is hidden on the Loupe only). Identical once the hint is dismissed. Fix: hide the hint on the pushed views too, or show it only on the Table.

**3. The Places links are a tenth computed type combination.** `app/type.css:64` lowercases "Sheets" and "Settings" with `text-transform`, but `UX-DESIGN-SYSTEM.md` says case is "as written in the copy". Fix: write the copy in lowercase and drop the rule, or name the transform in the label row of the Type roles table.

**4. Back control text says "on every view" but Deep differs.** `UX-DESIGN-SYSTEM.md:127`: Deep measures 17 px from the header and 56 px to the next block (16 and 24 on Loupe, Sweep, Group, Settings). Fix: say "every view but Deep".

**5. Contact sheet text overstates the picture height.** `UX-DESIGN-SYSTEM.md:119` says "144px tall, the first 184px"; those are maximums. Landscape pictures are 74 to 98 px tall at 1280 because of the 132 px width cap. Fix: say "at most".

### Info

**6.** The 390 px "colour and light" toggle has `aria-expanded` but no `title`; the two sliders inside carry the tooltips.

## Verdict

Not ready to install: fix the Loupe group and tag chip removal (finding 1) so `loupe.test.mjs` and gate B check B1 pass; everything else is green and nothing real was touched.
