---
"@pyreon/zero-content": patch
---

Two repairs to the types an app gets for its content, once its `tsconfig.json` includes `.pyreon/**/*`:

- The types that `dev` and `build` write into `.pyreon/` declare `virtual:zero-content/collections` and `virtual:zero-content/components`. Only the blog starter declared them before, so any other app got TS2882 for `import 'virtual:zero-content/collections'`.
- `defineConfig` keeps the types of its collections. The `data` of an entry from `getCollection`, `getEntry` or `getEntries` has the type of the collection's schema; it was `unknown`.
