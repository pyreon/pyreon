---
'@pyreon/create-zero': minor
'@pyreon/create-multiplatform': patch
---

- `--compat react|preact|vue|solid` projects get AI guidance that matches compat mode: a section saying the framework's hooks (or Vue/Solid API) work through `@pyreon/<x>-compat`, that `className` is renamed (React and Preact), how Pyreon primitives behave in compat JSX, and that Pyreon-style components need `nativeCompat()`. They no longer get "React hooks do not exist", "use `class`, not `className`" or the hot-reload promise. The text comes from the one shared source the other instruction files use.
- The `monorepo` template writes `AGENTS.md`, `CLAUDE.md`, the editor rules and `.mcp.json` at the repository root, where assistants look, instead of `apps/web/`, with a section naming `apps/web` and the shared packages. The root `package.json` installs `@pyreon/mcp` (so `bunx @pyreon/mcp` runs the project's own server from the root) and gains a `doctor` script, since the guidance names it.
