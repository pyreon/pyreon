import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'
import { compiledFixtures } from './src/tests/compiled-fixtures-plugin'
import { setReducedMotion } from './src/tests/reduced-motion-command'

export default defineBrowserConfig(playwright(), {
  plugins: [compiledFixtures()],
  test: { browser: { commands: { setReducedMotion } } },
})
