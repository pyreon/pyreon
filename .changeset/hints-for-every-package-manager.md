---
"@pyreon/atlas": patch
"@pyreon/cli": patch
"@pyreon/code": patch
"@pyreon/compiler": patch
"@pyreon/document": patch
"@pyreon/loom": patch
"@pyreon/mcp": patch
"@pyreon/native-compiler": patch
"@pyreon/zero": patch
"@pyreon/zero-content": patch
---

The messages about a package that is not installed (KaTeX, Mermaid, sharp, the document formats, Vim keys, Playwright, Vite for `atlas` and `loom`) fit npm, pnpm and yarn too. They no longer read as if only Bun could install the package, and a dev dependency is written with `-D`: `-d` means that in Bun only. The repository's own documentation check (`doc-claims`) rejects such a message from now on.
