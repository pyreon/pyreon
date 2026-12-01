---
'@pyreon/zero': minor
'@pyreon/zero-cli': minor
'@pyreon/zero-content': minor
'@pyreon/create-zero': patch
'@pyreon/create-multiplatform': patch
---

`vite` is now a peer dependency of `@pyreon/zero`, `@pyreon/zero-cli` and `@pyreon/zero-content` (`^8.3.8`), no longer a regular dependency. Before, an app whose own `vite` resolved differently from Zero's got a second copy under `node_modules/@pyreon/zero/node_modules/vite`, and `zero build` failed in the SSR step with `Cannot redefine property: filter` (#4926).

**Breaking for apps that did not declare `vite` themselves** and relied on Zero installing it: add it to the app's `devDependencies` (`bun add -D vite`). Apps made with `create-zero` already declare it there. `devDependencies` is enough: nothing `@pyreon/zero` or `@pyreon/zero-content` loads at runtime imports Vite (the public-env loader in `@pyreon/zero/server` now imports it lazily, inside the build-time `config` hook), so a deployed server installed with `--production`, as the scaffolded Dockerfiles do, starts without it.

Upgrade: manual — add `vite` `^8.3.8` to the app's devDependencies if the app does not declare it yet.

When the client build ran on a different Vite copy than the one `@pyreon/zero` resolves, the SSR/SSG sub-build now forwards your plugins with fresh copies of their object-form hooks (`transform: { filter, handler }`), so it no longer crashes with two Vite copies installed. With one Vite (the normal case) your plugins are forwarded as the same objects, as before.

New `create-zero` and `create-multiplatform` apps install `vite` `^8.3.8` (was `^8.3.7`, which admitted a Vite below Zero's floor).
