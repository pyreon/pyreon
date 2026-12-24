/**
 * The one mark of a throw that is flow control and no error: `redirect()` and `notFound()`
 * of `@pyreon/router` set it next to their own. It lives here, in the lowest package,
 * because the default error handler asks for it. A symbol: nothing that came as data (JSON
 * of a server answer, a form) can carry one.
 */
const FLOW_CONTROL = Symbol.for('pyreon.flow')

/** @internal Mark `err` as flow control: a plain `<ErrorBoundary>` passes it on, and it is never reported as an error. */
export function _markFlowControl(err: Error): void {
  ;(err as unknown as Record<symbol, unknown>)[FLOW_CONTROL] = true
}

/** @internal Whether `err` is flow control rather than an error (see `_markFlowControl`). */
export function _isFlowControl(err: unknown): boolean {
  // A primitive has no mark, so optional access covers every value.
  return (err as Record<symbol, unknown> | null | undefined)?.[FLOW_CONTROL] === true
}
