import { useContext } from '@pyreon/core'
import { _islandAlone, _RouteTitles } from '@pyreon/core/internal'
import { type EffectScope, getContextOwner, isClient } from '@pyreon/reactivity'
import { _address } from '@pyreon/reactivity/internal'
import type { HeadContextValue } from './context'
import { createHeadContext, HeadContext } from './context'

/**
 * A new head for an app with a router, in the browser, for a component that has none above it. It stands on the root of the
 * app, where every later `useHead()` and `<HeadProvider>` finds it: an app has one head, as on the server. An island on a
 * static page has no router: the tags of its page stay as they are.
 */
export function headOfApp(): { ctx: HeadContextValue; root: EffectScope } | undefined {
  let root = getContextOwner()
  if (!isClient || !root || !_address.peek()?.()) return
  while (root._parent) root = root._parent
  const ctx = createHeadContext()
  // An island can bring a router of its own.
  ctx.island = _islandAlone()
  root.provideContext(HeadContext.id, ctx)
  // The routes that show already say their titles before this component does.
  useContext(_RouteTitles)?.(ctx)

  return { ctx, root }
}
