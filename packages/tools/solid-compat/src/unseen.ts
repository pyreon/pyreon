/**
 * Development only: JSX that the build did not see. `{count()}` is a function only after `@pyreon/vite-plugin` has made one of
 * it. Without that (a test without the plugin, a library that was compiled for another runtime) the page shows the first value
 * and stays silent, so this says which component and which file it is.
 */
import type { ComponentFn } from '@pyreon/core'
import { _requestOwner, _t } from '@pyreon/reactivity/internal'

interface Body {
  component: Function
  /** A signal was read in the body itself, where nothing follows it. */
  hasRead: boolean
}

const seen = new Set<string>()
const told = new WeakSet<Function>()
let body: Body | null = null

/** The build calls it at the start of each file whose JSX it has read. */
export const _seen = (file: string): void => void seen.add(file)

export function inBody<T>(component: ComponentFn<never>, run: () => T): T {
  const outer = body
  body = { component, hasRead: false }
  try {
    return run()
  } finally {
    body = outer
  }
}

export function noteReadInBody(): void {
  // An effect or an expression runs again, and nothing changes on a server.
  if (body && !_t.e && !_requestOwner()) body.hasRead = true
}

export function noteJsx(source: string | undefined): void {
  const file = source?.split('?')[0]
  if (!body?.hasRead || (file !== undefined && seen.has(file)) || told.has(body.component)) return
  told.add(body.component)
  console.warn(
    `[Pyreon] <${body.component.name || 'A component'}> reads a signal and makes JSX that was not compiled for Solid${file ? `, in ${file}` : ''}. What it shows of the signal does not change with it. Let \`pyreon({ compat: 'solid' })\` of @pyreon/vite-plugin compile the file, or give a function: {() => count()}.`,
  )
}
