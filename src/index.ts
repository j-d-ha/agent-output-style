import { Plugin } from "@opencode/plugin";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { discover, render, resolve, type Style } from "./styles.js";

const ACTIVE = "active";
const DEFAULT = "default";
const OFF = new Set([DEFAULT, "none", "off"]);

interface Options {
  /** Style applied to new sessions until the user picks another. */
  readonly defaultStyle?: string;
  /** Extra style directories, highest precedence last. */
  readonly directories?: readonly string[];
  /** Append a marker line naming the active style. Debug aid, off by default. */
  readonly markerLine?: boolean;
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
      ...(Array.isArray(options.directories) ? options.directories : []),
    ].filter((directory) => typeof directory === "string");
    const fallback =
      typeof options.defaultStyle === "string"
        ? options.defaultStyle
        : undefined;
    const markerLine = options.markerLine === true;

    const load = () => discover(directories);

    const fromStorage = async () => {
      const stored = await ctx.storage.get(ACTIVE);
      const storedName = typeof stored === "string" ? stored : undefined;
      const name = storedName ?? fallback;
      if (!name || OFF.has(name.toLowerCase())) return undefined;
      const styles = load();
      const style = resolve(styles, name);
      // A saved style can disappear when its file is deleted or renamed. Fall
      // back to the configured default instead of starting with no style.
      if (
        !style &&
        storedName &&
        fallback &&
        !OFF.has(fallback.toLowerCase())
      ) {
        return resolve(styles, fallback);
      }
      return style;
    };

    // One style for the whole process, read once so a request costs no disk or
    // storage access.
    let active: Style | undefined = await fromStorage();

    const listing = () => {
      const styles = load();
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
      if (!active) return;
      // After the built-in parts. The text is identical between turns, so the
      // provider can cache the prompt prefix.
      event.system.push({ type: "text", text: render(active, markerLine) });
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
              text: listing(),
            });
            return;
          }

          const name = query.toLowerCase();
          if (OFF.has(name)) {
            await ctx.storage.set(ACTIVE, DEFAULT);
            active = undefined;
            await ctx.session.synthetic({
              sessionID,
              text: "Output style cleared.",
            });
            return;
          }

          const style = resolve(load(), query);
          if (!style) {
            await ctx.session.synthetic({
              sessionID,
              text: `Unknown output style "${query}".\n\n${listing()}`,
            });
            return;
          }

          await ctx.storage.set(ACTIVE, style.name);
          active = style;
          await ctx.session.synthetic({
            sessionID,
            text: `Output style set to ${style.name}. New sessions use it too.`,
          });
        },
      });
    });
  },
});
