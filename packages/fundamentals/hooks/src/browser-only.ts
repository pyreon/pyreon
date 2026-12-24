import { signal } from '@pyreon/reactivity'
import { _browserSignal } from '@pyreon/reactivity/internal'

const isHere = /* @__PURE__ */ _browserSignal(signal(true), false)

/**
 * An answer that is always no on a server: what this browser can do. A page that
 * is being hydrated starts with that no, as the server sent it, and asks again
 * before the browser paints.
 */
export const browserOnly =
  (ask: () => boolean): (() => boolean) =>
  () =>
    isHere() && ask()
