# Capture clients

Ways to keep something without opening the Table. Each one hands the capture to `taste`, which writes the file first, so a capture never waits for the daemon.

| Client | Install | Invoke | Lands as |
|---|---|---|---|
| Chrome extension | checklist row, or `taste install chrome`, then load the extension once | toolbar icon, `Ctrl+Shift+L`, right-click menu | `captured_via: extension` |
| Lightwell.app hotkey | none, it comes with the app | `Ctrl+Cmd+K`, drag a region | `captured_via: hotkey` |
| Lightwell.app drop and Finder Services | none, it comes with the app | drop files on the menu-bar icon, or right-click a file, Services, Keep in Lightwell | `captured_via: drop`, `captured_via: finder` |
| Raycast | `taste install raycast`, then add one folder in Raycast | "Keep in Lightwell" | `captured_via: raycast` |
| Phone | build the Shortcut once ([iOS recipe](ios/README.md)) | Share, Keep in Lightwell | `captured_via: phone` |

Every install is reversible: `taste uninstall <name>` removes what the install created and puts back anything it replaced (backups sit in `<state>/backups/`). `taste uninstall everything` undoes all of them and the shim. `--dry-run` prints what would change. `--home <dir>` installs into another home folder, which is how the tests run.

Integrations call `~/.local/bin/taste`, a shim that runs the `taste` inside `/Applications/Lightwell.app`. If the app is gone, the shim exits 0 for `hook` calls and exits 127 with a message for anything else, so a moved app never breaks your AI tools.

## Chrome

1. `taste install chrome` writes `~/.local/bin/taste-native-host` and `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.lightwell.taste.json`. The manifest allows one extension origin, computed from the key in `extension/manifest.json`.
2. In Chrome: `chrome://extensions`, turn on Developer mode, Load unpacked, choose the extension folder (the install prints its path; inside the app it is `Contents/Resources/extension`). The id must be `mbjodkhiacincepcafhanbdbcioighma`.
3. Click the toolbar icon on any web page. A small tile at the bottom right says `kept · fresh` and fades after about 1.6 seconds. "add a line" on the tile lets you type a note.

If the native host cannot be started, the tile says `not kept, retrying` and stays until you click it. The save waits inside the extension and is delivered the next time the extension's worker wakes (any click, shortcut, or browser start). Saves the host did receive but could not write wait in `<state>/queue/`, and the daemon retries them every 30 seconds.

Other Chromium browsers: `taste install chrome --browser brave|edge|chromium`. Branded Chrome 137 and later ignores `--load-extension`, so automated tests use Chrome for Testing; loading unpacked by hand works in branded Chrome.

The extension asks for four permissions (`activeTab`, `contextMenus`, `nativeMessaging`, `scripting`) and no site access. It can only read or draw on a page right after you click, press the shortcut, or use the menu.

## Lightwell.app

One menu-bar app replaces the old daemon and hotkey LaunchAgents. Build it with `scripts/build-app.sh` and copy it to `/Applications`. It runs `taste daemon run --supervised`, restarts the daemon if it stops, and ends it when the app quits. The menu has Open Lightwell, Pause or Resume, Setup, Uninstall Lightwell and Quit. Pause writes `<state>/daemon.paused` and the app does not restart the daemon while that file exists.

The app registers `Ctrl+Cmd+K` with Carbon, which needs no permission dialog. The first region capture asks for Screen Recording, because `screencapture` cannot read other apps' windows without it. Change the chord in `config.json`: `{"hotkeys": {"region": "ctrl+cmd+k", "clipboard": null}}`. Set `clipboard` to a chord such as `ctrl+cmd+j` to keep the clipboard (text, link or image); it is off by default because macOS 15.4 and later can ask before a program reads the clipboard. The app does not read selected text or the front browser tab: that would need Accessibility or Automation permission. Use the extension or Raycast for those.

Lightwell never changes the macOS screenshot folder or any other macOS setting. The old `--screenshot-inbox` option is removed; `taste migrate legacy` puts back a folder it had changed.

If the daemon is down or paused, a capture is still saved, and the toast says it develops when Lightwell runs. If another Lightwell holds the state folder, the menu says "Another Lightwell is running".

### Signing

A self-signed identity keeps macOS permissions across rebuilds. `scripts/make-signing-identity.sh --keychain login --trust` creates "Lightwell Local Signing" (`--remove` deletes it), and `build-app.sh` uses it when it exists. Without it the build is signed ad hoc and macOS asks for permissions again after each rebuild.

### Moving from the old agent

`taste migrate legacy --dry-run`, then `--apply`, stops the two old LaunchAgents, moves their plists and `~/Applications/Lightwell Agent.app` into a backup, restores a changed screenshot folder, points the shim at the app, and re-points installed integrations. `--rollback` undoes it while the app is not running. `taste install hotkey` and `taste install finder` now print "replaced by Lightwell.app".

## Raycast

`taste install raycast` writes `keep-in-lightwell.sh` into `<state>/raycast/`. Add that folder once: Raycast Settings, Extensions, Script Commands, Add Script Directory. Run "Keep in Lightwell" with a link, a line of text or a file path as the argument; with no argument it keeps the clipboard you copied just before.

## Finder

The app provides the Services item "Keep in Lightwell" for files and text. Right-click a file in Finder, Services, Keep in Lightwell. After the first install, run `/System/Library/CoreServices/pbs -update` if the item is missing, and check System Settings, Keyboard, Keyboard Shortcuts, Services. The old Quick Action from `taste install finder` is replaced; `taste uninstall finder` still removes it.

## Pending owner checks

These need a person at the Mac and are not faked by the tests:

- The Screen Recording prompt and a real `Ctrl+Cmd+K` drag.
- The Services item, the drop target on the menu-bar icon, and the login item row in System Settings.
- The extension loaded unpacked in branded Chrome, and its user-gesture paths (toolbar click, shortcut, right-click menu): automation cannot press them, so the end-to-end test calls the same functions directly.
- One real phone share through the iOS Shortcut ([recipe](ios/README.md)), and the one-time macOS answer about reading iCloud Drive (`taste doctor` shows `phone blocked` with the fix).

## Tests

```
bun test tests/e2e/native-host.test.ts tests/e2e/app.test.ts tests/e2e/app-bundle.test.ts tests/e2e/install-capture.test.ts tests/unit/ext-message.test.ts tests/unit/manifest-lint.test.ts
node --test tests/ui/extension.test.mjs      # Chrome for Testing; takes about two minutes because it waits out Chrome's idle timer
bun scripts/manifest-lint.ts extension/manifest.json
bun scripts/bench-capture.ts --n 30          # invoke-to-confirmation numbers for every client
```
