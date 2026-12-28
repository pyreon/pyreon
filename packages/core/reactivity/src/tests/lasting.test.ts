/** The helpers of a hook that lasts, in a component of Pyreon: its body runs once, so they make the thing and nothing else. */
import { effectScope, signal } from '../index'
import { _lasting, _lastingOn, _lastingWith } from '../internal'

describe.each([
  ['outside of a scope', <T>(fn: () => T): T => fn()],
  ['in the scope of a component', <T>(fn: () => T): T => effectScope().runInScope(fn)],
])('%s', (_, within) => {
  it('_lasting() gives the value it got', () => {
    expect(within(() => _lasting('hook', 1, (now) => now() + 1))).toBe(2)
  })

  it('_lastingWith() hands on the options themselves', () => {
    const options = { onSubmit: () => {} }
    const [all, now] = within(() => _lastingWith('hook', options, (all, now) => [all, now()] as const))
    expect(all).toBe(options)
    expect(now).toBe(options)
  })

  it('_lastingOn() follows the signals that the options read', () => {
    const key = signal('a')
    const used: string[] = []
    const made = within(() =>
      _lastingOn('hook', () => key(), (follow) => {
        follow((now) => void used.push(now))

        return 'made'
      }),
    )
    key.set('b')
    expect([made, used]).toEqual(['made', ['a', 'b']])
  })
})
