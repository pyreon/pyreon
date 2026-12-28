import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'
import pyreon from '@pyreon/vite-plugin'

export default defineBrowserConfig(playwright(), {
  // The compiler that apps have, not Vite's own JSX transform: it decides which part of a cell runs again.
  plugins: [pyreon() as never],
})
