/** The answer to "may this path be revalidated on demand". */
export type OnDemandPage =
  | {
      /** The path as the cache knows it: `URL.pathname` of a request for the page. */
      pathname: string
      /** The page is a file of the deployment, not something a cache holds. */
      prerendered: boolean
    }
  | {
      /** Why not, for the development log only. */
      refused: string
    }

export type OnDemandLookup = (path: string) => OnDemandPage

const ON_DEMAND: unique symbol = Symbol.for('pyreon.zero.onDemandRevalidate') as never

/**
 * @internal Give an API route's context the lookup of the server that calls
 * it. Enumerable, so that a route which passes on `{ ...ctx, request }` keeps
 * it; a registered symbol, so that every bundled copy of zero finds it.
 */
export function _withOnDemandLookup<C extends object>(ctx: C, lookup: OnDemandLookup | undefined): C {
  return lookup === undefined ? ctx : Object.assign(ctx, { [ON_DEMAND]: lookup })
}

/** @internal The lookup of the server that called the API route. */
export function _onDemandLookupOf(ctx: object): OnDemandLookup | undefined {
  return (ctx as { [ON_DEMAND]?: OnDemandLookup })[ON_DEMAND]
}
