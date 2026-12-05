#!/usr/bin/env node
// Reads the active output style and returns it as Codex SessionStart context.
// Plain JavaScript with no imports from src/, because Codex runs this from a
// git clone with no install and no build step.

import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const OFF = new Set(["default", "none", "off"]);
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const SETTING = /^\s*style\s*=\s*["']([^"']*)["']/m;
const MARKER_SETTING = /^\s*marker\s*=\s*(true|false)\s*$/im;
const MARKER = /\n*End every message with .+? on its own line\.?$/i;
const MAX_STDIN = 1_000_000;

/** Same rule as unquote() in src/styles.ts: strip only a matching pair.
 * @param {string} value
 */
function unquote(value) {
  if (
    value.length >= 2 &&
    (value[0] === '"' || value[0] === "'") &&
    value.at(-1) === value[0]
  ) {
    return value.slice(1, -1);
  }
  return value;
}

/** Read the first `style = "..."` from a list of directories.
 * @param {string[]} directories
 */
function readSetting(directories) {
  for (const directory of directories) {
    const file = join(directory, "output-style.toml");
    try {
      if (!existsSync(file)) continue;
      const match = SETTING.exec(readFileSync(file, "utf8"));
      if (match) return match[1].trim();
    } catch {
      continue;
    }
  }
  return undefined;
}

/** Read the first `marker = true|false` from a list of directories.
 * @param {string[]} directories
 */
function readMarker(directories) {
  for (const directory of directories) {
    const file = join(directory, "output-style.toml");
    try {
      if (!existsSync(file)) continue;
      const match = MARKER_SETTING.exec(readFileSync(file, "utf8"));
      if (match) return match[1].toLowerCase() === "true";
    } catch {
      continue;
    }
  }
  return false;
}

/** Read a style file and keep only the frontmatter fields this adapter needs.
 * @param {string} path
 * @param {string} fallbackName
 */
function readStyle(path, fallbackName) {
  const content = readFileSync(path, "utf8");
  const frontmatter = FRONTMATTER.exec(content);
  const fields = new Map();
  if (frontmatter) {
    for (const line of frontmatter[1].split(/\r?\n/)) {
      const separator = line.indexOf(":");
      if (separator === -1) continue;
      fields.set(
        line.slice(0, separator).trim().toLowerCase(),
        unquote(line.slice(separator + 1).trim()),
      );
    }
  }
  return {
    name: fields.get("name") || fallbackName,
    keepCodingInstructions:
      fields.get("keep-coding-instructions")?.toLowerCase() !== "false",
    body: (frontmatter ? content.slice(frontmatter[0].length) : content).trim(),
  };
}

/** Same text as render() in src/styles.ts, so both harnesses inject one style.
 * @param {{ name: string, keepCodingInstructions: boolean, body: string }} style
 * @param {boolean} [markerLine]
 */
function render(style, markerLine = false) {
  const header = `# Output style: ${style.name}`;
  const body = style.body.replace(MARKER, "").trim();
  const parts = [header];
  if (!style.keepCodingInstructions) {
    parts.push(
      "These output style instructions take precedence over conflicting response-style guidance in other instructions.",
    );
  }
  if (body) parts.push(body);
  if (markerLine) {
    parts.push(
      `End every message with ${style.name.toUpperCase()} on its own line.`,
    );
  }
  return parts.join("\n\n");
}

/**
 * Accept a regular file. For a symlink, accept it only when it resolves inside
 * the style directory. A cloned repo can plant a symlink to ~/.ssh/id_rsa; the
 * style text would then become developer context. A FIFO or a directory is
 * never a style file.
 */
/**
 * @param {string} path
 * @param {string} directory
 */
function isStyleFile(path, directory) {
  try {
    const stat = lstatSync(path);
    if (!stat.isSymbolicLink()) return stat.isFile();
    return realpathSync(path).startsWith(realpathSync(directory) + sep);
  } catch {
    return false;
  }
}

/** Exact file name first, then a case-insensitive scan, like src/styles.ts. */
/**
 * @param {string} directory
 * @param {string} name
 */
function findStyle(directory, name) {
  let files;
  try {
    files = readdirSync(directory);
  } catch {
    return undefined;
  }
  // Lowercase suffix only, like src/styles.ts. Prefer the exact spelling so
  // two files that differ only by case always resolve the same way.
  const wanted = `${name}.md`.toLowerCase();
  const matches = files
    .filter((entry) => entry.endsWith(".md"))
    .filter((entry) => entry.toLowerCase() === wanted)
    .sort();
  const file = matches.includes(`${name}.md`) ? `${name}.md` : matches[0];
  if (!file) return undefined;
  const path = join(directory, file);
  return isStyleFile(path, directory) ? path : undefined;
}

/** Build the additionalContext text. Returns "" when no style applies.
 * @param {{ cwd?: string, hook_event_name?: string }} input
 * @param {Record<string, string | undefined>} [env]
 */
export function buildContext(input, env = process.env) {
  const cwd = input?.cwd;
  const pluginRoot =
    env.PLUGIN_ROOT ||
    fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
  if (typeof cwd !== "string" || !cwd) return "";

  const codexHome = env.CODEX_HOME || join(homedir(), ".codex");
  const project = join(cwd, ".codex");
  const config = [project, codexHome];
  const name = readSetting(config)?.replace(/\.md$/i, "");
  if (!name || OFF.has(name.toLowerCase())) return "";
  // join() cannot escape the style directories, but reject anyway before use.
  if (name.includes("/") || name.includes("\\") || name.includes("..")) {
    return "";
  }

  const markerLine = readMarker(config);

  for (const directory of [
    join(project, "output-styles"),
    join(codexHome, "output-styles"),
    join(pluginRoot, "styles"),
  ]) {
    const path = findStyle(directory, name);
    // An unreadable or hostile entry must not cancel the fallback chain.
    if (!path) continue;
    try {
      return render(readStyle(path, basename(path, ".md")), markerLine);
    } catch {
      continue;
    }
  }
  return "";
}

/** Write one Codex hook response. Failures stay silent so a session can start. */
async function main() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > MAX_STDIN) break;
  }

  let input;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    return;
  }

  let context = "";
  try {
    context = buildContext(input);
  } catch {
    return;
  }
  if (!context) return;

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: input.hook_event_name || "SessionStart",
        additionalContext: context,
      },
    }),
  );
}

/** Entry point for `node -e` launchers. Never throws. */
export async function run() {
  await main().catch(() => {});
}

// Codex can close the read end early. Do not surface EPIPE as a hook failure.
process.stdout.on("error", () => {});

// Compare real paths. On macOS /tmp is a symlink to /private/tmp, so a plain
// path comparison would skip main() and the hook would inject nothing.
function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return (
      realpathSync(process.argv[1]) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  await main().catch(() => {});
}
