---
'@pyreon/cli': minor
'@pyreon/compiler': minor
'@pyreon/mcp': patch
---

`pyreon doctor diagnose "<message>"` explains a Pyreon error: the cause, the fix and an example, the same text as the MCP `diagnose` tool. Without a message it reads standard input, so a log can be piped in. `--json` prints the answer as JSON. The exit code is 0 when the cause is known and 1 when it is not. Earlier release notes and docs already named this command, but the CLI did not have it.

`@pyreon/compiler/diagnose` exports `formatDiagnosis`, which prints a diagnosis as Markdown.

A log with a very long line, such as the crash of a minified bundle, is answered at once: `diagnoseError`, the command and the MCP tool read the first 1000 characters of each line.
