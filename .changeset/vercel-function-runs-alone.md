---
'@pyreon/zero': patch
---

Vercel: the Node function holds the npm packages your server imports, so it starts without `node_modules`. It exports `{ fetch }`, the form in which Vercel passes a web `Request` and sends the `Response`, streams its answer (`supportsResponseStreaming`), and has a `package.json` that marks its files as ES modules. A package with a native addon, or one that reads its own files at run time, does not work in the function. An adapter of your own gets the same server build with `capabilities: { selfContained: true }`.
