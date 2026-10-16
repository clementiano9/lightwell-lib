// Checks the extension against the PRD 5.19 contract: MV3, exactly four permissions, no host access, a fixed key,
// one command, every referenced file present, no remote code. Usage: bun scripts/manifest-lint.ts extension/manifest.json
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { extensionIdFromKey } from "../src/native-host/identity.ts";

export const REQUIRED_PERMISSIONS = ["activeTab", "contextMenus", "nativeMessaging", "scripting"];
const FORBIDDEN_KEYS = ["host_permissions", "optional_host_permissions", "optional_permissions", "content_scripts", "externally_connectable", "web_accessible_resources", "declarative_net_request", "chrome_url_overrides", "devtools_page", "side_panel", "omnibox"];
const NEEDS_PERMISSION: Array<[RegExp, string]> = [
  [/chrome\.(storage|alarms|webRequest|webNavigation|history|bookmarks|downloads|cookies|declarativeNetRequest|identity|notifications|offscreen|sidePanel)\b/, "uses an API whose permission the extension does not request"],
];
const REMOTE_CODE: Array<[RegExp, string]> = [
  [/\beval\s*\(/, "eval"],
  [/new\s+Function\s*\(/, "new Function"],
  [/importScripts\s*\(/, "importScripts"],
  [/["'`]https?:\/\//, "a hard-coded web address"],
  [/<script\b/, "a script tag"],
];

export interface LintResult {
  errors: string[];
  permissions: string[];
  hostPermissions: number;
  suggestedKeys: number;
  extensionId: string | null;
}

function jsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...jsFiles(p));
    else if (/\.(js|mjs|html)$/.test(name)) out.push(p);
  }
  return out;
}

const withoutComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

export function lintExtension(dir: string): LintResult {
  const errors: string[] = [];
  const r: LintResult = { errors, permissions: [], hostPermissions: 0, suggestedKeys: 0, extensionId: null };
  let m: Record<string, any>;
  try {
    m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  } catch (e) {
    errors.push(`manifest.json: ${(e as Error).message}`);
    return r;
  }
  if (m.manifest_version !== 3) errors.push("manifest_version must be 3");
  r.permissions = [...(m.permissions ?? [])].sort();
  if (JSON.stringify(r.permissions) !== JSON.stringify(REQUIRED_PERMISSIONS)) errors.push(`permissions must be exactly ${REQUIRED_PERMISSIONS.join(",")} (got ${r.permissions.join(",") || "none"})`);
  r.hostPermissions = (m.host_permissions ?? []).length;
  if (r.hostPermissions !== 0) errors.push("host_permissions must be empty");
  for (const k of FORBIDDEN_KEYS) if (m[k] !== undefined && !(Array.isArray(m[k]) && m[k].length === 0)) errors.push(`${k} would widen what the extension can reach`);

  if (typeof m.key !== "string" || !/^MII[A-Za-z0-9+/=]{300,}$/.test(m.key)) errors.push("key: a fixed public key is required for a stable extension id");
  else r.extensionId = extensionIdFromKey(m.key);

  const commands = Object.entries<any>(m.commands ?? {});
  r.suggestedKeys = commands.filter(([, c]) => c?.suggested_key).length;
  if (commands.length !== 1) errors.push(`exactly one command expected (got ${commands.length})`);
  if (r.suggestedKeys > 4) errors.push("at most 4 commands may have a suggested_key");

  const sw = m.background?.service_worker;
  if (typeof sw !== "string" || !existsSync(join(dir, sw))) errors.push(`background.service_worker ${sw} is missing`);
  if (m.background?.scripts) errors.push("background.scripts is MV2");
  const icons = new Set<string>([...Object.values<string>(m.icons ?? {}), ...Object.values<string>(typeof m.action?.default_icon === "object" ? m.action.default_icon : {})]);
  if (icons.size === 0) errors.push("icons are missing");
  for (const state of ["base", "kept", "failed"]) for (const size of [16, 32, 48, 128]) icons.add(`icons/${state}-${size}.png`);
  for (const f of icons) if (!existsSync(join(dir, f))) errors.push(`icon ${f} is missing`);
  if (m.content_security_policy) errors.push("content_security_policy is not needed");

  for (const file of jsFiles(dir)) {
    const rel = file.slice(dir.length + 1);
    const src = withoutComments(readFileSync(file, "utf8"));
    for (const [re, what] of REMOTE_CODE) if (re.test(src)) errors.push(`${rel}: ${what}`);
    for (const [re, what] of NEEDS_PERMISSION) if (re.test(src)) errors.push(`${rel}: ${what}`);
  }
  const bg = existsSync(join(dir, "background.js")) ? readFileSync(join(dir, "background.js"), "utf8") : "";
  for (const [needle, perm] of [["chrome.scripting", "scripting"], ["chrome.contextMenus", "contextMenus"], ["chrome.tabs.captureVisibleTab", "activeTab"]] as const) {
    if (bg.includes(needle) && !r.permissions.includes(perm)) errors.push(`background.js uses ${needle} without ${perm}`);
  }
  return r;
}

if (import.meta.main) {
  const arg = process.argv[2] ?? "extension/manifest.json";
  const dir = arg.endsWith(".json") ? dirname(resolve(arg)) : resolve(arg);
  const r = lintExtension(dir);
  if (r.errors.length) {
    for (const e of r.errors) console.log(`  ${e}`);
    console.log(`MV3 FAIL errors=${r.errors.length}`);
    process.exit(1);
  }
  console.log(`MV3 PASS permissions=${r.permissions.join(",")} host_permissions=${r.hostPermissions} suggested_keys=${r.suggestedKeys}`);
}
