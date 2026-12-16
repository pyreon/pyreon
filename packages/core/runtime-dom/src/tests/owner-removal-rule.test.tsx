/**
 * Only what the FRAMEWORK disposes in a boundary's teardown counts as "removed
 * by its owner" (its error dropped). User code that runs during that teardown
 * (an `onUnmount`, an `onMount` cleanup, a ref release, an effect's cleanup)
 * runs with the teardown depth at 0: whatever it disposes keeps its error. A
 * `subscribe()` listener's error is never dropped. A dropped error is reported
 * to nobody in production; in development it is a `[Pyreon]` console.warn with
 * the error attached.
 */
import type { VNodeChild } from '@pyreon/core'
import { For, h, onMount, onUnmount, Show, Switch, Match, Dynamic, Portal, Suspense, ErrorBoundary } from '@pyreon/core'
import {
  batch,
  computed,
  effect,
  effectScope,
  onCleanup,
  renderEffect,
  setErrorHandler,
  signal,
} from '@pyreon/reactivity'
import { KeepAlive, mount, Transition, TransitionGroup } from '../index'

type User = { name: string; email: string } | null
const errors: unknown[] = []

afterEach(() => {
  setErrorHandler(() => {})
  errors.length = 0
})

const collect = () => setErrorHandler((e) => errors.push(e))

const host = () => {
  const el = document.createElement('div')
  document.body.appendChild(el)

  return el
}

const tryWrite = (fn: () => void): unknown => {
  try {
    fn()

    return null
  } catch (err) {
    return err
  }
}

describe('only the framework disposal counts as removed by the owner', () => {
  it('A: a root that an onUnmount stops keeps its genuine error', () => {
    collect()
    const price = signal<unknown>(1)
    const show = signal(true)
    const root = effectScope()
    root.runInScope(() =>
      renderEffect(() => {
        ;(price() as number).toFixed(2)
      }),
    )
    const Page = () => {
      onUnmount(() => root.stop())

      return h('p', null, 'page')
    }
    mount(h('div', null, h(Show, { when: () => show() }, h(Page, null))), host())
    const thrown = tryWrite(() =>
      batch(() => {
        price.set('oops')
        show.set(false)
      }),
    )
    expect(thrown).toBeInstanceOf(TypeError)
  })

  it("the same through an onMount cleanup and an effect's own cleanup", () => {
    for (const via of ['onMount cleanup', 'effect cleanup'] as const) {
      const bad = signal(0)
      const show = signal(true)
      const root = effectScope()
      root.runInScope(() =>
        renderEffect(() => {
          if (bad() === 1) throw new Error('root bug ' + via)
        }),
      )
      const Page = () => {
        if (via === 'onMount cleanup') onMount(() => () => root.stop())
        else {
          effect(() => {
            onCleanup(() => root.stop())
          })
        }

        return h('p', null, 'page')
      }
      mount(h('div', null, h(Show, { when: () => show() }, h(Page, null))), host())
      const thrown = tryWrite(() =>
        batch(() => {
          bad.set(1)
          show.set(false)
        }),
      )
      expect(String(thrown)).toContain('root bug ' + via)
    }
  })

  it('E: a listener on two signals throwing for one, unsubscribed from the other by the teardown: reported', () => {
    const a = signal(0)
    const b = signal(0)
    const show = signal(true)
    const listener = () => {
      if (a.peek() === 1) throw new Error('listener bug')
    }
    a.subscribe(listener)
    const Page = () => {
      const off = b.subscribe(listener)
      onUnmount(off)

      return h('p', null, 'x')
    }
    mount(h('div', null, h(Show, { when: () => show() }, h(Page, null))), host())
    const thrown = tryWrite(() =>
      batch(() => {
        a.set(1)
        show.set(false)
      }),
    )
    expect(String(thrown)).toContain('listener bug')
  })

  it('B: a genuine error in a child its owner removes in the same flush is dropped, with one dev warning carrying the error', () => {
    collect()
    const warns: unknown[][] = []
    const warn = vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => {
      warns.push(a)
    })
    const fmt = signal('en-US')
    const show = signal(true)
    const isOn = computed(() => show())
    isOn()
    mount(h('div', null, h(Show, { when: isOn }, h('p', null, () => new Intl.NumberFormat(fmt()).format(1)))), host())
    const thrown = tryWrite(() =>
      batch(() => {
        fmt.set('not a locale!!')
        show.set(false)
      }),
    )
    warn.mockRestore()
    expect(thrown).toBeNull()
    expect(errors).toEqual([])
    const dropped = warns.filter((w) => String(w[0]).startsWith('[Pyreon] An error from a binding was not reported'))
    expect(dropped).toHaveLength(1)
    expect(dropped[0]![1]).toBeInstanceOf(RangeError)
  })
})

describe("the reviewer's 13 boundary cells (child reads user()!.email; `when` is an earlier-read module computed)", () => {
  const tick = async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0))
  }
  type S = { user: ReturnType<typeof signal<User>>; isIn: () => boolean; child: () => VNodeChild }
  const cells: [string, (S: S) => VNodeChild, boolean][] = [
    ['Show', (S) => h('div', null, h(Show, { when: S.isIn }, S.child())), true],
    ['Show + fallback', (S) => h('div', null, h(Show, { when: S.isIn, fallback: h('i', null, 'out') }, S.child())), true],
    ['Switch/Match', (S) => h('div', null, h(Switch, { fallback: h('i', null, 'out') }, h(Match, { when: S.isIn }, S.child()))), true],
    [
      'For (list emptied)',
      (S) => {
        const list = computed(() => (S.user() ? [S.user()] : []))
        list()

        return h('ul', null, h(For, { each: list, by: (u: User) => u!.email }, () => h('li', null, () => S.user()!.email)))
      },
      true,
    ],
    [
      'Dynamic (component getter)',
      (S) => {
        const Comp = () => S.child()

        return h('div', null, h(Dynamic, { get component() { return S.isIn() ? Comp : 'span' } } as never))
      },
      true,
    ],
    ['reactive child accessor', (S) => h('div', null, (() => (S.isIn() ? S.child() : null)) as never), true],
    ['Portal inside Show', (S) => h('div', null, h(Show, { when: S.isIn }, h(Portal, { target: document.body }, S.child()))), true],
    ['Suspense inside Show', (S) => h('div', null, h(Show, { when: S.isIn }, h(Suspense, { fallback: h('i', null, '…') }, S.child()))), true],
    ['ErrorBoundary inside Show', (S) => h('div', null, h(Show, { when: S.isIn }, h(ErrorBoundary, { fallback: () => h('i', null, 'err') }, S.child()))), true],
    ['KeepAlive inside Show', (S) => h('div', null, h(Show, { when: S.isIn }, h(KeepAlive, null, S.child()))), true],
    ['Show > Transition > child', (S) => h('div', null, h(Show, { when: S.isIn }, h(Transition, { show: true }, S.child()))), true],
    // Known limit (as on main): the leaving child stays mounted and reactive
    // during its leave animation, so it is not removed in the same flush.
    ['Transition show={isIn} > child', (S) => h('div', null, h(Transition, { show: S.isIn }, S.child())), false],
    [
      'TransitionGroup rows',
      (S) => {
        const list = computed(() => (S.user() ? [S.user()] : []))
        list()

        return h('ul', null, h(TransitionGroup, { items: list, keyFn: (u: User) => u!.email, render: () => h('li', null, () => S.user()!.email) } as never))
      },
      false,
    ],
  ]
  for (const [name, build, clean] of cells) {
    it(`${name}: ${clean ? 'no error' : 'still throws (known limit, same as main)'}`, async () => {
      collect()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const user = signal<User>({ name: 'ann', email: 'a@x' })
      const isIn = computed(() => user() !== null)
      isIn()
      const S: S = { user, isIn, child: () => h('p', null, () => user()!.email) }
      const el = host()
      const dispose = mount(build(S) as never, el)
      await tick()
      expect(document.body.textContent).toContain('a@x')
      const thrown = tryWrite(() => user.set(null))
      warn.mockRestore()
      if (clean) {
        expect(thrown).toBeNull()
        expect(errors).toEqual([])
      } else expect(thrown).toBeInstanceOf(TypeError)
      dispose()
      el.remove()
    })
  }
})
