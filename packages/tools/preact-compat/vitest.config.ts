import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'tools',
  environment: 'happy-dom',
  excludeBrowserTests: true,
  coverageThresholds: { statements: 95, lines: 94, branches: 95 },
  overrides: {
    // @ts-expect-error vitest's UserConfig type doesn't know about oxc plugin opts
    oxc: { jsx: { runtime: 'automatic', importSource: '@pyreon/preact-compat' } },
  },
})
