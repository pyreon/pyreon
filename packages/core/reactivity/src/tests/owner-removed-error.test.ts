/**
 * An error from a watcher its OWNER removes in the same flush is not reported.
 *
 * The shape: a `<Show when={() => user() !== null}>` around a binding that
 * reads `user()!.email`. `user.set(null)` reaches both, and when the binding
 * runs first it throws on the null just before the boundary removes it. The
 * order is not changed; since the flush goes on after a throw, the error is
 * held with the watcher that threw, and an owner teardown (`_ownerTeardown`,
 * which runtime-dom's boundaries run their unmount in) that disposes that
 * watcher drops it. Anything else that disposes a watcher (itself, user code
 * stopping a scope, a sibling) leaves its error to be reported as usual.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { _ownerDepth, _ownerTeardown, batch } from '../batch'
import { _bind, effect, renderEffect, setErrorHandler } from '../effect'
import { effectScope } from '../scope'
import { signal } from '../signal'

type User = { email: string } | null
const handled: string[] = []
const bridge = globalThis as { __pyreon_report_error__?: (e: unknown, phase: string) => void }

afterEach(() => {
  setErrorHandler(() => {})
  handled.length = 0
  delete bridge.__pyreon_report_error__
})

const collect = () => setErrorHandler((e) => handled.push((e as Error).message))

/** A boundary that owns a child binding, mounted while `user()` is set. */
function boundary(user: ReturnType<typeof signal<User>>, mountChild: () => () => void) {
  let unmount: (() => void) | null = null
  renderEffect(() => {
    const on = user() !== null
    if (!on && unmount) {
      const u = unmount
      unmount = null
      _ownerTeardown(u)
    } else if (on && !unmount) unmount = mountChild()
  })
}

describe('an error from a watcher its owner removes in the same flush', () => {
  for (const kind of ['renderEffect', '_bind', 'direct updater'] as const) {
    it(`${kind}: the child throws on the value its owner removes it for, and nothing is reported`, () => {
      collect()
      const reported: unknown[] = []
      bridge.__pyreon_report_error__ = (e) => reported.push(e)
      const user = signal<User>({ email: 'a@x' })
      let text = ''
      // The child subscribes first, so it is reached first by `user.set(null)`.
      const child = (): (() => void) => {
        const read = () => {
          text = (user() as NonNullable<User>).email
        }
        if (kind === 'renderEffect') return renderEffect(read)
        if (kind === '_bind') return _bind(read)
        const upd = () => {
          text = (user.peek() as NonNullable<User>).email
        }
        upd()

        return user.direct(upd)
      }
      const unmountFirst = child()
      boundary(user, () => unmountFirst)
      expect(() => user.set(null)).not.toThrow()
      expect(handled).toEqual([])
      expect(reported).toEqual([])
      expect(text).toBe('a@x')
      // Remounted with the next user, as before.
      user.set({ email: 'b@x' })
    })
  }

  it('writes the doomed run made before throwing stay', () => {
    const user = signal<User>({ email: 'a@x' })
    const log = signal<string[]>([])
    const child = renderEffect(() => {
      log.set([...log.peek(), 'child ran'])
      void (user() as NonNullable<User>).email
    })
    boundary(user, () => child)
    expect(() => user.set(null)).not.toThrow()
    expect(log.peek()).toEqual(['child ran', 'child ran'])
  })

  it('an in-place run (a sole direct updater) is covered the same way', () => {
    collect()
    const user = signal<User>({ email: 'a@x' })
    // `user` has exactly one direct updater and one tracked subscriber (the
    // boundary): the write runs both in place, the updater first.
    const unsub = user.direct(() => {
      void (user.peek() as NonNullable<User>).email
    })
    boundary(user, () => unsub)
    expect(() => user.set(null)).not.toThrow()
    expect(handled).toEqual([])
  })
})

describe('an error from a watcher disposed for any other reason is still reported', () => {
  it('a subscribe() listener: its error is user code\'s, never dropped, even when an owner teardown unsubscribes it', () => {
    const user = signal<User>({ email: 'a@x' })
    const unsub = user.subscribe(() => {
      void (user.peek() as NonNullable<User>).email
    })
    boundary(user, () => unsub)
    expect(() => user.set(null)).toThrow()
  })

  it('a watcher that user code disposes inside an owner teardown (the depth is 0 there)', () => {
    const s = signal(0)
    const show = signal(true)
    const dispose = renderEffect(() => {
      if (s() === 1) throw new Error('unrelated root')
    })
    renderEffect(() => {
      if (!show()) {
        _ownerTeardown(() => {
          // what the teardown runs as USER code (an onUnmount, a ref release)
          const depth = _ownerDepth(0)
          try {
            dispose()
          } finally {
            _ownerDepth(depth)
          }
        })
      }
    })
    expect(() =>
      batch(() => {
        s.set(1)
        show.set(false)
      }),
    ).toThrow('unrelated root')
  })

  it('it disposed itself', () => {
    const s = signal(0)
    let dispose: () => void = () => {}
    dispose = renderEffect(() => {
      if (s() === 1) {
        dispose()
        throw new Error('self')
      }
    })
    expect(() => s.set(1)).toThrow('self')
  })

  it('user code stopped its scope later in the flush', () => {
    const s = signal(0)
    const scope = effectScope()
    scope.runInScope(() =>
      renderEffect(() => {
        if (s() === 1) throw new Error('scoped')
      }),
    )
    effect(() => {
      if (s() === 1) scope.stop()
    })
    expect(() => s.set(1)).toThrow('scoped')
  })

  it('a sibling disposed it later in the flush', () => {
    const s = signal(0)
    const dispose = renderEffect(() => {
      if (s() === 1) throw new Error('sibling')
    })
    effect(() => {
      if (s() === 1) dispose()
    })
    expect(() => s.set(1)).toThrow('sibling')
  })

  it('its owner removed it in a later flush (the error was already reported)', () => {
    const user = signal<User>({ email: 'a@x' })
    const other = signal(0)
    const child = renderEffect(() => {
      other()
      void (user.peek() as NonNullable<User>).email
    })
    boundary(user, () => child)
    user.set(null)
    // Dropped in that flush; a later throw of an already-disposed child cannot happen.
    const s = signal(0)
    renderEffect(() => {
      if (s() === 1) throw new Error('unrelated')
    })
    expect(() => s.set(1)).toThrow('unrelated')
  })
})
