#!/usr/bin/env node
// Reads the active output style and returns it as Codex SessionStart context.
// Plain JavaScript with no imports from src/, because Codex runs this from a
// git clone with no install and no build step.

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const OFF = new Set(["default", "none", "off"]);
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const SETTING = /^\s*style\s*=\s*["']([^"']*)["']/m;

/** Read the first `style = "..."` from a list of directories. */
function readSetting(directories) {
  for (const directory of directories) {
    const file = join(directory, "output-style.toml");
    if (!existsSync(file)) continue;
    const match = SETTING.exec(readFileSync(file, "utf8"));
    if (match) return match[1].trim();
  }
  return undefined;
}

/** Read a style file and keep only the frontmatter fields this adapter needs. */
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
        line
          .slice(separator + 1)
          .trim()
          .replace(/^["']|["']$/g, ""),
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

/** Same text as render() in src/styles.ts, so both harnesses inject one style. */
function render(style) {
  const header = `# Output style: ${style.name}`;
  if (style.keepCodingInstructions) return [header, style.body].join("\n\n");
  return [
    header,
    "These output style instructions take precedence over conflicting response-style guidance in other instructions.",
    style.body,
  ].join("\n\n");
}

/** Build the additionalContext text. Returns "" when no style applies. */
export function buildContext(input, env = process.env) {
  const cwd = input?.cwd;
  const pluginRoot =
    env.PLUGIN_ROOT ||
    fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
  if (typeof cwd !== "string" || !cwd) return "";

  const codexHome = env.CODEX_HOME || join(homedir(), ".codex");
  const project = join(cwd, ".codex");
  const name = readSetting([project, codexHome]);
  if (!name || OFF.has(name.toLowerCase())) return "";
  // A config file is user-controlled, but never let it walk the filesystem.
  if (name.includes("/") || name.includes("\\") || name.includes("..")) {
    return "";
  }

  for (const directory of [
    join(project, "output-styles"),
    join(codexHome, "output-styles"),
    join(pluginRoot, "styles"),
  ]) {
    const path = join(directory, `${name}.md`);
    if (!existsSync(path)) continue;
    try {
      return render(readStyle(path, basename(name)));
    } catch {
      return "";
    }
  }
  return "";
}

/** Write one Codex hook response. Failures stay silent so a session can start. */
async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);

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

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
