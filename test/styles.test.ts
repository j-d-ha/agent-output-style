import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discover, parse, render, resolve } from "../src/styles.js";

const directories: string[] = [];

afterAll(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const file = (name: string, content: string) => {
  const directory = mkdtempSync(join(tmpdir(), "output-style-"));
  directories.push(directory);
  writeFileSync(join(directory, name), content);
  return directory;
};

describe("parse", () => {
  test("reads frontmatter and defaults", () => {
    const style = parse(
      "---\nname: Caveman\ndescription: Terse replies\n---\n\nTalk like caveman.\n",
      "caveman",
    );
    expect(style).toMatchObject({
      name: "Caveman",
      file: "caveman",
      description: "Terse replies",
      keepCodingInstructions: true,
      body: "Talk like caveman.",
    });
  });

  test("falls back to the file name and treats false as opting out", () => {
    const style = parse(
      '---\nkeep-coding-instructions: "false"\n---\nBody',
      "terse",
    );
    expect(style.name).toBe("terse");
    expect(style.keepCodingInstructions).toBe(false);
    expect(style.description).toBeUndefined();
  });

  test("leaves a plain Markdown file alone", () => {
    const style = parse("# Heading\n\nText", "plain");
    expect(style.body).toBe("# Heading\n\nText");
    expect(style.keepCodingInstructions).toBe(true);
  });
});

describe("discover", () => {
  test("lets later directories override a name and ignores non-Markdown", () => {
    const global = file("explain.md", "global body");
    writeFileSync(join(global, "notes.txt"), "ignored");
    const project = file("explain.md", "project body");

    const styles = discover([global, project]);
    expect(styles).toHaveLength(1);
    expect(styles[0].body).toBe("project body");
  });

  test("missing directories are skipped", () => {
    expect(discover([join(tmpdir(), "output-style-missing")])).toEqual([]);
  });

  test.skipIf(process.platform === "win32")(
    "skips a symlink that leaves the style directory",
    () => {
      const outside = file("secret.md", "SECRET");
      const directory = file("plain.md", "---\nname: Plain\n---\nBody.");
      symlinkSync(join(outside, "secret.md"), join(directory, "evil.md"));

      const names = discover([directory]).map((style) => style.name);
      expect(names).toEqual(["Plain"]);
    },
  );

  test("ships the bundled styles from the top-level styles folder", () => {
    const styles = discover([join(import.meta.dir, "..", "styles")]);
    const names = styles.map((style) => style.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "Proactive",
        "Concise",
        "Explanatory",
        "Learning",
        "Reviewer",
        "Socratic",
        "BLUF",
        "ASD-STE100",
      ]),
    );
    expect(new Set(names).size).toBe(names.length);
    expect(styles.every((style) => style.body.length > 0)).toBe(true);
    for (const style of styles) {
      const marker = `End every message with ${style.name.toUpperCase()} on its own line.`;
      expect(style.body).not.toContain("End every message with");
      expect(render(style)).not.toContain(marker);
      expect(render(style, true).endsWith(marker)).toBe(true);
    }
  });
});

describe("resolve and render", () => {
  const style = parse("---\nname: Caveman\n---\nTerse.", "terse");

  test("matches name or file", () => {
    expect(resolve([style], "caveman")?.name).toBe("Caveman");
    expect(resolve([style], "TERSE")?.name).toBe("Caveman");
    expect(resolve([style], "missing")).toBeUndefined();
  });

  test("adds a header and, when coding instructions are off, a precedence line", () => {
    expect(render(style)).toBe("# Output style: Caveman\n\nTerse.");

    const override = parse(
      "---\nkeep-coding-instructions: false\n---\nTerse.",
      "terse",
    );
    expect(render(override)).toMatch(/^# Output style: terse\n\n/);
    expect(render(override)).toContain("take precedence");
  });

  test("adds the marker only when markerLine is on", () => {
    expect(render(style)).toBe("# Output style: Caveman\n\nTerse.");
    expect(render(style, true)).toBe(
      "# Output style: Caveman\n\nTerse.\n\nEnd every message with CAVEMAN on its own line.",
    );
  });

  test("drops a marker line copied into a style file", () => {
    const copied = parse(
      "---\nname: Caveman\n---\nTerse.\n\nEnd every message with CAVEMAN on its own line.",
      "caveman",
    );
    expect(render(copied)).toBe("# Output style: Caveman\n\nTerse.");
    expect(render(copied, true)).toMatch(/CAVEMAN on its own line\.$/);
  });
});
