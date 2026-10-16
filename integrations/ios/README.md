# Phone: share to Lightwell

Build one Shortcut on your iPhone. After that, the Share button in Photos, Safari and most apps has a `Keep in Lightwell` choice. It saves what you share into a folder called `Lightwell Inbox` in iCloud Drive. Your Mac picks it up, keeps it as a frame, and clears the folder. There is no app to install and nothing runs on the phone after the share.

This recipe has not been run on a phone yet. Your first real share (see "Check it works") is the test. The Mac side is tested by `tests/e2e/phone-inbox.test.ts`.

## Recipe

Open Shortcuts, make a new shortcut called `Keep in Lightwell`, and add these actions in order. Names follow Shortcuts on iOS 26. A few words differ between versions.

1. Receive URLs, Text, Images, Media, Safari web pages input from Share Sheet. If there is no input: Continue.
2. Format Date: Current Date, Custom `yyyyMMdd-HHmmss`. Set variable `Stamp`.
3. If Shortcut Input is Images or Media:
4. Set Name of Shortcut Input to `lw-Stamp`. Include File Extension: off, so the file keeps its extension.
5. Save File: Shortcut Input to `Lightwell Inbox/`. Ask Where to Save: off. Overwrite If File Exists: off.
6. Otherwise:
7. Text: type the Shortcut Input variable. Set Name of the Text to `lw-Stamp.lightwell.txt`. Include File Extension: on.
8. Save File: the renamed Text to `Lightwell Inbox/`. Ask Where to Save: off. Overwrite If File Exists: off.
9. End If.

Then open the shortcut's Details. Turn on Show in Share Sheet. Limit Share Sheet Types to URLs, Text, Images, Media and Safari web pages.

The first time Save File runs, iOS may ask where to save. Choose iCloud Drive, then Shortcuts, then a folder named `Lightwell Inbox`. Your Mac watches that folder and also the `Lightwell Inbox` folder at the top of iCloud Drive.

## Option: add a note to a photo

Do this last, and only if you want it. Right after action 5, add:

- Ask for Input: Text, prompt `A line for Lightwell`.
- Set Name of Provided Input to `lw-Stamp.lightwell.txt`. Include File Extension: on.
- Save File: to `Lightwell Inbox/`. Ask Where to Save: off.

The note file has the same name as the photo, so Lightwell keeps them together. If you leave the line empty, the photo is kept with no note.

## What lands in the folder

- A photo, screenshot or video: the file itself, named `lw-<time>.<extension>`. It needs nothing else.
- A link: one file `lw-<time>.lightwell.txt` with the link on a single line. Lightwell keeps it as a page frame.

```txt
https://example.com/post/42
```

- Text: the same kind of file, holding any other text. Lightwell keeps it as a text frame.

```txt
warm dusk menu idea from the train
```

- A note for a photo: a `.lightwell.txt` file with the same name as the photo. Its text becomes the note.

## Older format (JSON sidecar)

Earlier versions of this recipe saved a `<name>.lightwell.json` file next to the shared item. That still works. `sidecar.schema.json` describes it. The file holds up to four keys:

```json
{
  "url": "https://example.com/post/42",
  "note": "the dusty rose card, for the pantone page",
  "captured_at": "2026-10-01T10:15:00+01:00"
}
```

Text alone, and a link with selected text (the text is added to the note):

```json
{ "text": "warm dusk menu idea from the train", "note": "say it louder" }
```

```json
{ "url": "https://example.com/essay", "text": "the line I selected", "captured_at": "2026-10-01T18:02:00+01:00" }
```

## Share the Shortcut

In Shortcuts, open Share for `Keep in Lightwell` and choose Copy iCloud Link. In the Phone row of the Lightwell checklist, paste the link and press Save, and a QR code appears for the phone. From the shell, run `taste setup shortcut-url <url>`. Or put it in `config.json` by hand:

```
"phone": { "shortcut_url": "https://www.icloud.com/shortcuts/..." }
```

## On the Mac

The daemon watches two folders by default: `~/Library/Mobile Documents/com~apple~CloudDocs/Lightwell Inbox` and `~/Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents/Lightwell Inbox`. To watch other folders, set `phone_inbox` in `config.json`, or `TASTE_PHONE_INBOX` for one run. Both accept several folders separated by `:`.

- It takes a file once its size has not changed for 2 seconds. It waits up to 5 seconds for a note file (or the other way round) before keeping one without the other.
- A name like `.photo.png.icloud` is a placeholder for a file that has not downloaded yet. The daemon asks iCloud for it with `brctl download` and keeps the real file when it arrives.
- Kept items are removed from the folder, and so from iCloud Drive on every device.
- If a frame cannot be written, the share goes into Lightwell's retry queue and nothing is lost.

macOS protects iCloud Drive. If the daemon is refused, `taste doctor` shows `phone    blocked` and says what to do. Give Lightwell Full Disk Access once (System Settings, Privacy & Security, Full Disk Access), or point `phone_inbox` at a folder outside iCloud Drive that you sync another way. Lightwell never creates these folders and never retries a refused read against another path.

A run with `TASTE_HOME`, `TASTE_STATE` or `TASTE_CACHE` set (every test and sandbox) does not touch the iCloud folders at all. Set `TASTE_PHONE_INBOX=<folder>` to watch a folder in such a run.

## Check it works

```
taste doctor            # phone: ok, or missing until the first share creates the folder
```

Then share one screenshot from Photos with `Keep in Lightwell`. Within about 10 seconds of iCloud delivering it, `taste list --limit 1` shows it as `captured_via: phone` and the folder is empty again. Do the same with one link from Safari.

## Lint

```
bun scripts/recipe-lint.ts integrations/ios/README.md
```

It checks the numbered actions (the five input types, the If, Otherwise and End If pairing, Save File into `Lightwell Inbox` with Ask Where to Save off, the `.lightwell.txt` name), the examples, and that no dash characters appear.
