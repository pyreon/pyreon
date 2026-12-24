/**
 * Every named export zero reads from a route file, and who reads it.
 *
 * This is the one list: `detectRouteExports` looks for these names, and the
 * browser's copy of a route file loses the ones marked `'server'`
 * (`route-server-exports.ts`). A new route export has to say here where it
 * belongs. Mark it `'server'` only when no code in the browser can read it:
 * its value, and the imports only it used, are not there.
 */
export const ROUTE_EXPORTS = {
  /** Runs on the server for the first page, in the browser on a client navigation. */
  loader: 'both',
  /** Runs in both, like the loader. */
  guard: 'both',
  /** Merged into the route's `meta`, which the page reads. */
  meta: 'both',
  /** Part of the route's `meta`. The generator reads it from the module when it is not a literal. */
  renderMode: 'both',
  /** Inlined as a literal: it holds no code. */
  hydrate: 'both',
  /** The page's error component. */
  error: 'both',
  /** Only the server's `virtual:zero/route-middleware` imports it. */
  middleware: 'server',
  /** The page posts to it (`<Form action={action}>`); `actions-transform.ts` takes the handler out. */
  action: 'both',
  /** The router's cache check, in the browser too. */
  loaderKey: 'both',
  /** How long the browser's router keeps loader data. */
  gcTime: 'both',
  /** Inlined as a literal: it holds no code. */
  prefetchLoader: 'both',
  /** Runs when the site is built, from the server's route records. */
  getStaticPaths: 'server',
  /** Read when the app is built and by the page cache, as a literal: it holds no code. */
  revalidate: 'both',
  /** Draws the page's OG image, from the server's route records. */
  og: 'server',
  /** The router validates the search on every navigation. */
  search: 'both',
} as const satisfies Record<string, 'server' | 'both'>

export type RouteExportName = keyof typeof ROUTE_EXPORTS

export const ROUTE_EXPORT_NAMES = Object.keys(ROUTE_EXPORTS) as RouteExportName[]

/** The exports the browser's copy of a route file does not have. */
export const SERVER_ROUTE_EXPORTS: ReadonlySet<string> = new Set(
  ROUTE_EXPORT_NAMES.filter((name) => ROUTE_EXPORTS[name] === 'server'),
)
