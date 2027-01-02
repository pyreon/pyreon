---
'@pyreon/native-compiler': patch
'@pyreon/i18n': patch
'@pyreon/dnd': patch
---

On Android, a comparison can be a value in a record or a `Map`

```ts
const shown: Record<string, boolean> = { late: count() > 1, empty: count() === 0 }
```

- This did not build on Android when a value was a comparison, or used `&&` or `||`. It builds now, and gives the same result as on the web and iOS.
- The same is true for the values of `new Map(…)`, and for a key that is a choice (`late ? 'a' : 'b'`) or a comparison.
- It is also true for the values of `i18n.t('key', { … })` and the `data` of `useDraggable`.
- Plugins for the native compiler can write such an entry with `kotlinMapPair(key, value)` from `@pyreon/native-compiler/plugin-api`.
