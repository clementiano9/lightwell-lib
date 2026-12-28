// PRD 5.13 lists the words that mark a design prompt. Real prompts use many of them for other things ("take a look",
// "cover letter", "type error"), so M4-T1 splits them: a strong word fires alone, a weak word only together with a second one.
const STRONG_BASE = [
  "design", "ui", "ux", "palette", "colour", "color", "font", "typography", "typeface", "logo", "wordmark", "icon", "iconography", "brand",
  "poster", "mockup", "wireframe", "figma", "hero", "animation", "illustration", "aesthetic", "vibe", "moodboard", "headline", "tagline",
  "onboarding", "dashboard", "thumbnail", "banner", "layout", "css", "theme", "landing", "typographic",
];

// Words that also describe code, errors or plain chat; two different ones in a prompt are still a design signal.
const WEAK_BASE = [
  "page", "screen", "component", "style", "type", "card", "image", "look", "feel", "copy", "cover", "motion", "button", "modal", "sidebar",
  "nav", "navbar", "menu", "spacing", "padding", "gradient", "shadow", "hover", "tooltip", "overlay", "sketch", "render", "texture", "visual",
  "textbox", "chatbox", "panel", "pricing", "toolbar", "dropdown", "badge", "opacity", "contrast", "whitespace", "margin", "border", "radius",
  "rounded", "bold", "cluttered", "crowded", "cramped", "squeezed", "clipped", "stretched", "aligned", "alignment", "centered", "responsive",
];

function plural(w: string): string {
  if (/(s|x|ch|sh|z)$/.test(w)) return `${w}es`;
  if (/[^aeiou]y$/.test(w)) return `${w.slice(0, -1)}ies`;
  return `${w}s`;
}

const expand = (xs: readonly string[]): string[] => xs.flatMap((w) => [w, plural(w)]);

const STRONG_EXTRA = [
  "heroes", "designer", "designers", "designing", "designed", "redesign", "redesigns", "redesigned", "redesigning", "branding", "branded",
  "illustrate", "illustrates", "illustrated", "illustrating", "illustrator", "animate", "animated", "animating", "restyle", "restyled",
  "colorway", "colourway", "colorways", "colourways", "mood", "moods", "aesthetics", "uiux", "serif", "grotesque", "kerning", "tailwind", "shadcn",
  "impeccable", "glassmorphism", "skeuomorphic", "pixel", "pixels",
];

export const STRONG_TERMS: ReadonlySet<string> = new Set([...expand(STRONG_BASE), ...STRONG_EXTRA]);
export const WEAK_TERMS: ReadonlySet<string> = new Set([...expand(WEAK_BASE), "looked", "styled", "styling", "rendered"]);
// Every word the gate looks at; kept for callers that only need membership.
export const GATE_TERMS: ReadonlySet<string> = new Set([...STRONG_TERMS, ...WEAK_TERMS]);

// "system design", "design doc": the design family names an engineering activity here, not a visual one.
export const DESIGN_FAMILY: ReadonlySet<string> = new Set(["design", "designs", "designer", "designers", "designing", "designed", "redesign", "redesigns", "redesigned", "redesigning"]);
export const ENGINEERING_BEFORE: ReadonlySet<string> = new Set([
  "system", "systems", "database", "databases", "db", "schema", "schemas", "api", "apis", "data", "software", "architecture", "class", "classes",
  "protocol", "algorithm", "algorithms", "interface", "interfaces", "pattern", "patterns", "by", "backend", "infrastructure", "queue", "sql", "rest",
]);
export const ENGINEERING_AFTER: ReadonlySet<string> = new Set([
  "doc", "docs", "document", "documents", "pattern", "patterns", "decision", "decisions", "schema", "schemas", "database",
  "databases", "api", "apis", "architecture", "interview", "interviews", "flaw", "flaws", "constraint", "constraints", "spec", "specs",
  "tradeoff", "tradeoffs", "rationale",
]);

// Words that place a prompt in code or housekeeping, where "colour", "layout" or "theme" rarely mean a visual decision.
export const ENGINEERING_CONTEXT: ReadonlySet<string> = new Set([
  "error", "errors", "bug", "bugs", "test", "tests", "ci", "log", "logs", "cache", "cli", "repo", "repository", "commit", "commits", "readme",
  "ids", "sql", "database", "daemon", "papers",
]);
// A design verb or a thing that is only ever drawn outweighs the engineering words around it.
export const DESIGN_VERBS: ReadonlySet<string> = new Set(["design", "designing", "redesign", "redesigning", "restyle", "restyling"]);
export const VISUAL_THINGS: ReadonlySet<string> = new Set(["logo", "logos", "wordmark", "wordmarks", "poster", "posters", "mockup", "mockups", "moodboard", "moodboards", "illustration", "illustrations"]);
// Names that borrow a design word.
export const NOT_DESIGN_COMPOUNDS: readonly RegExp[] = [/\bvisual studio\b/g, /\bcover letters?\b/g, /\bdesign engineers?\b/g];

// Phrases that settle it with one match even though their words are weak alone.
export const DESIGN_PHRASES: readonly RegExp[] = [
  /\blooks? and feel\b/,
  /\bmake (?:it|this|that|these|those|them|the \w+|my \w+) (?:look|feel)(?! (?:at|into|up|for|through|over|around|back|out|after|free)\b)/,
  /\b(?:should|needs? to|has to|have to) (?:look|feel)(?! (?:at|into|up|for|through|over|around|back|out|after|free)\b)/,
  /\b(?:looks?|feels?) (?:more|less|a bit|a little|much|way) \w+/,
  /\b(?:cover|album|book|poster) (?:art|artwork|image)\b/,
  /\b(?:home|pricing|splash|welcome|empty) (?:page|screen|state)s?\b/,
  /\bdark (?:mode|theme)\b|\blight mode\b/,
  /\b(?:generate|draw|paint|sketch) (?:me )?(?:an?|the|some|three|two|four|five|\d+) (?:\w+ )?(?:image|picture|graphic|visual)s?\b/,
  /\b(?:create|make) (?:me )?(?:an?|the|some) (?:\w+ )?(?:picture|graphic)s?\b/,
  /\bcolou?r (?:scheme|story)\b/,
  /\b(?:style|brand) guide\b/,
  /\bvisual (?:direction|identity|style|language|hierarchy|design|treatment)s?\b/,
];

// Words that say what the owner wants done, not what it should look like. They never help a search.
const FILLER = [
  "a", "an", "the", "of", "for", "and", "with", "in", "on", "to", "my", "from", "that", "this", "is", "it", "some", "at", "by", "or",
  "i", "we", "you", "me", "our", "your", "be", "are", "was", "were", "do", "does", "did", "can", "could", "would", "should", "will",
  "please", "just", "want", "need", "like", "make", "made", "create", "build", "write", "add", "update", "change", "fix", "show",
  "give", "get", "let", "lets", "use", "using", "new", "more", "less", "so", "as", "but", "if", "then", "when", "how", "what", "which",
  "not", "no", "yes", "all", "any", "about", "into", "over", "under", "up", "down", "out", "have", "has", "had", "its", "their",
  "them", "these", "those", "there", "here", "also", "very", "really", "too", "than", "one", "two", "design", "designs", "designing",
  "help", "try", "take", "see", "look", "looks", "feel", "feels",
];
export const DIGEST_STOPWORDS: ReadonlySet<string> = new Set(FILLER);

export const MAX_QUERY_TOKENS = 12;
