import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildContext } from "../scripts/codex-context.js";

const scratch = () => mkdtempSync(join(tmpdir(), "output-style-codex-"));
const root = join(import.meta.dir, "..");

const user = (style: string, file = "concise") => {
  const home = scratch();
  writeFileSync(join(home, "output-style.toml"), `style = "${style}"\n`);
  return home;
};

const project = (style: string) => {
  const cwd = scratch();
  mkdirSync(join(cwd, ".codex"));
  writeFileSync(
    join(cwd, ".codex", "output-style.toml"),
    `style = "${style}"\n`,
  );
  return cwd;
};

const styleFile = (directory: string, name: string, content: string) => {
  const styles = join(directory, "output-styles");
  mkdirSync(styles, { recursive: true });
  writeFileSync(join(styles, `${name}.md`), content);
};

const env = (codexHome: string) => ({
  CODEX_HOME: codexHome,
  PLUGIN_ROOT: root,
});

describe("buildContext", () => {
  test("uses the project config over the user config", () => {
    const cwd = project("terse");
    styleFile(
      join(cwd, ".codex"),
      "terse",
      "---\nname: Terse\n---\n\nDrop filler.",
    );
    const userHome = user("concise");
    styleFile(userHome, "concise", "---\nname: Concise\n---\n\nLead with it.");

    const text = buildContext({ cwd }, env(userHome));
    expect(text).toBe("# Output style: Terse\n\nDrop filler.");
  });

  test("falls back to a bundled style when the user dir has none", () => {
    const cwd = scratch();
    const text = buildContext({ cwd }, env(user("concise")));
    expect(text.startsWith("# Output style: Concise\n\n")).toBe(true);
    expect(text).toContain("State what happened or what the answer is");
  });

  test("returns empty for an unknown style", () => {
    const cwd = scratch();
    expect(buildContext({ cwd }, env(user("missing")))).toBe("");
  });

  test("returns empty for a path in the style name", () => {
    const cwd = scratch();
    expect(buildContext({ cwd }, env(user("../../etc/passwd")))).toBe("");
  });

  test("returns empty when no config exists", () => {
    const cwd = scratch();
    expect(buildContext({ cwd }, env(scratch()))).toBe("");
  });

  test("treats default, none, and off as no style", () => {
    const cwd = scratch();
    for (const name of ["default", "none", "off"]) {
      expect(buildContext({ cwd }, env(user(name)))).toBe("");
    }
  });

  test("adds the precedence line when keep-coding-instructions is false", () => {
    const cwd = project("strict");
    styleFile(
      join(cwd, ".codex"),
      "strict",
      "---\nname: Strict\nkeep-coding-instructions: false\n---\n\nBe brief.",
    );

    const text = buildContext({ cwd }, env(scratch()));
    expect(text).toContain("take precedence over conflicting response-style");
    expect(text.endsWith("Be brief.")).toBe(true);
  });
});

test("the Codex manifest version matches package.json", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const manifest = JSON.parse(
    readFileSync(join(root, ".codex-plugin", "plugin.json"), "utf8"),
  );
  expect(manifest.version).toBe(pkg.version);
  expect(manifest.name).toBe(pkg.name);
});
