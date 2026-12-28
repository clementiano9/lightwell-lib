# Lightwell design system

Noon Paper (light, primary) and Dusk Darkroom (dark). Tokens live in `design-tokens.css` (the app's copy is `app/tokens.css`, byte for byte); the element to type role map is `app/type.css`; the rendered specimen is `step-7a-specimen.html`; fonts are bundled in `fonts/` (see `fonts/SOURCES.md`). Rationale is in `step-7-visual.md`. Vocabulary: the UI says **group**; frames, ledges and the `strips` files and frontmatter keep their internal names (see `step-5-ia.md` section 7).

## Colour

Contrast ratios are WCAG 2 relative luminance, computed by `verification/contrast.py` from `design-tokens.css` (light / dark). AA is 4.5:1 for text under 24px, 3:1 for large text, icons and graphic edges. The script exits non-zero if any text pair is under 4.5 or any graphic pair under 3.

| Role | Light | Dark | Job | Measured contrast |
|---|---|---|---|---|
| paper | #F1E6DF | #231F1C | app ground, the room (light hue about 23 degrees, a rose-tinged bone) | base |
| glass | #F8F0EB | #2A2521 | the lit table: screens, panels, loupe, sheet | paper to glass 1.09 / 1.08 (a change of plane, not a card) |
| ledge | #E8DAD2 | #1C1917 | drawer, recessed bands | base |
| rule | #DBCDC4 | #3B342E | hairlines, dividers, control borders | 1.26 / 1.34 on paper (decorative, below 3:1 by intent) |
| ink | #2C2624 | #EDE4D6 | primary text, slider thumb dots | 12.15 / 12.98 on paper; 13.23 / 12.04 on glass; 10.92 / 13.88 on ledge |
| ink-2 | #5F5450 | #B9AE9F | secondary text, fixer notes, why lines | 5.97 / 7.49 on paper; 6.50 / 6.94 on glass; 5.36 / 8.01 on ledge |
| ink-3 | #695D59 | #9E9384 | labels, meta, paths, hex, slider tracks | 5.17 / 5.42 on paper; 5.63 / 5.03 on glass; 4.65 / 5.80 on ledge. Not for text on a latent frame (3.76 / 3.26): use latent-ink there |
| latent | #D1C5BD | #4A423B | undeveloped frame fill | 1.50 / 1.54 against glass; found through grain and the contact shadow |
| latent-ink | #574C47 | #C2B7A8 | the source domain lettered on a latent frame, kept-mark outline | 4.91 / 4.98 on latent (text and graphic) |
| live | #3B5675 | #8FAAC9 | the one live mark (stamp rule, sweep beam, selection edge); the same hue is the link colour and the focus ring | 6.17 / 6.82 on paper; 6.73 / 6.33 on glass; 5.55 / 7.30 on ledge (text and graphic); 5.39 / 4.63 on select |
| pencil | #4A5A6A | #A9B6C2 | the owner's notes (italic) | 5.78 / 7.91 on paper; 6.30 / 7.33 on glass; 5.20 / 8.46 on ledge |
| failed | #8A3B2F | #D08673 | "not kept, retrying" text and the 2px foot rule | 6.23 / 5.72 on paper; 6.79 / 5.30 on glass; 5.60 / 6.11 on ledge |
| select | #CFDBE8 | #2E3D4D | text selection fill | ink on select 10.60 / 8.82 |

Rules: the live mark appears at most once per screen as a mark (the stamp rule on a sheet, the beam on the sweep, the selection edge on the one selected frame). Links and the focus ring share its hue but appear only on hover, focus or as an inline link. Slider thumbs (ring and centre dot) are ink, not the live mark. Pencil is for text the owner typed, always italic; live is never italic. Failed is the only red. No other hue enters chrome; imagery supplies all other colour. Every text pair above is at least 4.5:1 in both themes, so meta text may sit on paper, glass or ledge without exception; the only forbidden text pair is ink-3 on latent.

## Type roles

Nine roles at most. A role is two tokens in `tokens.css` that share a name: `--text-<role>` (weight, size / line height, family) and `--tracking-<role>`. Case is part of the role: sentence case or lowercase as written in the copy, never uppercase. The table below is `tokens.css` word for word; `tests/ui/type.test.mjs` fails if they differ.

| Role | Family | Weight | Size/line height | Tracking | Case | Used for |
|---|---|---|---|---|---|---|
| display | Newsreader | 300 | 40/44 | -0.01em | sentence | the big line of a nearly empty screen: "Nothing on the glass yet.", the gate |
| title | Newsreader | 400 | 26/32 | -0.005em | sentence | the one headline of a screen: a sheet's task line, Settings, a group's name, this week's sweep, a setup step, a text frame in the Loupe; and, set in italic by the one exception below, the Loupe's note |
| ledge | Newsreader | 400 | 19/26 | 0 | lowercase as written | the wordmark, ledge names (Fresh and the months in Deep included), the Sheets page title, a group being renamed on the Table |
| note | Newsreader italic | 400 | 17/26 | 0 | sentence | the owner's pencil: the lead note, a group's intro; margin lines and empty states; the slider hint and note |
| heading | Commissioner | 600 | 17/26 | +0.01em | as written | the title of one listed item: a sheet entry |
| body | Commissioner | 400 | 15/23 | +0.01em | sentence | running text and fields: the search field, settings text and navigation, sweep choices, a sheet entry's why line, how-to lists |
| label | Commissioner | 500 | 13/18 | +0.01em | lowercase as written | buttons and quiet links, the Sheets and Settings links, slider names, small headings, mood words, group names in the Loupe, disclosure summaries |
| meta | Commissioner | 400 | 12/16 | +0.01em | as written | source lines, dates, paths, hex, tags, slider ends and reset, fixer notes, facts, the exact text a model received |
| stamp | Commissioner | 500 | 12/16 | +0.01em | sentence | the stamp line only |

How the roles are kept:

- **One ladder.** Sizes sit on a 1.125 ladder from 12px (12, 13.5, 15.2, 17.1, 19.2, 21.6, 24.3, 27.3, 30.8, 34.6, 38.9). Rounded to whole pixels the roles use rungs 0, 1, 2, 3, 4, 7 and 10: 12, 13, 15, 17, 19, 26, 40, each at most 1.5px off its rung. Line height is part of the role and is not set anywhere else.
- **One role per element, one place.** `app/type.css` lists every selector under its role. No other CSS file, no script and no inline style sets a font size, line height, family, weight, style, tracking or case, and the app draws no SVG text. The one exception to the roles is named below. `scripts/tokens-check.ts` fails on a literal in any of those; `tests/ui/type.test.mjs` checks the computed type of every text element on every screen against the nine roles and the one exception.
- **One headline per screen.** A screen has at most one display or title line, never both. Sheets: the task is the title, the page name "Sheets" is a ledge. The Table has none (its h1 is hidden). The Loupe's one title-level line is the owner's note, set by the exception below; its h1 is hidden. A text frame's text in the Loupe is the print, not a headline, and is left out of the count.
- **Voice and chrome.** Newsreader appears only where a person speaks: display, title, ledge, note. Commissioner is the machine: heading, body, label, meta, stamp. There is no mono in the app; the text a model received is set in meta.
- **The stamp** reads exactly ``Lightwell: N references, run `taste why` `` (backticks included), in stamp type, not mono.
- **Italic** belongs to note, with the one exception below. Bold is a role (heading), never a modifier: `b` and `strong` take the weight of the role around them.
- **The one exception: the Loupe note.** The owner chose to set the Loupe's note at title size and line height, still in Newsreader italic, because it is the first line read on that screen and the one place his words are the content. It is not a tenth role and no token is added. `type.css` holds a single rule, `.loupe-side .note-input { font: italic var(--text-title); letter-spacing: var(--tracking-title) }`, so the note is 26/32 italic, tracking -0.005em, and the pencil colour. `scripts/tokens-check.ts` allows exactly that selector with exactly those values, once, and fails on any other italic, literal or `font-style`. `tests/ui/type.test.mjs` and `tests/ui/loupe.test.mjs` check that the Loupe note computes to 26 px italic and is that screen's only title-level line. Everywhere else the note role (17/26 italic) is unchanged: the lead note, a group's intro, margin lines, the slider hint.
- **heading is the one role added after the specimen** (`step-7a-specimen.html` predates it). The title of one listed item needs more weight than body, and the voice face is the owner's, so no existing role fit. It reuses the note size (17/26) so a title and a note line up on one grid.

### Families, sources, licences

- Newsreader, Production Type, OFL 1.1. Variable: opsz 6 to 72, wght 200 to 800, roman and italic. Fontsource v26. Files: `fonts/newsreader-latin-standard-normal.woff2`, `fonts/newsreader-latin-standard-italic.woff2`. Source: https://cdn.jsdelivr.net/fontsource/fonts/newsreader:vf@latest/latin-standard-normal.woff2 and `latin-standard-italic.woff2`. Licence: https://raw.githubusercontent.com/productiontype/Newsreader/master/OFL.txt. Specimen: https://fonts.google.com/specimen/Newsreader
- Commissioner, Kostas Bartsokas, OFL 1.1. Variable: wght 100 to 900. Fontsource v24. File: `fonts/commissioner-latin-wght-normal.woff2`. Source: https://cdn.jsdelivr.net/fontsource/fonts/commissioner:vf@latest/latin-wght-normal.woff2. Licence: https://raw.githubusercontent.com/kosbarts/Commissioner/master/OFL.txt. Specimen: https://fonts.google.com/specimen/Commissioner

Fallbacks: voice `"Newsreader", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`; chrome `"Commissioner", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif`. The terminal contact sheet uses the terminal's own mono; the app never uses a mono.

Settings: `font-optical-sizing: auto`, `font-variant-numeric: tabular-nums` on body, `-webkit-font-smoothing: antialiased`. Measure 62ch for running text. Sentence case for titles and the stamp; lowercase for labels, states and ledge names.

## Spacing, shape, edges

| Token | Value |
|---|---|
| spacing scale | 4, 8, 12, 16, 24, 32, 48, 64, 96 px |
| frame gap | 12px (frames lean close) |
| ledge rhythm | 48px between ledges, 32px under 600px |
| page gutter | 24px, 16px under 600px |
| ledge row height | 132px desktop, 96px under 760px; frames keep their aspect ratio, height is shared |
| radius, frame | 2px |
| radius, control and chip | 4px |
| radius, panel (glass, loupe) | 6px |
| radius, slider thumb | full circle |
| hairline | 1px rule colour |
| icon stroke | 1.25px |
| shadows | none on chrome. Frames: contact shadow `0 1px 0 rgba(44,38,36,.06), 0 0 0 1px rgba(44,38,36,.05)` light; `0 1px 0 rgba(0,0,0,.35), 0 0 0 1px rgba(237,228,214,.06)` dark. Plus an inset 1px frame edge at 8 percent ink. |
| glass highlight | none. The earlier radial highlight is removed so that "no gradients on chrome" holds without an exception |

## Grain recipe

One SVG tile, 256px, used as a background image on a fixed full-page pseudo-element and again on every frame.

```
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
  <filter id="g" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" stitchTiles="stitch"/>
    <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/>
  </filter>
  <rect width="256" height="256" filter="url(#g)"/>
</svg>
```

| Surface | Opacity | Blend | Tile size |
|---|---|---|---|
| page ground, light | 0.045 | multiply | 256px |
| page ground, dark | 0.07 | soft-light | 256px |
| fixed and developing frames, both themes | 0.08, the single token `--frame-grain-opacity` | multiply light, overlay dark | 160px |
| latent frames | 2x the frame token (0.16) | same | 160px |
| failed frames | grain removed, veil instead | normal | n/a |

Grain lives mostly on the ground and on latent frames; fixed prints carry a light 8 percent. To retune, change the one token. The overlay is `pointer-events: none` and sits above content at z-index 50 so text is grained too (paper, not a filter on images).

## Components

**Frame.** `aspect-ratio` from the asset, height from the ledge row. Background is the image (or the latent fill). Inset 1px edge, contact shadow, grain pseudo-element. Hover: none. Focus: 2px live ring, 2px offset. Selected: inset 2px live plus 1px glass gap. Frames carry no text, with one exception: a latent frame 96px or wider shows its source domain lettered small in latent-ink (meta type), hidden from assistive technology (screen readers hear "developing"), gone once the frame develops. Metadata otherwise lives in the ledge head, the loupe or the sheet row.

**Ledge.** Head row: name in ledge type, lowercase, set the same for every ledge including Fresh; a fixer note in meta that is hidden until hover or focus-within. A pinned group's head also carries three quiet links in the live hue, `rename`, `regroup`, `unpin` (real buttons, styled as links; Fresh has none). Below it a row of frames: a horizontal flex row, items aligned to the bottom edge like prints leaning on a shelf, 12px gaps, scrolls horizontally under 760px. Ledge order is fixed: fresh, pinned in pin order, then the deep handle.

**Group (collection view).** A group that is not pinned renders as a row laid on the glass: same geometry, 1px rule above, no name until hovered. Pinning promotes it to a ledge in place. On disk it is `strips/<slug>.md`; the word "strip" never appears in the UI.

**Sliders.** Two labelled range controls in the header: `colour` with the ends `warm` and `cool`, `light` with `dusk` and `noon`. The name is label type, the ends are meta (the end the thumb leans to turns ink). Each is an 88px hairline track in ink-3 with a tick at the middle and a 16px thumb: 1px ink-2 ring, 1.5px ink centre dot, glass fill. Sliding dims frames out of range to the developing filter; nothing moves. A `reset` link (meta type, live hue) shows while either slider is off centre; its space is held so the header does not shift. The first time, a one-line hint in note type sits under the header ("Slide to fade the frames that don't match. Colour runs warm to cool, light runs dusk to noon.") with a `got it` link; it fades once a slider moves or `got it` is pressed, and the choice is remembered locally. Under 960px both sliders sit behind one `colour and light` button. Arrow keys, Home, End, PageUp, PageDown and Backspace work on a focused slider; each carries a tooltip that says what it does.

**Loupe.** Two columns on glass: the print (sticky) and the side, 48px gap. Side order: the owner's pencil note (the title role set in italic, the one exception to the type roles), one line of 22px swatches with the mood words beside them (label, ink-2; the hex shows on hover or keyboard focus and copies on click), a quiet tier with the groups line and tag chips, one closed disclosure "about this frame" (words in it, context, kept for, source, file with `copy path`, processing, cloud model, handed out; meta type), then `let go` set apart at the foot. The Back control sits top-left with its chevron on the print's left edge; the kept date is top-right in meta ("kept 12 Sep"): a date only, no state word and no relative count (DR-23). Under 960px it stacks. Opening the Loupe moves focus to its hidden heading, so a ring shows on the Back control only after Tab.

**Stamp.** A 2px live-mark rule across the top of the sheet, then the stamp line (stamp type, ``Lightwell: 5 references, run `taste why` ``), the task in title type, and one meta line with harness, date and time. The rule is the only live mark on the sheet.

**Contact sheet.** Stamp, task line in title type, one meta line, then entries separated by hairlines. Each entry shares one text column: a picture (at most 144px tall, the first at most 184px; landscape pictures are shorter because of the 132px width cap), the title in heading type with its rank in meta, one meta line (`type · mood`) that ends with `copy path`, the why as a sentence in body ink-2, 16px swatches with no hex text, and at the right the only two actions, `used` and `not this` quiet toggles. `copy path` shows only on hover or keyboard focus of the entry (it stays in the tab order, named "copy path, <title>"), is absent on touch, and is always in the Loupe under "about this frame". Below the entries one closed disclosure, "what the model received": the copy tools, the style guide in a 72px key column (palette swatches, type, mood, avoid) and the exact text in meta type. Sheets are listed on the left by day as selectable list items (harness and time, then the task); the first day label sits on the stamp line and the first item's first line on the task line, and the one on show is marked by the selected state of that component.

**Kept mark.** Glass tile, hairline, 4px radius, a 36px latent frame (no lettering at that size) and "kept · fresh" in meta. Bottom-right corner, 16px from edges. It stays 6 s, and as long as the pointer is on it. "2 kept" when it also answers for a tile it replaced. Motion in `step-7-visual.md`.

**Deep drawer handle.** A hairline across the glass, drawer icon and "deep" at left, sheet icon and "sheets" at right, both ink-3. Opening Deep replaces the ledges with a search field and the sweep.

**Quiet button.** Label type, ink-2, transparent with a transparent hairline; hover shows the rule and glass fill; icon at 20px left of the label. No filled buttons exist in the system. A quiet link is the same control set in the live hue with no icon.

**Back control.** The one way back, used on the Loupe, Deep, the Sweep and its edit, a Group, Settings and the setup steps. Lucide `chevron-left` (20px canvas, 1.25px stroke) then a label in label type and ink-2: "back to the table", "back to deep", "back to sheets", "back to the group", "back to the sweep", or plain "back" between setup steps. A quiet link: no border, no fill and no padding on the left at rest, so the chevron's ink starts exactly on the left edge of the content column below it (the icon box hangs 7px out to the left to make that true; the control does not shift when it is hovered or focused). Hover: ink-3 underline offset 3px and ink text, no box. Focus: the system's 2px live ring at the system's 2px offset, and only for `:focus-visible`. The control is 34px high (a quiet button's height, so it is as tall as the row in every bar and centres with the buttons beside it), sits 16px below the top of the view and 24px above the next block on every view except Deep, where it sits 17px below the header and 56px above the next block (`tests/ui/back.test.mjs`), and its hit area is 44px high and at least 44px wide, made with a pseudo-element, so alignment does not move. It is an anchor when it leaves by route and a button when it runs in place (`app/components/back.js`). Opening a view moves focus to its hidden heading (`tabindex="-1"`, no ring), never to the control, so a mouse user does not see a ring and a keyboard user meets the control on the first Tab. `tests/ui/back.test.mjs` checks the chevron is within 1px of the content edge on the Loupe, the Sweep and a Group.

**Selectable list item.** The Sheets list and the Settings navigation (class `pick`). Text sits on the content edge, the same edge as the page title above it, so a quiet fill hangs 12px out into the gutter on both sides instead of the text being pushed in. Rest: ink-2, no fill. Hover: ink and the paper fill. Selected (`aria-current="page"`): ink text and the ledge fill, which is the only difference; there is no bar, rail, border or accent on either side, and no filled pill, because a side rule is the trope this app avoids. In the Sheets list the task text goes ink-3 to ink-2 when selected. Vertical rhythm is the spacing scale: 12px above and below the text of an item in both lists (so every item is at least 47px high, over the 44px target), 4px between items, 24px above a day label after the first and 8px under it, and 4px between the "Sheets" heading and its sub line. At 960px and wider the first Settings item's text sits on the first line of the settings text beside it (the text column starts 12px down). Under 960px the Settings items lie in a wrapping row with the same fill. `tests/ui/lists.test.mjs` checks the shared left edge, that the first day label is on the stamp line and the first item on the task line, the first Settings item on the first body line, the 44px target, and that no element has a left or right border (the disclosure chevrons are icons, not borders).

**Tag chip.** Meta type, ink-2, hairline, 4px radius, 26 px high, with a 24 px cross inside. Max seven per frame. The owner's own tags have the stronger border (ink-3); mood words use the same chip.

## State matrix

"Fixed" means enriched and nothing else: the finish reflects the machine, never the owner's attention, so there is no unread or seen state.

| State | Fill | Filter | Grain | Edge | Text | Transition in |
|---|---|---|---|---|---|---|
| latent | latent colour | none | 2x | 1px frame edge | source domain lettered small on frames 96px or wider | appears on the kept mark, then on Fresh |
| developing | image | saturate .25, contrast .92 (dark adds brightness .8); opacity .85 (.8 dark) | 1x | 1px frame edge | none | from latent in 900ms settle, only on open |
| fixed | image | none | 1x | 1px frame edge | none | from developing in 900ms settle |
| failed | image under veil rgba(20,14,10,.68) light / rgba(10,8,6,.74) dark | none (veil instead of filter so the rule stays unfiltered) | none | 2px failed rule at the foot plus frame edge | "not kept, retrying" in failed colour under the frame, label type | immediate, no animation |
| selected | any of the above | same | same | inset 2px live, 1px glass gap | same | 0ms |
| focus-visible | any | same | same | 2px live outline, 2px offset | same | 0ms |

## Focus and selection

Focus ring: `outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px` on every interactive element, the live hue in both themes (6.17 light on paper, 6.82 dark). Only `:focus-visible` draws it. Views take focus on their hidden heading when they open, so the ring never appears on a mouse open. Text selection: select fill with ink text (10.60 / 8.82). Keyboard: frames are focusable, Enter opens the loupe, Space on a latent demo frame in the specimen develops it (the demo frame is a `role="button"` with an accessible name).

## Theme switching

Default follows `prefers-color-scheme`; `[data-theme="light"]` or `[data-theme="dark"]` on `html` overrides it. The app stores the choice locally; the specimen uses localStorage inside try/catch. `color-scheme` is set per theme so form controls and scrollbars follow.

## Icons

Hairline set: 20px canvas, 18px live area, 1.25px stroke, round caps and joins, 1px corner radius, no fills except a 1px dot. Drawn as `<symbol>` elements in the specimen: clip (viewfinder corners), loupe, pin (post on a ledge), regroup (a row with a dashed cut), pencil, sweep (three rays), sheets (3x2 grid), deep (drawer), fade (two sliders), darkroom (lamp), used (tick), not this (cross), back, next, on this Mac, pause (two bars), play (a triangle, outline only like every other glyph here). `back` and `next` are the geometry of Lucide's `chevron-left` and `chevron-right` (ISC licence, https://lucide.dev/icons/chevron-left), redrawn on the 20px canvas at 1.25px stroke; `next` also marks a closed disclosure and turns 90 degrees when it opens, and rotated +-90 degrees it is reused as the move-down/move-up glyphs on a pinned group. No other shape is borrowed. Colour is always `currentColor`; no icon is ever set in the live hue, which is why the quiet links (`rename`, `regroup`, `unpin`, `copy path`, `let go`, every disclosure-free text action) never carry one: only quiet buttons do. Any new icon must sit in the grid without standing out by weight, corner or detail.

---

## M8, 2026-12-25: components, clips and wording

Replaces, in the sections above: Sliders (now in a panel behind one button that says "colour and light", ends in words, no first-use hint), the hover row and end line of Ledge, Loupe (now the image page below), the meta line and copy path of Contact sheet, Deep drawer handle (removed), Back control labels. Type roles, colour roles, focus and the state matrix are unchanged. Reference: `step-6c-m8-mock.html`.

### Tokens

No colour token was added. The four `--end-*` swatches of 2026-12-25 went on 2026-12-27, when the slider ends became words again. `--dur-kept-hold` is 6000ms.

App values in `base.css`: `--row-h` 204px (132px under 760px), `--panel-max` 1720px.

### Components

**Wall.** Rows of frames at one height each. A row closes when its height would fall to the target or just above it, whichever is nearer. Gap 12 px both ways. Frames keep their aspect ratio. Rows are set when the view is composed and again when the window is resized, never because a picture arrived late (LS-03): an unknown ratio is measured first, for at most 700 ms on the first paint, and later corrections move only what is still below the fold. When half the frames are taller than 0.7, as in a library of phone screenshots, the target is 1.3 times higher.

**Group row.** One row that scrolls sideways, at the wall's height, out to the edge of the page (to the edge of its column in Deep). The height is adjusted so that the edge cuts the next print, showing at most 72 px or 45 percent of it; that cut is the only sign, with no word, arrow or scrollbar. Up to 24 frames, all of them reached by trackpad, shift and wheel, touch and arrow keys. Focus brings a print wholly into view. The row keeps its place for the visit.

**A border means you can change this.** Chips (tags, mood words) and open fields have a hairline border and 4 px radius. A word without a border is only said, such as the mood of a group, which comes from its images. Names, reasons, the project and notes are text that becomes a field on a click, with a text cursor and an underline on hover.

**Cross and plus.** A cross takes one thing away: 24 px target, always in view on a chip, on hover or focus for a swatch and a group, always on touch. A plus ends a line that can hold more, and the field opens in its place. Esc, Enter with nothing typed, or leaving it empty puts the plus back; the first two return focus to it. After adding, the field stays open for the next one. After removing, focus goes to the cross that took the place, and the quiet line offers undo for ten seconds. There are no edit modes. A pencil beside a group's pin on the Table opens its name in place; the pencil on the group page turns on the crosses that take images out.

**Opening block.** The lead with Fresh beside it: one row up to three frames, two rows from four, going on sideways out to the edge of the page. The height comes from the window and the lead only, so a new keep moves nothing but Fresh. The first group always starts below it. Under 700 px it is lead above, Fresh below, unless the lead is tall.

**Icon button.** 36 px box (28 px on a picture or beside a value), 44 px hit area, 20 px icon, ink-3; hover and pressed are ink, hover adds the paper fill. It always has an `aria-label` and a tip. When it changes meaning, icon and name change together. An underline of 1 px ink shows that the sliders behind the icon are not in the middle.

**Tip.** The control's name in meta on glass with a hairline, 6 px away. After 300 ms on hover, at once on keyboard focus, gone on Esc, click or leave. On touch there is no tip, so an icon used on touch must be one of (the two sweep icons show their word): search, sliders, pause, play, back, next, cross, plus, pin, pencil, tick, copy, link out. Anything else shows its word there: put back becomes a chip with icon and word, "keep as group" keeps its words, and a plus on an empty line says "mood", "group", "tag" or "colour".

**Glass chip.** The only surface that lies on a picture: glass fill, 4 px radius, ink text or icon. Used for put back, the still-clip mark, pause, the link and its actions, a failure.

**Segmented words.** Label type, 6 x 10 px padding, ink-3. The chosen one is ink on ledge (on glass inside Deep). It is a radio group. It replaces the browser's radio buttons in Settings and serves as the kind filter.

**Setting row.** Name in ink, value in ink-2, action icon beside the value. 40 px high, no rule. A line under it only for a consequence, and then always in view, before the choice is made.

**Sent mark.** The screen icon with an arrow leaving it, in ink, always followed by words: "goes to Claude", "sent to Claude". It is never an icon alone and never inside a disclosure (DR-13).

**New icons,** on the 20 px canvas at 1.25 px: `sent`, `out` (link out), `copy`, `again`, `plus`. `drawer` now means put back.

**Pin and put back stay in view (2026-12-25, Clement).** Shortening the words must not remove a control. The pin sits beside every group name and put back on the lead, both without hover. `pin` is now Lucide's pushpin (ISC licence, https://lucide.dev/icons/pin), because the old post on a ledge did not read as a pin: outline when the group is not pinned, filled when it is. That fill is the one exception to the no-fill rule.

### Clips on a wall

One rule for the Table, Deep, a group, search and the sweep. Sheets stay still.

| Question | Answer |
|---|---|
| Which | A clip starts at 60 percent in view and holds its place until under 25 percent. Order is reading order. The one under the pointer or with focus goes first. |
| How many | 4 at once, 2 under 760 px. The rest hold their still. |
| When none | Tab hidden; image page open; the wall is under Deep; two minutes with no pointer, key or scroll; the clips control is on still. A clip faded by the sliders does not play. |
| How | Muted, looped, inline, no controls, hidden from assistive technology. The frame's name says "clip". |
| Long clips | Over 30 seconds: twelve seconds from the start, looped. The image page plays all of it. |
| Big files | No source is set until the clip has a place. The daemon answers byte ranges and has no size limit, so the browser reads only what it plays. When a clip has been out of view for 30 seconds its source is removed. If it cannot start in 4 seconds the place goes to the next one and the still stays. |
| Still clip | Glass chip, bottom left, with the play icon. A link without a file has the link-out icon. |
| Cannot play | On an error the still stays for this visit and the place goes to the next clip. The image page says "can't play here". |
| Pause (WCAG 2.2.2) | One control in the bar for all, shown when the view has a clip. The choice is kept across visits and is also in Settings as "Clips: play, still". The image page has its own pause. |
| Frame rate | Chrome draws a page at the rate of the clips on it, so 30 a second with ordinary clips. Measured on 20 clips while scrolling: no late frame, no long task. Pausing them during a scroll did not change it, so they go on playing. |
| Reduced motion | Starts still, everywhere, also under the pointer. Pressing play in the bar or on the image page is a request, so it plays. |
| Battery | The cap, the idle stop and the hidden-tab stop are the measures. There is no battery check, because Safari has none. |
| To the image page and back | The moment is handed over both ways. Focus returns to the frame. |

### How we write in the interface

1. **Whose words.** His: notes, group names, projects, tags. Leave them whole. The machine's: as few as possible.
2. **Four reasons for a word.** It is a name, a value, a state he must act on, or a consequence he cannot undo or see. Otherwise it goes.
3. **Never explained inline:** what a control does (its tip says it), what is working as normal, where files are, that something can be undone, how a feature was built, what a screen is for.
4. **Always in words, always visible:** what leaves this Mac, a failure and its reason, a destructive choice, before it is chosen.
5. **Once.** A fact appears in one place on a screen. If the picture, position or typeface already says it, the word goes.
6. **First person** only in empty states and setup titles, one sentence each. Settings and controls do not narrate.
7. **Length.** An action is one or two words, a state at most three, a consequence at most ten.
8. **Icon or word.** An icon when it is on the tip list above and sits next to what it acts on. A word for a place, a choice, and "let go".

| Screen | Word budget, visible at rest, without his own words |
|---|---|
| Table | 10, plus one name per row |
| Image page | 12 |
| Search | 14 |
| Deep | 8, plus one name per row |
| Group | 8 |
| Sweep | 15 |
| Sheets | 25, plus name and why of each entry |
| Settings, whole page | 150 |
| Setup step, empty state | 20; 35 for first keep, which names four ways |

A new string needs a job from rule 2 and room in the budget, or another string leaves. `scripts/m8/shots.mjs --words` counts what is visible; the count includes his words, so compare like with like.
