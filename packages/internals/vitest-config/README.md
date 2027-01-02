# @pyreon/vitest-config

Internal vitest config helpers. Single canonical shape for every Pyreon package's `vitest.config.ts` / `vitest.browser.config.ts`.

Private — not published. Replaces 3 chaotic merge-order patterns (87 configs total) with one helper per surface.

## Usage

### Node / happy-dom tests

```ts
// packages/<category>/<package>/vitest.config.ts
import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'fundamentals',
  environment: 'happy-dom',
  excludeBrowserTests: true, // package also has a vitest.browser.config.ts
})
```

Per-package overrides:

```ts
export default defineNodeConfig({
  category: 'core',
  environment: 'happy-dom',
  coverageThresholds: { statements: 95, branches: 95, functions: 95, lines: 95 },
  coverageExclude: ['src/legacy-shim.ts'],
})
```

Escape hatch for one-off needs (plugins, extra aliases, etc.):

```ts
export default defineNodeConfig({
  category: 'tools',
  overrides: {
    plugins: [myPlugin()],
    resolve: { alias: { 'extra-pkg': '/absolute/path' } },
  },
})
```

Every config has one plugin of its own: it compiles the JSX of the packages whose `vl-tools.config.mjs` has `ownJsx()` with our own compiler, as their build does (`scripts/own-jsx.mjs`), so a test sees what ships.

A config with plugins in `overrides` runs without Vitest's module cache on disk (`test.fsModuleCache`). Its key knows a plugin by name only, so a changed plugin would get its old output back.

### Browser tests (real Chromium via Playwright)

```ts
// packages/<category>/<package>/vitest.browser.config.ts
import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'

export default defineBrowserConfig(playwright())
```

## Coverage thresholds

Per-category defaults (one source of truth — `src/thresholds.ts`):

| Category | statements | branches | functions | lines |
|----------|------------|----------|-----------|-------|
| core | 90 | 90 | 90 | 90 |
| fundamentals | 85 | 80 | 85 | 85 |
| ui | 80 | 75 | 80 | 80 |
| tools | 80 | 75 | 80 | 80 |
| zero | 80 | 75 | 80 | 80 |
| internals | 90 | 90 | 90 | 90 |

Partial overrides keep other metrics at the category default — `{ branches: 70 }` only relaxes the branches floor.

## Merge order

The helper executes ONE canonical merge order, immune to per-package drift:

```
mergeConfig(
  sharedConfig,                     // aliases + bun condition + retry + timeout
  createBaseConfig({                // category coverage + globals + environment (src/base.ts)
    environment, setupFiles, coverageExclude, coverageThresholds,
  }),
)
  // then mergeConfig(above, nodeExcludeBrowserTests) if excludeBrowserTests=true
  // then mergeConfig(above, overrides) if overrides supplied
```

Documented + locked by [src/tests/equivalence.test.ts](src/tests/equivalence.test.ts).

## Running tests from the repo root

Each package's config applies only when vitest starts inside that package.
The root `vitest.config.mts` is a router — `test.projects` lists every
`packages/*/*` and `examples/*` config — so `bunx vitest run <path>` from the
repo root runs each file under its owning package's config (aliases, setup
file, timeouts, `fileParallelism`). Without it a root invocation ran on
vitest's defaults (5,000ms timeout, parallel files), which timed out every
kotlinc-spawning `@pyreon/native-compiler` spec that passes from the package
directory. `test-utils/src/tests/root-vitest-projects.test.ts` locks that
every per-package config is covered.
