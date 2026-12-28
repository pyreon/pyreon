// Dev JSX entry (`<pkg>/jsx-dev-runtime`). In dev, OXC's automatic runtime
// imports `jsxDEV` from here; the build ships this file as its own
// `lib/jsx-dev-runtime.js`, sharing one module instance with
// `lib/jsx-runtime.js` through a common chunk.
import { element, type Given, type jsx } from './jsx-runtime'
import { noteJsx } from './unseen'

interface Source {
  fileName: string
}

/** `jsx()` that knows the file it stands in. */
export const jsxDEV = ((type: string, props: Given, key?: string, _isStatic?: boolean, source?: Source) => {
  noteJsx(source?.fileName)

  return element(type, props, key)
}) as typeof jsx

export { Fragment, jsx, jsxs } from './jsx-runtime'
export { _seen } from './unseen'
export type { JSX } from './jsx-types'
