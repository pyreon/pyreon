import { signal } from '@pyreon/reactivity'
import { _browserSignal } from '@pyreon/reactivity/internal'

const isHere = /* @__PURE__ */ _browserSignal(signal(true), false)

/**
 * An answer that is always no on a server: what this browser can do. A page of the
 * server that shows a yes differs from what was sent, and that is not reported as
 * a hydration mismatch.
 */
export const browserOnly =
  (ask: () => boolean): (() => boolean) =>
  () =>
    isHere() && ask()
