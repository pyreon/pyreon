import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'tools',
  environment: 'happy-dom',
  excludeBrowserTests: true,
  includeIndexInCoverage: true,
  coverageExclude: ['src/tests/**'],
  // Set from real tests: no `v8 ignore` to reach a number. What is not covered are
  // mostly the optional props of `<Transition>` and `<TransitionGroup>`, each an arm
  // of its own; `vue-parity.browser.test.ts` and the e2e pages run their usual shapes.
  coverageThresholds: {
    statements: 97,
    branches: 92,
    functions: 97,
    lines: 99,
  },
})
