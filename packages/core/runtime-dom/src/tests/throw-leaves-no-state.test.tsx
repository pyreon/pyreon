/**
 * A throw from ANY user callback leaves no module state behind.
 *
 * The flush holds errors, raises an owner-teardown depth, opens batch windows,
 * advances a pass counter and swaps the tracking frame. Each is saved as an
 * absolute value and restored in a `finally`, so a throw from a binding, an
 * effect, a listener, a cleanup, the error handler itself, an `equals` or a
 * ref cannot leave any of them changed. Before, an error handler that threw
 * inside a scope's teardown left the depth at -1 (truthy) for the rest of the
 * process: unrelated errors were dropped from then on (on a server, across
 * requests). Each scenario below throws, then a canary program must behave
 * exactly as it does in a fresh process.
 */
import { h, onMount, onUnmount, Show } from '@pyreon/core'
import {
  batch,
  computed,
  effect,
  effectScope,
  onCleanup,
  onScopeDispose,
  renderEffect,
  setErrorHandler,
  signal,
} from '@pyreon/reactivity'
import { mount } from '../index'

type User = { email: string } | null

const host = () => {
  const el = document.createElement('div')
  document.body.appendChild(el)

  return el
}

const attempt = (fn: () => void): string => {
  try {
    fn()

    return 'ok'
  } catch (err) {
    return 'threw ' + (err as Error).message
  }
}

/** Behaviour that depends on every piece of module state the flush keeps. */
function canary(): string {
  const errors: string[] = []
  setErrorHandler((e) => errors.push((e as Error).message))
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const log: string[] = []
  // order, batching, tier-1 refresh and the tracking frame
  const a = signal(0)
  const b = signal(0)
  const c = computed(() => a() * 2)
  effect(() => {
    log.push(`c${c()}`)
  })
  effect(() => {
    log.push(`b${b()}`)
  })
  batch(() => {
    a.set(1)
    b.set(1)
  })
  // the owner-removed child is dropped
  const user = signal<User>({ email: 'a' })
  const isIn = computed(() => user() !== null)
  isIn()
  const el = host()
  const dispose = mount(h('div', null, h(Show, { when: isIn }, h('p', null, () => user()!.email))), el)
  log.push('show:' + attempt(() => user.set(null)) + ':' + el.textContent)
  dispose()
  // an unrelated error stopped by an ordinary effect is reported to the writer
  const s = signal(0)
  const sc = effectScope()
  sc.runInScope(() =>
    renderEffect(() => {
      if (s() === 1) throw new Error('real')
    }),
  )
  effect(() => {
    if (s() === 1) sc.stop()
  })
  log.push('real:' + attempt(() => s.set(1)))
  // a later unrelated write is clean
  const u = signal(0)
  renderEffect(() => {
    u()
  })
  log.push('clean:' + attempt(() => u.set(1)))
  warn.mockRestore()
  setErrorHandler(() => {})

  return log.join(' ') + ' | handler:' + errors.join(',')
}

const scenarios: Record<string, () => void> = {
  binding: () => {
    const s = signal(0)
    renderEffect(() => {
      if (s() === 1) throw new Error('binding')
    })
    s.set(1)
  },
  effect: () => {
    const s = signal(0)
    effect(() => {
      if (s() === 1) throw new Error('effect')
    })
    s.set(1)
  },
  listener: () => {
    const s = signal(0)
    s.subscribe(() => {
      throw new Error('listener')
    })
    s.subscribe(() => {})
    s.set(1)
  },
  'cleanup (onUnmount and an effect onCleanup, inside an owner teardown)': () => {
    const show = signal(true)
    const Page = () => {
      onUnmount(() => {
        throw new Error('onUnmount')
      })
      effect(() => {
        onCleanup(() => {
          throw new Error('onCleanup')
        })
      })

      return h('p', null, 'x')
    }
    mount(h('div', null, h(Show, { when: () => show() }, h(Page, null))), host())
    show.set(false)
  },
  'error handler (throwing, inside an owner teardown)': () => {
    const show = signal(true)
    const Page = () => {
      effect(() => {
        onCleanup(() => {
          throw new Error('cleanup boom')
        })
      })

      return h('p', null, 'x')
    }
    mount(h('div', null, h(Show, { when: () => show() }, h(Page, null))), host())
    setErrorHandler(() => {
      throw new Error('handler boom')
    })
    show.set(false)
  },
  equals: () => {
    const s = signal(0)
    const c = computed(() => s(), {
      equals: (x: number, y: number) => {
        if (y === 1) throw new Error('equals')

        return x === y
      },
    })
    effect(() => {
      c()
    })
    renderEffect(() => {
      if (s() === 1) throw new Error('held')
    })
    s.set(1)
  },
  'ref (mount and release)': () => {
    const show = signal(true)
    const ref = (el: Element | null) => {
      if (el === null) throw new Error('ref release')
    }
    mount(h('div', null, h(Show, { when: () => show() }, h('p', { ref }, 'x'))), host())
    show.set(false)
    mount(
      h('p', {
        ref: () => {
          throw new Error('ref mount')
        },
      }),
      host(),
    )
  },
}

describe('a throw from any user callback leaves no state behind', () => {
  it('the canary in a fresh state', () => {
    expect(canary()).toBe('c0 b0 b1 c2 show:ok: real:threw real clean:ok | handler:')
  })
  for (const [kind, scenario] of Object.entries(scenarios)) {
    it(`after a throwing ${kind}, the canary behaves as fresh`, () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      setErrorHandler(() => {})
      try {
        scenario()
      } catch {
        // the throw itself is not what this checks
      }
      setErrorHandler(() => {})
      errSpy.mockRestore()
      expect(canary()).toBe('c0 b0 b1 c2 show:ok: real:threw real clean:ok | handler:')
    })
  }
})

describe('user teardown kinds keep the errors of what they dispose', () => {
  it('onScopeDispose stopping an unrelated root: its error is reported', () => {
    const price = signal<unknown>(1)
    const show = signal(true)
    const root = effectScope()
    root.runInScope(() =>
      renderEffect(() => {
        ;(price() as number).toFixed(2)
      }),
    )
    const Page = () => {
      onScopeDispose(() => root.stop())

      return h('p', null, 'x')
    }
    mount(h('div', null, h(Show, { when: () => show() }, h(Page, null))), host())
    expect(
      attempt(() =>
        batch(() => {
          price.set('oops')
          show.set(false)
        }),
      ),
    ).toMatch(/^threw /)
  })

  it('a frozen onCleanup registered through runInScope is accepted (nothing is written onto it)', () => {
    const sc = effectScope()
    let ran = 0
    expect(() =>
      sc.runInScope(() => {
        onCleanup(
          Object.freeze(() => {
            ran++
          }),
        )
      }),
    ).not.toThrow()
    sc.stop()
    expect(ran).toBe(1)
    void onMount
  })
})
