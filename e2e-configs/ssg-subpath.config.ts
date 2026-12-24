import { definePlaywrightConfig } from '@pyreon/playwright-config'

/**
 * SSG subpath / base-path real-Chromium gate (PR E). verify-modes
 * asserts asset URLs + RouterLink hrefs in emitted HTML carry the
 * `/blog/` prefix; this gate asserts the RUNTIME — Chromium loads the
 * prerendered page under `/blog/`, clicks a RouterLink, and confirms
 * client-side navigation works under the base prefix.
 *
 * Served by `vite preview`, which answers a static build like a static host
 * (`static-preview.ts` in @pyreon/zero).
 *
 * CI: `bun run test:e2e:ssg-subpath` (own step).
 */
export default definePlaywrightConfig({
  testDir: '../e2e',
  timeout: 60_000,
  projects: [
    { name: 'ssg-subpath', testMatch: /ssg-subpath\.spec\.ts$/, port: 5198 },
    // A full-URL (CDN) asset base with the route base at `/` (#4269).
    { name: 'ssg-cdn-base', testMatch: /ssg-cdn-base\.spec\.ts$/, port: 5236 },
    // The CSS in files, next to the page and on another origin (#5523).
    { name: 'ssg-css-files', testMatch: /ssg-css-files\.spec\.ts$/, port: 5246 },
    { name: 'ssg-css-files-cdn', testMatch: /ssg-css-files\.spec\.ts$/, port: 5247 },
  ],
  // One webServer per port, each starting the server it waits for (a
  // placeholder entry waiting on another entry's port fails in CI, where
  // Playwright refuses a port that is already taken). Playwright starts them
  // one after another, so the two SSG builds of the same fixture never run at
  // once (they would share its synthetic entry file).
  webServer: [
    {
      command:
        'bun run --filter=@pyreon/example-ssr-showcase build:subpath && bun run --filter=@pyreon/example-ssr-showcase preview:subpath -- --port 5198 --strictPort',
      port: 5198,
      timeout: 180_000,
    },
    {
      command:
        'bun run --filter=@pyreon/example-ssr-showcase build:cdn && bun run --filter=@pyreon/example-ssr-showcase preview:cdn -- --port 5236 --strictPort',
      port: 5236,
      timeout: 180_000,
    },
    // Not `vite preview`: `/night` has to be its own prerendered page.
    {
      command:
        'bun run --filter=@pyreon/example-ssr-showcase build:css-files && bun scripts/serve-ssg.ts examples/fixtures/ssr-showcase/css-files/dist 5246',
      port: 5246,
      cwd: '..',
      timeout: 180_000,
    },
    {
      command:
        'bun run --filter=@pyreon/example-ssr-showcase build:css-files-cdn && bun scripts/serve-ssg.ts examples/fixtures/ssr-showcase/css-files/dist-cdn 5247',
      port: 5247,
      cwd: '..',
      timeout: 180_000,
    },
  ],
})
