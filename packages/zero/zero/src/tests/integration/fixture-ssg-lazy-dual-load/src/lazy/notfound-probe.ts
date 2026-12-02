// Evaluated only when a page reaches it (a lazy chunk of the SSR bundle).
// Registers a package the test process has ALREADY registered at another
// location, as a published `@pyreon/zero-content` does when the build process
// loaded it for `content.config.ts` (#5003).
import { registerSingleton } from '@pyreon/reactivity'

registerSingleton('@pyreon/test-ssg-lazy-notfound', '0.0.0', import.meta.url)

export const label = 'lazy notfound chunk loaded'
