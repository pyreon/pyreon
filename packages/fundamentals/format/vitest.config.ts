import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'fundamentals',
  environment: 'happy-dom',
  excludeBrowserTests: true,
  // Ratcheted 95/95/95/95 -> 97/95/97/98 to the whole point under the measured 97.87/94.96/97.12/98.67 (integer
  // thresholds: the gate's statements parser reads whole numbers). Branches stay at 95: never lowered.
  coverageThresholds: { statements: 97, branches: 95, functions: 97, lines: 98 },
})
