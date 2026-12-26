import { join } from 'node:path'
import { definePlaywrightConfig, viteDevServer } from '@pyreon/playwright-config'
import { exampleDir, REPO_ROOT } from '../scripts/example-dirs'

/**
 * Real-Chromium gate for the 5 compat layers
 * (`@pyreon/{react,preact,vue,solid,svelte}-compat`).
 *
 * Each spec exercises 3 surfaces against its compat-mode example app:
 *   1. Mount + render — example boots, expected header / counter shows.
 *   2. Reactive state — counter button click updates DOM (state →
 *      re-render in real Chromium). Catches the "smoke browser test
 *      passes but the real-framework re-render path breaks" gap.
 *   3. Lifecycle — re-mount / sub-route nav without console errors.
 *
 * Every spec runs three times:
 *   - `*-compat`: the example's own dev server, which reads `@pyreon/*` from
 *     `src/` through the `bun` condition.
 *   - `*-compat-lib`: the same dev server without `bun` (removed by
 *     `shipped-lib.vite.config.ts`), so it reads the packages' built `lib/`, as
 *     a consumer of the published packages does. A layer that works only in a
 *     production build fails here (#4283).
 *   - `*-compat-build`: a production build of the example against `lib/`. The
 *     bundler checks every import at build time and drops unused code, and a dev
 *     server does neither.
 *
 * CI: `bun run test:e2e:compat` (own step). The `*-lib` and `*-build` projects
 * need the packages' `lib/` to be current (`bun install` builds it).
 */
const LAYERS = [
  { name: 'react', port: 5177, libPort: 5240, buildPort: 5250 },
  { name: 'preact', port: 5178, libPort: 5241, buildPort: 5251 },
  { name: 'vue', port: 5179, libPort: 5242, buildPort: 5252 },
  { name: 'solid', port: 5180, libPort: 5243, buildPort: 5253 },
  { name: 'svelte', port: 5182, libPort: 5244, buildPort: 5254 },
] as const

// Node runs the workspace-root `vite` binary, as `zero-hmr.config.ts` does.
const VITE = `node ${join(REPO_ROOT, 'node_modules/.bin/vite')}`
const SHIPPED_LIB = `--config ${join(REPO_ROOT, 'e2e-configs/shipped-lib.vite.config.ts')}`

export default definePlaywrightConfig({
  testDir: '../e2e',
  projects: LAYERS.flatMap(({ name, port, libPort, buildPort }) => {
    const testMatch = new RegExp(`/${name}-compat\\.spec\\.ts$`)
    return [
      { name: `${name}-compat`, testMatch, port },
      { name: `${name}-compat-lib`, testMatch, port: libPort },
      { name: `${name}-compat-build`, testMatch, port: buildPort },
    ]
  }),
  webServer: LAYERS.flatMap(({ name, port, libPort, buildPort }) => {
    // Absolute path: exampleDir() fails loudly if the app ever moves.
    const cwd = exampleDir(`compat/${name}`)
    return [
      viteDevServer(`@pyreon/example-${name}-compat`, port),
      { command: `${VITE} ${SHIPPED_LIB} --port ${libPort} --strictPort`, cwd, port: libPort },
      {
        command: `${VITE} build ${SHIPPED_LIB} && ${VITE} preview ${SHIPPED_LIB} --port ${buildPort} --strictPort`,
        cwd,
        port: buildPort,
      },
    ]
  }),
})
