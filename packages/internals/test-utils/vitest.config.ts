import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'internals',
  // happy-dom required by mountReactive / mountAndExpectOnce tests.
  // Existing non-DOM tests run fine in this environment too.
  environment: 'happy-dom',
  excludeBrowserTests: true,
  // Test cases that the suites of other packages run (the compat layers, the sweeps
  // over the props of a component, the providers). No test here can call them, and
  // coverage counts the tests of this package only.
  coverageExclude: ['src/compat/**', 'src/follows.ts', 'src/follow-rows.ts', 'src/provider-cases.ts'],
  coverageThresholds: { statements: 95, branches: 95, functions: 95, lines: 95 },
})
