import { defineNodeConfig } from '@pyreon/vitest-config'
import { jsx, solidReads } from './vitest.solid'

export default defineNodeConfig({
  category: 'tools',
  environment: 'happy-dom',
  excludeBrowserTests: true,
  includeIndexInCoverage: true,
  coverageExclude: ['src/tests/**'],
  coverageThresholds: {
    statements: 96,
    lines: 98,
    branches: 92,
    functions: 97,
  },
  overrides: {
    plugins: [solidReads],
    ...jsx,
    // `solid-js/store` imports `solid-js`, which Node resolves to its server build. Nothing
    // reacts there, so a comparison with it would be one with a store that nobody follows.
    resolve: { alias: [{ find: /^solid-js$/, replacement: 'solid-js/dist/solid.js' }] },
    test: { server: { deps: { inline: [/solid-js/] } } },
  },
})
