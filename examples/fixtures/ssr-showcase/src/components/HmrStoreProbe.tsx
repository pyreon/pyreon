import { incStore, STORE_MARKER, storeCount } from '../hmr-store'

/**
 * Renders the `.ts` store of the HMR probe (`../hmr-store.ts`), for
 * `e2e/zero-hmr.spec.ts`. A classic component: the probe route is a Plain
 * Mode file, and this one reads the store the way an app's components do.
 */
export function HmrStoreProbe() {
  return (
    <div>
      <p data-testid="hmr-store-marker">{STORE_MARKER}</p>
      <p>
        store: <span data-testid="hmr-store-count">{storeCount()}</span>
      </p>
      <button type="button" data-testid="hmr-store-inc" onClick={incStore}>
        increment store
      </button>
    </div>
  )
}
