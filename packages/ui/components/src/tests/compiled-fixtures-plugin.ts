import { transformJSX } from '@pyreon/compiler'
import type { Plugin } from 'vite'

/**
 * Puts the `*.fixture.tsx` files through the Pyreon compiler first, as
 * `@pyreon/vite-plugin` does it in an app. The other tests of this package have only
 * the JSX runtime.
 */
export function compiledFixtures(): Plugin {
  return {
    name: 'pyreon-compiled-fixtures',
    enforce: 'pre',
    transform: (code, id) => (id.endsWith('.fixture.tsx') ? transformJSX(code, id, { templatizeComponentChildren: true }).code : null),
  }
}
