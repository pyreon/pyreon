// Dev JSX entry (`<pkg>/jsx-dev-runtime`). In dev, OXC's automatic runtime
// imports `jsxDEV` from here; the build ships this file as its own
// `lib/jsx-dev-runtime.js`, sharing one module instance with
// `lib/jsx-runtime.js` through a common chunk.
import type { ComponentFn, VNode } from '@pyreon/core'
import { element, type Given } from './jsx-runtime'
import { noteJsx } from './unseen'

interface Source {
  fileName: string
}

/** `jsx()` that knows the file it stands in. */
export function jsxDEV(
  type: string | ComponentFn | symbol,
  props: Given,
  key?: string | number | null,
  _isStatic?: boolean,
  source?: Source,
): VNode {
  noteJsx(source?.fileName)

  return element(type, props, key)
}

export { Fragment, jsx, jsxs } from './jsx-runtime'
export { _seen } from './unseen'
export type { TagJSX as JSX } from './jsx-types'
