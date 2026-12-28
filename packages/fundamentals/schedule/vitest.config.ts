import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'fundamentals',
  environment: 'node',
  // Declared at the whole point under the measured 98.75/95.46/100/99.58 (functions one under 100, so a run-to-run
  // difference is not a red gate), so a coverage loss, sampling included, fails the gate.
  coverageThresholds: { statements: 98, branches: 95, functions: 99, lines: 99 },
})
