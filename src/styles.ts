import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";

export interface Style {
  /** Frontmatter `name`, else the file name without `.md`. */
  readonly name: string;
  /** File name without `.md`, so either spelling resolves. */
  readonly file: string;
  readonly description?: string;
  /** Claude-compatible flag. `false` marks the style as overriding other response guidance. */
  readonly keepCodingInstructions: boolean;
  readonly body: string;
  readonly path: string;
}

/** Parse a style file: optional `---` frontmatter plus a Markdown body. */
export function parse(content: string, fallbackName: string, path = ""): Style {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  const fields = new Map<string, string>();

  if (frontmatter) {
    for (const line of frontmatter[1].split(/\r?\n/)) {
      const separator = line.indexOf(":");
      if (separator === -1) continue;
      const key = line.slice(0, separator).trim().toLowerCase();
      if (!key) continue;
      fields.set(key, unquote(line.slice(separator + 1).trim()));
    }
  }

  return {
    name: fields.get("name") || fallbackName,
    file: fallbackName,
    description: fields.get("description") || undefined,
    keepCodingInstructions:
      fields.get("keep-coding-instructions")?.toLowerCase() !== "false",
    body: (frontmatter ? content.slice(frontmatter[0].length) : content).trim(),
    path,
  };
}

/** Load every `<dir>/*.md`, later directories winning on a duplicate `name`. */
export function discover(directories: readonly string[]): Style[] {
  const found = new Map<string, Style>();

  for (const directory of directories) {
    let files: string[];
    try {
      files = readdirSync(directory).sort();
    } catch {
      continue;
    }

    for (const file of files) {
      if (!file.endsWith(".md") || file.startsWith(".")) continue;
      try {
        const path = join(directory, file);
        // A cloned repo can plant a symlink to ~/.ssh/id_rsa. Accept a symlink
        // only when it resolves inside the style directory; skip FIFOs and dirs.
        if (!isStyleFile(path, directory)) continue;
        const style = parse(
          readFileSync(path, "utf8"),
          file.slice(0, -3),
          path,
        );
        found.set(style.name.toLowerCase(), style);
      } catch (error) {
        console.warn(
          `[output-style] skipping ${join(directory, file)}:`,
          error,
        );
      }
    }
  }

  return [...found.values()].sort((left, right) =>
    left.name.localeCompare(right.name),
  );
}

/** Resolve by frontmatter name or file name, case-insensitively. */
export function resolve(
  styles: readonly Style[],
  query: string,
): Style | undefined {
  const wanted = query.trim().toLowerCase();
  return styles.find(
    (style) =>
      style.name.toLowerCase() === wanted ||
      style.file.toLowerCase() === wanted,
  );
}

/** A trailing marker line from an existing style file, stripped before render. */
const MARKER = /\n*End every message with .+? on its own line\.?$/i;

/** Text appended to the system prompt for the active style. */
export function render(style: Style, markerLine = false): string {
  const header = `# Output style: ${style.name}`;
  const body = style.body.trim().replace(MARKER, "").trim();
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

/** Accept a regular file. For a symlink, accept only a target inside `directory`. */
function isStyleFile(path: string, directory: string): boolean {
  try {
    const stat = lstatSync(path);
    if (!stat.isSymbolicLink()) return stat.isFile();
    return realpathSync(path).startsWith(realpathSync(directory) + sep);
  } catch {
    return false;
  }
}

function unquote(value: string): string {
  if (
    value.length >= 2 &&
    (value[0] === '"' || value[0] === "'") &&
    value.at(-1) === value[0]
  ) {
    return value.slice(1, -1);
  }
  return value;
}
