# AGENTS.md

## What this repo is

An output-style package for coding agents. A style is a Markdown file that
changes how an agent writes its reply. A harness adapter loads the styles and
adds the active one to the model request.

The styles are shared. OpenCode and Codex each have an adapter. Do not put
harness-specific behavior into the shared styles.

## Layout

| Path                       | Purpose                                                    |
| -------------------------- | ---------------------------------------------------------- |
| `styles/*.md`              | Bundled styles. Harness-neutral Markdown.                  |
| `src/styles.ts`            | Parser, discovery, resolution, render. No harness imports. |
| `src/index.ts`             | OpenCode adapter. Reads options and registers the command. |
| `scripts/codex-context.js` | Codex hook entrypoint. Plain JS, no imports from `src/`.   |
| `hooks/hooks.json`         | Codex hook wiring.                                         |
| `.codex-plugin/`           | Codex plugin manifest. Version must match `package.json`.  |
| `test/*.test.ts`           | Bun tests, one file per adapter plus the shared core.      |
| `README.md`                | User-facing install, style format, and limits.             |

`src/styles.ts` is the portability boundary. Keep it free of harness imports so
another adapter can reuse it as is.

The repo root is also the plugin root for every harness. Codex looks for
`.codex-plugin/` at the root. A future harness adds its own root manifest. Do
not move a harness into a subpackage without checking its installer.

Codex installs by git clone with no install and no build step. So
`scripts/codex-context.js` must stay plain JavaScript with zero dependencies.
It cannot import `src/styles.ts`. Its `render()` matches the one in
`src/styles.ts`; change both together and cover both with tests.

## Commands

```sh
bun install
bun test
bun run typecheck
```

Run `bun test` and `bun run typecheck` before every commit. Both must pass.
Bun and Node.js 18+ are required: the Codex hook tests spawn `node` and `sh`.

## Style file contract

A style file has optional frontmatter and a Markdown body:

```md
---
name: Concise
description: Lead with the result
keep-coding-instructions: true
---

State the result in the first sentence.

End every message with CONCISE on its own line.
```

- `name` defaults to the file name.
- `description` appears in the list output.
- `keep-coding-instructions` defaults to `true`.
- The body ends with the marker line `End every message with NAME on its own
line.` The tests enforce this for every bundled style.
- Include one short Bad/Good example. A concrete pair sets tone better than
  adjectives.

Style names must be unique across all directories. A later directory wins on a
duplicate name. OpenCode resolves by frontmatter name or file name. Codex
matches the file name only and uses the first directory that has that file.

## Working rules

- Keep bundled styles free of harness names, command names, and tool names.
- Keep the parser and the renderer harness-neutral. Adapter code goes in the
  adapter entry point.
- Change the marker line only with the matching test update.
- Add a style to `styles/` and update the table in `README.md`.
- Keep the Codex adapter config-only. No skills, no commands, no state writes.
- Keep `package.json#files` complete. npm omits dot-directories and `hooks/`
  unless `files` names them.
- Preserve provider prefix caching: send identical style text on every request.
- This package is not published. Do not add publish, release, or registry steps.

## Change checklist

1. Change the code or the style.
2. Run `bun test`.
3. Run `bun run typecheck`.
4. Update `README.md` if the install, the options, or the style list changes.
5. Update this file if the layout or the commands change.
