import { definePlaywrightConfig } from '@pyreon/playwright-config'

/**
 * The stylesheets of a page in @pyreon/zero, real Chromium against real builds
 * of `packages/zero/zero/src/tests/integration/fixture-route-styles` (built from
 * zero's SOURCE by its `build.ts`, as in `route-styles-build.test.ts`, which
 * reads the HTML of every render mode).
 *
 * What only a browser can say: a page is styled without JavaScript, the client
 * finds the links of the server's HTML and asks for no stylesheet twice, and
 * the order after a change of page is the order of a first load.
 *
 * Three servers, started one after the other, so the builds of one root never
 * overlap: static files (`scripts/serve-ssg.ts`), a streaming node server below
 * a base path, and static files of an app whose every page is islands-only.
 *
 * CI: `bun run test:e2e:zero-page-styles`.
 */
const FIXTURE = 'packages/zero/zero/src/tests/integration/fixture-route-styles'
const LAZY_ENTRY = { entryClient: '/src/entry-client-lazy.ts' }

const build = (out: string, zero: object): string => `bun ${FIXTURE}/build.ts ${FIXTURE}/${out} '${JSON.stringify({ ...LAZY_ENTRY, ...zero })}'`
// Commands run from the config file's directory; the paths are repo-relative.
const server = (port: number, command: string) => ({ command, port, cwd: '..', timeout: 180_000 })

export default definePlaywrightConfig({
  testDir: '../e2e',
  timeout: 60_000,
  projects: [{ name: 'zero-page-styles', testMatch: /zero-page-styles\.spec\.ts$/, port: 5240 }],
  webServer: [
    server(5240, `${build('.dist-static', { mode: 'ssg' })} && bun scripts/serve-ssg.ts ${FIXTURE}/.dist-static 5240`),
    server(
      5241,
      `${build('.dist-ssr', { mode: 'ssr', base: '/app/', ssr: { mode: 'stream' } })} && PORT=5241 node ${FIXTURE}/.dist-ssr/index.js`,
    ),
    server(
      5242,
      `${build('.dist-islands', { mode: 'ssg', routeRules: { '/**': { hydrate: 'islands' } } })} && bun scripts/serve-ssg.ts ${FIXTURE}/.dist-islands 5242`,
    ),
  ],
})
