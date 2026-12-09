/**
 * The named exports a route file may declare that the file-system router
 * reads (plus `default`, the page). Shared by `fs-router.ts` (detection) and
 * `route-export-split.ts` (which removes every page-only export from a split
 * module). Kept dependency-free so both can import it.
 */
export const ROUTE_EXPORT_NAMES = [
  'loader',
  'guard',
  'meta',
  'renderMode',
  'hydrate',
  'error',
  'middleware',
  'action',
  'loaderKey',
  'gcTime',
  'getStaticPaths',
  'revalidate',
  'og',
  'validateSearch',
] as const

export type RouteExportName = (typeof ROUTE_EXPORT_NAMES)[number]
