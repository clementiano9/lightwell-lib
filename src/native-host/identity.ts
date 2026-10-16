import { createHash } from "node:crypto";
import extensionManifest from "../../extension/manifest.json";

export const HOST_NAME = "com.lightwell.taste";

// Chrome derives an extension id from the public key: first 32 hex characters of sha256(DER key), with 0-f mapped to a-p.
export function extensionIdFromKey(keyBase64: string): string {
  const hex = createHash("sha256").update(Buffer.from(keyBase64, "base64")).digest("hex").slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + Number.parseInt(c, 16))).join("");
}

// The key is read from extension/manifest.json at build time, so the host and the manifest cannot disagree.
export const EXTENSION_KEY: string = (extensionManifest as { key: string }).key;
export const EXTENSION_ID: string = extensionIdFromKey(EXTENSION_KEY);
export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}/`;
