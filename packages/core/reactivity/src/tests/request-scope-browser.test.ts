/**
 * The browser build of `@pyreon/reactivity/request-scope`: `requestScopedSignal(base)` is `base` (no facade ships to
 * a browser), and the build refuses to run unnoticed on a server: when `@pyreon/runtime-server` installs its
 * request-owner reader in a process that used it, the install throws a `[Pyreon]` error.
 */
import { _setRequestOwnerReader } from '../scope'
import { signal } from '../signal'
import { requestScopedSignal } from '../request-scope-browser'

describe('requestScopedSignal (browser build)', () => {
  it('returns the base signal itself', () => {
    const base = signal('en')
    expect(requestScopedSignal(base)).toBe(base)
  })

  it('fails loudly when a server renderer loads in the same process', () => {
    requestScopedSignal(signal(0))
    try {
      expect(() => _setRequestOwnerReader(() => undefined)).toThrow(/^\[Pyreon\] @pyreon\/reactivity\/request-scope: the browser build is running on a server/)
    } finally {
      _setRequestOwnerReader(null)
    }
  })
})
