---
'@pyreon/zero-content': minor
'@pyreon/zero': patch
'@pyreon/reactivity': patch
---

Fix three `content.config.ts` problems found migrating a real site to 0.55.

- A collection name is any string: `docs-en`, `docs.en`, `2024`, `class` or `über` no longer break the build with "Missing initializer in const declaration". Generated code turns every user-controlled name into a binding through one mangler (valid, non-reserved, collision-suffixed) and keeps the name you declared as the key `getCollection()` takes. The same mangler now covers `iconsPlugin` (an icon named `new.svg`, `create-icon.svg` or `icon.svg` produced a module that did not parse), and API-route import paths are escaped. A name with `/`, `\` or a control character (or `.` / `..`) is rejected at config load, because it becomes a file name. In default page URLs (sitemap, RSS, search documents) and the frontmatter schema `$id`, the collection name is now URL-encoded (`docs en` → `/docs%20en/…`); names made of letters, digits, `-`, `_`, `.` and `~` are unchanged.
- `content.config.ts` is loaded through Vite in a build too, so its imports resolve like the app's (extensionless relative imports, index files, `.tsx`, `resolve.alias`, `resolve.tsconfigPaths`). Dev and the build load the config the same way, and in dev an edit to any file the config loaded (not only the config itself) reloads it. A `.cjs` file the config imports is loaded with Node's `require()` once per load (default export plus its keys as named exports), as Node's own `import()` loaded it before; a `.js` file written as CommonJS fails with a hint to rename it to `.cjs` or convert it to ESM. `collections` may be left out of a config that only sets `components` or `mdxDir`; `collections: null` (or any other non-object) is still the named "must include a collections map" error. In development, an unknown top-level key (`collection`, `mdxdir`) is a warning naming the nearest valid key. A collection named `__proto__`, `constructor` or `toString` works like any other, and an undeclared one gets the normal "not defined" error. The collection metadata module id no longer uses `%` escapes (a name with `%` broke in dev): a character outside `[A-Za-z0-9_.~-]` is written `!HH`.
- SSG no longer fails with "Multiple instances of @pyreon/zero-content" on pages whose markdown uses a built-in component when `content.config.ts` imports `@pyreon/zero-content`. Before importing the SSR bundle, the prerender lets each package the build process already loaded register exactly one more copy (the bundle's); a third copy, or a second copy of any other package (a lazy chunk carrying its own `@pyreon/core`), still fails the page. `@pyreon/reactivity`: `allowSecondCopyOfRegistered()` takes `{ rebind: true }` (re-arm the slot for a process that imports a new bundle per build), and `registerSingleton` honours the allowance in production too, because `vite build` runs with `NODE_ENV=production` (23 B gzip on the minimal `signal` import).

**Upgrade note (`@pyreon/zero-content`, why this is a minor release).** A build whose `content.config.*` failed to load used to finish anyway, with every collection empty and no message: a site that only renders markdown and never calls `getCollection()` could carry a broken config for a long time without noticing. That build now stops with

```
[Pyreon] zero-content: Failed to load content config content.config.ts: <the original error>
    at <the original stack>
```

The message and stack are the underlying error (from Vite's module runner, which resolves imports like the app). Fix the import or file it names. A config that only sets `components` or `mdxDir` may omit `collections`. If the site has no use for the file at all, delete it. To see the error without a full build, run `vite dev`: it logs the same error and reloads the config when you edit it.
