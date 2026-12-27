/**
 * @pyreon/url-state — the parameters of the address as writable signals.
 *
 * @example
 * ```ts
 * import { useUrlState } from '@pyreon/url-state'
 *
 * // One parameter: the type comes from the default
 * const page = useUrlState('page', 1)
 * page()        // read reactively (number)
 * page.set(2)   // ?page=2
 * page.reset()  // back to the default
 *
 * // The `search` of a route: the same rules as the loader
 * const { q, status } = useUrlState(search, { resets: 'page' })
 * q.set('hello')  // ?q=hello, and the page number is gone
 *
 * // Several writes in one tick make one history entry
 * q.set('hi')
 * status.set('open')
 * ```
 */

import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }
import { registerSingleton } from '@pyreon/reactivity'

// Singleton sentinel — fail-loud detection of duplicate @pyreon/url-state
// instances in the same heap. See @pyreon/reactivity/singleton-sentinel for
// full rationale. Hardcoded version is acceptable here — it's a diagnostic
// aid, not a load-bearing identity check.
registerSingleton(__pkgName, __pkgVersion, import.meta.url)

export { defineSearch } from '@pyreon/reactivity/internal'
export { useUrlState } from './use-url-state'

// ─── Types ───────────────────────────────────────────────────────────────────

export type { DefinedSearch } from '@pyreon/reactivity/internal'
export type { ArrayFormat, Serializer, UrlCells, UrlStateOptions, UrlStateSignal, UrlWriteOptions } from './types'
