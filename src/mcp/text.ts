// PRD 5.16. These strings are what the model reads when it decides whether to call the tools.
export const SERVER_NAME = "lightwell";

export const INSTRUCTIONS =
  "Lightwell holds the owner's saved design references (palette hex, mood words). Call search_references when you are about to decide how something looks or reads (new screen, page, poster, logo, palette, type, illustration, motion, tone of copy), or when the owner mentions their taste or references. One search per task, before writing; no second search. Not for bug fixes, logic, refactors, small edits to an existing look, or when the project's design system already answers it.";

export const SEARCH_DESCRIPTION =
  "Search the owner's saved design references by mood, colour, palette hex, type, words seen in screenshots, or project. Use when you are about to decide how something looks or reads, or the owner mentions their taste; one search per task, not for bug fixes, logic or small edits. Returns title, mood, palette hex, why it matched and file paths.";

export const GET_DESCRIPTION =
  "Get one reference from the owner's Lightwell taste library by uid, frame id or absolute file path: palette hex, mood words, tags, the owner's note and source URL, text seen in the image, transcript or page excerpt, and absolute paths to the image files so you can look at them.";

export const FRAME_TYPE_VALUES = ["any", "image", "screenshot", "page", "video", "audio", "voice", "text", "file", "prompt"] as const;

export const SEARCH_INPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["query"],
  properties: {
    query: {
      type: "string",
      minLength: 1,
      maxLength: 300,
      description: "Mood, colour, subject, type or remembered words, e.g. 'grainy dusk warm', 'dusty rose card', 'bold grotesque wordmark'",
    },
    limit: { type: "integer", minimum: 1, maximum: 20, default: 5 },
    type: { type: "string", enum: [...FRAME_TYPE_VALUES], default: "any" },
    warmth: { type: "string", enum: ["any", "warm", "cool"], default: "any" },
    light: { type: "string", enum: ["any", "night", "dusk", "soft", "bright"], default: "any" },
  },
} as const;

export const GET_INPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: { id: { type: "string", minLength: 1, maxLength: 400 } },
} as const;

export const SEARCH_OUTPUT_SCHEMA = {
  type: "object",
  required: ["sheet_id", "results", "patch"],
  properties: {
    sheet_id: { type: ["string", "null"] },
    results: {
      type: "array",
      items: {
        type: "object",
        required: ["uid", "title", "type", "mood", "palette", "why", "path", "image", "score"],
        properties: {
          uid: { type: "string" },
          title: { type: "string" },
          type: { type: "string" },
          mood: { type: "array", items: { type: "string" } },
          palette: { type: "array", items: { type: "string" } },
          why: { type: "string" },
          path: { type: "string" },
          image: { type: ["string", "null"] },
          score: { type: "number" },
        },
      },
    },
    patch: { type: ["string", "null"] },
  },
} as const;

export const MAX_RESULT_CHARS = 20_000;
