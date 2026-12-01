---
'@pyreon/zero-content': patch
'@pyreon/zero': patch
---

Fix three `content.config.ts` problems found migrating a real site to 0.55.

- A collection name is any string: `docs-en`, `docs.en`, `2024`, `class` or `über` no longer break the build with "Missing initializer in const declaration". Generated code turns every user-controlled name into a binding through one mangler (valid, non-reserved, collision-suffixed) and keeps the name you declared as the key `getCollection()` takes. The same mangler now covers `iconsPlugin` (an icon named `new.svg`, `create-icon.svg` or `icon.svg` produced a module that did not parse), and API-route import paths are escaped. A name with `/`, `\` or a control character (or `.` / `..`) is rejected at config load, because it becomes a file name.
- `content.config.ts` is loaded through Vite in a build too, so its imports resolve like the app's (extensionless relative imports, index files, `.tsx`, `resolve.alias`, `resolve.tsconfigPaths`). A config that fails to load now fails the build with `[Pyreon] zero-content: Failed to load content config <file>: <cause>` (dev logs it at error level and reloads on edit); it used to be skipped silently and the site shipped with every collection empty. A config with no collections warns.
- SSG no longer fails with "Multiple instances of @pyreon/zero-content" on pages whose markdown uses a built-in component when `content.config.ts` imports `defineConfig` from `@pyreon/zero-content`: every call into the SSR bundle (page render, `getStaticPaths`, the 404 render) now runs inside the build's dual-load window, not only the bundle's entry import.

Upgrade note: a build whose `content.config.*` does not load used to succeed with empty collections; it now stops with the error above. Fix the reported import or file.
