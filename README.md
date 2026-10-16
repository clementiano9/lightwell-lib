# Lightwell

A local-first reference library for one creator on one Mac: you keep screenshots, pages, clips, voice notes and files, and each one is developed on this Mac without leaving it.

- Capture from anywhere:
  - `Ctrl+Cmd+K` and a drag, for a region of the screen.
  - Drop files on the menu-bar icon, or right-click a file in Finder and choose Services, Keep in Lightwell.
  - The Chrome extension, Raycast, the phone share sheet, or `taste add`.
- Look at it in a local web app, the Table, where imagery leads and nothing shows a count or an unread mark.
- Find it with `taste search "grainy dusk warm"`, ranked by words, colour, light and meaning.
- Hand it over: when you ask Claude Code, Codex, Gemini CLI or Cursor for design work, a hook gives the model your closest references, and `taste why` shows what it was given.
- Own it: everything is plain Markdown in `~/Taste`, and the cache can be deleted and rebuilt.

Lightwell.app is one menu-bar app. It runs the background service, owns the hotkey, and opens at login by default. It never changes macOS settings or your shell files.

## Quick start

```
bun install
scripts/build-app.sh
ditto dist/Lightwell.app /Applications/Lightwell.app
open -a /Applications/Lightwell.app
```

The first launch opens a checklist: Screen Recording, Open at login, Phone, Chrome, AI tools and Voice notes. The AI tools row shows each file change and waits for your yes. To bring in a folder of images, run `taste import <folder> --from folder`.

[OWNER_STEPS.md](OWNER_STEPS.md) has the full steps for a new Mac and for moving from the old daemon and agent setup, with a rollback for each. The product definition is [PRD.md](PRD.md). Where the build stands is [HANDOFF.md](HANDOFF.md). Capture clients are described in [integrations/README.md](integrations/README.md).

## Known limits

The hook recognises design prompts with a recall of about 0.83 to 0.87 on a fresh set of 60 prompts, so the 0.9 target is not met, and on the harder pooled fixtures it is lower (0.62). Terse prompts that name no design word ("go, sketches first") are the usual misses. A missed prompt can still pull references itself through a session card or one-line pointer at session start, a block in `~/.claude/CLAUDE.md`, and the MCP tool `search_references`.

The Codex, Gemini CLI and Cursor installs are verified by the shape of the files they write against each tool's documentation, never by running the tool. The Codex on this Mac (0.56.0) predates hooks.

The app is signed with a local self-signed identity, or ad hoc without one. It is not notarized, so it is for this Mac only. These need a paid Apple developer account or a store listing and are not done: Developer ID signing and notarization, Sparkle updates, a Chrome Web Store listing, a Raycast Store extension, and enrichment without Homebrew.

Steps only you can do are still pending and are listed in [OWNER_STEPS.md](OWNER_STEPS.md): the permission prompts, a real hotkey drag, the Services item, the Chrome click, the phone Shortcut, and trusting the Codex hooks.
