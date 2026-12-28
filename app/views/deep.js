import { get, pages, post, qs } from "../api.js";
import { pinFromElsewhere } from "../app.js";
import { probe } from "../aspect.js";
import { backControl } from "../components/back.js";
import { applyDimming, frameItem, initRoving } from "../components/frame.js";
import { layoutWalls } from "../components/wall.js";
import { announce, clear, h, icon, iconButton, say } from "../dom.js";
import { monthKey, monthLabel } from "../fmt.js";
import { hashFor } from "../router.js";
import { dials, remember } from "../store.js";
import { dropStripCache } from "./loupe.js";

const PAGE = 40;
const MONTH_ROWS = 3;
const GROUP_FACE = 24;
const KEEP_MAX = 50;
// The words a person uses, and the frame types behind each.
const KINDS = [["image", "pictures", ["image", "screenshot"]], ["video", "clips", ["video"]], ["page", "pages", ["page"]], ["text", "words", ["text", "prompt"]], ["voice", "voice", ["voice", "audio"]], ["file", "files", ["file"]]];

function observeEnd(root, el, fn) {
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) fn();
    },
    { root, rootMargin: "1200px" },
  );
  io.observe(el);
  return () => io.disconnect();
}

// The drawer: everything, including what is on the table. Opening it never touches the table underneath.
export function createDeep(layer) {
  let current = null;
  let cleanup = [];
  let keepFocus = null;
  let seq = 0;

  const stop = () => {
    for (const c of cleanup) c();
    cleanup = [];
  };

  function frameShell(q) {
    const root = h("div", { class: "view deep", dataset: { view: "deep" } });
    root.append(
      h("h1", { class: "vh", tabindex: "-1" }, q ? `Search, ${q}` : "Deep"),
      h("div", { class: "deep-bar" }, [backControl("table", "#/table", "Back to the table"), q ? null : h("a", { href: "#/sweep", class: "word deep-sweep" }, [icon("sweep"), "sweep"])]),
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
    await probe(shown.flatMap((g) => g.members.slice(0, GROUP_FACE)), 700);
    if (shown.length) {
      const host = h("div", { class: "deep-groups" });
      body.append(host);
      for (const g of shown) {
        const id = `dg-${g.strip.slug}`;
        const sec = h("section", { class: "ledge", dataset: { ledge: "deep-group", strip: g.strip.slug }, "aria-labelledby": id });
        const pin = iconButton("pin", `Pin ${g.strip.title} to the table`, async () => {
          try {
            if (!(await pinFromElsewhere(g.strip))) return;
            sec.remove();
            dropStripCache();
            root.querySelector("h1")?.focus();
          } catch (err) {
            say(err.message, { assertive: true });
          }
        }, { "aria-pressed": "false", dataset: { act: "pin", tip: "Pin to the table" } });
        const wall = h("ul", { class: "wall row", role: "list", "aria-label": g.strip.title }, g.members.slice(0, GROUP_FACE).map((f) => frameItem(f, { row: `d-${g.strip.slug}` })));
        sec.append(
          h("div", { class: "ledge-head" }, [
            h("h2", { class: "ledge-name", id }, h("a", { class: "ledge-link", href: hashFor.group(g.strip.slug) }, g.strip.title)),
            pin,
            g.strip.fixer ? h("span", { class: "why quiet-until", dataset: { why: "" } }, g.strip.fixer) : null,
          ]),
          wall,
        );
        initRoving(sec);
        host.append(sec);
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
      const name = monthLabel(key);
      const wall = h("ul", { class: "wall", role: "list", dataset: { rows: MONTH_ROWS }, "aria-label": name });
      const toggle = h("button", { type: "button", class: "ledge-link month-open", dataset: { act: "month", month: key }, "aria-expanded": "false", onclick: () => openMonth(key) }, [name, icon("next")]);
      const el = h("section", { class: "ledge month", dataset: { ledge: "month", month: key }, "aria-labelledby": id }, [h("div", { class: "ledge-head" }, h("h2", { class: "ledge-name", id }, toggle)), wall]);
      m = { key, frames: [], el, wall, toggle };
      byMonth.set(key, m);
      order.push(key);
      host.append(el);
      return m;
    };
    // A month that shows all it has needs no way to open it.
    const settle = (m) => m.el.classList.toggle("is-whole", !expanded.has(m.key) && m.frames.length === m.wall.children.length && !m.wall.querySelector(".over"));

    // A closed month never needs more than its rows can hold.
    const face = () => 24 * MONTH_ROWS;
    const addFrames = (list) => {
      const touched = new Set();
      for (const f of list) {
        remember(f);
        const m = sectionFor(monthKey(f.captured_at));
        m.frames.push(f);
        touched.add(m);
        if (expanded.has(m.key) || m.frames.length <= face()) m.wall.append(frameItem(f, { row: `m-${m.key}` }));
      }
      layoutWalls(host);
      touched.forEach(settle);
    };

    const loadMore = async () => {
      if (done || mySeq !== seq) return;
      if (loading) return loading;
      loading = (async () => {
        try {
          const r = await get(`/api/clips${qs({ limit: 100, cursor })}`);
          if (mySeq !== seq) return;
          await probe(r.items, 700);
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
      const fill = (list, rows) => {
        if (rows) m.wall.dataset.rows = rows;
        else delete m.wall.dataset.rows;
        m.wall.replaceChildren(...list.map((f) => frameItem(f, { row: `m-${key}` })));
        layoutWalls(m.el, true);
        m.toggle.setAttribute("aria-expanded", String(!rows));
        initRovingIn(m.el);
        applyDimming(m.el);
      };
      if (expanded.has(key)) {
        expanded.delete(key);
        fill(m.frames.slice(0, face()), MONTH_ROWS);
        return;
      }
      while (!done && order[order.length - 1] === key) await loadMore();
      expanded.add(key);
      fill(m.frames, 0);
      m.toggle.focus();
    }

    await loadMore();
    if (mySeq !== seq) return;
    if (!order.length && !root.querySelector(".deep-groups")) host.append(h("p", { class: "note" }, "Empty for now."));
    cleanup.push(observeEnd(layer, sentinel, () => loadMore()));
  }

  // One kind may be two frame types. Their pages are merged by score, so the wall stays closest first whatever the filter is.
  function stream(base, types) {
    const heads = (types.length ? types : [null]).map((type) => ({ type, offset: 0, items: [], end: false }));
    let first = null;
    const pull = async (s) => {
      const r = await get(`/api/search${qs({ ...base, type: s.type, limit: PAGE, offset: s.offset })}`);
      first ??= r;
      s.offset += r.results.length;
      s.items.push(...r.results);
      s.end = r.results.length < PAGE || s.offset >= (r.total ?? Infinity);
    };
    return {
      get types() {
        return first?.types ?? {};
      },
      get done() {
        return heads.every((s) => s.end && !s.items.length);
      },
      async next() {
        const out = [];
        while (out.length < PAGE) {
          await Promise.all(heads.filter((s) => !s.items.length && !s.end).map(pull));
          const best = heads.filter((s) => s.items.length).sort((a, b) => b.items[0].score - a.items[0].score)[0];
          if (!best) break;
          out.push(best.items.shift());
        }
        return out;
      },
    };
  }

  const fulls = (list) => Promise.all(list.map((r) => get(`/api/clips/${encodeURIComponent(r.uid)}`).catch(() => null)));

  async function results(root, q, type, mySeq) {
    const bar = root.querySelector(".deep-bar");
    const body = h("div", { class: "deep-results" });
    root.append(body);
    const base = { q };
    if (Math.abs(dials.temperature - 0.5) > 0.05) base.temp = dials.temperature;
    if (Math.abs(dials.brightness - 0.5) > 0.05) base.bright = dials.brightness;
    const src = stream(base, KINDS.find(([k]) => k === type)?.[2] ?? []);
    const wall = h("ul", { class: "wall results-grid", role: "list", "aria-label": "results, closest first" });
    const sentinel = h("div", { class: "sentinel", "aria-hidden": "true" });
    const uids = [];
    let loading = false;

    const more = async () => {
      if (loading || src.done || mySeq !== seq) return;
      loading = true;
      try {
        const page = await src.next();
        const full = await fulls(page);
        if (mySeq !== seq) return;
        const items = page.map((r, i) => ({ r, f: full[i] })).filter((x) => x.f);
        items.sort((a, b) => Boolean(b.f.urls?.thumb) - Boolean(a.f.urls?.thumb)); // pictures first (DR-20), page by page
        items.forEach(({ f }) => remember(f));
        await probe(items.map((x) => x.f), 700);
        if (mySeq !== seq) return;
        for (const { r, f } of items) {
          uids.push(f.uid);
          const li = frameItem(f, { row: "res" });
          li.classList.add("res");
          if (r.why) {
            li.firstChild.dataset.tip = r.why;
            li.firstChild.setAttribute("aria-description", `matched: ${r.why}`);
          }
          wall.append(li);
        }
        layoutWalls(body);
        initRovingIn(body);
        applyDimming(body);
        if (src.done) sentinel.remove();
      } finally {
        loading = false;
      }
      // A page can be shorter than the window; keep going until the end is out of sight.
      if (sentinel.isConnected && sentinel.getBoundingClientRect().top < layer.getBoundingClientRect().bottom + 1200) await more();
    };

    try {
      await more();
    } catch (e) {
      body.append(h("p", { class: "note no-match" }, e.message));
      return;
    }
    if (mySeq !== seq) return;

    const present = KINDS.filter(([, , t]) => t.some((x) => src.types[x]));
    if (present.length > 1 || type) {
      bar.append(h("div", { class: "words-seg", role: "radiogroup", "aria-label": "Kind", dataset: { kinds: "" } }, [["", "all"], ...present].map(([k, name]) =>
        h("label", { class: "seg-opt" }, [h("input", { type: "radio", name: "kind", value: k, checked: k === type || null, onchange: () => {
          keepFocus = k;
          location.hash = hashFor.deep(q, k);
        } }), h("span", {}, name)]),
      )));
      if (keepFocus === type) bar.querySelector("input:checked")?.focus();
      keepFocus = null;
    }

    if (!uids.length) {
      body.append(h("p", { class: "note no-match" }, "Nothing like that yet."));
      const parts = q.split(/\s+/).filter((w) => w.length > 2);
      if (parts.length > 1) {
        const near = (await fulls(await get(`/api/search${qs({ q: parts[0], limit: 12 })}`).then((x) => x.results).catch(() => []))).filter(Boolean);
        if (near.length && mySeq === seq) {
          near.forEach(remember);
          await probe(near, 400);
          body.append(h("ul", { class: "wall", role: "list", dataset: { rows: 1 }, "aria-label": "Nearest" }, near.map((f) => frameItem(f, { row: "near" }))));
        }
      }
      announce("No results.");
      return;
    }
    body.append(wall, sentinel);
    layoutWalls(body);
    if (!src.done) cleanup.push(observeEnd(layer, sentinel, () => more().catch((e) => say(e.message, { assertive: true }))));
    else sentinel.remove();
    announce("Results laid out, closest first.");

    const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    const all = await get("/api/strips").catch(() => ({ items: [] }));
    if (mySeq !== seq) return;
    const hits = all.items.filter((g) => toks.some((t) => `${g.title} ${g.fixer ?? ""} ${g.slug}`.toLowerCase().includes(t)));
    if (hits.length) {
      body.prepend(h("ul", { class: "group-hits", role: "list", "aria-label": "Groups that match" }, hits.map((s) =>
        h("li", {}, h("a", { class: "to-group", href: hashFor.group(s.slug), "aria-label": `Group: ${s.title}` }, [s.title, icon("next")])))));
    }
    bar.append(h("button", { type: "button", class: "word keep-group", dataset: { act: "keep-group" }, onclick: async () => {
      try {
        while (uids.length < KEEP_MAX && !src.done) await more();
        await post("/api/strips", { title: q, members: uids.slice(0, KEEP_MAX) });
        dropStripCache();
        say(`Kept as a group in Deep: ${q}${uids.length > KEEP_MAX || !src.done ? `, the ${KEEP_MAX} closest` : ""}.`, { ms: 4200 });
      } catch (e) {
        say(e.status === 409 ? "I already have a group called that." : e.message, { assertive: true });
      }
    } }, [icon("regroup"), "keep as group"]));
  }

  return {
    async show(q, type = "") {
      const want = `${q || ""}|${type}`;
      const same = current === want && layer.firstChild;
      if (same) return;
      current = want;
      stop();
      const mySeq = ++seq;
      const root = frameShell(q);
      clear(layer);
      layer.append(root);
      layer.scrollTop = 0;
      if (!q) await atRest(root, mySeq);
      else await results(root, q, type, mySeq);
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
