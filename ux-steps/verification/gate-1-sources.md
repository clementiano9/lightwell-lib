# Gate 1: Source spot-check (Step 1 research)

Verified 2026-10-01. Files sampled: stream-1 (HCI), stream-2 (app reviews), stream-3 (forums), stream-5 (performance/technical). `stream-4-industry-reports.md` contains only a header and zero WANs, so it could not be sampled. 4 WANs per file, 16 total. Each URL was fetched (Tavily extract, Firecrawl scrape or WebFetch fallback) and the quoted strings and numbers were matched against the fetched text.

## Results

| WAN | File | Verdict | Evidence |
|---|---|---|---|
| 003 | s1 | PASS | arXiv 2502.15205 ("How Visualization Designers Perceive and Use Inspiration", CHI '25, 14 interviews). P10 "I just save it or do a screenshot", P8 "collector by nature", P14 "I would feel great" all verbatim. |
| 007 | s1 | PASS | Jones PIM chapter: "defer the cognitively difficult job of classification required for filing", "spring cleaning" complaint, and "used on less than 50% of the trials" all verbatim. |
| 009 | s1 | PASS | Bergman et al. preprint: "clear preference for folder over tag storage", "prefer folders over tags… location based over non-location retrieval", Gmail tag retrieval "in only 3% of their retrievals on average" all verbatim. |
| 012 | s1 | PASS | arXiv 2604.09438 (Intent Lenses): formative study of four PhD students; P1 "always quick" and "afraid I can't find it in this mess", P3 "thumbnails are small and many look similar", "rarely revisiting their conference photos" all verbatim. |
| 101 | s2 | PASS (minor) | Cosmos App Store page: "so upset with what Pinterest has turned into with AI slop and ads…", "sanctuary for inspiration", "soulless", "lonely" all present. Minor: in the source "Now it feels kinda lonely" comes BEFORE "I get the idea of pure aesthetic…"; the WAN's "..." joins them in reverse order. |
| 105 | s2 | PASS | hyperquest.net: "I love how MyMind looks. The design is top-notch.", auto-tagging "worked well for articles, it struggled with most other types of content, leading me to manually add tags to every item", "does not offer any options for importing content, and instead recommends starting afresh", "I truly wish this feature had worked better" all verbatim. "Clear my mind" resurfacing praise also present. |
| 106 | s2 | PASS | Savee App Store page: "best thing I've found to keep the things that inspired me", UX-to-save-to-boards complaint, "limited to 150 saved/uploaded images (which didn't take me longer than like a month of light use.)", "nothing worth paying for" all verbatim, from two different reviewers as stated. |
| 107 | s2 | PASS | savee.com/mcp is a vendor page: opening sentence and "starts from inspiration you actually saved, not guesses" match (6M+ library clause elided). "Included with every paid plan", "It pulls from your library live", and the "Editorial" board example prompt all present. Claude Code, Cursor, Codex CLI and ChatGPT setup tabs present. |
| 201 | s3 | PASS (quote), weak (tag) | HN comment by kyriakos: "In a year of use I think I only went back twice to find a link I saved. That means most of the time the stuff I think I need to keep for later are useless." Verbatim. "Developer" in Work Role is inferred, not stated (only "self hosted"). |
| 205 | s3 | PASS (excerpt only) | Reddit fetch blocked (Firecrawl: site unsupported). Tavily search excerpt of the exact thread confirms "real pain in the ass", "chaotic dumping ground", "I lose the notion of what the heck I have saved" (listed as a MyMind downside), and the reply "auto-tagging from Mymind saves a lot of time regarding the 'find later'". |
| 209 | s3 | PASS | GitHub karakeep #3107: "literal prompt text leaked into the tag list", 94-tag example, "94 tags is not a useful tag set for any page", reproduced on gemma4 and deepseek-r1, prompt has "no count bound". |
| 213 | s3 | PASS | dev.to post relays Wathan's August 2025 tweet and contains 'Users are developing pattern recognition for "this was made by AI."' Second-hand claim is independently corroborated: aibase.com and gradientshub.com quote the tweet itself ("formally apologize for making every button in Tailwind UI bg-indigo-500…"). |
| 304 | s5 | PASS | MCP blog table: GPT-5-Mini 8/10 vs 2/10, Claude Sonnet-4 9/10 vs 10/10, overall 17/20 vs 12/20. All numbers exact. |
| 305 | s5 | PASS | Claude Code env-vars page: `CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH` default 2048 chars for each tool description and server instructions, v2.1.280+; warning above 10,000 tokens; `MAX_MCP_OUTPUT_TOKENS` default 25000; `anthropic/maxResultSizeChars` override. All exact. |
| 311 | s5 | PASS | x.com/bcherny/status/2017824286489383315 fetched: quote verbatim, posted 4:56 AM Feb 1, 2026, reply to @EthanLipnik. |
| 318 | s5 | PASS | SAGE abstract: 50 participants, 21 targets each, 41 (16%) of 250 bookmarked targets retrieved via Bookmark facility, 9 (4%) via menu hierarchy, remaining 32 via the browser's upper bar. Minor: "created but not used" is the paper's title, not a sentence in the conclusion. |

Also checked outside the 16 (not counted): WAN-212 (dev.to) PASS, quotes and "69 rules" verbatim; WAN-104's Raindrop "3k+ saves… disorganized library" comment confirmed in a search excerpt.

## Affect tag checks (3)

| WAN | Tag | Verdict | Evidence |
|---|---|---|---|
| 012 | anxiety about not finding what was saved | Supported | P1: "I'm afraid I can't find it in this mess"; participants rarely revisit despite wanting to. "Afraid" is an explicit fear word. |
| 101 | relief and calm (praise); disappointment, loneliness (critique) | Supported | Praise reviewer: "so upset" with Pinterest, then "sanctuary", "ASMR experience". Critic: "lonely", "soulless", titled "Needs improvement". "Relief" is inferred, "calm" is explicit. |
| 201 | resignation | Weak | Comment is a flat statement with no emotion words. "Resignation" is the researcher's reading; "—" or "flat, matter-of-fact" would be more accurate. |

## Bottom line

- Pass rate: 16 of 16 WANs support their quotes and numbers (100%): 16 PASS, 0 PARTIAL, 0 FAIL, 0 UNREACHABLE. Two of the 16 carry minor notes (WAN-101, WAN-201) and one (WAN-205) is confirmed from a search excerpt only because Reddit blocks direct fetch.
- Must be removed: none.
- Should be corrected (low severity, none changes a finding):
  1. WAN-101: reorder the critique fragments so "Now it feels kinda lonely in the app." precedes "I get the idea of pure aesthetic, but it's super clean and soulless as of right now."
  2. WAN-201: change Affect "Resignation" to "—" (or "flat, matter-of-fact") and soften Work Role "Self-hosting developer" to "Self-hosting user".
  3. WAN-318 (optional): say "paper title" for "created but not used".
- Residual risk: the Reddit-sourced WANs (stream-2: 104, 109; stream-3: 205 to 208, 211, 214, 215) cannot be fetched directly. Only 205 and the 104 commenter quote were matched via search excerpts; the rest are unverified here, and the stream-3 header already says they come from search excerpts.
- Structural gap: stream-4 (industry reports) has no content, so Step 1 has no industry-report evidence.
