import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'

// A test uses `@pyreon/dnd`, and Vite does not follow its `#drag/…` imports when it looks for dependencies before the
// first page: it would find the drag library in the middle of a test and reload the page. So the library is served as it
// is, and only its CommonJS dependency is built ahead. That is also what `@pyreon/vite-plugin` does in an app.
const DRAG = '@atlaskit/pragmatic-drag-and-drop'

export default defineBrowserConfig(playwright(), {
  optimizeDeps: { exclude: [DRAG, `${DRAG}-auto-scroll`], include: [`@pyreon/dnd > ${DRAG} > bind-event-listener`] },
})
