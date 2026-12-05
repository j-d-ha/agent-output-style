# agent-output-style

Claude-style output styles for coding agents. An output style is a Markdown
file that adds response-style instructions to every model request in a session.

Two harnesses are supported today:

| Harness  | Entry point                | Switch with                       |
| -------- | -------------------------- | --------------------------------- |
| OpenCode | `src/index.ts`             | `/output-style <name>`            |
| Codex    | `scripts/codex-context.js` | `style = "<name>"` in a TOML file |

Both harnesses read the same bundled `styles/` directory. One bundled style
works in both. A user or project style directory is harness-specific.

## Install: OpenCode

Add the directory to `plugins` in `opencode.jsonc` (absolute path, or relative to
the config file):

```jsonc
{
  "plugins": ["/Users/you/Repos/JS/agent-output-style"],
}
```

Config reloads live; no restart. The package is not published to npm yet. Once
it is, `"plugins": ["agent-output-style"]` also works.

## Install: Codex

Codex installs plugins from a marketplace by git clone. The hook runs with
`node`, so Node.js 18 or later must be on `PATH`. Add this entry to your
marketplace file (`.agents/plugins/marketplace.json`):

```json
{
  "name": "agent-output-style",
  "plugins": [
    {
      "name": "agent-output-style",
      "source": {
        "source": "url",
        "url": "https://github.com/j-d-ha/agent-output-style.git",
        "ref": "main"
      },
      "policy": {
        "installation": "AVAILABLE",
        "authentication": "ON_INSTALL"
      },
      "category": "Productivity"
    }
  ]
}
```

Then install it:

```sh
codex plugin marketplace add <path-or-url-of-your-marketplace>
codex plugin add agent-output-style@agent-output-style
```

Codex requires a one-time trust review for plugin hooks. Run `/hooks` and
approve the `SessionStart` handler. Until you do, Codex skips the hook and no
style is applied.

A change to a hook, or to a bundled script, also needs a new review. An edit to
a style file does not.

## Styles

Styles load from, in order (later directories win on a duplicate name):

| Order | OpenCode                                 | Codex                                 |
| ----- | ---------------------------------------- | ------------------------------------- |
| 1     | `styles/` bundled with this plugin       | `styles/` bundled with this plugin    |
| 2     | `~/.config/opencode/output-styles/*.md`  | `~/.codex/output-styles/*.md`         |
| 3     | `<project>/.opencode/output-styles/*.md` | `<project>/.codex/output-styles/*.md` |
| 4     | `options.directories`                    | none                                  |

OpenCode honors `$XDG_CONFIG_HOME`. Codex honors `$CODEX_HOME`.

OpenCode resolves a style by frontmatter name or file name, and a later
directory wins on a duplicate name. Codex matches the file name only and uses
the first directory that has that file.

### Bundled

| Style         | Effect                                                                      |
| ------------- | --------------------------------------------------------------------------- |
| `Proactive`   | Starts work immediately, assumes routine details, asks before risky actions |
| `Concise`     | Leads with the result, drops preamble, narration, and recap                 |
| `Explanatory` | Adds short `Insight` blocks explaining the choices behind the code          |
| `Learning`    | Explains choices and leaves `TODO(human)` spots for the user to write       |
| `Reviewer`    | Findings-first review, severity ordered, no rewrites unless asked           |
| `Socratic`    | Answers, then asks one question at a time to teach the next step            |
| `BLUF`        | Bottom line up front: conclusion in the first sentence, details after       |
| `ASD-STE100`  | Simplified Technical English: short active sentences, controlled words      |

Copy any file from `styles/` into a style directory for your harness to tweak
it; the copy wins by name.

A style is optional frontmatter plus a Markdown body:

```md
---
name: Caveman
description: Terse replies, no filler
keep-coding-instructions: true
---

Respond terse. Drop articles, filler, and pleasantries. Keep technical terms exact.
```

- `name` defaults to the file name.
- `description` is shown in the OpenCode list.
- `keep-coding-instructions` defaults to `true`. Set `false` when the style should
  override conflicting response guidance.
- Frontmatter uses one `key: value` pair per line. It is not full YAML, and
  multiline values are not supported.
- The names `default`, `none`, and `off` are reserved for the clear command.

The adapter adds a `# Output style: <name>` header to every block. Each bundled
style also carries one short Bad/Good example, because a concrete pair pins tone
better than adjectives.

The renderer can end every reply with a marker line that names the active style.
The marker is a debug aid, so it is off by default. Turn it on in the harness
config:

- OpenCode: `"markerLine": true` in the plugin options.
- Codex: `marker = true` in `output-style.toml`.

The renderer adds the line. Keep a marker line out of a style body. The renderer
strips a trailing marker line from a copied style file, so the line never
appears twice.

## Use: OpenCode

```text
/output-style              list styles and mark the current one
/output-style caveman      switch (name or file name, case-insensitive)
/output-style default      clear
```

The name is saved. The plugin reads it once at startup and keeps one style for
the whole process. Each request gets the style appended to its system prompt as
a `# Output style: <name>` block, after the built-in parts. A switch applies to
the next request, in every session.

Edit a style file, then run `/output-style <name>` again to reload the text.
Restarting OpenCode also reloads it. If the active style file is deleted, the
next start uses `defaultStyle`, or no style when `defaultStyle` is unset.

## Use: Codex

Codex is config-file driven. There is no in-session switch. Create
`<project>/.codex/output-style.toml`, or `~/.codex/output-style.toml` for every
project:

```toml
style = "concise"
marker = false
```

The project file wins over the user file. The value is the style file name
without `.md`, case-insensitive. Use `default`, `none`, or `off` for no style.
`marker` is off by default.

A `SessionStart` hook injects the style as developer context. It runs on
`startup`, `resume`, `clear`, `compact`, and `fork`. So the style survives a
compaction and a resumed session.

To reload after a config change, run `/compact` or start a new session. To
reload after editing a style file, do the same.

Subagents are not styled. Add a `SubagentStart` handler with the same command
if you want them covered.

## Options: OpenCode

```jsonc
{
  "plugins": [
    {
      "package": "/Users/you/Repos/JS/agent-output-style",
      "options": {
        "defaultStyle": "caveman",
        "directories": ["/Users/you/styles"],
        "markerLine": false,
      },
    },
  ],
}
```

Codex has no plugin options. Use `output-style.toml`.

## Development

```sh
bun install
bun test
bun run typecheck
```

Requires Bun and Node.js 18+. The Codex hook tests spawn `node` and `sh`.

See `AGENTS.md` for the repository layout, the style contract, and the change
checklist.

## Trust

A style file becomes system-prompt text. Treat a style file like code. A cloned
project can add styles under `.opencode/output-styles/` or
`.codex/output-styles/` and change agent behavior. Review those files before you
open the project.

The Codex plugin also runs a script, `scripts/codex-context.js`. Read it before
you trust the hook.

A style file must be a regular file. Both adapters ignore a symlink that resolves
outside its style directory, and ignore a FIFO or a directory. So a cloned
project cannot point a style at `~/.ssh/id_rsa`.

## Limits

OpenCode always keeps its own coding instructions. `keep-coding-instructions:
false` cannot remove them, so it only prepends a precedence line. There is no
natural-language style switching or per-agent style; use the command.

Codex has no command. A style change needs a config edit and a new session or a
compaction. Codex also caps `additionalContext` at about 2,500 tokens and spills
longer text to a file; every bundled style is far below that cap.

The style applies to agent requests only. Session titles and compaction
summaries stay unstyled.
