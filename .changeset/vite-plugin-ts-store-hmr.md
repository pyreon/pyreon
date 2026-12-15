---
'@pyreon/vite-plugin': minor
'@pyreon/create-zero': patch
'@pyreon/create-multiplatform': patch
---

Hot reload keeps the value of top-level signals in your app's `.ts` / `.mts` / `.js` / `.mjs` modules too, not only in the files the plugin compiles. `export const count = signal(0)` in `src/stores/app.ts` used to reset on every edit of that file. In dev, such a module's top-level `signal(…)` declarations are rewritten like a component's, read from the AST: a type annotation (`const user: Signal<User | null> = signal(null)`), type arguments and several declarators per statement are kept, in `.ts` stores and now in components too (a typed binding in a `.tsx` reset before). A signal inside an object (`{ items: signal([]) }`) still resets: declare it at the top level. The module self-accepts (so its values are saved) and then invalidates, so every module that imports it re-executes against the new module and sees one signal. Only modules inside the Vite root that import `signal` from a Pyreon package and declare one at the top level are touched; dependencies, tests, config and declaration files, compat projects and production builds are not, and a file without `signal` costs one `includes` check. The guidance `create-zero` and `create-multiplatform` scaffold says so.
