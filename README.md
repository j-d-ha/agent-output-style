# opencode-output-style

Claude-style output styles for OpenCode. An output style is a Markdown file that
adds response-style instructions to every model request in a session.

## Install

Add the directory to `plugins` in `opencode.jsonc` (absolute path, or relative to
the config file):

```jsonc
{
  "plugins": ["/Users/you/Repos/JS/opencode-output-style"],
}
```

Config reloads live; no restart.

## Styles

Styles load from, in order (later directories win on a duplicate name):

1. `styles/` bundled with this plugin
2. `~/.config/opencode/output-styles/*.md` (honors `$XDG_CONFIG_HOME`)
3. `<project>/.opencode/output-styles/*.md`
4. `options.directories`, in order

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

Copy any file from `styles/` into a user or project directory to tweak it; the
copy wins by name.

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
- `description` is shown in the list.
- `keep-coding-instructions` defaults to `true`. Set `false` when the style should
  override conflicting response guidance.

Every bundled style ends with a marker rule: `End every message with NAME on
its own line.` The last line of a reply names the active style. Keep the same
line when you copy a style so `/output-style` stays verifiable.

## Use

```text
/output-style              list styles and mark the current one
/output-style caveman      switch (name or file name, case-insensitive)
/output-style default      clear
```

The selection is saved and applied to new sessions. Switching also applies
immediately to the current session through its `output-style` instruction entry.
The body is re-read from disk on every switch or new session, so edit the file and
run `/output-style <name>` again.

## Options

```jsonc
{
  "plugins": [
    {
      "package": "/Users/you/Repos/JS/opencode-output-style",
      "options": {
        "defaultStyle": "caveman",
        "directories": ["/Users/you/styles"],
      },
    },
  ],
}
```

## Limits

OpenCode always keeps its own coding instructions. `keep-coding-instructions:
false` cannot remove them, so it only prepends a precedence line. There is no
natural-language style switching or per-agent style; use the command.
