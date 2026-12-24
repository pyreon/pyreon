---
'@pyreon/zero-content': patch
---

Drop the `esbuild` dependency: page modules get their JSX compiled by the Oxc transform Vite 8 already ships (`transformWithOxc`). The compiled modules are the same; a page-by-page comparison with esbuild over the 312 docs pages found no difference. The app's own `tsconfig` does not affect the output.
