import { afterAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { buildContext } from "../scripts/codex-context.js";
import { parse, render } from "../src/styles.js";

const directories: string[] = [];

afterAll(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const scratch = () => {
  const directory = mkdtempSync(join(tmpdir(), "output-style-codex-"));
  directories.push(directory);
  return directory;
};
const root = join(import.meta.dir, "..");

const user = (style: string) => {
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

  test("appends the marker only when marker = true", () => {
    const cwd = scratch();
    mkdirSync(join(cwd, ".codex"), { recursive: true });
    writeFileSync(
      join(cwd, ".codex", "output-style.toml"),
      'style = "concise"\nmarker = true\n',
    );

    const text = buildContext({ cwd }, env(scratch()));
    expect(
      text.endsWith("End every message with CONCISE on its own line."),
    ).toBe(true);
  });

  test("leaves the marker off by default", () => {
    const text = buildContext({ cwd: scratch() }, env(user("concise")));
    expect(text).not.toContain("End every message with");
  });
});

test.skipIf(process.platform === "win32")(
  "runs when launched through a symlinked path",
  () => {
    // macOS /tmp is a symlink to /private/tmp. A path comparison without
    // realpath() made the hook exit silently in that case.
    const directory = scratch();
    const link = join(directory, "style.js");
    symlinkSync(join(root, "scripts", "codex-context.js"), link);

    const home = user("concise");
    // Spawn node, the interpreter Codex uses, not Bun.
    const result = spawnSync("node", [link], {
      input: JSON.stringify({
        cwd: directory,
        hook_event_name: "SessionStart",
      }),
      env: { ...process.env, CODEX_HOME: home, PLUGIN_ROOT: root },
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("# Output style: Concise");
  },
);

test("resolves the file name case-insensitively", () => {
  const cwd = scratch();
  mkdirSync(join(cwd, ".codex"), { recursive: true });
  writeFileSync(
    join(cwd, ".codex", "output-style.toml"),
    'style = "Concise"\n',
  );
  styleFile(join(cwd, ".codex"), "concise", "---\nname: Concise\n---\n\nLead.");

  expect(buildContext({ cwd }, env(scratch()))).toBe(
    "# Output style: Concise\n\nLead.",
  );
});

test.skipIf(process.platform === "win32")(
  "ignores a style symlink that points outside the style directory",
  () => {
    const secret = join(scratch(), "id_rsa");
    writeFileSync(secret, "SECRET_KEY");
    const cwd = project("evil");
    mkdirSync(join(cwd, ".codex", "output-styles"), { recursive: true });
    symlinkSync(secret, join(cwd, ".codex", "output-styles", "evil.md"));

    expect(buildContext({ cwd }, env(scratch()))).toBe("");
  },
);

test("falls back when the project style entry is unusable", () => {
  const cwd = project("concise");
  mkdirSync(join(cwd, ".codex", "output-styles", "concise.md"), {
    recursive: true,
  });

  const text = buildContext({ cwd }, env(user("concise")));
  expect(text.startsWith("# Output style: Concise\n\n")).toBe(true);
  expect(text).toContain("State what happened or what the answer is");
});

test("renders the same text as the OpenCode core", () => {
  const cwd = project("odd");
  const content = "---\nname: \"Foo'\n---\n\nBody.";
  styleFile(join(cwd, ".codex"), "odd", content);

  expect(buildContext({ cwd }, env(scratch()))).toBe(
    render(parse(content, "odd")),
  );
});

test("the hook wiring is valid and points at the script", () => {
  const hooks = JSON.parse(
    readFileSync(join(root, "hooks", "hooks.json"), "utf8"),
  );
  const groups = hooks.hooks.SessionStart as Array<{
    hooks: Array<{ type: string; command: string }>;
  }>;
  const handlers = groups.flatMap((group) => group.hooks);

  expect(handlers.length).toBe(1);
  expect(handlers[0].type).toBe("command");
  expect(handlers[0].command).toContain("scripts/codex-context.js");
  // No $VAR or %VAR%: the shell differs between macOS, Linux, and Windows.
  expect(handlers[0].command).toContain("process.env.PLUGIN_ROOT");
});

test("ignores an uppercase .MD suffix, like the OpenCode core", () => {
  const cwd = project("upper");
  mkdirSync(join(cwd, ".codex", "output-styles"), { recursive: true });
  writeFileSync(
    join(cwd, ".codex", "output-styles", "upper.MD"),
    "---\nname: Upper\n---\n\nBody.",
  );

  expect(buildContext({ cwd }, env(scratch()))).toBe("");
});

test.skipIf(process.platform === "win32")(
  "runs the exact command from hooks.json",
  () => {
    const hooks = JSON.parse(
      readFileSync(join(root, "hooks", "hooks.json"), "utf8"),
    );
    const command: string = hooks.hooks.SessionStart[0].hooks[0].command;
    const cwd = scratch();

    const result = spawnSync("sh", ["-c", command], {
      input: JSON.stringify({ cwd, hook_event_name: "SessionStart" }),
      env: { ...process.env, CODEX_HOME: user("bluf"), PLUGIN_ROOT: root },
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("# Output style: BLUF");
  },
);

test("accepts a style name with the .md suffix", () => {
  const cwd = project("concise.md");
  const text = buildContext({ cwd }, env(scratch()));
  expect(text.startsWith("# Output style: Concise\n\n")).toBe(true);
});

test("the Codex manifest version matches package.json", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const manifest = JSON.parse(
    readFileSync(join(root, ".codex-plugin", "plugin.json"), "utf8"),
  );
  expect(manifest.version).toBe(pkg.version);
  expect(manifest.name).toBe(pkg.name);
});

test("every shipped path exists", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const path of pkg.files as string[]) {
    expect(existsSync(join(root, path))).toBe(true);
  }
});
