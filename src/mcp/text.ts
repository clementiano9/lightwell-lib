// PRD 5.16, verbatim. These strings are what the model reads when it decides whether to call the tools.
export const SERVER_NAME = "lightwell";

export const INSTRUCTIONS =
  "Lightwell is the owner's local library of saved design references: screenshots, images, web pages, videos and notes, each with palette hex values, mood words, tags and the owner's own note. When a task involves design, UI, visual style, branding, illustration, motion or copy tone, call search_references with mood, colour and subject words from the task, prefer the returned hex values and moods, and name the references you used. Frames are plain markdown files you may also read directly.";

export const SEARCH_DESCRIPTION =
  "Search the owner's Lightwell taste library of saved design references (screenshots, images, web pages, videos, voice notes, notes) by mood, colour, palette hex, type, words seen in screenshots, or project. Use before designing or styling any UI, landing page, poster, logo, palette, typography, illustration, animation or copy, so the output matches the owner's taste instead of a generic look. Returns a ranked contact sheet: title, type, mood words, palette hex, why it matched, absolute frame file path and image path.";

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
    limit: { type: "integer", minimum: 1, maximum: 20, default: 8 },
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
