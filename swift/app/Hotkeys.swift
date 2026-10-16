import Carbon.HIToolbox
import Foundation

// Global hotkeys through Carbon's RegisterEventHotKey: no Accessibility, no input-monitoring and no event tap, so macOS
// shows no permission dialog for them.

struct Chord {
    let keyCode: UInt32
    let modifiers: UInt32
    // Normalised text: modifiers in the order ctrl, opt, shift, cmd, then the key.
    let text: String
}

private let keyCodes: [String: Int] = [
    "a": kVK_ANSI_A, "b": kVK_ANSI_B, "c": kVK_ANSI_C, "d": kVK_ANSI_D, "e": kVK_ANSI_E, "f": kVK_ANSI_F, "g": kVK_ANSI_G,
    "h": kVK_ANSI_H, "i": kVK_ANSI_I, "j": kVK_ANSI_J, "k": kVK_ANSI_K, "l": kVK_ANSI_L, "m": kVK_ANSI_M, "n": kVK_ANSI_N,
    "o": kVK_ANSI_O, "p": kVK_ANSI_P, "q": kVK_ANSI_Q, "r": kVK_ANSI_R, "s": kVK_ANSI_S, "t": kVK_ANSI_T, "u": kVK_ANSI_U,
    "v": kVK_ANSI_V, "w": kVK_ANSI_W, "x": kVK_ANSI_X, "y": kVK_ANSI_Y, "z": kVK_ANSI_Z,
    "0": kVK_ANSI_0, "1": kVK_ANSI_1, "2": kVK_ANSI_2, "3": kVK_ANSI_3, "4": kVK_ANSI_4, "5": kVK_ANSI_5, "6": kVK_ANSI_6,
    "7": kVK_ANSI_7, "8": kVK_ANSI_8, "9": kVK_ANSI_9, "space": kVK_Space, "return": kVK_Return, "tab": kVK_Tab,
]

// "ctrl+cmd+k" -> Chord. Nil for an unknown key, no modifier, or an Option-letter chord (they type characters on a Mac).
func parseChord(_ raw: String) -> Chord? {
    var mods: UInt32 = 0
    var names: [(Int, String)] = []
    var key: String?
    for part in raw.lowercased().split(separator: "+").map({ $0.trimmingCharacters(in: .whitespaces) }) {
        switch part {
        case "ctrl", "control": mods |= UInt32(controlKey); names.append((0, "ctrl"))
        case "opt", "option", "alt": mods |= UInt32(optionKey); names.append((1, "opt"))
        case "shift": mods |= UInt32(shiftKey); names.append((2, "shift"))
        case "cmd", "command": mods |= UInt32(cmdKey); names.append((3, "cmd"))
        default: key = part
        }
    }
    guard let k = key, let code = keyCodes[k], mods != 0 else { return nil }
    let onlyOptionish = mods & UInt32(controlKey | cmdKey) == 0
    if onlyOptionish && k.count == 1 { return nil }
    let text = (names.sorted { $0.0 < $1.0 }.map { $0.1 } + [k]).joined(separator: "+")
    return Chord(keyCode: UInt32(code), modifiers: mods, text: text)
}

final class HotkeyCenter {
    static let shared = HotkeyCenter()
    private var refs: [EventHotKeyRef] = []
    private var handlers: [UInt32: () -> Void] = [:]
    private var handlerInstalled = false

    private func installHandler() {
        guard !handlerInstalled else { return }
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, event, _ -> OSStatus in
            var id = EventHotKeyID()
            GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &id)
            let fire = HotkeyCenter.shared.handlers[id.id]
            DispatchQueue.main.async { fire?() }
            return noErr
        }, 1, &spec, nil, nil)
        handlerInstalled = true
    }

    // Returns the OSStatus of RegisterEventHotKey: 0 is registered, -9878 means another app already holds the chord.
    func register(_ chord: Chord, id: UInt32, handler: @escaping () -> Void) -> OSStatus {
        installHandler()
        var ref: EventHotKeyRef?
        let status = RegisterEventHotKey(chord.keyCode, chord.modifiers, EventHotKeyID(signature: OSType(0x4C57_454C), id: id), GetApplicationEventTarget(), 0, &ref)
        if status == noErr, let ref = ref {
            refs.append(ref)
            handlers[id] = handler
        }
        return status
    }

    func unregisterAll() {
        for r in refs { UnregisterEventHotKey(r) }
        refs.removeAll()
        handlers.removeAll()
    }
}
