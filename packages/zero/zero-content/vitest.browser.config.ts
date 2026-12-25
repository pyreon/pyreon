import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'
import content from './src/plugin'

// The plugin compiles the `.md` files under `src/tests/pages`, as in an app.
export default defineBrowserConfig(playwright(), { plugins: [content()] })
