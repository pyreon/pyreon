import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'
import { compiledFixtures } from './src/tests/compiled-fixtures-plugin'

// Per-package override: ui-components source is `.tsx` with the
// `@pyreon/core` JSX runtime. Vite's default JSX transform doesn't
// route to that runtime — without this override the browser test fails
// to parse `<div>{...}</div>` syntax in the imported sources.
export default defineBrowserConfig(playwright(), {
  plugins: [compiledFixtures()],
  oxc: {
    jsx: {
      runtime: 'automatic',
      importSource: '@pyreon/core',
    },
  },
})
