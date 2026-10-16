# Lightwell alignment review: Sheets list, Back control, Settings nav

Result: 28 PASS, 8 OFF. Content edge E is 37.00 px at 1280 and 16.00 px at 390. Light and dark give identical geometry, so every value below holds in both themes.

| # | Check | Measured | Verdict |
|---|-------|----------|---------|
| 1 | "Sheets" heading, text left (Range) | 37.00 / 16.00, delta 0.00 | PASS |
| 2 | Subline "what each AI was handed", text left | 37.00 / 16.00 | PASS |
| 3 | Day labels "today" and "yesterday", text left | 37.00 / 16.00 | PASS |
| 4 | Item harness/time lines (3 items), text left | 37.00 / 16.00 | PASS |
| 5 | Item task text (1-line and 2-line items), text left | 37.00 / 16.00 | PASS |
| 6 | Selected item text vs unselected items | both 37.00 / 16.00; text flush to the content edge | PASS |
| 7 | Same lines, ink left in device pixels (DPR 4) | 37.25 to 38.00, spread 0.75 px (glyph side bearings only) | PASS |
| 8 | `.pick` fill overhang, left | 12.00 px (fill 25.00 vs edge 37.00; at 390 fill 4.00 vs 16.00) | PASS |
| 9 | `.pick` fill overhang, right | 12.00 px (fill 329.00 vs column 317.00; at 390 386.00 vs 374.00) | PASS |
| 10 | Horizontal overflow at 390 | fill spans x 4 to 386 on a 390 screen; documentElement and `.scroll` scrollWidth both 390; 4 px clear each side | PASS |
| 11 | Hover and selected fills move no box | 3 item boxes identical before and after hover | PASS |
| 12 | List item hit height | 58 to 74 px at 1280, 1100 and 390 (smallest 58) | PASS |
| 13 | List rhythm | item gap 4 (sp-1), day label to list 8 (sp-2), list to next day label 24 (sp-6), item padding 12 (sp-3), subline to grid 24 (sp-6), grid top to first day label 14 (= 2 px rule + sp-3, deliberate) | PASS |
| 14 | Heading to subline gap | 2 px, not on the scale (pages.css:59) | OFF by 2 px (nearest value 4) |
| 15 | Day label baseline vs stamp baseline | 182.00 vs 182.00 at 1280 and 1100 | PASS |
| 16 | First item harness line baseline vs task line baseline | 219.00 vs 219.00 at 1280 and 1100 (fill top 193 vs task box top 197 differ by 4, which is by design: the rule is baseline) | PASS |
| 17 | Sheet left edge: rule, stamp, task line, meta, first entry rule, first thumbnail | all 365.00; list to sheet gap 48 (sp-12); fill right edge to sheet 36 (48 minus the 12 overhang) | PASS |
| 18 | Sheet vertical rhythm | rule 2 px at y 155; stamp to task 12, task to meta 8, meta to first entry 32; entry rule to thumbnail 25 (24 + 1 hairline). The list has no line that matches the first entry, so nothing else to align | PASS |
| 19 | Focus ring on a Sheets item | 2 px, offset 2 px, radius 4; at 390 the ring outer edge is x 0 to 390 and pixels at x 0, 1, 388, 389 are ring colour: not clipped, 0 px clearance | PASS |
| 20 | Back chevron ink left vs content edge, Loupe/Sweep/Group/Settings, 1280 and 390 | getBBox mapped through stroke: edge minus 0.12 px; device-pixel scan: edge minus 0.25 px | PASS |
| 21 | Back chevron ink vs the first block below | Loupe print 37.00; Sweep title, grid, first card 37.00; Group title, head, first frame 37.00 (390: 16.00); Settings title and nav text 37.00 | PASS |
| 22 | Chevron ink right to label ink left | 7.75 px in all four views | PASS |
| 23 | Chevron vertical centre vs label ink centre | minus 0.25 px (Sweep minus 1.37 only because "deep" has a descender; ink top is 9.25 px below the box top in all views) | PASS |
| 24 | Back hit area | 44 px tall (28 + 8 + 8), width = box + 16; elementFromPoint hits 7 px outside on all four sides, misses at 9.5 px; no overlap with siblings (the step control touches it at 390, 0 px) | PASS |
| 25 | Back distance from top of the scroll area, 1280 | Loupe 8 (9 with the step control), Settings 16, Sweep 18, Group 19 | OFF by 11 px (Loupe vs Group); 3 px among Settings, Sweep, Group |
| 26 | Back box bottom to next block, 1280 | Loupe 24, Settings 24, Sweep 26, Group 27 (26 and 27 are not on the scale) | OFF by 2 px (Sweep), 3 px (Group) |
| 27 | Loupe at 390 with no step control (lead row or direct link) | Back to print 48 vs 24 elsewhere; the "kept" date wraps to its own row and ends at x 358, 16 px short of the content right edge 374 | OFF by 24 px (gap), 16 px (date edge) |
| 28 | Back focus ring offset | 4 px; all 24 other tab stops measured on Sheets use 2 px | OFF by 2 px |
| 29 | Group at 390, actions wrapped under Back | Back to actions 16 (sp-4), actions to title 24 (sp-6), actions row 34 tall; Back hit area clears the row by 8 px | PASS |
| 30 | Settings nav item text left vs "Settings" title | 37.00 vs 37.00 (390: 16.00 vs 16.00) | PASS |
| 31 | Settings nav fill overhang and overflow | 12.00 px on both sides at 1280; at 390 left 4.00 vs 16.00; documentElement scrollWidth 390 | PASS |
| 32 | Settings nav item hit height, 1280 | 39 px | OFF by 5 px |
| 33 | Settings nav item hit height, 390 (wrapped chips) | 31 px | OFF by 13 px |
| 34 | Settings nav rhythm | item gap 4 (sp-1), item padding 8 (sp-2), Back to title 24, title to grid 24 | PASS |
| 35 | First nav item baseline vs first body line, 1280 | 228.00 vs 220.00; the fill top (203) equals the body top (203), but the text sits lower | OFF by 8 px |
| 36 | Focus ring on a Settings nav item | 2 px, offset 2 px; at 390 outer edge x 0, 0 px clearance, not clipped | PASS |

## Fixes, most visible first

Each fix was tested by injecting the CSS into a live page (no repo file was edited). The numbers after "verified" come from that run.

1. **Settings nav sits 8 px below the body (rows 32, 33, 35).** The Sheets list aligns by baseline; Settings aligns by box, so "Library" reads lower than "Everything I keep lives in one folder I own."
   - `app/base.css:180`, selector `.pick`: `padding: var(--pick-y, var(--sp-2)) var(--sp-3)` becomes `padding: var(--pick-y, var(--sp-3)) var(--sp-3)`. The Sheets list already sets 12, so it does not change. The override at `app/pages.css:66` can then go.
   - `app/pages.css:177`, selector `.settings-body`: add `padding-top: var(--sp-3)` inside `@media (min-width: 960px)`.
   - `app/pages.css:211`, selector `.settings-nav .pick` in the max-width 959 block: `--pick-y: var(--sp-1)` becomes `--sp-3`.
   - Verified: item height 47 at 1280 and 390; first nav baseline 238 = first body baseline 238.

2. **Back sits at a different height in each view (rows 25, 26).** The bar height follows its tallest sibling (Group pin button 34, Sweep done 32, Loupe step 30, Settings none), and the Loupe drops the `.view` 8 px top padding.
   - `app/base.css:194`, selector `.back`: `padding: var(--sp-1) 0` becomes `padding: 0; min-height: 34px`. 34 is the tallest sibling, so Back is the same height as the row in every bar. The hit area grows to 50 px high.
   - `app/loupe.css:9`, selector `.loupe-bar`: `padding: var(--sp-2) 0 var(--sp-6)` becomes `padding: var(--sp-4) 0 var(--sp-6)`.
   - Verified: Back top 16 in Loupe, Sweep, Group, Settings at 1280 and 390; Back to next block 24 in all four at 1280; chevron ink still edge minus 0.12.

3. **Loupe at 390 without a step control (row 27).** The empty placeholder `<span>` in the bar takes the second grid cell and pushes the date down a row.
   - `app/loupe.css:188`, inside `@media (max-width: 599px)`: add `.loupe-bar > span:empty { display: none; }`. Keep the span at wider widths, where it holds the middle column.
   - Verified: Back to print 24, date on the Back row, date right edge 374 = content edge.

4. **Heading to subline is 2 px (row 14).**
   - `app/pages.css:59`, selector `.sheets-view .page-title`: `margin-bottom: 2px` becomes `margin-bottom: var(--sp-1)`.
   - Everything below moves down 2 px. Verified: day label 184 = stamp 184, first item 221 = task line 221, so the baseline alignments hold.

5. **Back focus ring is 4 px, the rest are 2 px (row 28).** Lowest visibility.
   - `app/base.css:204`: delete `.back:focus-visible { outline-offset: 4px; }`. Verified computed offset 2px.
   - Trade-off: the ring then sits 2 px from the chevron ink and the label. If the 4 is deliberate for a borderless control, leave it and record it as the one exception. `tests/ui/back.test.mjs:142` asserts "4px" and would change with this fix.

## What passed under pressure

- The two alignments `tests/ui/lists.test.mjs:119` claims (day label on the stamp line, first item on the task line) hold exactly: 0.00 px baseline difference at 1280 and at 1100, where the list column is 240 px.
- The Back chevron is within 0.25 px of the content edge in all four views. The apex touches the edge with no overshoot. Next to a straight image edge it may read about 0.5 px inside; that is an optical judgement, not a measurement.
- The 12 px fill overhang never causes overflow: the 390 screen shows 4 px of paper on each side.
- Existing tests do not cover rows 14, 25 to 28, 32, 33 and 35.

## Method

- Sandbox: harness `startApp` with 80 frames and 3 saved sheets (one backdated to yesterday, one with a 2-line task). Chrome at 1280x900 and 390x844, light and dark.
- Text edges: Range over the text node. Baselines: a zero-size inline-block probe at the start of each line. Chevron ink: path `getBBox` plus half the stroke, mapped through the SVG scale, then checked by scanning device pixels at DPR 4 (grain off). Hit areas: `elementFromPoint` around the Back control.
- Scripts and raw numbers are in the session scratchpad (`results.json`, `results2.json`).

## Screenshots (this folder)

- Overlays with measured edges (magenta E, cyan fill and chevron ink, green and blue baselines, red box tops and hit area, orange first entry): `align-sheets-{1280,390}-{light,dark}.png`, `align-loupe-*`, `align-sweep-*`, `align-group-*`, `align-settings-*`.
- 4x crops: `align-back-zoom-{1280-light,1280-dark,390-light}.png` (Loupe, Sweep, Group, Settings stacked) and `align-sheets-zoom-1280-{light,dark}.png`.
- Focus rings: `align-sheets-{1280,390}-light-focus.png`, `align-settings-{1280,390}-light-focus.png`.
- Loupe opened from a table row, with the step control: `align-loupe-row-{1280,390}-light.png`.
