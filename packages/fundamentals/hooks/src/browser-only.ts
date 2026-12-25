import { signal } from '@pyreon/reactivity'
import { _browserSignal } from '@pyreon/reactivity/internal'

// Both calls are marked: an argument that is not would stay in every app that imports any hook.
const isHere = /* @__PURE__ */ _browserSignal(/* @__PURE__ */ signal(true), false)

/**
 * An answer that is always no on a server: what this browser can do. A page of the
 * server that shows a yes differs from what was sent, and that is not reported as
 * a hydration mismatch.
 */
export const browserOnly =
  (ask: () => boolean): (() => boolean) =>
  () =>
    isHere() && ask()
