/**
 * A component of the app works wherever the framework mounts it, not only as
 * JSX: pages, `lazy()` chunks, `styled(Own)`, slots. `RouterView` and the others
 * mount with core's `h()`, which knows no layer, so the first hook of a page
 * threw "Hook called outside of a component render".
 */
import attrs from '@pyreon/attrs'
import { _rp, type ComponentFn, Defer, Dynamic, h, lazy as coreLazy, nativeCompat, onMount, onUnmount, type VNodeChild } from '@pyreon/core'
import rocketstyle from '@pyreon/rocketstyle'
import { createRouter, lazy as lazyRoute, NotFoundBoundary, notFound, type RouteRecord, RouterProvider, RouterView } from '@pyreon/router'
import { effect, onCleanup, onScopeDispose, signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { styled } from '@pyreon/styler'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { render, resolveSlot } from '@pyreon/ui-core'
import { Component, createContext, lazy, useContext } from '../index'
import * as hooks from '../hooks'
import * as signals from '../signals'
import { jsx as typedJsx } from '../jsx-runtime'

const { memo, useEffect, useState } = hooks
const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

let effects: number[] = []

function Own(): VNodeChild {
  const [n, setN] = useState(0)
  useEffect(() => {
    effects.push(n)
  }, [n])

  return jsx('button', { onClick: () => setN((x) => x + 1), children: `own ${n}` })
}

class OwnClass extends Component<object, { n: number }> {
  override state = { n: 0 }

  override render(): VNodeChild {
    return jsx('button', { onClick: () => this.setState({ n: this.state.n + 1 }), children: `own ${this.state.n}` })
  }
}

function Layout(): VNodeChild {
  const [name] = useState('layout')

  return jsx('section', { title: name, children: jsx(RouterView, {}) })
}

const routed = (routes: RouteRecord[], url = '/') => (): VNodeChild =>
  jsx(RouterProvider, { router: createRouter({ mode: 'history', routes, url }), children: jsx(RouterView, {}) })

const page = Own as ComponentFn
const ours = (body: () => VNodeChild) => (): VNodeChild => jsx(nativeCompat(body), {})

const places: Record<string, () => VNodeChild> = {
  'a page': routed([{ path: '/', component: page }]),
  'a page that is a class': routed([{ path: '/', component: OwnClass as unknown as ComponentFn }]),
  'a page that is a lazy() of the layer': routed([{ path: '/', component: lazy(async () => ({ default: Own })) as ComponentFn }]),
  'a page below a layout': routed([{ path: '/', component: Layout as ComponentFn, children: [{ path: '', component: page }] }]),
  'the error page of a route': routed([
    {
      path: '/',
      component: () => {
        throw new Error('broken')
      },
      errorComponent: page,
    },
  ]),
  'the 404 page of a layout': routed(
    [{ path: '/', component: Layout as ComponentFn, notFoundComponent: page, children: [{ path: 'a', component: page }] }],
    '/nowhere',
  ),
  'the fallback of a NotFoundBoundary': () =>
    jsx(NotFoundBoundary, { fallback: Own, children: jsx(() => notFound(), {}) }),
  'a component for Dynamic': () => jsx(Dynamic, { component: Own }),
  'styled(Own)': () => jsx(styled(Own as ComponentFn)`color: red;`, {}),
  'a rocketstyle component around it': () => jsx(rocketstyle()({ name: 'Around', component: page }), {}),
  'an attrs component around it': () => jsx(attrs({ name: 'Around', component: page }), {}),
  'a slot that renders content': ours(() => render(page)),
  'a slot that takes a component': ours(() => () => resolveSlot(page)),
}

/** These wait for a chunk: the server sends what comes before it. */
const later: Record<string, () => VNodeChild> = {
  'a lazy page': routed([{ path: '/', component: lazyRoute(async () => ({ default: page })) }]),
  'lazy() of core': () => jsx(coreLazy(async () => ({ default: page })), {}),
  'the chunk of a Defer': () => jsx(Defer, { chunk: async () => ({ default: page }), when: () => true }),
}

let box: HTMLElement
let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  effects = []
  box = document.body.appendChild(document.createElement('div'))
  // An error boundary reports the error it shows: that one is wanted here.
  errors = spyOnErrors()
})

afterEach(() => {
  errors.mockRestore()
  box.remove()
})

async function counts(): Promise<void> {
  const button = box.querySelector('button')
  expect(button?.textContent).toBe('own 0')
  button?.click()
  await wait()
  // The same node: the state is in the component, which was not mounted again.
  expect(box.querySelector('button')).toBe(button)
  expect(button?.textContent).toBe('own 1')
}

describe('a component of the app with a hook, mounted by the framework', () => {
  it.each(Object.entries({ ...places, ...later }))('%s', async (name, make) => {
    const end = mount(make(), box)
    await wait(40)
    await counts()
    if (!name.includes('class')) expect(effects).toEqual([0, 1])
    end()
  })

  it.each(Object.entries(places))('%s, from the server', async (_, make) => {
    const html = await renderToString(make() as never)
    expect(html.replace(/<!--.*?-->/g, '')).toContain('own 0</button>')
    box.innerHTML = html
    const sent = box.querySelector('button')
    const end = hydrateRoot(box, make() as never)
    await wait()
    expect(box.querySelector('button')).toBe(sent)
    await counts()
    end()
  })
})

/**
 * A page without a hook of the layer worked before pages had a wrapper: it is
 * written for Pyreon (the pages of a new project are). It has to stay that way,
 * so its body runs once: a second run would make its form or signal anew, and
 * what was typed is gone.
 */
describe('a component written for Pyreon, mounted by the framework', () => {
  let runs = 0
  let log: string[] = []

  beforeEach(() => {
    runs = 0
    log = []
  })

  const go = async (body: (props: { query: Record<string, string> }) => VNodeChild) => {
    const router = createRouter({ mode: 'history', routes: [{ path: '/', component: body as unknown as ComponentFn }], url: '/' })
    const end = mount(jsx(RouterProvider, { router, children: jsx(RouterView, {}) }) as never, box)
    await wait()

    return { router, end }
  }

  it('runs once, also when its body reads a signal', async () => {
    const { end } = await go(() => {
      runs++
      const sending = signal(false)

      return jsx('button', {
        disabled: sending(),
        onClick: () => sending.set(true),
        children: () => (sending() ? 'sending' : 'send'),
      })
    })
    const button = box.querySelector('button')
    button?.click()
    await wait()
    expect(box.querySelector('button')).toBe(button)
    expect(button?.textContent).toBe('sending')
    expect(runs).toBe(1)
    end()
  })

  it('keeps the effects and hooks of its body until it goes', async () => {
    const n = signal(0)
    const { end } = await go(() => {
      n()
      onMount(() => {
        log.push('mount')
      })
      onUnmount(() => log.push('unmount'))
      onCleanup(() => log.push('cleanup'))
      effect(() => {
        log.push(`effect ${n()}`)
      })

      return 'page'
    })
    n.set(1)
    await wait()
    expect(log).toEqual(['effect 0', 'mount', 'effect 1'])
    end()
    expect(log.slice(3).sort()).toEqual(['cleanup', 'unmount'])
    n.set(2)
    await wait()
    expect(log).toHaveLength(5)
  })

  it('has live props', async () => {
    const { router, end } = await go((props) => {
      runs++

      return jsx('p', { children: () => `tab ${props.query.tab ?? 'none'}` })
    })
    expect(box.textContent).toBe('tab none')
    await router.push('/?tab=two')
    await wait()
    expect(box.textContent).toBe('tab two')
    expect(runs).toBe(1)
    end()
  })

  it('follows the rule of the layer from its first hook on: a changed prop or signal runs the body', async () => {
    const n = signal(0)
    const { router, end } = await go((props) => {
      runs++
      const [name] = useState('ann')
      effect(() => {
        log.push(`effect ${runs}`)
        onCleanup(() => log.push('end'))
      })

      return jsx('p', { children: `${name} ${props.query.tab ?? 'none'} ${n()}` })
    })
    expect(box.textContent).toBe('ann none 0')
    await router.push('/?tab=two')
    await wait()
    expect(box.textContent).toBe('ann two 0')
    n.set(1)
    await wait()
    expect(box.textContent).toBe('ann two 1')
    // The effect of a run ends when the next run is there.
    expect(log).toEqual(['effect 1', 'effect 2', 'end', 'effect 3', 'end'])
    end()
  })

  it('keeps to one run inside memo()', async () => {
    const { end } = await go(
      memo(() => {
        runs++
        const sending = signal(false)

        return jsx('button', { disabled: sending(), onClick: () => sending.set(true), children: () => `${sending()}` })
      }) as never,
    )
    box.querySelector('button')?.click()
    await wait()
    expect(box.textContent).toBe('true')
    expect(runs).toBe(1)
    end()
  })
})

const layer = { ...hooks, ...signals }
const Name = createContext('ann')
const count = signals.signal(1)
const double = signals.computed(() => count.value * 2)

const hooksOfTheLayer: Record<string, () => unknown> = {
  useCallback: () => layer.useCallback(() => 0, []),
  useContext: () => layer.useContext(Name),
  useDeferredValue: () => layer.useDeferredValue(0),
  useEffect: () => layer.useEffect(() => {}, []),
  useId: () => layer.useId(),
  useImperativeHandle: () => layer.useImperativeHandle({ current: null }, () => 0, []),
  useInsertionEffect: () => layer.useInsertionEffect(() => {}, []),
  useLayoutEffect: () => layer.useLayoutEffect(() => {}, []),
  useMemo: () => layer.useMemo(() => 0, []),
  useReducer: () => layer.useReducer((n: number) => n, 0),
  useRef: () => layer.useRef(0),
  useState: () => layer.useState(0),
  useSyncExternalStore: () => layer.useSyncExternalStore(() => () => {}, () => 0),
  useTransition: () => layer.useTransition(),
  useComputed: () => layer.useComputed(() => 0),
  useErrorBoundary: () => layer.useErrorBoundary(),
  useSignal: () => layer.useSignal(0),
  useSignalEffect: () => layer.useSignalEffect(() => {}),
  'a signal of the layer': () => count.value,
  'a computed of the layer': () => double.value,
}

/** One hook is enough: from there on a changed prop runs the body again. Each hook has to say that it is one. */
describe('a page with only one hook', () => {
  // `useDebugValue` does nothing.
  const names = Object.keys(layer).filter((name) => /^use([A-Z]|$)/.test(name) && name !== 'useDebugValue')

  it('is tried with every hook of the layer', () => {
    expect(names.filter((name) => !hooksOfTheLayer[name])).toEqual([])
  })

  it.each(Object.keys(hooksOfTheLayer))('%s', async (name) => {
    const router = createRouter({
      mode: 'history',
      routes: [
        {
          path: '/',
          component: ((props: { query: Record<string, string> }) => {
            hooksOfTheLayer[name]?.()

            return jsx('p', { children: `tab ${props.query.tab ?? 'none'}` })
          }) as unknown as ComponentFn,
        },
      ],
      url: '/',
    })
    const end = mount(jsx(RouterProvider, { router, children: jsx(RouterView, {}) }) as never, box)
    await wait()
    await router.push('/?tab=two')
    await wait()
    expect(box.textContent).toBe('tab two')
    end()
  })

  it('follows a changed context value', async () => {
    let rename: (name: string) => void = () => {}
    const Root = (): VNodeChild => {
      const [name, setName] = useState('ann')
      rename = setName

      return jsx(Name.Provider, { value: name, children: jsx(RouterView, {}) })
    }
    const router = createRouter({
      mode: 'history',
      routes: [
        { path: '/', component: Root as ComponentFn, children: [{ path: '', component: (() => jsx('p', { children: useContext(Name) })) as ComponentFn }] },
      ],
      url: '/',
    })
    const end = mount(jsx(RouterProvider, { router, children: jsx(RouterView, {}) }) as never, box)
    await wait()
    expect(box.textContent).toBe('ann')
    rename('bob')
    await wait()
    expect(box.textContent).toBe('bob')
    end()
  })
})

/**
 * `({ value }) => <b>{value}</b>`, the most common component there is. As JSX
 * its parent runs again and it shows the new value. The framework hands it a
 * live prop instead, which a destructured parameter reads once.
 */
describe('a component without a hook shows a changed prop', () => {
  let runs = 0
  const Price = ({ value }: { value: string }): VNodeChild => {
    runs++

    return jsx('b', { children: value })
  }
  const given = Price as ComponentFn
  const LazyPrice = coreLazy(async () => ({ default: given }))
  const Slot = nativeCompat((props: { value: string }) =>
    render(given, {
      get value() {
        return props.value
      },
    }),
  )
  const shown: Record<string, (value: string) => VNodeChild> = {
    JSX: (value) => jsx(Price, { value }),
    'styled()': (value) => jsx(StyledPrice, { value }),
    rocketstyle: (value) => jsx(RocketPrice, { value }),
    attrs: (value) => jsx(AttrsPrice, { value }),
    Dynamic: (value) => jsx(Dynamic, { component: Price, value }),
    'lazy() of core': (value) => jsx(LazyPrice, { value }),
    'a slot': (value) => jsx(Slot, { value }),
  }
  const StyledPrice = styled(given)`color: red;`
  const RocketPrice = rocketstyle()({ name: 'Price', component: given })
  const AttrsPrice = attrs({ name: 'Price', component: given })

  beforeEach(() => {
    runs = 0
  })

  it.each(Object.keys(shown))('%s, from the state of its parent', async (where) => {
    let set: (value: string) => void = () => {}
    const Parent = (): VNodeChild => {
      const [value, setValue] = useState('one')
      set = setValue

      return shown[where]?.(value)
    }
    const end = mount(jsx(Parent, {}) as never, box)
    await wait()
    const node = box.querySelector('b')
    expect(node?.textContent).toBe('one')
    set('two')
    await wait()
    expect(node?.textContent).toBe('two')
    expect(box.querySelector('b')).toBe(node)
    expect(runs).toBe(2)
    end()
  })

  it.each([
    ['styled()', StyledPrice],
    ['rocketstyle', RocketPrice],
    ['attrs', AttrsPrice],
    ['lazy() of core', LazyPrice],
  ])('%s, from a signal prop', async (_where, C) => {
    const value = signal('one')
    const Parent = nativeCompat(() => h(C as ComponentFn, { value: _rp(() => value()) }))
    const end = mount(h(Parent, null), box)
    await wait()
    value.set('two')
    await wait()
    expect(box.textContent).toBe('two')
    expect(runs).toBe(2)
    end()
  })

  it('a page that destructures its query', async () => {
    const router = createRouter({
      mode: 'history',
      routes: [{ path: '/', component: (({ query }: { query: Record<string, string> }) => jsx('b', { children: query.v })) as unknown as ComponentFn }],
      url: '/?v=one',
    })
    const end = mount(jsx(RouterProvider, { router, children: jsx(RouterView, {}) }) as never, box)
    await wait()
    await router.push('/?v=two')
    await wait()
    expect(box.textContent).toBe('two')
    end()
  })

  it('an error page after a second, different error', async () => {
    let failed = 0
    let again: () => void = () => {}
    const router = createRouter({
      mode: 'history',
      routes: [
        {
          path: '/',
          component: () => {
            throw new Error(failed++ ? 'two' : 'one')
          },
          errorComponent: (({ error, reset }: { error: Error; reset: () => void }) => {
            again = reset

            return jsx('b', { children: error.message })
          }) as unknown as ComponentFn,
        },
      ],
      url: '/',
    })
    const end = mount(jsx(RouterProvider, { router, children: jsx(RouterView, {}) }) as never, box)
    await wait()
    expect(box.textContent).toBe('one')
    again()
    await wait()
    expect(box.textContent).toBe('two')
    end()
  })

  it.each<[string, () => void]>([
    ['an effect', () => void effect(() => {})],
    ['onCleanup', () => onCleanup(() => {})],
    ['onMount', () => onMount(() => {})],
    ['onUnmount (a form, a query)', () => onUnmount(() => {})],
    ['onScopeDispose (a table, a stored signal)', () => onScopeDispose(() => {})],
  ])('but runs once when its body set something up: %s', async (_what, setUp) => {
    const value = signal('one')
    const Own = (props: { value: string }): VNodeChild => {
      runs++
      setUp()

      return jsx('b', { title: props.value, children: () => props.value })
    }
    const end = mount(h(nativeCompat(() => h(styled(Own as ComponentFn)`color: red;`, { value: _rp(() => value()) })), null), box)
    await wait()
    value.set('two')
    await wait()
    expect(box.textContent).toBe('two')
    expect(runs).toBe(1)
    end()
  })

  it('says so in development when that starts a signal() of the body over', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const value = signal('one')
    const show = async (body: (props: { value: string }) => VNodeChild): Promise<unknown[]> => {
      warn.mockClear()
      const end = mount(h(nativeCompat(() => h(styled(body as ComponentFn)`color: red;`, { value: _rp(() => value()) })), null), box)
      await wait()
      value.update((v) => `${v}+`)
      await wait()
      end()

      return warn.mock.calls.map(([text]) => text)
    }
    const said = await show((props) => {
      signal('')

      return jsx('b', { children: props.value })
    })
    expect(said).toEqual([expect.stringContaining('[Pyreon] A component read the prop "value" in its body')])
    expect(await show((props) => jsx('b', { children: props.value }))).toEqual([])
    warn.mockRestore()
  })

  it('settles when a prop is a new object on every read, as compiled code passes it', async () => {
    const colour = signal('red')
    const Own = (props: { style: { color: string } }): VNodeChild => {
      runs++

      return jsx('b', { style: props.style, children: 'x' })
    }
    const end = mount(h(nativeCompat(() => h(styled(Own as ComponentFn)`margin: 0;`, { style: _rp(() => ({ color: colour() })) })), null), box)
    await wait()
    expect(runs).toBe(1)
    colour.set('blue')
    await wait()
    expect(box.querySelector('b')?.style.color).toBe('blue')
    expect(runs).toBe(2)
    expect(errors).not.toHaveBeenCalled()
    end()
  })

  it('shows a prop that its own body changed after reading it', async () => {
    const step = signal('one')
    const Own = (props: { step: string; onReady: () => void }): VNodeChild => {
      runs++
      const { step: shown } = props
      props.onReady()

      return jsx('b', { children: shown })
    }
    const Styled = styled(Own as ComponentFn)`margin: 0;`
    // Shown by a signal, as a route change does it: the write in the body then waits until the mount is over.
    const open = signal(false)
    const content = () => (open() ? h(Styled, { step: _rp(() => step()), onReady: () => step.set('two') }) : null)
    const end = mount(h(nativeCompat(() => content), null), box)
    open.set(true)
    await wait()
    expect(box.textContent).toBe('two')
    expect(runs).toBe(2)
    end()
  })

  it('and runs once when it reads the prop in a function only', async () => {
    const value = signal('one')
    const Own = (props: { value: string }): VNodeChild => {
      runs++
      const typed = signal('kept')

      return jsx('b', { children: () => `${props.value} ${typed()}` })
    }
    const end = mount(h(nativeCompat(() => h(styled(Own as ComponentFn)`color: red;`, { value: _rp(() => value()) })), null), box)
    await wait()
    value.set('two')
    await wait()
    expect(box.textContent).toBe('two kept')
    expect(runs).toBe(1)
    end()
  })
})

describe('defaultProps of a function component', () => {
  it('are filled in where the framework mounts it, and give way to a prop that comes later', async () => {
    const Badge = ({ text, tone }: { text?: string; tone?: string }): VNodeChild => jsx('b', { title: tone, children: text })
    Badge.defaultProps = { text: 'new', tone: 'info' }
    const text = signal<string | undefined>(undefined)
    const Styled = styled(Badge as ComponentFn)`color: red;`
    const end = mount(h(nativeCompat(() => h(Styled, { tone: 'warn', text: _rp(() => text()) })), null), box)
    await wait()
    expect(box.querySelector('b')?.outerHTML).toContain('title="warn"')
    expect(box.textContent).toBe('new')
    text.set('sale')
    await wait()
    expect(box.textContent).toBe('sale')
    end()
  })

  it('are filled in for a class as well', async () => {
    class Label extends Component<{ text?: string }> {
      static defaultProps = { text: 'plain' }

      override render(): VNodeChild {
        return jsx('i', { children: this.props.text })
      }
    }
    const end = mount(jsx(Dynamic, { component: Label }) as never, box)
    await wait()
    expect(box.textContent).toBe('plain')
    end()
  })
})

/** What `<RouterProvider>` shows can come and go. The router ends with it, so it must stay: Back would be dead. */
it('a router goes on when the app below it comes and goes', async () => {
  window.history.replaceState(null, '', '/')
  const page = (name: string) => (() => jsx('p', { children: name })) as unknown as ComponentFn
  const router = createRouter({
    mode: 'history',
    routes: [
      { path: '/', component: page('home') },
      { path: '/two', component: page('two') },
      { path: '*', component: page('none') },
    ],
  })
  let show!: (user: boolean) => void
  const App = (): VNodeChild => {
    const [user, setUser] = useState(false)
    show = setUser

    return jsx(RouterProvider, { router, children: user ? jsx(RouterView, {}) : null })
  }
  const end = mount(jsx(App, {}) as never, box)
  const seen = [box.textContent]
  for (const user of [true, false, true]) {
    show(user)
    await wait()
    seen.push(box.textContent)
  }
  expect(seen).toEqual(['', 'home', '', 'home'])
  await router.push('/two')
  await wait()
  expect(box.textContent).toBe('two')
  // What the Back button does.
  window.history.replaceState(null, '', '/')
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
  await wait()
  expect(box.textContent).toBe('home')
  end()
})
