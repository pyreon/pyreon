---
'@pyreon/vue-compat': minor
'@pyreon/solid-compat': patch
---

vue-compat: the `props` option of `defineComponent` works as in Vue. A `default` (a value, or a factory called once per instance) applies when a prop is absent or `undefined`, and stays reactive when the parent later passes a value. A `Boolean` prop is `false` when absent and `true` when passed `''` or its hyphenated name (`disabled="disabled"`). In development, a missing `required` prop, a wrong `type` and a failing `validator` each warn. The array form (`props: ['title']`) now declares the listed names; it used to declare `"0"`, `"1"`, …. The new `PropOptions`, `PropTypeOption`, `PropConstructor` and `PropsOption` types are exported. Minor because components that relied on absent props being `undefined` now see their declared default (#5061).

vue-compat: a `watch` with `flush: 'sync'` tracks only its source. A value the callback read used to subscribe the watcher, so every write to it called the callback again (#5213).

solid-compat: `on(deps, fn)` runs `fn` untracked on its first call too, so a signal `fn` reads does not re-run the effect (#5214).
