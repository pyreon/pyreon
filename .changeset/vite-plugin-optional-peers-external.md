---
'@pyreon/vite-plugin': patch
---

A node SSR build keeps the optional peer dependencies of `@pyreon/*` packages as runtime imports instead of bundling them. Every `@pyreon/*` package is bundled into the server (`ssr.noExternal`), so its lazy `import('exceljs')` (or `docx`, `pdfmake`, `pptxgenjs`, `sharp`) went through Vite, which bundles a dependency that does not resolve from the app root, such as a copy installed only for the linked package in a workspace. That inlined a Node-only library into `entry-server.js`, and failed the build when the library's module graph named a package nobody installed (unzipper 0.12 under exceljs requires `@aws-sdk/client-s3` for its S3 helper). Install the optional peers you use next to your app, as before: Node loads them on first use, and a missing one fails only the feature that needs it. Edge builds (`ssr.noExternal: true`, `ssr.target: 'webworker'`) are unchanged.
