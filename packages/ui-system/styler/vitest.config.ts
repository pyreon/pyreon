import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'ui',
  environment: 'happy-dom',
  excludeBrowserTests: true,
  // Exclude `.bench.ts` from coverage — benchmarks run under
  // `vitest bench`, not `vitest run`, so their source code
  // ends up in the denominator at 0% coverage and skews the
  // package's overall numbers (PR #323 finding).
  coverageExclude: [
    'src/native-plugin.ts',
    'src/native-plugin/**',
    '**/*.bench.ts',
    '**/__tests__/index.ts',
    // The page of the tests in Chromium: only they read its colours.
    '**/__tests__/*.fixture.ts',
  ],
  coverageThresholds: {
    statements: 99,
    branches: 99,
    functions: 99,
    lines: 99,
  },
})
