# Step 1 Research: Stream 3 (forums, Reddit, Hacker News)

Format: `[WAN-###] [Source: URL] [Work Role: ...] [Affect: ...]` + 1-2 sentence finding. Quotes are verbatim from fetched text. Affect is "—" where the source shows no emotion.

[WAN-201] [Source: https://news.ycombinator.com/item?id=46835385] [Work Role: Self-hosting user] [Affect: —]
After a year with Karakeep, a bookmark app with AI tagging, the user writes: "In a year of use I think I only went back twice to find a link I saved. That means most of the time the stuff I think I need to keep for later are useless."

[WAN-202] [Source: https://news.ycombinator.com/item?id=46831947] [Work Role: Software or knowledge worker who keeps notes] [Affect: Frustration]
Asked what breaks first, they answer "Retrieval. 90% of my notes never get touched the second time, and I can't remember them at the right time." The failure is timing: saved items do not appear when the work that needs them starts.

[WAN-203] [Source: https://news.ycombinator.com/item?id=46830875] [Work Role: Software developer with side projects] [Affect: Distrust]
"If the AI does not run 100% on my machine, then it's not getting anything important." They have seen "my comments end up turning into someone else's pay-me project", so valuable ideas stay off cloud AI.

[WAN-204] [Source: https://news.ycombinator.com/item?id=46739459] [Work Role: Developer, tool builder] [Affect: Frustration]
Show HN post: "I have 5000+ screenshots and can never find anything." The tool they built uses OCR plus a local Ollama vision model, and the post stresses "Everything runs locally, no API keys."

[WAN-205] [Source: https://www.reddit.com/r/PKMS/comments/1q4j2q3/migrating_from_mymind_to_a_local_solution_eagle] [Work Role: Creative who collects typography and visual references] [Affect: Frustration, with lingering affection]
Leaving MyMind is "a real pain in the ass", it "becomes a chaotic dumping ground" for project work, and the poster's listed downside is "I lose the notion of what the heck I have saved". A reply still credits its auto-tagging with saving "a lot of time regarding the 'find later'."

[WAN-206] [Source: https://www.reddit.com/r/productivity/comments/vzj7k6/alternatives_to_mymind] [Work Role: Personal knowledge worker, prosumer note-taker] [Affect: Irritation]
A mymind user likes the features but says "It's just the UI and Design that I cannot stand. Wish the app would put itself more in the background". The same thread praises its search because "you barely have to tag stuff" and reports "I open the app maybe 1x every 1-2 weeks. But I save stuff to it almost everyday."

[WAN-207] [Source: https://www.reddit.com/r/EagleCool/comments/1pe3br0/quick_capture_workarounds] [Work Role: Designer or visual-asset collector using Eagle] [Affect: Impatience]
Saving from a phone to Eagle means "emailing or texting things to myself but I feel like there must be a quicker way". Replies are multi-app relays, for example "I save links to an 'Add to Eagle' folder in Raindrop, open the images via the Raindrop app on my Mac, then save to Eagle."

[WAN-208] [Source: https://www.reddit.com/r/PKMS/comments/1posk4o/anyone_else_exhausted_from_building_their] [Work Role: PKM practitioner] [Affect: Skepticism]
On AI auto-tagging: "If you use AI to auto-tag everything, you'll just have a smarter graveyard." Another commenter, who discloses working on a related app, says it is "useful only when it nudges resurfacing + consolidation. otherwise it's just decorative organization."

[WAN-209] [Source: https://github.com/karakeep-app/karakeep/issues/3107] [Work Role: Self-hosting developer running local Ollama models] [Affect: —]
Bug report: local-model auto-tagging put "literal prompt text leaked into the tag list" and gave one page 94 tags, "not a useful tag set for any page." The reporter reproduced it on two different models and traced it to a tagging prompt with no tag-count limit.

[WAN-210] [Source: https://news.ycombinator.com/item?id=47808004] [Work Role: Agency web developer] [Affect: Relief]
In the Claude Design thread: "when a client wanted a specific section built, we'd spend hours hunting references across the web. The output always ended up feeling like a mesh of 2-3 sites, never fully unique." A quick mockup now lets the designer push it "further with their own taste".

[WAN-211] [Source: https://www.reddit.com/r/ClaudeCode/comments/1q8g96d/using_claude_code_to_build_a_website_what_skills] [Work Role: Solo site builder without design background] [Affect: Disappointment]
The poster's first Claude Code design "looks like a Wordpress theme from 10 years ago"; a commenter says "the websites all look relatively the same in AI-generated" and wants "something that pops". Another asks "But won't Claude forget once a new chat is started?", and one reply advises "Don't let the AI guess. Scribble layouts, copy existing pages for ideas".

[WAN-212] [Source: https://dev.to/kiwibreaksme/your-vibe-coded-app-looks-ugly-heres-what-i-did-about-it-2nb4] [Work Role: Indie app developer] [Affect: Frustration]
"I tried 'make it more professional.' Didn't help. Tried 'like the Toss app.' Slightly better, but still amateur." Conclusion: "The AI makes great components. It just can't make design decisions", so the author wrote 69 rules for the AI to read (the post promotes that rule pack).

[WAN-213] [Source: https://dev.to/alanwest/why-every-ai-built-website-looks-the-same-blame-tailwinds-indigo-500-3h2p] [Work Role: Front-end developer and blogger] [Affect: —]
The post relays, second-hand, an August 2025 X post by Tailwind's creator apologising that his default indigo buttons led to purple AI interfaces, and warns "Users are developing pattern recognition for 'this was made by AI.'" Its fix is to name a reference site, a hex palette and a font instead of letting the model default.

[WAN-214] [Source: https://www.reddit.com/r/ClaudeAI/comments/1qpus2m/does_claude_code_automatically_use_components] [Work Role: Developer new to Claude Code configuration] [Affect: Confusion]
The poster asks whether installed skills "automatically apply" or must be triggered each time. A reply says "Skills don't reliably auto-trigger. I expected Claude to 'just know', but in practice you usually need to call them", and another says that without rules for WHEN to use a tool, Claude "won't consistently apply your intended workflow."

[WAN-215] [Source: https://www.reddit.com/r/PromptEngineering/comments/1w60pbq/every_aibuilt_site_looks_identical_purple] [Work Role: In-house web designer or developer (inferred from "our main website")] [Affect: —]
A commenter: "I had Claude create a markdown style guide from the CSS styles on our main (100%-human-designed) website... It keeps everything visually consistent and avoids the 'AI Look'." Another replies "Exact color tokens help, but the page still needs a point of view before the model starts arranging cards." (The thread's original poster sells paid theme packs.)

## Cross-cutting patterns

- **Capture works, return does not.** Saved material is rarely reopened (WAN-201, 202, 205, 206, 208). The stated failure is retrieval timing ("can't remember them at the right time"), which supports surfacing references when a task starts instead of relying on browsing.
- **Capture friction decides adoption, and people build multi-app relays to cope.** WAN-207 and WAN-204 show phone-to-library hops and thousands of unsearchable screenshots; one r/selfhosted user [dumps "notes, links, screenshots, files" into WhatsApp or Discord](https://www.reddit.com/r/selfhosted/comments/1udhzji/any_selfhosted_tool_for_dumping_stuff), which shows mixed media already arrives through chat apps.
- **Auto-tagging is trusted when it is invisible and bounded, distrusted when it produces volume.** "Barely have to tag" and "saves a lot of time" (WAN-206, 205) sit against 94-tag runaways (WAN-209) and "smarter graveyard" (WAN-208). Karakeep users also ask to [restrict AI to tags the user created](https://github.com/karakeep-app/karakeep/issues/529) and to [hide one-hit tags](https://github.com/karakeep-app/karakeep/discussions/1591), so a user-owned vocabulary with a tag cap is the likely trust mechanism.
- **Local or private is a hard gate for AI near personal material.** WAN-203 and WAN-204 make it a condition, WAN-209 users already run Ollama, and another HN user says [AI is "never going anywhere near my notes"](https://news.ycombinator.com/item?id=46831388). Local-first plus local models by default matches this.
- **AI output is generic by default, and people fix it by hand-feeding references.** WAN-210 to WAN-213 and WAN-215 describe averaged, same-looking output and the workaround of a style guide or named reference. One vibe coder's routine is to [browse Dribbble, 21st Dev or Mobbin and screenshot what they like](https://www.reddit.com/r/vibecoding/comments/1s1fccq/how_to_get_better_ui_designs_when_vibe_coding) before prompting. That manual loop is what Taste Library would automate.
- **Harness-side retrieval is currently unreliable and context-limited.** Skills do not reliably auto-trigger (WAN-214), sessions forget (WAN-211), and one commenter reports that an [always-on section past 6k tokens makes Claude start "ignoring half the conventions it was told to follow"](https://www.reddit.com/r/claudeskills/comments/1tdnu7e/i_built_a_persistent_operating_system_on_top_of). Injecting a few relevant references with a visible trigger is safer than injecting everything.
- **Calm, receding UI is a stated preference.** WAN-206 names a visually loud tool as a reason to look elsewhere, and an r/Design poster says [Pinterest "has really declined", "putting more Ai and ads in it"](https://www.reddit.com/r/Design/comments/1qr39iv/what_are_your_favorite_pinterest_alternatives).
- **Evidence limits.** Reddit pages could not be fetched directly (blocked for the extract tools, WebFetch and Firecrawl), so Reddit quotes come from search excerpts, except WAN-211 which came from a full page capture. HN and GitHub quotes were checked against extracted page text. No usable Designer News threads surfaced, X content appears only second-hand (WAN-213), and no community evidence turned up for voice-note or video capture specifically.
