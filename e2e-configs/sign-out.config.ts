import { definePlaywrightConfig } from '@pyreon/playwright-config'

/**
 * `resetScope('user')` in real Chromium: `examples/fixtures/sign-out` built as
 * it ships (SSR, node adapter), with one user's data in every package that can
 * hold some, then signed out and used by the next user in the same tab.
 *
 * CI: `bun run test:e2e:sign-out`.
 */
export default definePlaywrightConfig({
  testDir: '../e2e',
  timeout: 60_000,
  projects: [{ name: 'sign-out', testMatch: /sign-out\.spec\.ts$/, port: 5238 }],
  webServer: [
    {
      command: 'bun run --filter=@pyreon/example-sign-out build && node ../examples/fixtures/sign-out/dist/index.js',
      port: 5238,
      timeout: 180_000,
    },
  ],
})
