---
'@pyreon/vite-plugin': patch
'@pyreon/zero': patch
---

Pages that use `@pyreon/dnd` work on the dev server of an app installed from npm. They stayed empty in the browser, with "does not provide an export named 'bind'" in the console: the library behind the package is CommonJS, and Vite does not convert what a package in `node_modules` imports. The Excel, PDF and PowerPoint exports of `@pyreon/document` failed on the dev server for the same reason and work now too, and so does `@pyreon/testing` in Vitest's browser mode ("does not provide an export named 'elementRoles'"), and the axe audit in `atlas dev`. A `<Mermaid>` diagram of `@pyreon/zero-content` is drawn when the installed Mermaid has CommonJS behind it, as 11 does; it stayed source text. Built apps were not affected. If you added these libraries to `optimizeDeps.include` yourself, you can remove them.
