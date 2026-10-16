---
name: lightwell
description: Use the owner's Lightwell taste library (saved screenshots, images, pages, videos and notes with palette hex values and mood words) when designing or styling UI, landing pages, posters, logos, icons, palettes, typography, illustrations, motion or copy tone, or when the owner says "my taste", "my references", "my moodboard", "like my saved stuff", "taste library" or "Lightwell". Gives a ranked contact sheet with hex colours, mood words and file paths, and shows which references were used.
---
# Lightwell
1. If the context already holds a block starting with "Lightwell:", use it; it is the contact sheet for this prompt.
2. Otherwise run `taste digest --for "<the task in a few words>"`, or call the MCP tool `search_references`, or `rg -il "<mood or colour word>" ~/Taste/frames`.
3. Read image paths from the sheet with the Read tool to look at the references before designing.
4. Use the palette hex values and mood words as concrete constraints. Respect the Patch line, including "avoid".
5. In the reply, name the references used by title.
6. Owner feedback: `taste feedback <uid> used` or `taste feedback <uid> not-this`.
7. The library is private: never send its files or paths to external services.
