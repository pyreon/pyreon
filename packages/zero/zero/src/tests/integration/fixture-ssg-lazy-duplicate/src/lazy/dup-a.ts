// A lazy chunk of the SSR bundle (its own file, so its own location) that
// registers `@pyreon/test-ssg-lazy-dup`. See `../../../ssg-lazy-duplicate.test.ts`.
import { registerSingleton } from '@pyreon/reactivity'

registerSingleton('@pyreon/test-ssg-lazy-dup', '0.0.0', import.meta.url)

export const label = 'dup a loaded'
