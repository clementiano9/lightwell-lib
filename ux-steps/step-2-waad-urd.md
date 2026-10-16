# Step 2: WAAD + URD Synthesis

**Product:** Taste Library  ·  **Type:** local-first reference library (app + clipper + CLI + MCP server) for creative inspiration  ·  **Audience:** creators and builders who work with AI harnesses and collect inspiration from everywhere  ·  **Domain:** personal creative reference management and AI context retrieval

> Inputs: step-1-research.md and research/stream-{1,2,3,5}. Every WAN id below exists in those files. Affect-tagged WANs are the only ones cited by E-type URDs.

---

## A. WAAD (Work Activity Affinity Diagram)

### Theme 1: The library is a voice, not a vault

| Sub-cluster | WANs |
|---|---|
| Examples are the vocabulary designers think and talk in | WAN-001, WAN-002 |
| A board has no single correct reading; structure must not force one | WAN-004, WAN-010 |
| Collecting is a pleasure and part of self-image | WAN-003, WAN-005 |
| Removing is editing: curation as the creative act | WAN-113, WAN-005 |

**Insight: Saving is how a creator thinks and shows who they are; the collection is working material and a statement of taste, not an archive to be filed away.**

### Theme 2: A save is a small promise

| Sub-cluster | WANs |
|---|---|
| Capture happens with no ceremony, often as a screenshot | WAN-003, WAN-012, WAN-204 |
| Lag or silence after saving breaks trust in the whole library | WAN-110, WAN-111 |
| Choosing a board or destination at save time is friction | WAN-106, WAN-007 |
| Phone and non-Safari gaps force multi-app relays | WAN-207, WAN-114, WAN-112 |
| Thin clients die (MV3 30 s idle); hotkeys are free on macOS | WAN-314, WAN-315 |

**Insight: The instant of saving is the whole emotional contract; if it hesitates, asks a question, or disappears for five minutes, the person stops believing anything is kept.**

### Theme 3: People do not forget to save; they forget they saved

| Sub-cluster | WANs |
|---|---|
| Saved items are rarely reopened | WAN-201, WAN-206, WAN-318, WAN-007, WAN-008 |
| The failure is timing: nothing comes back when the work starts | WAN-202, WAN-007 |
| Fear of "this mess": many similar thumbnails, no idea what is in there | WAN-012, WAN-205, WAN-104 |
| Backlog turns into guilt, hoarding into distress | WAN-013, WAN-011 |
| Resurfacing and pruning cards are the praised counter-move | WAN-105, WAN-208 |

**Insight: The library dies at the return, not at the capture; the item has to come back on its own at the moment a task needs it, or it was never really saved.**

### Theme 4: Nobody wants to file, and nobody trusts a machine that files loudly

| Sub-cluster | WANs |
|---|---|
| Classification is the hard step people defer | WAN-007, WAN-009 |
| Folders and tags do not improve retrieval; search and scrolling do | WAN-008, WAN-009 |
| Neither folders nor tags match "how I see things" | WAN-010 |
| Zero-filing calm is the product promise people love | WAN-103, WAN-206, WAN-205 |
| Auto-tag fails on non-article media, over-details, or runs away (94 tags) | WAN-105, WAN-104, WAN-209 |
| Decorative organisation is a "smarter graveyard" unless it drives resurfacing; owner vocabulary and caps are the trust mechanism | WAN-208 |
| Handing all organisation to AI lowers retrieval skill and enjoyment | WAN-011 |

**Insight: The sweet spot is quiet, bounded, overridable structure: the machine sorts so the person never has to, but the person can always see why and say no.**

### Theme 5: Serenity is a feature people switch tools for; emptiness reads as lonely

| Sub-cluster | WANs |
|---|---|
| Ads, AI slop and comments drove people out of Pinterest to sanctuaries | WAN-102, WAN-101, WAN-106 |
| Loud UI is itself a reason to leave; "put itself more in the background" | WAN-206 |
| Endless scroll and daily reference floods overwhelm | WAN-006, WAN-113 |
| Calm technology: periphery first, person controls what comes to the centre | WAN-014 |
| Beauty buys tolerance of minor flaws only | WAN-015 |
| Clutter appears even in sparse spatial boards | WAN-010 |
| Too clean becomes "soulless" and "lonely"; AI feature creep breeds weary disengagement | WAN-101, WAN-115 |

**Insight: Calm is earned by removing everything that is not the person's own material, but the result must still feel inhabited by them or it turns cold.**

### Theme 6: After Pocket, a saved thing has to be a file you own

| Sub-cluster | WANs |
|---|---|
| Local-only AI is a hard condition for anything personal | WAN-203, WAN-204, WAN-209 |
| Shutdown trauma: "a platform that won't disappear" | WAN-108, WAN-109 |
| Loved local libraries are expected on every device, offline | WAN-112, WAN-111 |
| No import, no export and free-tier caps feel like lock-in and punishment | WAN-105, WAN-106 |
| Copyright and privacy favour pointer-first, personal, local storage | WAN-317 |
| Plain files are the lowest common denominator; grep is proven retrieval | WAN-311 |

**Insight: People now buy longevity before features; a clip they cannot read, move or export as a plain file is a loan they expect to be recalled.**

### Theme 7: The model has components but no taste

| Sub-cluster | WANs |
|---|---|
| AI design output is averaged and recognisably "AI" | WAN-211, WAN-212, WAN-213 |
| Hand-fed references, hex palettes and style guides fix it | WAN-215, WAN-213, WAN-210 |
| Sessions forget; the reference has to be re-supplied every time | WAN-211 |
| Vendor hooks exist but are cloud, paid, image-only and user-prompted | WAN-107, WAN-108 |

**Insight: The owner's saved references are the missing design decision; today they reach the model by copy-paste and screenshot, which is the loop Taste Library exists to close.**

### Theme 8: "Automatically knows" needs a deterministic path

| Sub-cluster | WANs |
|---|---|
| Models skip voluntary tool calls and skills do not reliably auto-trigger | WAN-306, WAN-214, WAN-301 |
| Deterministic injection exists per harness, unevenly | WAN-309, WAN-310, WAN-308, WAN-307 |
| Every channel is capped: 2,048-char descriptions, 10k-char hooks, 1,536-char skill entries, 25k-token output | WAN-305, WAN-309, WAN-307 |
| Discovery is keyword matching on names and descriptions; instructions help some models | WAN-303, WAN-304 |
| Agentic grep beats RAG for Claude Code; vectors still earn a place for images and audio | WAN-311, WAN-312, WAN-313, WAN-316 |
| Transports and config differ per harness | WAN-302 |

**Insight: Hoping the model asks the library is a coin flip; a hook that places a short ranked digest with file paths in front of it is the only reliable form of "it just knows".**

---

## B. URDs (Usage Research Data)

Type F = functional, E = emotional (felt state). 27 URDs: 18 F, 9 E.

**[URD-01] [Theme 2] [Clipper] [Type: F]**
Capture any inspiration (URL, screenshot, image, video link, voice note, text, prompt, script, file) from any surface (browser, phone share sheet, global hotkey, Finder, CLI) in one gesture with no mandatory decision at save time.
Supporting WANs: WAN-003, WAN-012, WAN-106, WAN-114, WAN-207, WAN-204

**[URD-02] [Theme 2] [Clipper] [Type: F]**
See an immediate, visible confirmation (under one second) that the item is kept, with a glance at where it landed.
Supporting WANs: WAN-110, WAN-111, WAN-114, WAN-314

**[URD-03] [Theme 2] [Clipper] [Type: E]**
Needs to feel finished and unburdened the instant they save, trusting it is kept, instead of doubting and re-saving.
Supporting WANs: WAN-110, WAN-003, WAN-114, WAN-207

**[URD-04] [Theme 2] [Clipper] [Type: F]**
Get a clip from the phone into the local Mac library without emailing, texting or a Raindrop-to-Eagle relay.
Supporting WANs: WAN-207, WAN-112, WAN-114

**[URD-05] [Theme 3] [Returner, AI-delegator] [Type: F]**
Have relevant references resurface at the moment a task starts, without having to remember they exist.
Supporting WANs: WAN-202, WAN-201, WAN-318, WAN-007, WAN-208

**[URD-06] [Theme 3] [Returner] [Type: F]**
Re-find any saved item by what it is (content, colour, mood, type, source, words in a screenshot) rather than where it was filed, including visual search over images and screenshots.
Supporting WANs: WAN-012, WAN-204, WAN-103, WAN-008, WAN-205

**[URD-07] [Theme 3] [Returner] [Type: E]**
Needs to feel quiet confidence that nothing saved is lost, instead of anxiety about "this mess".
Supporting WANs: WAN-012, WAN-205, WAN-104, WAN-011

**[URD-08] [Theme 3] [Returner, Curator] [Type: E]**
Needs to feel the library is a treasure chest they are glad to open, instead of a backlog that owes them work.
Supporting WANs: WAN-013, WAN-201, WAN-011, WAN-103

**[URD-09] [Theme 4] [Clipper, Curator] [Type: F]**
Have every clip categorised automatically (type, palette, mood, subject) across all media types, with a bounded tag count drawn from an owner-shaped vocabulary, so filing is never required.
Supporting WANs: WAN-105, WAN-209, WAN-208, WAN-104, WAN-206, WAN-205, WAN-009

**[URD-10] [Theme 4] [Curator] [Type: F]**
Inspect why an item was grouped and override any automatic tag or grouping; keep a browsable location-based place (shelves) alongside search.
Supporting WANs: WAN-009, WAN-008, WAN-010, WAN-011, WAN-208

**[URD-11] [Theme 1] [Curator] [Type: F]**
Place one item under several readings at once (multiple collections or moods), since references are interpretive, not exclusive.
Supporting WANs: WAN-004, WAN-010, WAN-002

**[URD-12] [Theme 5] [Returner] [Type: E]**
Needs to feel calmer after opening the library than before, with the interface receding behind their own imagery.
Supporting WANs: WAN-014, WAN-015, WAN-101, WAN-206, WAN-113

**[URD-13] [Theme 5] [Returner] [Type: F]**
See only their own material: no ads, no feeds of others' content, no AI-generated filler, no features pushed at them.
Supporting WANs: WAN-102, WAN-101, WAN-115

**[URD-14] [Theme 5] [Returner, Curator] [Type: E]**
Needs to feel the library is warm and inhabited by them (their notes, their voice), instead of sterile and lonely.
Supporting WANs: WAN-101, WAN-005, WAN-003

**[URD-15] [Theme 1] [Curator] [Type: E]**
Needs to feel pride in their taste when reviewing or showing the library, as a curator rather than a hoarder.
Supporting WANs: WAN-005, WAN-113, WAN-011

**[URD-16] [Theme 1, 3] [Curator] [Type: F]**
Prune and edit (keep, discard, merge, re-group) as a light periodic ritual, with resurfacing cards that bring old items back for review.
Supporting WANs: WAN-113, WAN-105, WAN-011, WAN-208

**[URD-17] [Theme 6] [Clipper, Returner, AI-delegator, Curator] [Type: F]**
Have every clip exist as a plain file they can read, grep, move and export in one command, with no vendor-only database as the source of truth.
Supporting WANs: WAN-109, WAN-108, WAN-105, WAN-311, WAN-112

**[URD-18] [Theme 6] [Clipper, AI-delegator] [Type: F]**
Have all AI processing (tagging, OCR, transcription, embedding) run locally by default; nothing leaves the machine without an explicit action.
Supporting WANs: WAN-203, WAN-204, WAN-209, WAN-316, WAN-313

**[URD-19] [Theme 6] [Clipper, Returner, Curator] [Type: E]**
Needs to feel the library is theirs for good, safe from shutdown, lock-in and caps, instead of wary about the next migration.
Supporting WANs: WAN-109, WAN-108, WAN-106, WAN-203, WAN-112

**[URD-20] [Theme 6] [Clipper] [Type: F]**
Store pointer, metadata, thumbnail, captions and own notes by default; download full media only on an explicit per-item action.
Supporting WANs: WAN-317, WAN-109, WAN-111

**[URD-21] [Theme 7] [AI-delegator] [Type: F]**
When the AI starts a design or creative task, hand it the owner's relevant references as concrete material (hex palette, type, mood words, example files, paths) rather than adjectives like "modern".
Supporting WANs: WAN-210, WAN-211, WAN-212, WAN-213, WAN-215, WAN-107

**[URD-22] [Theme 7] [AI-delegator] [Type: E]**
Needs to feel relief and recognition when the AI's output looks like theirs, instead of disappointment at the generic "AI look".
Supporting WANs: WAN-210, WAN-211, WAN-212

**[URD-23] [Theme 8] [AI-delegator] [Type: F]**
Have retrieval triggered deterministically (hook, skill, managed context file) in Claude Code first, with pull-based MCP tools as the deep path and greppable files as the zero-integration fallback.
Supporting WANs: WAN-214, WAN-306, WAN-301, WAN-309, WAN-311, WAN-307, WAN-308

**[URD-24] [Theme 8] [AI-delegator] [Type: F]**
Receive, as the harness, a short ranked digest with file paths that fits every channel cap (10k-char hook, 2,048-char description and instructions, 1,536-char skill entry, 25k-token output).
Supporting WANs: WAN-305, WAN-309, WAN-307, WAN-303, WAN-304

**[URD-25] [Theme 8] [AI-delegator] [Type: F]**
Use the same library from Cursor, Codex, Gemini CLI and others through a managed AGENTS.md block, portable skills, a stdio MCP server and a per-harness installer.
Supporting WANs: WAN-308, WAN-310, WAN-302, WAN-307, WAN-306

**[URD-26] [Theme 8] [AI-delegator] [Type: E]**
Needs to feel sure the AI actually consulted the library (a visible trigger and named references), instead of confusion about whether the skill applied.
Supporting WANs: WAN-214, WAN-306, WAN-211

**[URD-27] [Theme 2, 8] [Clipper] [Type: F]**
Have capture clients return in under a second while a resident local process does the heavy work (OCR, transcription, embeddings), so no clipper depends on a service worker staying alive.
Supporting WANs: WAN-314, WAN-315, WAN-316, WAN-313, WAN-312

---

## C. Work Roles

### R1. The Clipper (in the moment)
Context: mid-browse, mid-game, mid-video, mid-conversation; attention is on the thing, not the tool. Mac and phone.
- Goals: keep this now; decide nothing; get back to what they were doing.
- Pain points: destination prompts and board picking (URD-01), silent or lagging saves (URD-02, URD-03), phone-to-Mac relays (URD-04), screenshot piles that never get looked at again (URD-06).
- Key WANs: WAN-003, WAN-012, WAN-106, WAN-110, WAN-114, WAN-204, WAN-207, WAN-314, WAN-315

### R2. The Returner (browser who wants calm and resurfacing)
Context: opens the library deliberately to wander, to find a specific thing, or because something resurfaced; wants a sanctuary.
- Goals: find by feel or by content, be reminded, feel calmer leaving than arriving.
- Pain points: items never reopened (URD-05), fear of the mess (URD-07), backlog guilt (URD-08), loud UI and feeds (URD-12, URD-13), sterile emptiness (URD-14).
- Key WANs: WAN-006, WAN-007, WAN-013, WAN-014, WAN-015, WAN-101, WAN-102, WAN-103, WAN-201, WAN-202, WAN-206, WAN-318

### R3. The AI-delegator (works through a harness)
Context: starts a task in Claude Code (first), Cursor, Codex or Gemini CLI; expects the AI to already know their taste; does not want to paste references by hand.
- Goals: output that looks like theirs on the first pass; proof the library was consulted; same behaviour in every harness.
- Pain points: generic AI look (URD-21, URD-22), tools and skills not triggering (URD-23, URD-26), context caps (URD-24), per-harness config drift (URD-25), cloud-only AI near personal material (URD-18).
- Key WANs: WAN-107, WAN-210, WAN-211, WAN-212, WAN-213, WAN-214, WAN-215, WAN-301, WAN-303, WAN-305, WAN-306, WAN-309, WAN-311

### R4. The Curator (tender of the collection)
Context: occasional, unhurried; reviews what accumulated, prunes, regroups, checks that the auto-structure still reads as "how I see things".
- Goals: a library that reflects taste, not volume; structure they can see and correct; files they own.
- Pain points: runaway or opaque auto-tags (URD-09, URD-10), single-reading structures (URD-11), no pruning ritual (URD-16), lock-in (URD-17, URD-19), wanting pride not shame (URD-15).
- Key WANs: WAN-004, WAN-005, WAN-009, WAN-010, WAN-011, WAN-105, WAN-108, WAN-109, WAN-113, WAN-205, WAN-208, WAN-209

---

## D. Flow Models

### Sequence model 1: Clip something in two seconds from anywhere

```
Trigger: owner notices something worth keeping (page, frame, sound, sentence)
   |
   v
[1] Invoke  : Mac hotkey / extension icon / phone share sheet / `taste add` / drag to menubar
   |           (today: hunt for the right app, pick a board, or text it to self   WAN-106, WAN-207)
   v
[2] Grab    : client reads selection or page or screenshot or clipboard or audio
   |           returns in <1 s; no destination question                           WAN-314, WAN-315
   v
[3] Confirm : small quiet mark (thumbnail + "kept") fades; optional one-tap note
   |           (today: queue shows nothing for 5 min, user re-saves              WAN-110)
   v
[4] Hand off: daemon writes clip.md + asset; enrichment queued
   |           Readability / OG / yt-dlp metadata / whisper / OCR / CLIP           WAN-316, WAN-313
   v
[5] Settle  : auto-categorise (bounded tags, owner vocabulary, palette, mood)      WAN-209, WAN-208
   |           index FTS + vectors as derived cache                                WAN-312, WAN-311
   v
Owner is already back in what they were doing. Breakdown points: [1] surface missing on
phone (WAN-207, WAN-114); [3] confirmation absent (WAN-110); [5] tags flood (WAN-209).
```

### Sequence model 2: AI starts a task and pulls the right references

```
Trigger: owner types "build the landing page for X" in Claude Code
   |
   v
[1] Hook     : UserPromptSubmit / SessionStart runs `taste digest --for "<prompt>"`     WAN-309
   |            (Cursor: sessionStart only; Codex/Gemini: equivalent hooks)             WAN-310
   v
[2] Rank     : daemon greps clip.md + FTS, optional vector hop for images             WAN-311, WAN-312
   |            returns top-N digest <10k chars: title, mood, palette hex, path         WAN-305, WAN-309
   v
[3] Inject   : digest enters context with a visible line "Taste Library: 5 refs"       WAN-214, WAN-306
   |            (today: model never calls the tool unless nudged)
   v
[4] Deep path: model calls MCP `search_references` / `get_reference` if it needs more   WAN-301, WAN-303
   |            or just reads the files by path                                        WAN-311
   v
[5] Produce  : output names the references it used                                    WAN-215, WAN-210
   |
   v
[6] Learn    : owner marks "yes, that one" or "not this"; feedback lands in clip.md    WAN-011
Breakdown points: [1] no per-prompt hook in Cursor (WAN-310); [2] digest over cap gets
truncated to a file path preview (WAN-309); [3] no visible trigger leaves owner unsure (WAN-214).
```

### Journey map R1: Clipper

```
Stage    | Notice            | Invoke              | Decide               | Confirm              | Return to work
Doing    | sees frame/page   | hotkey or share     | (should be none)     | glance at mark       | back in flow
Thinking | "that light"      | "where is the thing"| "which board?"       | "did it take?"       | "fine, it's kept"
Today    | eager             | hunting (WAN-207)   | friction (WAN-106)   | doubt (WAN-110)      | forgets it exists
Emotion  | ^ eager           | v impatient         | v annoyed            | v doubtful           | - neutral
Target   | ^ eager           | ^ one gesture       | - no question asked  | ^ relief, finished   | ^ light, unburdened
WANs     | WAN-003, WAN-012  | WAN-207, WAN-114    | WAN-106, WAN-007     | WAN-110, WAN-111     | WAN-003
```

### Journey map R2: Returner

```
Stage    | Open               | Orient              | Wander or search      | Find or resurface      | Leave
Doing    | opens app/folder   | scans shelves       | scroll, type a mood   | opens item, reads note | closes
Thinking | "what's in here"   | "so much"           | "something warm, grainy"| "I forgot I had this"| "that was nice"
Today    | guilt (WAN-013)    | overwhelm (WAN-006) | lost in thumbs (WAN-012)| rarely happens (WAN-201)| disengaged (WAN-115)
Emotion  | v guilty           | v overwhelmed       | v anxious             | ^ surprised            | - flat
Target   | ^ anticipation     | ^ calm (WAN-014)    | ^ absorbed (WAN-103)  | ^ delighted, proud     | ^ calmer than before
WANs     | WAN-013, WAN-011   | WAN-006, WAN-206    | WAN-012, WAN-105      | WAN-202, WAN-318       | WAN-015, WAN-101
```

### Journey map R3: AI-delegator

```
Stage    | Start task          | Expect taste         | Check                 | Review output          | Iterate
Doing    | types prompt        | waits                | reads context line    | compares to own taste  | corrects
Thinking | "it knows my stuff" | "did it look?"       | "what did it use?"    | "that is not me"       | "paste the refs again"
Today    | hopeful             | unsure (WAN-214)     | opaque (WAN-306)      | disappointed (WAN-211) | frustrated (WAN-212)
Emotion  | ^ hopeful           | v uncertain          | v confused            | v let down             | v resigned
Target   | ^ hopeful           | ^ confident          | ^ reassured, 5 refs named| ^ recognition (WAN-210)| ^ one tap feedback
WANs     | WAN-211, WAN-215    | WAN-214, WAN-301     | WAN-306, WAN-309      | WAN-210, WAN-212       | WAN-011, WAN-213
```

### Journey map R4: Curator

```
Stage    | Sit down            | Review auto-structure  | Prune                 | Regroup               | Step back
Doing    | opens shelves       | inspects tags/groups   | keep/discard cards    | moves items, renames  | views whole
Thinking | "what grew here"    | "why is this here"     | "do I still like this"| "this is how I see it"| "this is me"
Today    | dread (WAN-011)     | distrust (WAN-209)     | no ritual (WAN-105)   | single filing (WAN-009)| hoarder shame
Emotion  | v dread             | v skeptical           | - absent              | v constrained         | v ashamed
Target   | ^ curiosity         | ^ in control (WAN-208) | ^ satisfying (WAN-113)| ^ expressive (WAN-010)| ^ pride (WAN-005)
WANs     | WAN-011, WAN-013    | WAN-209, WAN-208, WAN-104| WAN-113, WAN-105    | WAN-010, WAN-004      | WAN-005, WAN-015
```

---

## Coverage Gaps

- The owner is the only confirmed user; all roles are patterns inferred from other products' users, not from observing him clip and retrieve.
- No evidence from voice-note or video clippers specifically; URD-01 and URD-20 extend screenshot and article evidence to those media.
- No first-hand user evidence on AI harness retrieval experience (stream 5 is mechanism-only; stream 3 is Claude Code and Codex forums); URD-26 rests on three posts.
- No non-English, low-vision or low-tech users in any stream; the calm visual language is tested only on English-speaking reviewers.
- Cursor, Codex, Gemini CLI and Windsurf behaviour is read from docs, not from users; URD-25 may over- or under-state their gaps.
- Collaborative or team use (WAN-113 is the only team voice) is out of scope; the brief is single-owner.
- Mobile capture evidence is Eagle and Obsidian Clipper complaints only; no iOS share-sheet user studies.
