/** What every query takes on top of TanStack's options: in a hook, a client's fetch methods, `defaultOptions.queries` and `setQueryDefaults`. */
export interface TransferOption {
  /**
   * Whether a server-rendered page sends this query's data to the browser,
   * which then starts with it instead of fetching again.
   *
   * - Not set: sent when components that also run in the browser called the
   *   hook and read the data while the page rendered. A component inside a
   *   `hydrate: 'never'` island, or in the route of a page that loads only
   *   islands, does not. Neither does a `renderToString` of your own in the
   *   same request (an e-mail).
   * - `true`: also when only a loader fetched it (`client.query`), for a
   *   query the page will need soon but does not show yet, or when only such
   *   components used it.
   * - `false`: never sent, whatever another use of the same query says.
   *
   * What is sent is what the `queryFn` RETURNED on the server, not what
   * `select` keeps. No effect in a browser or in a native app.
   */
  transfer?: boolean | undefined
}
