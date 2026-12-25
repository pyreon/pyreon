import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'fundamentals',
  environment: 'happy-dom',
  excludeBrowserTests: true,
  // Declared at the whole point under the measured 98.90/95.21/99.73/99.84, so a coverage loss, sampling included,
  // fails the gate.
  coverageThresholds: { statements: 98, branches: 95, functions: 99, lines: 99 },
})
