import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../src/index.js";

const directories: string[] = [];

afterAll(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** Smallest fake of the plugin context, enough to run setup and one request. */
const harness = async (
  defaultStyle?: string,
  extra: Record<string, unknown> = {},
  initialStorage: Record<string, string> = {},
) => {
  const directory = mkdtempSync(join(tmpdir(), "output-style-plugin-"));
  directories.push(directory);
  writeFileSync(
    join(directory, "terse.md"),
    "---\nname: Terse\n---\nDrop filler.",
  );
  writeFileSync(
    join(directory, "plain.md"),
    "---\nname: Plain\n---\nFull prose.",
  );

  const storage = new Map<string, string>(Object.entries(initialStorage));
  const synthetic: string[] = [];
  let hook: ((event: any) => void) | undefined;
  let execute: ((input: any) => Promise<void>) | undefined;

  const ctx = {
    options: {
      defaultStyle,
      directories: [directory],
      ...extra,
    },
    location: { directory },
    storage: {
      get: async (key: string) => storage.get(key),
      set: async (key: string, value: string) => {
        storage.set(key, value);
      },
    },
    session: {
      hook: async (name: string, callback: (event: any) => void) => {
        if (name === "context") hook = callback;
        return { dispose: async () => {} };
      },
      synthetic: async ({ text }: { text: string }) => {
        synthetic.push(text);
      },
    },
    command: {
      transform: async (register: (editor: any) => void) => {
        register({ add: (command: any) => (execute = command.execute) });
      },
    },
  };

  await (plugin as any).setup(ctx);

  const system = () => {
    const event = { sessionID: "ses_test", system: [] as any[], messages: [] };
    hook!(event);
    return event.system;
  };

  const send = (text: string) =>
    execute!({ sessionID: "ses_test", prompt: { text } });

  return { system, send, storage, synthetic };
};

describe("output-style plugin", () => {
  test("injects the default style into the system prompt of every request", async () => {
    const { system } = await harness("Terse");
    const first = system();
    const second = system();

    expect(first).toHaveLength(1);
    expect(first[0].text).toMatch(/^# Output style: Terse\n\nDrop filler\.$/);
    expect(second[0].text).toBe(first[0].text);
  });

  test("injects nothing when no style is active", async () => {
    const { system } = await harness("off");
    expect(system()).toEqual([]);
  });

  test("switching updates the next request and persists the name", async () => {
    const { system, send, storage, synthetic } = await harness("Terse");

    await send("plain");

    expect(storage.get("active")).toBe("Plain");
    expect(synthetic.at(-1)).toContain("Plain");
    expect(system()[0].text).toMatch(/^# Output style: Plain\n\n/);
  });

  test("clearing stops injection and stores the default marker", async () => {
    const { system, send, storage } = await harness("Terse");

    await send("default");

    expect(storage.get("active")).toBe("default");
    expect(system()).toEqual([]);
  });

  test("an unknown style keeps the current one", async () => {
    const { system, send, synthetic } = await harness("Terse");

    await send("missing");

    expect(synthetic.at(-1)).toContain('Unknown output style "missing"');
    expect(system()[0].text).toMatch(/^# Output style: Terse\n\n/);
  });

  test("ignores malformed options", async () => {
    const { system } = await harness(undefined, {
      defaultStyle: 42,
      directories: "not-a-list",
    });

    expect(system()).toEqual([]);
  });

  test("falls back to the default style when the saved style is gone", async () => {
    const { system } = await harness("Terse", {}, { active: "Deleted" });

    expect(system()[0].text).toMatch(/^# Output style: Terse\n\n/);
  });

  test("adds the marker only when markerLine is on", async () => {
    const on = await harness("Terse", { markerLine: true });
    expect(
      on
        .system()[0]
        .text.endsWith("End every message with TERSE on its own line."),
    ).toBe(true);

    const off = await harness("Terse");
    expect(off.system()[0].text).not.toContain("End every message with");
  });
});
