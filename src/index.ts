import { Plugin } from "@opencode/plugin";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { discover, render, resolve, type Style } from "./styles.js";

const ENTRY = "output-style";
const ACTIVE = "active";
const DEFAULT = "default";
const OFF = new Set([DEFAULT, "none", "off"]);

interface Options {
  /** Style applied to new sessions until the user picks another. */
  readonly defaultStyle?: string;
  /** Extra style directories, highest precedence last. */
  readonly directories?: readonly string[];
}

export default Plugin.define({
  id: "opencode.output-style",
  async setup(ctx) {
    const options = ctx.options as Options;
    // Bundled styles load first so user and project styles override them by name.
    const directories = [
      fileURLToPath(new URL("../styles", import.meta.url)),
      join(
        process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
        "opencode",
        "output-styles",
      ),
      join(ctx.location.directory, ".opencode", "output-styles"),
      ...(options.directories ?? []),
    ];

    const load = () => discover(directories);

    const activeName = async () => {
      const stored = await ctx.storage.get(ACTIVE);
      return typeof stored === "string" ? stored : options.defaultStyle;
    };

    const activeStyle = async (styles: readonly Style[]) => {
      const name = await activeName();
      if (!name || OFF.has(name.toLowerCase())) return undefined;
      return resolve(styles, name);
    };

    // Kept in memory so the per-turn reminder does not read storage or disk.
    const sessionStyles = new Map<string, Style | undefined>();

    const apply = async (sessionID: string) => {
      try {
        const style = await activeStyle(load());
        sessionStyles.set(sessionID, style);
        if (!style) {
          await ctx.session.instructions.entry.remove({
            sessionID,
            key: ENTRY,
          });
          return;
        }
        await ctx.session.instructions.entry.put({
          sessionID,
          key: ENTRY,
          value: render(style),
        });
      } catch (error) {
        sessionStyles.delete(sessionID);
        console.warn("[output-style] could not apply style:", error);
      }
    };

    const listing = async (styles: readonly Style[]) => {
      const active = await activeStyle(styles);
      const lines = ["Available output styles:"];
      lines.push(
        `${active ? " " : "*"} default${active ? "" : "  (no style)"}`,
      );
      for (const style of styles) {
        const current = active?.name === style.name ? "*" : " ";
        lines.push(
          `${current} ${style.name}${style.description ? `  ${style.description}` : ""}`,
        );
      }
      lines.push(
        "",
        "Use /output-style <name> to switch, or /output-style default to clear.",
      );
      return lines.join("\n");
    };

    await ctx.session.hook("context", (event) => {
      const style = sessionStyles.get(event.sessionID);
      if (!style) return;

      const last = event.messages.at(-1);
      if (!last || last.role !== "user") return;

      const reminder = {
        type: "text" as const,
        text: `${style.name} output style is active. Follow its guidelines.`,
      };

      event.messages[event.messages.length - 1] = {
        ...last,
        content: [...last.content, reminder],
      };
    });

    await ctx.command.transform((editor) => {
      editor.add({
        name: "output-style",
        description: "List or switch output styles",
        execute: async ({ sessionID, prompt }) => {
          const query = prompt.text.trim();
          if (!query) {
            await ctx.session.synthetic({
              sessionID,
              text: await listing(load()),
            });
            return;
          }

          const name = query.toLowerCase();
          if (OFF.has(name)) {
            await ctx.storage.set(ACTIVE, DEFAULT);
            await ctx.session.instructions.entry.remove({
              sessionID,
              key: ENTRY,
            });
            await ctx.session.synthetic({
              sessionID,
              text: "Output style cleared.",
            });
            return;
          }

          const styles = load();
          const style = resolve(styles, query);
          if (!style) {
            await ctx.session.synthetic({
              sessionID,
              text: `Unknown output style "${query}".\n\n${await listing(styles)}`,
            });
            return;
          }

          await ctx.storage.set(ACTIVE, style.name);
          await apply(sessionID);
          await ctx.session.synthetic({
            sessionID,
            text: `Output style set to ${style.name}. New sessions use it too.`,
          });
        },
      });
    });

    const abort = new AbortController();
    void (async () => {
      for await (const event of ctx.event.subscribe({
        types: ["session.created"],
        signal: abort.signal,
      })) {
        await apply(event.data.sessionID);
      }
    })().catch((error) => {
      if (!abort.signal.aborted)
        console.warn("[output-style] session listener stopped:", error);
    });

    return () => abort.abort();
  },
});
