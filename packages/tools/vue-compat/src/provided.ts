import { nativeCompat, provide, type VNodeChild } from '@pyreon/core'

/** What a component or an app gave to `provide()`. */
export type Provisions = Map<string | symbol, unknown>

/**
 * What a component renders is placed below this one when it called `provide()`,
 * and an app's root below one for `app.provide()`. So only what is below it
 * sees the values: not a sibling, not another app, and not the component
 * itself, whose own `inject()` asks its parents (as in Vue).
 */
export const Provided = /* @__PURE__ */ nativeCompat(
  ({ values, children }: { values: Provisions; children?: VNodeChild }): VNodeChild => {
    // The key is the identity of the context, so no list of used keys is needed.
    for (const [key, value] of values) provide({ id: key as symbol, defaultValue: undefined }, value)

    return children
  },
)
