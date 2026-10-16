# Step 4: Ideation

**Product:** Taste Library (working name)  ·  **Type:** local-first reference library (app + clipper + CLI + MCP server) for creative inspiration  ·  **Audience:** creators and builders who work with AI harnesses and collect inspiration from everywhere  ·  **Domain:** personal creative reference management and AI context retrieval

> Inputs: step-3-problem-definition.md (DR-01..35, EG-01..09, principles 1-5, T-01..08), step-2-waad-urd.md (URD-01..27, roles R1-R4, sequence models 1-2), DECISIONS.md (taste signal, type avoid-list). Method: seed-of-thought, three private strings, one per direction; the strings are not reproduced here or anywhere in the design. Median concepts (calm masonry grid plus sidebar) were discarded.

---

## Raw field

Twelve one-line concepts, four per seed, before narrowing.

**Seed A** (angles, ledges, long runs, round numbers)
1. Light Table: clips are frames that arrive latent and develop on a warm lit glass; browse by light, not by folder.
2. Three Ledges: a studio wall with three fixed ledges where frames lean against each other; nothing is a cell.
3. Lighthouse Sweep: once a day a slow beam crosses the library and lights exactly one old thing; nothing else moves.
4. Protractor: items placed by angle around a dial, warm to cool, snapping to a few degrees; no categories at all.

**Seed B** (echo, rocking repeat, maroon, strata, sleep)
5. Correspondence: every clip is a card posted to your future self; the library writes back when a task begins.
6. Tideline: clips wash up on a shore; the daily tide rearranges them into strata and brings old ones back.
7. Echo: speak a mood aloud and the library answers with what rhymes; voice-first retrieval.
8. Sleeping Studio: the library sleeps by default, wakes only when a task names it, and shows one dream on waking.

**Seed C** (repeated frequencies, oil, waves, alternating beat)
9. Tuner: taste as timbre; dials for warm/cool, grain/clean, loud/quiet; the AI receives a patch.
10. Pigment Tray: clips as daubs of pigment; mixing two yields a mood; the AI receives a mixed swatch.
11. Field Recording: everything is a take on one reel; scrub through time along a waveform of colour.
12. Score: clips as notation on staves; collections are staves; the AI reads a chord of five.

**Narrowing.** Kept 1+2 merged (process and place), 5 (voice and conversation), 9 (continuous field and instrument). They differ in organising model (ledges by development state, threads by exchange, positions on a field), in pace (slow reveal, epistolary, instant dial) and in material (paper and glass, ink and card, lacquer and felt). Dropped: 3 and 8 are features not products (they survive as DR-21 resurfacing), 4 and 10 collapse into 9, 6 and 11 are time-only models that fail URD-10's stable places, 7 fails URD-13 calm on a Mac that listens, 12 is too literal.

---

## Design Directions

### Direction A: The Light Table

**Core metaphor.** A photographer's light table in a bright studio. Every clip is a frame. It arrives latent (grey, undeveloped), develops as the daemon enriches it, and is fixed the first time the owner glances at it or after a day. The library is not a grid of cards; it is a few ledges on a warm glass with frames leaning in strips.

**Organising model and how it is browsed.** Three kinds of ledge, no folders. *Fresh*: what developed since the last visit (time-based, the only moving ledge). *Pinned ledges*: strips the daemon cut (a strip is a collection view, DR-18) that the owner pinned; pinning makes the place permanent so it can be learned (DR-19, URD-10). *Deep*: the drawer under the glass, everything unpinned, searchable, swept weekly (DR-21). Browsing is by light: two small dials, colour temperature (warm to cool) and brightness (dusk to noon), dim what is out of range (URD-06). A loupe opens any frame. Hovering a strip shows its *fixer note*: why these frames sit together, under ten words, plus its tags, all editable inline (DR-17, URD-10). Search is typing over the glass; results come back as a new strip laid on the table, images first (DR-20).

**How a clip arrives.** Hotkey, extension, share sheet or `taste add` (DR-01..06). A small matte-grey frame slides into the bottom corner with "kept · Fresh", renders within 300 ms and fades (DR-08). Nothing is asked (DR-07). An optional sliver "add a line" trails it for two seconds. The frame develops on the table, not in the confirmation: next visit it has colour, a palette strip and two mood words (DR-16). A frame that failed to save is shown dark with "not kept, retrying" (DR-09).

**How the AI side is presented to the human.** A *contact sheet*. When a task starts, the hook prints a sheet of five frames: hex strip, mood, one-line why, path, under 8k chars (DR-27, DR-28). The first line is the sheet's stamp: "Taste Library: 5 references, run `taste why`" (DR-30). In the app, a ledge called *Sheets* holds every sheet handed out, each stamped with the harness name and the task's first line, so the owner can hold what the model was given (URD-26). A "used / not this" mark on each frame writes back to its file (DR-33).

**Ecological.** The Mac daemon is the darkroom; clients are shutters that close in under a second (DR-26, URD-27). Negatives are files: one markdown frame plus assets, the source of truth (DR-10, URD-17); FTS and vectors are the chemistry, rebuildable (DR-11). Phone frames land latent via folder sync and develop on the Mac (DR-04, T-01). Harnesses receive prints (contact sheets), never the negatives (T-02); Claude Code gets hooks plus skill plus MCP, others get the AGENTS.md block and INDEX.md (DR-29, DR-31, DR-32). A frame sent to a cloud model carries a small "sent out for processing" mark while it is away (DR-13, URD-18).

**Interaction.** Tasks: clip (one gesture), glance (confirmation), lean (browse by light), loupe (detail), fix (accept or edit tags, feeds the vocabulary, DR-15, DR-17), pin (make a strip a ledge), sweep (weekly, at most ten frames, keep / discard / recut, DR-21, URD-16), read a sheet (`taste why` or the Sheets ledge). Feedback is the frame's finish: matte grey (latent), half-tone (developing), full colour (fixed). No counts anywhere (DR-23).

**Emotional.** Patience and craft. Clip: finished the moment the grey frame appears (EG-01, URD-03). Return: the glass opens on one developed frame and quiet ledges, never a flood, so anticipation beats guilt (EG-03, URD-08); warm paper, grain and receding chrome leave the owner calmer (EG-04, URD-12). Warmth: pencil notes in each frame's margin and the source line "saved while playing The Little Fox" (EG-05, DR-24, URD-14). A contact sheet looks like something a photographer hands over, so pride when showing it (EG-06, DR-25) and recognition when the output names the frames (EG-08, EG-09). The folder of negatives in Finder is the proof of ownership (EG-07, URD-19).

**Emotional arc.** Clip: eager, one gesture, grey frame, "kept", light. Return: curiosity (what developed?), absorbed in leaning and looping, calmer on leaving. AI handoff: hopeful, sees the stamp, reads the sheet, recognises the result.

**URDs addressed.** URD-01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 26, 27.
**URDs not addressed.** URD-25 (harness parity is plumbing, DR-31; the direction says nothing about it). Weak: URD-06 search-by-words-in-screenshot is served by search, not by the light dials.

**Candidate names.** Lightwell, Latent, Fixer.

**Assessment.** Turns the enrichment delay (URD-27 vs immediate searchability) into the metaphor instead of hiding it. Risk: photographic skeuomorphism (sprockets, film borders) and ledges collapsing into a masonry grid in practice. Guard: no film texture, frames vary only by aspect ratio, ledges have a fixed order the owner learns.

### Direction B: The Correspondence

**Core metaphor.** The library is a correspondent, a slow exchange between you and your future self. Each clip is a card you post. The library replies later, when a task begins or a week passes, with what rhymes.

**Organising model and how it is browsed.** A writing desk with one tray and a wall of pigeonholes behind it. The tray holds today's post. Pigeonholes are threads the daemon opens; a card can sit in several threads (URD-11). You read a thread as a conversation: your card, the library's reply (why it is here, two mood words), your pencil note. Search is asking a question on the desk ("the grainy dusk game"); the answer is a reply card listing what came back (DR-20). Browsing is by thread and by season, text-led.

**How a clip arrives.** The card is postmarked: date and "kept" in the corner, 300 ms (DR-08). A one-tap "add a line" follows, never precedes (DR-07).

**How the AI side is presented to the human.** A letter of introduction. At task start the hook writes a short letter in the owner's voice: "For this landing page, start from these five:" followed by hex, mood, path (DR-28), headed by the marker line (DR-30). A *Sent* thread per harness holds every letter with the task's first line (URD-26). Feedback is a reply slip (DR-33).

**Ecological.** The daemon is the post office; folder sync is the mail route for phone cards (DR-04); INDEX.md is the address book any agent can read (DR-32); the installer delivers the letter format to each harness (DR-31). Files are the cards (DR-10).

**Interaction.** Post, read the tray, open a thread, reply with a note, forward a thread to a harness by hand, weekly "returned post" of ten cards (DR-21). Voice notes are spoken letters (DR-05).

**Emotional.** Being known. A letter waiting is not a backlog (EG-03). The owner's voice appears in every reply because the library quotes their notes back (EG-05, URD-14, strongest of the three). A thread reads like a published exchange (EG-06). The letter is readable by a human, so certainty the library was consulted (EG-09); recognition (EG-08) depends on the letter carrying hex and paths, not prose.

**Emotional arc.** Clip: eager, postmark, light. Return: any post? read one reply, warmer. AI: hopeful, reads the letter, trusts.

**URDs addressed.** URD-01, 02, 03, 04, 05, 07, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 19, 21, 22, 23, 24, 25, 26.
**URDs not addressed.** URD-06 (visual search by colour and mood over imagery; the desk is text-led, images are small cards, against DR-23 imagery leads). URD-18, URD-20, URD-27 have no place in the metaphor.

**Candidate names.** Postscript, Correspondent, Return Post.

**Assessment.** Best warmth and best AI explainability; weakest on imagery and visual search, and postal skeuomorphism turns twee fast. Worth borrowing: the owner-voice letter header and empty states.

### Direction C: The Tuner

**Core metaphor.** Taste as timbre. The library is an instrument. Each clip is a sample the daemon places on a continuous field (warm to cool, grainy to clean, loud to quiet, still to moving). There are no shelves, only positions.

**Organising model and how it is browsed.** One plane, two visible axes, two more on dials; items are points that bloom into thumbnails as a dial passes them. Turn warm and everything cool dims. Pinch a region and it becomes a sheet of thumbnails. Typing sets the dials from the words ("grainy dusk" moves grain and brightness) (DR-20, URD-06). Correction is a drag: move a point and its tags change (DR-17). Collections are saved regions and may overlap (DR-18, URD-11).

**How a clip arrives.** A dot lands in the corner with "kept" (DR-08) and slides to its position over the next day as enrichment finishes.

**How the AI side is presented to the human.** A patch: dial settings (style tokens, DR-34: palette, type, mood, anti-patterns) plus the five nearest samples with paths (DR-28), headed by the marker line (DR-30). The app shows *Patches*, each a small dial-set with the task line (URD-26). MCP tools let the model turn the dials itself (DR-29).

**Ecological.** The daemon computes positions with local image vectors (DR-11, DR-13, URD-18); positions live in frontmatter (DR-10); harnesses receive patches, not the field (T-02).

**Interaction.** Dial, zoom, drag to correct, save a region, send a patch, weekly retune of ten outliers (DR-21). Everything continuous, few words.

**Emotional.** Play and mastery. Delight in turning a dial and watching the room change (EG-03); calmer because nothing asks to be read (EG-04). Patches make recognition strongest of the three (EG-08, URD-21: tokens the model cannot average away). Warmth is the weak point: a field of dots is sterile unless notes and source moments appear in the bloom (EG-05 at risk).

**Emotional arc.** Clip: eager, dot lands, curiosity where it settles. Return: play, absorbed, satisfied. AI: hopeful, patch stamp, recognition.

**URDs addressed.** URD-01, 02, 03, 05, 06, 07, 08, 09, 10, 11, 12, 13, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27.
**URDs not addressed.** URD-14 (inhabited warmth), URD-15 (a field of dots is not pride in taste), URD-04, URD-19, URD-20 silent. Conflict: positions drift when the model re-embeds, against DR-19 stable places (T-03), which feeds URD-07's fear of "this mess".

**Candidate names.** Timbre, Patchbay, Dial.

**Assessment.** Strongest search and strongest AI tokens, weakest warmth and place. Worth borrowing: the two dials as browse control and the patch as the style tokens file.

---

## Comparison matrix

F-type URDs: 18 (01, 02, 04, 05, 06, 09, 10, 11, 13, 16, 17, 18, 20, 21, 23, 24, 25, 27). E-type URDs: 9 (03, 07, 08, 12, 14, 15, 19, 22, 26).

| Direction | F covered | E covered | Strong EGs | Fatal gaps |
|---|---|---|---|---|
| A: Light Table | 17 / 18 (misses URD-25) | 9 / 9 | EG-01, 03, 04, 05, 06, 07, 09 | None. URD-25 is installer plumbing (DR-31), not an experience gap |
| B: Correspondence | 14 / 18 (misses URD-06, 18, 20, 27) | 9 / 9 (URD-22 weak) | EG-03, 05, 06, 09 | URD-06 visual search; DR-23 imagery leads is contradicted by a text-led desk |
| C: Tuner | 16 / 18 (misses URD-04, 20) | 6 / 9 (misses URD-14, 15, 19; URD-07 at risk) | EG-04, 08 | URD-14 warmth; position drift vs DR-19 stable places |

---

## Selected Direction: A, The Light Table

1. Widest coverage with no fatal gap: 17 of 18 F-type and 9 of 9 E-type URDs. The one miss (URD-25) is solved by DR-31 and DR-32 regardless of direction.
2. It makes the hardest constraint honest. Clients return in under 1 s and enrichment is queued (URD-27, DR-26), so a just-saved item is not yet searchable (constraint table, step 3). A latent frame says so without lying, which protects EG-01 and EG-02 (URD-03, URD-07).
3. It resolves T-03 structurally: pinned ledges give a stable, learnable place (DR-19, URD-10); strips are views, not moves (DR-18, URD-11); the fixer note is the reveal on hover (DR-17, principle 3).
4. Imagery leads by construction (DR-23, URD-12). Warm paper, grain and a quiet ground are already the owner's own taste signal (DECISIONS.md: Cosmos, PANTONE Studio, The Little Fox).
5. The contact sheet is one object in two places: the hook's injected digest (DR-27, DR-28, DR-30) and the Sheets ledge in the app (URD-26, EG-09). Nothing is explained twice.
6. The weekly sweep reads as editing a sheet, not deleting from a backlog (URD-16, EG-06, DR-21).

**Key tension to resolve in IA (Step 5).** Stable place (DR-19) versus development movement: frames move from Fresh to a pinned ledge or to Deep, and a visible "developing" state can read as pending work, which DR-23 forbids. Direction for Step 5: movement happens only on open, never animated live; Fresh shows frames, never a number; a latent frame is a finish, not a status badge; Deep is a drawer, not a list.

**Borrowed from B.** The letter-of-introduction voice for the contact sheet header and for empty states written in the owner's words (DR-24, EG-05). The Sent thread becomes the Sheets ledge.
**Borrowed from C.** The two dials (temperature, brightness) as the only browse control besides search (URD-06). The patch becomes the style tokens file attached to every sheet and to each pinned ledge (DR-34, URD-21).

---

## Conceptual Design

**What the system is to the user.** A light table in a bright studio where everything you have ever glanced at and wanted is already lying, developing on its own, and from which a contact sheet is handed to whoever starts work, human or model.

**Metaphor per perspective.**
- Ecological: darkroom and shutters. The daemon develops; clippers are shutters; harnesses receive prints, never negatives (DR-26, DR-28, T-02).
- Interaction: the light table. Lean, loupe, fix, pin, sweep, read a sheet.
- Emotional: a patient photographer's studio. Nothing is urgent, everything is kept, the work speaks and the owner's pencil is in the margin (URD-12, URD-14).

**Designer's mental model to communicate.**
1. A clip is a frame. It is kept the instant the shutter closes; it develops later (URD-02, URD-03, URD-27).
2. Frames live on ledges, not in folders. Fresh is the only ledge that changes by itself; pinned ledges stay where you put them; Deep holds the rest and search reaches everything (URD-05, URD-06, URD-10).
3. Strips are the daemon's groupings and every strip can say why. You can recut, rename or pin one in a tap (URD-09, URD-10, URD-11).
4. Everything the AI receives is a contact sheet you can hold. If there is no stamp, the library was not consulted (URD-21, URD-26).
5. The table is yours. Frames are files in a folder; the chemistry runs on your Mac; the drawer never fills (URD-17, URD-18, URD-19, DR-35).

**Vocabulary.**

| Term | What it is technically | Source |
|---|---|---|
| Frame | one clip.md plus assets folder | DR-10 |
| Latent / developing / fixed | enrichment state: written, enriching, enriched and seen | DR-26, DR-13 |
| Ledge | Fresh (since last visit), pinned (owner-promoted strip), Deep (drawer) | DR-19, DR-21 |
| Strip | a collection view from frontmatter lists; many-to-many | DR-18 |
| Fixer note | the "why here" line per strip and per tag | DR-17 |
| Dials | colour temperature and brightness filters over palette and mood data | DR-16, DR-20 |
| Loupe | clip detail view | DR-14, DR-17 |
| Sweep | weekly ritual, at most ten frames | DR-21 |
| Contact sheet | the ranked digest, under 8k chars | DR-28, DR-27 |
| Stamp | the visible marker line | DR-30 |
| Patch | style tokens file per library and per pinned ledge | DR-34 |

---

## Rapid Sketch

Plain-text layouts. Warm paper ground, imagery leads, no counts or badges (DR-23).

### 1. Library home: the table

```
+------------------------------------------------------------------------------+
|  taste                                               search over the glass_  |
|                                                        (o) warm   (o) dusk   |
|                                                                              |
|   +--------------------------+                                               |
|   |                          |   from the shelf                              |
|   |      one developed       |   "that dusk light, keep for the game menu"   |
|   |         frame            |   saved while playing The Little Fox          |
|   |                          |   ▮▮▮▮▮  grainy · warm                        |
|   +--------------------------+                                               |
|                                                                              |
|  FRESH                                                                       |
|   +----+ +------+ +----+ +--------+ +----+                                   |
|   |grey| |      | |half| |        | |grey|      (latent frames are matte,    |
|   |    | | img  | |tone| |  img   | |    |       no label, no number)        |
|   +----+ +------+ +----+ +--------+ +----+                                   |
|                                                                              |
|  dusk and grain                        on hover: "soft light, polygon        |
|   +------+ +----+ +--------+ +----+     shapes, warm gradient"  edit  recut   |
|   | img  | |img | |  img   | |img |                                          |
|   +------+ +----+ +--------+ +----+                                          |
|                                                                              |
|  type that carries a page                                                    |
|   +----+ +--------+ +------+ +----+                                          |
|   |img | |  img   | | img  | |img |                                          |
|   +----+ +--------+ +------+ +----+                                          |
|                                                                              |
|  ______________________________ deep ______________________________           |
|                     (drawer handle; opens to search and sweep)      sheets   |
+------------------------------------------------------------------------------+
```

Serves URD-05 (from the shelf, DR-21), URD-06 (dials, search), URD-08 and URD-12 (one frame, quiet ledges, no counts), URD-10 (fixer note on hover, DR-17), URD-11 (strips as views), URD-14 (owner's line and source moment, DR-24).

### 2. Loupe: one frame

```
+------------------------------------------------------------------------------+
|  <  back to the table                                            fixed · 3d  |
|                                                                              |
|  +------------------------------------------+   "that dusk light, keep for   |
|  |                                          |    the game menu"              |
|  |                                          |    (pencil, editable)          |
|  |                                          |                                |
|  |               image                      |   saved while playing          |
|  |                                          |   The Little Fox · 12 Sep      |
|  |                                          |                                |
|  |                                          |   ▮ 2a1f2e  ▮ 7a4b5c  ▮ d9a066 |
|  |                                          |   ▮ f2d9b8  ▮ 4b3a5e           |
|  |                                          |   grainy · warm                |
|  +------------------------------------------+                                |
|                                                                              |
|   on the strips: dusk and grain · game menus       why here: polygon shapes, |
|   tags: dusk, grain, polygon, menu, warm           warm gradient, soft light |
|         (tap any to edit; max seven)                                         |
|                                                                              |
|   source  thelittlefox.game/menu          pointer kept · get full media      |
|   file    ~/Taste/frames/2026-09-12-little-fox-menu.md                       |
|   processed on this Mac                   send to cloud model (off)          |
+------------------------------------------------------------------------------+
```

Serves URD-09 and URD-10 (bounded tags, why here, inline edit, DR-15, DR-17), URD-14 (note and source), URD-17 and URD-19 (visible file path), URD-18 (processed on this Mac, DR-13), URD-20 (pointer kept, explicit full media, DR-14), URD-21 (hex and mood as material, DR-16).

### 3. The two-second capture

```
 t = 0 s                        t = 0.3 s                      t = 2 s
+----------------------+       +----------------------+       +----------------------+
|  any page / frame /  |       |  any page / frame /  |       |  any page / frame /  |
|  terminal / video    |       |  terminal / video    |       |  terminal / video    |
|                      |       |                      |       |                      |
|   [hotkey held]      |  -->  |                      |  -->  |                      |
|                      |       |            +------+  |       |              ......  |
|                      |       |            | grey |  |       |              .add a. |
|                      |       |            | frame|  |       |              .line . |
|                      |       |            +------+  |       |              ......  |
|                      |       |          kept · Fresh|       |                      |
+----------------------+       +----------------------+       +----------------------+
 selection, region,             matte frame, no question,      fades; optional sliver,
 clipboard or front URL         rendered under 300 ms          never a form
 (DR-01..06)                    (DR-07, DR-08)                 (DR-07)

 failure:  dark frame  "not kept, retrying"  stays until the daemon succeeds (DR-09)
 phone:    share sheet shows the same grey frame; it develops after sync (DR-04)
```

Serves URD-01, URD-02, URD-03, URD-04, URD-27.

### 4. Sheets: what the AI was given

```
+------------------------------------------------------------------------------+
|  <  table                                   SHEETS                           |
|                                                                              |
|  Taste Library: 5 references, run `taste why`        claude code · 1 Oct     |
|  "build the landing page for the sample flip engine"                         |
|                                                                              |
|  +------+  Little Fox menu       screenshot   grainy · warm                  |
|  | img  |  ▮▮▮▮▮  why: dusk gradient and soft polygons match "warm, calm"    |
|  +------+  ~/Taste/frames/2026-09-12-little-fox-menu.md        used  not this|
|                                                                              |
|  +------+  PANTONE Studio card   web         dusty · heavy sans              |
|  | img  |  ▮▮▮▮▮  why: single large image card, muted rose ground           |
|  +------+  ~/Taste/frames/2026-08-30-pantone-studio.md         used  not this|
|                                                                              |
|  +------+  Cosmos wordmark       web         quiet · white                   |
|  | img  |  ▮▮▮▮▮  why: one bold grotesque, imagery does the talking         |
|  +------+  ~/Taste/frames/2026-08-02-cosmos.md                 used  not this|
|                                                                              |
|  ( two more frames )                                                         |
|                                                                              |
|  patch   palette ▮▮▮▮▮▮  type: one grotesque, no slop fonts  mood: dusk,     |
|          grain, quiet   avoid: saturated purple gradient (Anchor)            |
|                                                                              |
|  earlier sheets:  28 Sep cursor · "settings screen"    21 Sep claude code ·  |
|                   "poster for the beat tape"                                 |
+------------------------------------------------------------------------------+

 in the terminal, the same sheet is the first thing the model sees:
 Taste Library: 5 references, run `taste why`
 1. Little Fox menu · screenshot · grainy, warm · 2a1f2e 7a4b5c d9a066 · dusk
    gradient and soft polygons · ~/Taste/frames/2026-09-12-little-fox-menu.md
 ...
```

Serves URD-21 and URD-24 (hex, mood, why, path, under 8k chars, DR-28), URD-26 (stamp line, DR-30), URD-22 and URD-05 (used / not this, DR-33), URD-25 (same sheet per harness, DR-31), DR-34 (patch).

---

**Next.** Step 5 IA for the Light Table: app map (table, loupe, deep, sheets, setup and `taste doctor` per T-05), flows for clip, return and AI handoff, and the ledge-stability rules above. Names go to BrandNaming for the rename logged in DECISIONS.md; ranked input: Lightwell, Latent, Timbre, Postscript, Fixer.
