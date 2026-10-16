import { get, pages, post, qs } from "../api.js";
import { pinFromElsewhere } from "../app.js";
import { probe } from "../aspect.js";
import { backControl } from "../components/back.js";
import { applyDimming, frameItem, initRoving } from "../components/frame.js";
import { announce, clear, h, icon, say } from "../dom.js";
import { monthKey, monthName } from "../fmt.js";
import { dials, remember } from "../store.js";
import { dropStripCache } from "./loupe.js";

const PAGE = 24;
const MONTH_FACE = 12;
const GROUP_FACE = 14;

function observeEnd(root, el, fn) {
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) fn();
    },
    { root, rootMargin: "240px" },
  );
  io.observe(el);
  return () => io.disconnect();
}

// The drawer: everything, including what is on the table. Opening it never touches the table underneath.
export function createDeep(layer) {
  let current = null;
  let cleanup = [];
  let seq = 0;

  const stop = () => {
    for (const c of cleanup) c();
    cleanup = [];
  };

  function frameShell() {
    const root = h("div", { class: "view deep", dataset: { view: "deep" } });
    root.append(
      h("h1", { class: "vh", tabindex: "-1" }, "Deep"),
      h("div", { class: "deep-bar" }, [
        backControl("back to the table", "#/table"),
        h("a", { href: "#/sweep", class: "quiet deep-sweep" }, [icon("sweep"), "this week's sweep"]),
      ]),
    );
    return root;
  }

  async function atRest(root, mySeq) {
    const body = h("div", { class: "deep-rest" });
    root.append(body);
    const [strips] = await Promise.all([get("/api/strips")]);
    if (mySeq !== seq) return;
    const off = strips.items.filter((s) => !s.pinned);
    const withFaces = await Promise.all(
      off.map(async (s) => {
        const members = await pages("/api/clips", { strip: s.slug }, 60);
        members.sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1));
        members.forEach(remember);
        return { strip: s, members };
      }),
    );
    if (mySeq !== seq) return;
    const shown = withFaces.filter((g) => g.members.length >= 1);
    await probe(shown.flatMap((g) => g.members.slice(0, GROUP_FACE)));
    if (shown.length) {
      body.append(h("h2", { class: "label sec" }, "groups not on the table"));
      for (const g of shown) {
        const id = `dg-${g.strip.slug}`;
        const sec = h("section", { class: "ledge", dataset: { ledge: "deep-group", strip: g.strip.slug }, "aria-labelledby": id });
        sec.append(
          h("div", { class: "ledge-head always" }, [
            h("h3", { class: "ledge-name", id }, h("a", { class: "ledge-link", href: `#/group/${encodeURIComponent(g.strip.slug)}` }, g.strip.title)),
            g.strip.fixer ? h("span", { class: "why" }, g.strip.fixer) : null,
            h("button", { type: "button", class: "link", dataset: { act: "pin" }, "aria-label": `pin ${g.strip.title} to the table`, onclick: async (e) => {
              try {
                const ok = await pinFromElsewhere(g.strip);
                if (ok) {
                  sec.remove();
                  dropStripCache();
                  root.querySelector("h1")?.focus();
                }
              } catch (err) {
                say(err.message, { assertive: true });
              }
              void e;
            } }, "pin to the table"),
          ]),
          h("ul", { class: "row", role: "list", "aria-label": g.strip.title }, g.members.slice(0, GROUP_FACE).map((f) => frameItem(f, { row: `d-${g.strip.slug}` }))),
        );
        initRoving(sec);
        body.append(sec);
      }
    }
    const monthsHost = h("div", { class: "months" });
    body.append(monthsHost);
    await months(root, monthsHost, mySeq);
  }

  async function months(root, host, mySeq) {
    const byMonth = new Map();
    const order = [];
    let cursor = null;
    let done = false;
    let loading = null;
    const expanded = new Set();
    const sentinel = h("div", { class: "sentinel", "aria-hidden": "true" });
    host.after(sentinel);

    const sectionFor = (key) => {
      let m = byMonth.get(key);
      if (m) return m;
      const id = `mh-${key}`;
      const row = h("ul", { class: "row", role: "list", "aria-label": monthName(key) });
      const toggle = h("button", {
        type: "button",
        class: "link",
        dataset: { act: "month", month: key },
        "aria-expanded": "false",
        onclick: () => openMonth(key),
      }, "open the month");
      const el = h("section", { class: "ledge month", dataset: { ledge: "month", month: key }, "aria-labelledby": id }, [
        h("div", { class: "ledge-head always" }, [h("h2", { class: "ledge-name", id }, monthName(key)), toggle]),
        row,
      ]);
      m = { key, frames: [], el, row, toggle };
      byMonth.set(key, m);
      order.push(key);
      host.append(el);
      return m;
    };

    const addFrames = (list) => {
      for (const f of list) {
        remember(f);
        const m = sectionFor(monthKey(f.captured_at));
        m.frames.push(f);
        if (expanded.has(m.key) || m.frames.length <= MONTH_FACE) m.row.append(frameItem(f, { row: `m-${m.key}` }));
      }
    };

    const loadMore = async () => {
      if (done || mySeq !== seq) return;
      if (loading) return loading;
      loading = (async () => {
        try {
          const r = await get(`/api/clips${qs({ limit: 100, cursor })}`);
          if (mySeq !== seq) return;
          await probe(r.items.slice(0, 60), 250);
          addFrames(r.items);
          cursor = r.next;
          if (!r.next) done = true;
          initRovingIn(layer);
          applyDimming(layer);
        } finally {
          loading = null;
        }
      })();
      return loading;
    };

    async function openMonth(key) {
      const m = byMonth.get(key);
      if (!m) return;
      if (expanded.has(key)) {
        expanded.delete(key);
        m.row.classList.remove("wrap");
        m.row.replaceChildren(...m.frames.slice(0, MONTH_FACE).map((f) => frameItem(f, { row: `m-${key}` })));
        m.toggle.textContent = "open the month";
        m.toggle.setAttribute("aria-expanded", "false");
        initRovingIn(layer);
        return;
      }
      while (!done && order[order.length - 1] === key) await loadMore();
      expanded.add(key);
      m.row.classList.add("wrap");
      m.row.replaceChildren(...m.frames.map((f) => frameItem(f, { row: `m-${key}` })));
      m.toggle.textContent = "close the month";
      m.toggle.setAttribute("aria-expanded", "true");
      initRovingIn(layer);
      applyDimming(layer);
      m.toggle.focus();
    }

    await loadMore();
    if (mySeq !== seq) return;
    cleanup.push(observeEnd(layer, sentinel, () => loadMore()));
  }

  async function results(root, q, mySeq) {
    const body = h("div", { class: "deep-results" });
    root.append(body);
    const params = { q, limit: 50 };
    if (Math.abs(dials.temperature - 0.5) > 0.05) params.temp = dials.temperature;
    if (Math.abs(dials.brightness - 0.5) > 0.05) params.bright = dials.brightness;
    let res;
    try {
      res = (await get(`/api/search${qs(params)}`)).results;
    } catch (e) {
      body.append(h("p", { class: "note" }, e.status === 400 ? "I need a word to look for." : e.message));
      return;
    }
    if (mySeq !== seq) return;
    const visual = res.filter((r) => r.thumb);
    const rest = res.filter((r) => !r.thumb);
    const ordered = [...visual, ...rest];
    const full = await Promise.all(ordered.map((r) => get(`/api/clips/${encodeURIComponent(r.uid)}`).catch(() => null)));
    if (mySeq !== seq) return;
    const items = ordered.map((r, i) => ({ r, f: full[i] })).filter((x) => x.f);
    items.forEach(({ f }) => remember(f));
    await probe(items.slice(0, PAGE * 2).map((x) => x.f), 250);
    if (mySeq !== seq) return;

    if (!items.length) {
      body.append(h("p", { class: "note no-match" }, "I don't have anything I called that."));
      const parts = q.split(/\s+/).filter((w) => w.length > 2);
      if (parts.length > 1) {
        const near = await get(`/api/search${qs({ q: parts[0], limit: 12 })}`).then((x) => x.results).catch(() => []);
        const nearFull = (await Promise.all(near.map((r) => get(`/api/clips/${encodeURIComponent(r.uid)}`).catch(() => null)))).filter(Boolean);
        if (nearFull.length && mySeq === seq) {
          nearFull.forEach(remember);
          body.append(
            h("h2", { class: "label sec" }, "closest"),
            h("ul", { class: "row", role: "list", "aria-label": "closest" }, nearFull.map((f) => frameItem(f, { row: "near" }))),
          );
        }
      }
      announce("No results.");
      return;
    }

    const list = h("ul", { class: "grid results-grid", role: "list", "aria-label": "results, closest first" });
    const sentinel = h("div", { class: "sentinel", "aria-hidden": "true" });
    let shown = 0;
    const more = () => {
      const next = items.slice(shown, shown + PAGE);
      next.forEach(({ r, f }, i) => {
        const n = shown + i;
        const tip = h("span", { class: "matched", id: `mt-${n}`, role: "tooltip" }, r.why ? `matched: ${r.why}` : "matched");
        const li = frameItem(f, { row: "res" });
        li.classList.add("res");
        li.firstChild.setAttribute("aria-describedby", `mt-${n}`);
        li.append(tip);
        list.append(li);
      });
      shown += next.length;
      initRovingIn(layer);
      applyDimming(layer);
      if (shown >= items.length) sentinel.remove();
    };
    body.append(h("h2", { class: "label sec", id: "rh" }, "closest"), list, sentinel);
    more();
    if (shown < items.length) cleanup.push(observeEnd(layer, sentinel, more));
    announce("Results laid out, closest first.");

    const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    const strips = await get("/api/strips").catch(() => ({ items: [] }));
    if (mySeq !== seq) return;
    const gm = strips.items.filter((s) => toks.some((t) => `${s.title} ${s.fixer ?? ""} ${s.slug}`.toLowerCase().includes(t)));
    if (gm.length) {
      body.append(
        h("h2", { class: "label sec" }, "groups that match"),
        h("p", { class: "group-hits" }, gm.map((s, i) => [i ? " · " : "", h("a", { href: `#/group/${encodeURIComponent(s.slug)}` }, s.title), s.pinned ? h("span", { class: "meta" }, " (on the table)") : null])),
      );
    }
    body.append(
      h("p", { class: "keep-group" }, h("button", { type: "button", class: "quiet", dataset: { act: "keep-group" }, onclick: async () => {
        try {
          await post("/api/strips", { title: q, members: items.map((x) => x.f.uid) });
          dropStripCache();
          say(`Kept as a group in Deep: ${q}. Pin it from there.`, { ms: 4200 });
        } catch (e) {
          say(e.status === 409 ? "I already have a group called that." : e.message, { assertive: true });
        }
      } }, "keep as a group")),
    );
  }

  return {
    async show(q) {
      const same = current === (q || "") && layer.firstChild;
      if (same) return;
      current = q || "";
      stop();
      const mySeq = ++seq;
      const root = frameShell();
      clear(layer);
      layer.append(root);
      layer.scrollTop = 0;
      if (!q) await atRest(root, mySeq);
      else await results(root, q, mySeq);
      if (mySeq === seq) {
        layer.dataset.ready = "1";
        initRoving(layer);
      }
    },
    close() {
      seq++;
      stop();
      current = null;
      delete layer.dataset.ready;
    },
  };
}

const initRovingIn = (root) => initRoving(root);
