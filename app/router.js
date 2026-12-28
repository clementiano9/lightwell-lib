// Hash routes. #/table  #/deep  #/deep?q=&type=  #/loupe/<uid>[?note=1]  #/f/<uid>  #/sheets  #/sheets/<id>  #/sweep
//              #/group/<slug>  #/settings  #/settings/<section>  #/setup  #/setup/<step>
export function parse(hash = location.hash) {
  const raw = (hash || "#/table").replace(/^#/, "");
  const [path, query = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  let name = parts[0] || "table";
  if (name === "f") name = "loupe";
  const id = parts[1] ? safeDecode(parts[1]) : null;
  const params = new URLSearchParams(query);
  return { name, id, q: params.get("q") ?? "", params, hash: hash || "#/table" };
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export const hashFor = {
  table: () => "#/table",
  deep: (q, type) => (q ? `#/deep?q=${encodeURIComponent(q)}${type ? `&type=${type}` : ""}` : "#/deep"),
  loupe: (uid) => `#/loupe/${encodeURIComponent(uid)}`,
  sheets: (id) => (id ? `#/sheets/${encodeURIComponent(id)}` : "#/sheets"),
  sweep: () => "#/sweep",
  group: (slug) => `#/group/${encodeURIComponent(slug)}`,
  settings: (section) => (section ? `#/settings/${encodeURIComponent(section)}` : "#/settings"),
  setup: (step) => (step ? `#/setup/${encodeURIComponent(step)}` : "#/setup"),
};

export function go(hash, { replace = false } = {}) {
  if (replace) {
    history.replaceState(null, "", hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else if (location.hash === hash) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    location.hash = hash;
  }
}

export const onRoute = (fn) => window.addEventListener("hashchange", fn);
