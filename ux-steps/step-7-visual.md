# Step 7: Visual Design

**Product:** Lightwell (CLI `taste`)  ·  **Type:** local-first reference library (app + clipper + CLI + MCP server)  ·  **Audience:** creators and builders who work with AI harnesses  ·  **Domain:** personal creative reference management and AI context retrieval

> Inputs: step-4-ideation.md (Direction A, The Light Table), step-3-problem-definition.md (EG-01..09, DR-22..24, principles 1-5), DECISIONS.md (taste signal, type avoid-list). Method: seed-of-thought, three private strings, one territory each; the strings are not reproduced anywhere. Outputs: this file, UX-DESIGN-SYSTEM.md, design-tokens.css, fonts/, step-7a-specimen.html, verification/specimen-light.png and specimen-dark.png.

> **Revised 2026-10-05 (hierarchy and type roles passes).** The two round dials are now two labelled sliders, `colour` (warm to cool) and `light` (dusk to noon), with a first-use hint and a `reset` link; the thumb is a ring and an ink dot, not a pointer on a clock face. The Loupe leads with the owner's note and folds everything operational into one closed disclosure; a sheet leads with its task. Type is nine named roles (`display`, `title`, `ledge`, `note`, `heading`, `body`, `label`, `meta`, `stamp`) in `tokens.css`, mapped to elements in `app/type.css` and tabled in `UX-DESIGN-SYSTEM.md`; `heading` is the only role added after the specimen. The text of the original gate 2 revision below still stands.

> **Revised 2026-10-05 (back control and list pass).** The Loupe's note is set at title size in italic (26/32), the one named exception to "italic belongs to note"; `app/type.css` holds it in one rule and `scripts/tokens-check.ts` allows exactly that rule, so there are still nine roles. One Back control (Lucide chevron-left and a label, no box, the chevron flush with the content edge) replaces the boxed back buttons and the stray back links. The Sheets list and the Settings navigation share one selectable list item: text on the content edge, a quiet ledge fill that hangs into the gutter, ink type when selected, and no side bar or rail anywhere. Details are in `UX-DESIGN-SYSTEM.md`, Components.

> **Revised after gate 2 (2026-10-01).** The live mark moved from amber to a calm slate blue (#3B5675 light, #8FAAC9 dark); the light ground shifted from yellow cream (hue about 38) to a rose-tinged bone (hue about 23); the dial pointers (now slider thumbs) are ink; uppercase and tracked stamp type are gone; italic is for the owner's pencil notes only; dark ink-3 is #9E9384; frame grain is 8 percent in one token. The three territories below are the record of the original seeds and keep their original colours; the chosen system section and everything after it are current. Authoritative values: `design-tokens.css` and `UX-DESIGN-SYSTEM.md`.

---

## Raw territories

Each seed was read for runs, repeats, special numbers and case rhythm, then turned into a full system. Only the derived design is recorded.

### Territory 1: Noon Paper

Read from the seed: long lowercase stretches broken by short capital bursts, two three-digit numbers that nearly match, a hard consonant cluster near the end. A quiet page with a few short emphases, two near-identical surfaces that differ by a hair, one hard accent.

- Palette: paper #F1EADF, glass #F8F3EA (the two near-identical surfaces), ledge #E6DDCF, ink #2B2622, warm greys #5E554C / #6B6155, one amber #B8742A, pencil blue-grey #4A5A6A.
- Type: Newsreader (variable optical size, italic for the owner's hand) and Commissioner (low-contrast humanist grotesque for chrome).
- Shape: prints are square-cornered (2px to kill aliasing), hairlines, no cards, no shadows beyond a contact shadow where a print lies on glass.
- Texture: fine paper grain at 4 to 5 percent over the ground; heavier grain on latent prints.
- Motion: opacity and filter only, nothing translates while the owner is reading; develop is one slow settle.
- Iconography: hairline set, 1.25px, round caps, drawn at pencil weight.
- Feel: a sunlit studio at noon where prints lie on frosted glass and nothing asks to be touched.

### Territory 2: Dusk Darkroom

Read from the seed: the digit three recurring, doubled letters and mirrored fragments, long dense capital runs at the end, four angular letterforms repeating. Triads, rocking repeats, chamfers, a heavy close.

- Palette: plum-grey ground #2B2630, slate #3A3542, safelight amber #E0A056, print white #EFE6DA, cold grey #9EA2AD.
- Type: Schibsted Grotesk (sharp newspaper grotesque) and Sometype Mono (stamp lines and paths).
- Shape: 6px chamfered corners, everything in threes (three ledges, three develop stops, three-column sheet).
- Texture: heavy grain at 9 percent, soft vignette on every surface.
- Motion: stepped, three discrete tones, no easing; a print comes up in three stops like a darkroom print.
- Iconography: 1.5px, square caps, angular joins.
- Feel: a darkroom under a safelight where prints come up in stops.

### Territory 3: Lamp and Linen

Read from the seed: many zeros, a long lowercase stretch with digits evenly interleaved, one angular letter repeating six times, a mirrored pair. Circles, a steady tick, diagonal leans.

- Palette: linen #EFE9DD, lamp ochre #D1A14C, sage shadow #8E9A86, ink #33302B, cool shadow #6C7A86.
- Type: Literata (sturdy reading serif) and Hanken Grotesk.
- Shape: circles everywhere, round dials, a circular loupe, a round "kept" mark; frames lean 1.5 degrees alternately left and right on the ledge.
- Texture: linen weave (fine crosshatch) rather than grain.
- Motion: slow periodic ticks, 600ms, a small regular pulse while enrichment runs.
- Iconography: 1.5px with dot terminals.
- Feel: a reading lamp over a linen table late in the evening.

---

## Critique

Anti-slop checks applied: the DesignTaste five-ingredient bundle (gradient, rounded card, serif headline, greeting, one purple CTA; counted only when unjustified), the CreativeDirector anti-patterns (median AI look, decoration with no job, symbolism invented after the fact, mixed icon strokes, a style anyone can wear), and the step-4 guard (no film texture, frames vary only by aspect ratio, ledges keep a fixed order).

| Check | T1 Noon Paper | T2 Dusk Darkroom | T3 Lamp and Linen |
|---|---|---|---|
| EG-01 finished and unburdened at save | Grey print appears, nothing else changes. Pass | Three-stop develop on the confirmation mark reads as "still working". Weak | Round kept mark with a tick pulse reads as pending. Weak |
| EG-02 quiet confidence nothing is lost | Stable paper ground, ledges in fixed order. Pass | Vignette and dark ground hide frame edges; Deep becomes a void. Weak | Pass |
| EG-03 treasure chest, not backlog | One developed frame on a quiet glass. Pass | Dense capital-run stamps and heavy grain feel like a queue. Fail | Pass |
| EG-04 calmer leaving than arriving, chrome recedes | Hairlines and paper; imagery is the only colour. Pass | Safelight amber on plum competes with imagery in light-room use; dark-first contradicts the warm paper primary. Fail as primary | Sage plus ochre read as a wellness app; leaning frames are motion the eye tracks. Weak |
| EG-05 warm and inhabited | Pencil-blue italic notes and source lines. Pass | Mono stamps and cold grey are terminal-cute, not a hand. Weak | Pass, warmest of the three |
| EG-06 pride, curator not hoarder | Sheet and ledges look like a publication. Pass | Chamfers and mono look like a dev tool. Weak | Circular loupe crops the image; a cropped print is not a publication. Fail |
| EG-07 theirs for good | Path and "processed on this Mac" in plain type. Pass | Pass | Pass |
| EG-08 output looks like theirs | Patch block with hex and avoid line. Pass | Pass | Pass |
| EG-09 sure the library was consulted | A ruled stamp line at the top of the sheet is unmistakable. Pass | Mono stamp strongest here. Pass | Stamp has no distinct device. Weak |
| DR-23 imagery leads, no counts or badges | Pass | Heavy grain fights imagery. Weak | Weave texture under imagery is skeuomorphic. Weak |
| Slop bundle (unjustified ingredients) | 0 of 5: no gradient on chrome, no cards, serif justified as the owner's voice, no greeting, no CTA colour | 1 of 5: neon-adjacent amber on dark edges toward "dark SaaS" | 1 of 5: ochre as decorative accent with no job |
| Step-4 guard | Pass | Chamfers are a film-border cousin. Weak | Leaning frames break "frames vary only by aspect ratio". Fail |
| A style anyone can wear | Paper plus hairlines is common; the ruled stamp, pencil notes and matte latent prints are the ownable assets. Gate 2 found cream plus amber plus tracked caps reads as the generated default, so the live mark and the ground were moved off it | Dark mono dev-tool look is widely worn | Sage and ochre wellness look is widely worn |

## Chosen system: Noon Paper, with the Darkroom as its dark mode

Territory 1 wins on EG-01, EG-03, EG-04 and EG-06, the four goals the home screen and the sweep live or die on, and it is the only territory that passes the step-4 guard without edits. The single borrow is Territory 2's darkroom: the dark mode is the same room with the lamps off (plum-brown grounds, the live slate blue lifted to #8FAAC9 as the one live mark), not a black dashboard. Territory 3's circles survive only where step 4 already asked for them (the two controls borrowed from Direction C, now two labelled sliders with a ring-and-dot thumb) and are not a new borrow. Nothing else crosses over.

Why it fits this product and not any product:

1. The metaphor is a light table, so the two surfaces are paper (room) and glass (lit table); the near-identical pair is the whole layout device. Panels are not cards, they are the glass.
2. The serif is justified as a voice, not a headline move: Newsreader appears only where a person speaks (ledge names, pencil notes, task line, empty states). The machine speaks Commissioner. Swapping the roles visibly breaks the pair (test from CreativeDirector type pairing).
3. Colour has one job each: the slate-blue live mark is the single live thing (stamp rule, sweep beam, selected edge; links and the focus ring share its hue), ink carries the slider thumbs, pencil blue-grey marks the owner's hand, the dark red marks failure. There is no brand colour and no CTA colour because the product has no CTA (DR-22, DR-35).
4. State is a finish, not a badge (DR-23): latent is matte grey with heavier grain (the source domain lettered small on frames wide enough to hold it), developing is a quarter-saturated print, fixed (enriched, nothing more) is full colour, failed is a veiled print with a red foot rule and the only state label in the system.
5. Grain is the owner's own taste signal (The Little Fox, DECISIONS.md): 4.5 percent on the ground so it reads as paper, not as a filter, and 8 percent on fixed prints (one token, `--frame-grain-opacity`; latent frames use twice that).

Needs the owner's eye: whether 8 percent grain on fixed prints is right once real screenshots sit in the frames; whether pencil blue-grey and the live slate blue are far enough apart to read as two roles (pencil is greyer and always italic text, live is bluer and never text in the voice face). The dark-mode glow at the top of the glass is removed, which also keeps "no gradients on chrome" without an exception.

---

## Emotional arc

| Moment | Intended feeling | Visual, motion and copy device |
|---|---|---|
| Clip | Finished, unburdened (EG-01) | A matte latent frame slides 6px up into the corner in 160ms, "kept · fresh" in meta type, holds 6s (1.6s before 2026-12-27), fades in 400ms. No colour, no sound, no question. The optional "add a line" sliver trails in pencil italic and disappears if ignored. |
| Glance (the confirmation) | Trust that it is kept (EG-01, EG-02) | The mark is the same object as the frame that will appear on Fresh: same grey, same grain, same corner radius. Recognition later closes the loop. |
| Return (open the table) | Anticipation, then calm (EG-03, EG-04) | One developed frame under "from the shelf" with the owner's note in pencil, then ledges. Fresh is labelled in lowercase ledge type like every other ledge, with no number. Nothing animates on open except the develop of frames that were latent last time, once, in 900ms. |
| Loupe | Absorbed, unhurried (EG-04, EG-05) | The print grows from its ledge position into the loupe in 280ms; chrome crossfades in 180ms. Right column opens with the pencil note (title size, italic), then one line of swatches with the mood words, then groups and tags, then one closed disclosure, "about this frame", that holds the source, the file path with `copy path` and "processed on this Mac" (EG-07), with `let go` set apart at the foot. |
| Sweep | Editing, not deleting (EG-06) | At most ten frames on one glass. A 2px live-mark line crosses the glass once in 2.4s and rests under the first frame. Copy: "ten frames from the drawer. keep, let go, or regroup." Letting go fades a frame to latent grey, not to nothing, and the file is moved to ~/Taste/let-go, not deleted. |
| AI sheet | Pride and certainty (EG-06, EG-08, EG-09) | A 2px live-mark rule across the top, then the stamp line left (``Lightwell: 5 references, run `taste why` ``) and the harness and date right, then the task in Newsreader title, once, with one meta line under it. Entries in a ruled list: picture, title, type and mood, the why as a sentence, swatches, and `used` and `not this` at the right; `copy path` appears at the end of the meta line on hover or keyboard focus only, and always in the Loupe. The style guide and the exact text sit in one closed disclosure below. The terminal shows the same stamp line as its first line. |
| Failure | Informed, not alarmed (EG-02) | The print stays where it is under a dark veil with a 2px red rule at its foot and the words "not kept, retrying" in failed colour. It never leaves the ledge until the daemon succeeds, then develops normally. No modal, no toast. |
| Empty state | Invited (EG-05) | Title in Newsreader: "Nothing on the glass yet." Then a pencil line in the owner's first person, with no imperative verb at the front: "The next thing I like, I keep, and it waits for me here." These are the step 6 wireframe lines (A9), which are the only empty-state copy. No illustration, no button. |

---

## Microcopy voice guide

One character: the owner writing to himself in the margin of a contact sheet. Lowercase inside the table (labels, ledge names, states), sentence case only for titles and the stamp. Short declaratives. No exclamation marks, no counts, no "you have", no "successfully", no emoji. The system never says "I". Numbers appear only where they are material (a date, a hex, "5 references" in the stamp because DR-30 requires it).

| Where | String |
|---|---|
| Kept confirmation | kept · fresh |
| Kept, with the optional sliver | add a line |
| Kept from the phone | kept · develops on the Mac |
| Kept while offline | kept here, develops when the Mac is back |
| Failure | not kept, retrying |
| Failure, second day | still not kept. the file is in ~/Taste/pending if you want it now |
| Empty table | Nothing on the glass yet. |
| Empty table, pencil line | The next thing I like, I keep, and it waits for me here. |
| Empty group | Empty for now. Things will settle here. |
| Empty sheets | No AI has asked yet. When one starts design work, what I handed it shows up here. |
| Fresh ledge label | fresh (ledge type, like every other ledge) |
| Fresh fixer note | developed since Tuesday |
| Group fixer note | soft light, polygon shapes, warm gradient |
| Group header actions | rename, regroup, unpin |
| Sweep opening | ten frames from the drawer. keep, let go, or regroup. |
| Sweep, letting go | let go. moved to ~/Taste/let-go, not deleted. |
| Sweep closing | that is the sweep. same time next week. |
| Setup, first run | this is your table. frames are files in ~/Taste. the chemistry runs here, on this Mac. |
| Setup, harness | claude code will get a sheet at the start of design work. the first line is always the stamp. |
| Stamp line | ``Lightwell: 5 references, run `taste why` `` |
| Sheet patch, avoid line | avoid: saturated purple gradient |

---

## Motion spec

| Event | Duration | Easing | Property |
|---|---|---|---|
| Kept mark in | 160ms | ease-out | opacity 0 to 1, translateY 6px to 0 |
| Kept mark hold | 6000ms | none | static |
| Kept mark out | 400ms | ease-out | opacity 1 to 0 |
| Fixer note reveal (hover or focus-within) | 180ms | ease-out | opacity only |
| Develop (latent to fixed, on open only) | 900ms | settle, cubic-bezier(0.2, 0.6, 0.2, 1) | filter saturate and contrast, opacity |
| Loupe open and close | 280ms | settle | transform of the shared frame; chrome crossfade 180ms |
| Slider move | 120ms | ease-out | opacity of the faded frames (the same 120ms turns the disclosure arrow) |
| Sweep beam | 2400ms | linear | one pass of a 2px live-mark line across the glass, then rests under the first frame |

Reduced motion (`prefers-reduced-motion: reduce`): kept mark appears without translate, fades out in 120ms; develop, loupe, slider and sweep are 0ms; fixer note reveal is 120ms. The sweep beam becomes a static live-mark rule under the first frame.

Never animates: ledge order, frame position while the owner is viewing (movement between ledges happens only between sessions), grain, the ground, text, the stamp, counts (there are none), anything on a timer while the table is open. No parallax, no spring overshoot, no skeleton shimmer, no spinner.

---

## Do and do not

Do

- Let the print carry its own state through finish (grey, quarter colour, full colour, veiled).
- Keep paper and glass within 1.1 contrast of each other; the layout reads from that pair alone.
- Use the live mark once per screen at most, for the one live thing (stamp rule, sweep beam or selected edge). Links and the focus ring share its hue; slider thumbs are ink.
- Set every label, ledge name (Fresh included) and the stamp in lowercase or sentence case, upright; italic is for the owner's pencil notes only (the Loupe note at title size is the one note set larger).
- Set anything a person says in Newsreader and anything the machine says in Commissioner.
- Show the file path and "processed on this Mac" in plain type wherever a frame is open.
- Write empty states as the owner's own margin note.
- Keep ledges in a fixed order the owner can learn; Fresh first, pinned in pin order, Deep last.
- Bundle the three woff2 files locally; the app must look the same offline.

Do not

- Do not add counts, badges, dots, unread markers, progress bars or spinners.
- Do not add drop shadows, blur, glass blur, gradients on chrome (no glass highlight, no beam gradient), or large radii.
- Do not use uppercase or tracked-out type for any label, heading or the stamp, and do not set accent words in italic.
- Do not write "strip" anywhere in the UI; the word is **group** (files and code keep `strips`).
- Do not add film sprockets, borders, tape, pins or paper-clip skeuomorphism.
- Do not use a brand colour, a CTA colour, a purple, or a neon on the dark ground.
- Do not use emoji or stock icon packs; draw new icons at 1.25px, round caps, 20px canvas. The one borrowed shape is the chevron pair from Lucide (ISC), redrawn on that canvas.
- Do not mark a selection with a bar, rail or border on the left or right of an item; use the quiet fill and ink type.
- Do not grey out, blur or hide failed frames; veil them and label them.
- Do not animate anything while the owner is reading, and nothing on a timer.
- Do not use Inter, Space Grotesk, Instrument Serif, Geist, Syne, Fraunces, DM Sans, Satoshi, General Sans, Cabinet Grotesk, Bricolage Grotesque, Plus Jakarta Sans, Manrope, Playfair Display, Poppins or Roboto anywhere, including in generated sheets or exported pages.

---

**Next.** Step 8 evaluation: heuristic pass on the specimen screens against EG-01..09, a think-aloud on the real table once M0 renders real frames, and a contrast re-check on actual screenshots inside frames (imagery changes how the paper reads, per Albers).

---

## M8, 2026-12-25: pictures first, and clips that move

Replaces in this file: the Return, Loupe, Sweep and Empty state rows of "Emotional arc" where they name removed words; the microcopy rows for the empty table's pencil line, the empty group, the empty sheets, the group fixer note and actions, the sweep opening and closing, and setup; and, in "Motion spec", "anything on a timer while the table is open" for clips only. Everything else on this page stands: the palette, the nine type roles, grain, finish as state.

### Hierarchy

1. **Size.** The lead is about half the window high, up from 360 px. A row is 204 px, up from 132 px (132 px under 760 px wide). The glass may be 1720 px wide, up from 1360 px. On the same library at 1440 x 900 the first screen is mostly pictures; before, the right half beside the lead was empty.
2. **Edges.** The rows of the months end on the right edge, and the lead and Fresh share top and bottom. In Fresh and in a group row the edge cuts the last print, because the row goes on (corrected 2026-12-27). The order comes from alignment, so no rule, card or heading has to make it.
3. **Face.** The voice face names a place (fresh, a group, a month, a settings section). The machine face names a property. A border round a word means you can change it; a word without one is only said. That difference replaces the headings "groups", "tags", "why here" and "closest".
4. **Words last.** A word is there when it is his, a name, or a consequence.

### Clip motion

| Event | Duration | Property |
|---|---|---|
| Still to motion | 180 ms, `--dur-reveal` | opacity of the clip over its own still; the corner mark fades out in the same time |
| Motion to still | 180 ms | the same, back to the still |
| Clip to image page | 280 ms, `--dur-loupe` | the frame grows into place, and the clip goes on from the same moment |
| Colour and light, clips control | 0 ms | the icon changes; nothing else moves |

The still is the picture at one second, so a clip longer than two seconds starts at one second. Motion then begins from the picture already on screen, without a jump.

### Do and do not, added

- Do let a clip that plays carry no mark. Its motion is the mark.
- Do keep the glass chip for the only words and icons that lie on a picture: put back, still clip, pause, link, failure.
- Do not put a title, date, type or count under a picture on the Table, in Deep, a group or search.
- Do not add a hover zoom, a progress bar or a duration to a clip.
