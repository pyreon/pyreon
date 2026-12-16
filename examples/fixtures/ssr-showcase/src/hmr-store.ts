import { signal } from '@pyreon/reactivity'

/**
 * Store half of the HMR probe — exercised ONLY by `e2e/zero-hmr.spec.ts`.
 *
 * A plain `.ts` module with a top-level `signal`: `@pyreon/vite-plugin`
 * rewrites it to `__hmr_signal(...)` in dev (#5097), so editing this file
 * keeps `storeCount`'s value, and the route that imports it re-executes
 * against the new module (its button and its text share one signal). The
 * spec edits the marker below and restores it in a `finally`.
 */
export const STORE_MARKER = 'STORE_V1'

export const storeCount = signal(0)

export const incStore = () => storeCount.update((n) => n + 1)
