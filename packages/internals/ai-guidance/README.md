# @pyreon/ai-guidance

> **Private — internal to the Pyreon monorepo. Not published to npm.**

The one source of what an AI assistant is told about Pyreon outside this repository:

- the rules `create-zero` and `create-multiplatform` write into a new project's `AGENTS.md`, `CLAUDE.md`, Cursor and Copilot files (`renderCoreRules`, `renderWebAppRules`, `renderToolsSection`);
- the `.mcp.json` entry that starts the project's `@pyreon/mcp`, per package manager (`mcpJson`);
- the `instructions` the MCP server sends at the start of every session (`renderMcpInstructions`).

Consumers list it as a devDependency; `vl_rolldown_build` inlines it into their published `lib/`. No published `.d.ts` may name one of its types.

## Editing the rules

The rules live in `src/rules.ts`, ordered by how often assistants get them wrong. A rule may carry a correct `example` and the `wrong` code it replaces:

- `src/tests/snippets.test.ts` parses every example and runs the MCP `validate` detectors over it (it must be clean), and checks that every `wrong` snippet trips the detector it names.
- `src/tests/single-source.test.ts` fails if rule prose appears in either scaffolder's own sources.
- `@pyreon/mcp`'s `tool-descriptions.test.ts` checks that every tool the guidance names is registered.
