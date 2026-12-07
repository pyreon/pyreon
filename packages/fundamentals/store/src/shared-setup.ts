// Dev-only diagnostics for `shareAcrossRequests` stores (#5012 review): a
// shared store whose setup calls a per-request store's hook captures THAT
// request's instance for the life of the process (every later request then
// reads the first visitor's store).
import { getSharedRegistry } from './registry'

let _sharedSetupId: string | null = null
const _warnedSharedSetup: Set<string> | null = process.env.NODE_ENV !== 'production' ? new Set() : null

/** Run `create` (a shared store's construction) with `id` marked as the shared setup in progress. */
export function inSharedSetup<R>(id: string, create: () => R): R {
  const prev = _sharedSetupId
  _sharedSetupId = id
  try {
    return create()
  } finally {
    _sharedSetupId = prev
  }
}

/** Dev: a per-request store's hook (`id`, resolved in `registry`) called inside a shared store's setup. */
export function devCheckSharedSetup(id: string, registry: Map<string, unknown>): void {
  const sharedId = _sharedSetupId
  if (sharedId === null || registry === getSharedRegistry() || _warnedSharedSetup!.has(sharedId)) return
  _warnedSharedSetup!.add(sharedId)
  if (process.env.NODE_ENV !== 'production') {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] defineStore("${sharedId}", …, { shareAcrossRequests: true }): its setup uses the per-request store ` +
        `"${id}". The shared store is created once, so it keeps the FIRST request's "${id}" for the life of the ` +
        `process and every later request reads that visitor's state. Call useStore() for "${id}" where it is used ` +
        '(inside an action or a computed of a per-request store), not in the shared setup.',
    )
  }
}
