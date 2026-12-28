import { definePlaywrightConfig } from '@pyreon/playwright-config'

/**
 * One list page whose whole state is the address: filter form, table, query
 * and URL cells on one `search` (`examples/fixtures/orders-page`).
 *
 * The same specs run in real Chromium against two built servers: rendered per
 * request (5238) and rendered once per page of the list, then stored (5239).
 * The ports come from the fixture's two Vite configs.
 *
 * CI: `bun run test:e2e:orders-page`.
 */
export default definePlaywrightConfig({
  testDir: '../e2e',
  timeout: 60_000,
  projects: [
    { name: 'orders-ssr', testMatch: /orders-page\.spec\.ts$/, port: 5238 },
    { name: 'orders-isr', testMatch: /orders-page\.spec\.ts$/, port: 5239 },
  ],
  // Playwright starts them one after another, so the two builds never overlap.
  webServer: [
    {
      command: 'bun run --filter=@pyreon/example-orders-page build && node ../examples/fixtures/orders-page/dist/index.js',
      port: 5238,
      timeout: 180_000,
    },
    {
      command: 'bun run --filter=@pyreon/example-orders-page build:isr && node ../examples/fixtures/orders-page/dist-isr/index.js',
      port: 5239,
      timeout: 180_000,
    },
  ],
})
