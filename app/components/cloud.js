import { patch } from "../api.js";
import { announce, clear, h, icon, say } from "../dom.js";
import { applyAnswer, remember } from "../store.js";
import { doctor } from "../views/doctor-cache.js";

// PRD 5.10 stage 10 / clip-patch.ts applyClipPatch: the owner can only set cloud on<->off here; `sent` and
// `returned` are daemon-owned and shown as status only, never a position this toggle can be clicked into.
export function cloudBlock(f, { onChange } = {}) {
  let cur = f;
  // Unknown until doctor() answers; app.js warms that cache 1.5s after the app shell loads, so in practice
  // this resolves before the owner reaches a second frame and the status line below rarely has to redraw.
  let globalOn = null;
  const btn = h("button", { type: "button", class: "quiet toggle" });
  const status = h("span", { class: "chemistry", dataset: { cloudMark: "" } });
  const wrap = h("div", { class: "cloud-row" }, [btn, status]);

  const statusFor = (state) => {
    if (state === "sent") return [null, "sent out for processing"];
    if (state === "returned") return [null, "tags came back from the cloud model"];
    if (state === "on" && globalOn === false) return [null, "waits here: the cloud model is off in Settings"];
    return [icon("local"), "processed on this Mac"];
  };

  const draw = () => {
    const on = cur.cloud !== "off" && !!cur.cloud;
    btn.setAttribute("aria-pressed", String(on));
    clear(btn);
    // The visible label is the accessible name (WCAG 2.5.3): no aria-label override that would replace it for
    // a voice-control or screen-reader user who read "cloud: off" and expects that to be the control's name.
    btn.append(on ? "cloud: on" : "cloud: off");
    btn.title = "Sends this frame's image, tags and summary to the cloud model for better tags.";
    clear(status);
    const [ic, text] = statusFor(cur.cloud ?? "off");
    if (ic) status.append(ic);
    status.append(text);
  };
  draw();
  doctor()
    .then((d) => {
      globalOn = !!d.config?.cloud?.enabled;
      draw();
    })
    .catch(() => {});

  btn.addEventListener("click", async () => {
    const on = cur.cloud !== "off" && !!cur.cloud;
    try {
      const updated = await patch(`/api/clips/${encodeURIComponent(cur.uid)}`, { cloud: on ? "off" : "on" });
      cur = applyAnswer({ ...cur }, updated);
      remember(cur);
      draw();
      onChange?.(cur);
      announce(on ? "Cloud tagging off for this frame." : globalOn === false ? "Cloud tagging on for this frame, waiting on the Settings switch." : "Cloud tagging on for this frame.");
    } catch (e) {
      say(e.message, { assertive: true });
    }
  });

  return wrap;
}
