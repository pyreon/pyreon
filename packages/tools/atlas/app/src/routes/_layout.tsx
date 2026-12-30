import { lazy, nativeCompat } from '@pyreon/core'

/**
 * Every workbench page is the client shell: the workbench mounts arbitrary
 * project components, many of which need a browser, so it is never
 * server-rendered. Under `mode: 'ssg'` a `spa` route gets the CSR shell written
 * at its path — which is what makes `/<component>/` a real page on a plain file
 * server.
 */
export const renderMode = 'spa'

/**
 * The workbench is loaded lazily so evaluating the route tree (the SSG pass
 * does, to partition paths by mode) never evaluates the catalog — and through
 * it the project's components — in Node. The SSR build never reaches it at all.
 */
const Shell = import.meta.env.SSR ? () => null : lazy(() => import('../shell'))

/**
 * ONE layout owns the workbench; the leaf routes (`/`, `/:component` and the
 * catch-all) render nothing. Moving between components is a navigation between
 * leaves of this layout, so the workbench — and every edit in it — stays
 * mounted. The router owns the component URL; the workbench reads and writes
 * it through `../shell` (see `WorkbenchRoute`).
 *
 * `nativeCompat`, here and on the pages: in a project with `pyreon({ compat })`
 * the components of the project run on that layer, and those of Atlas do not.
 */
export const layout = /* @__PURE__ */ nativeCompat(() => (
  <div id="atlas-root">
    <Shell />
  </div>
))
