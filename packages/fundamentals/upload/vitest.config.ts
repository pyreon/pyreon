import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'fundamentals',
  environment: 'node',
  // Real-Chromium tests (`*.browser.test.ts`) run under `vitest.browser.config.ts`.
  excludeBrowserTests: true,
  // `--expose-gc`: reset-scope.test.ts proves that a sign-out reaches what outlives the object it was made with.
  overrides: { test: { execArgv: ['--expose-gc'] } },
})
