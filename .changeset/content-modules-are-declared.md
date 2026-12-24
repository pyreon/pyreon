---
"@pyreon/zero-content": patch
"@pyreon/create-zero": patch
---

Repairs to the types an app gets for its content, once its `tsconfig.json` includes `.pyreon/**/*`:

- The types that `dev` and `build` write into `.pyreon/` declare `virtual:zero-content/collections` and `virtual:zero-content/components`. Only the blog starter declared them before, so with TypeScript 6 any other app got TS2882 for `import 'virtual:zero-content/collections'`.
- `defineConfig` keeps the types of its collections. The `data` of an entry from `getCollection`, `getEntry` or `getEntries` has the type of the collection's schema; it was `unknown`. A cast that contradicts the schema is a type error now. A config that you annotate as `ContentConfig` yourself keeps `unknown`: remove the annotation.
- The blog starter includes `.pyreon/**/*`. In an existing blog, add it to `include` in `tsconfig.json`.
- `dev` and `build` no longer write `.pyreon/tsconfig.json`. A project that extended it did not get the content types: TypeScript replaces an inherited `include` and does not add to it. If your `tsconfig.json` extends that file, remove the `extends` entry and add `.pyreon/**/*` to `include`.
