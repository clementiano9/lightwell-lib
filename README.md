<h1 align="center">Lightwell</h1>

<p align="center">Keep the design you love. Let your AI tools design with it.</p>

<p align="center">
  <a href="docs/media/lightwell.mp4"><img src="docs/media/lightwell.webp" width="100%" alt="Lightwell in use: a picture is kept, found by feel, and handed to Claude Code, which designs a page from it. Opens the full video."></a>
</p>

Lightwell is a Mac app for saving design references. When Claude Code is about to design something, it can ask Lightwell for the ones that fit.

## Keep

Press `Ctrl+Cmd+K` and drag over anything on your screen. You can also drop files on the menu-bar icon, or save from Finder and Chrome.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/table-dark.webp">
  <img src="docs/media/table.webp" width="100%" alt="The Table: a large picture, recent captures beside it, and a group named dusk and grain">
</picture>

## Find

Search by feel, such as "grainy dusk warm". Lightwell reads the colours, mood and text in each picture on your Mac.

<p>
  <img src="docs/media/search.webp" width="49%" alt="Search results for grainy dusk warm, with sunsets and dunes first">
  <img src="docs/media/picture.webp" width="49%" alt="One picture open, with its note, palette, mood words and tags">
</p>

## Design

Ask Claude Code for a page. It designed this one from the picture on the left.

<img src="docs/media/made.webp" width="100%" alt="A saved picture of window light on a warm wall, next to the ceramics studio page Claude Code designed from it">

You can always see which references it was given, and why.

<img src="docs/media/sheet.webp" width="100%" alt="The references Claude Code was given for the ceramics page, each with the reason it matched">

## Install

You need macOS 13 or later, [Bun](https://bun.sh) and Apple's command line tools (`xcode-select --install`). The first line below uses [Homebrew](https://brew.sh) to add ImageMagick, which reads colour and mood, and FFmpeg, which reads video.

```bash
brew install imagemagick ffmpeg
git clone https://github.com/clementiano9/lightwell-lib.git
cd lightwell-lib
bun install
scripts/build-app.sh
ditto dist/Lightwell.app /Applications/Lightwell.app
open -a /Applications/Lightwell.app
```

A short checklist opens and helps you connect Claude Code and Chrome. It shows each change to your AI tools before making it. To remove Lightwell, choose Uninstall Lightwell in its menu, then delete the app.

You can also connect Codex, Gemini CLI and Cursor, but those connections have not been tested in live use yet.

## Your files stay yours

Everything is saved as plain Markdown and media files in `~/Taste`. Your pictures leave your Mac only when an AI tool you connected uses them, or if you turn on tagging with Claude in Settings.

## License

[MIT](LICENSE)

<sub>The library shown here is demo art, and the capture drag in the video is animated.</sub>
