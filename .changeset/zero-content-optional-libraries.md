---
'@pyreon/zero-content': patch
---

Pages that import `@pyreon/zero-content` open on the dev server of an app installed from npm that has neither `mermaid` nor `katex`. They stayed empty with "Failed to resolve import "katex"", also when no formula or diagram was on the page: a new project from the blog template showed no post text in development. Both libraries are optional peer dependencies now. Install `katex` for formulas and `mermaid` for diagrams. `<Math>` and `<Mermaid>` still show their source without them, and in development the console says what to install, or why Mermaid could not draw a diagram. Built apps were not affected.
