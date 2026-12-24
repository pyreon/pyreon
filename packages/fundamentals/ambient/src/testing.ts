/**
 * `@pyreon/ambient/testing` — the ambient state between tests.
 *
 * Imported once (in a setup file, or in the test), it puts the clock, the
 * locale and the time zone back whenever `resetScope('test')` runs, which
 * `@pyreon/testing/vitest` does after each test. `resetScope('user')` never
 * touches them: they belong to the app, not to a user.
 *
 * To do it by hand: `resetClockState()` drops every ticker, the `setClock` pin, the provide flag and the
 * server hand-over; `resetLocaleState()` forgets the memoized runtime locale and zone, the provide flags, the app
 * defaults and the printed warnings.
 *
 * @example import '@pyreon/ambient/testing' // in the setup file, next to '@pyreon/testing/vitest'
 */
import { _holds } from '@pyreon/reactivity/internal'
import { resetClockState } from './clock'
import { resetLocaleState } from './locale'

_holds((kit) => {
  if (kit.scope !== 'test') return
  resetClockState()
  resetLocaleState()
})

export { resetClockState, resetLocaleState }
