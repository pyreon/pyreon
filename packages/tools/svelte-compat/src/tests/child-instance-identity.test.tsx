/**
 * A preserved child slot belongs to one component and one key (#5249).
 *
 * The wrapper keeps a child's hooks across a parent re-render by storing the
 * child's instance in the parent's hooks, at the position of the `jsx()` call.
 * Position alone is not identity: `f() ? jsx(B, {}) : jsx(A, {})` renders B at
 * A's position, and reusing A's instance handed B A's hook slots, so B's
 * `onMount` found A's slot taken and never ran. A different component, or the
 * same component with a different key, must start fresh, and the instance it
 * replaces must be destroyed (its `onDestroy` runs once).
 */
import type { Props, VNode } from '@pyreon/core'
import { ErrorBoundary, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { onDestroy, onMount, writable } from '../index'
import { jsx } from '../jsx-runtime'

const tick = () => new Promise<void>((r) => setTimeout(r, 10))

function container(): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  return el
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('svelte-compat child instance identity', () => {
  it('a different component at the same position gets its own lifecycle', async () => {
    const root = container()
    const log: string[] = []
    const flag = writable(false)
    function A() {
      onMount(() => {
        log.push('A mount')
      })
      onDestroy(() => log.push('A destroy'))
      return jsx('b', { children: 'A' })
    }
    function B() {
      onMount(() => {
        log.push('B mount')
      })
      onDestroy(() => log.push('B destroy'))
      return jsx('b', { children: 'B' })
    }
    function Parent() {
      let f = false
      flag.subscribe((v) => {
        f = v
      })

      return jsx('div', { children: f ? jsx(B, {}) : jsx(A, {}) })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    expect(log).toEqual(['A mount'])

    flag.set(true)
    await tick()
    expect(root.textContent).toBe('B')
    expect(log).toEqual(['A mount', 'A destroy', 'B mount'])

    flag.set(false)
    await tick()
    expect(root.textContent).toBe('A')
    expect(log).toEqual(['A mount', 'A destroy', 'B mount', 'B destroy', 'A mount'])
  })

  it('the same component with a different key gets its own lifecycle', async () => {
    const root = container()
    const log: string[] = []
    const id = writable('x')
    function Item(props: Props) {
      const own = String(props.id)
      onMount(() => {
        log.push(`mount ${own}`)
      })
      onDestroy(() => log.push(`destroy ${own}`))

      return jsx('b', { children: own })
    }
    function Parent() {
      let current = ''
      id.subscribe((v) => {
        current = v
      })

      return jsx('div', { children: jsx(Item, { id: current }, current) })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    expect(log).toEqual(['mount x'])

    id.set('y')
    await tick()
    expect(root.textContent).toBe('y')
    expect(log).toEqual(['mount x', 'destroy x', 'mount y'])
  })

  it('a component defined inside the parent body keeps its instance across parent re-renders', async () => {
    const root = container()
    const log: string[] = []
    const x = writable(0)
    function Parent() {
      let current = 0
      x.subscribe((v) => {
        current = v
      })
      const Row = () => {
        onMount(() => {
          log.push('row mount')
        })

        return jsx('b', { children: 'row' })
      }

      return jsx('div', { children: [String(current), jsx(Row, {})] })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    x.set(1)
    await tick()
    expect(root.textContent).toBe('1row')
    expect(log).toEqual(['row mount'])
  })

  it('a HOC applied during render keeps the wrapped component instance', async () => {
    const root = container()
    const log: string[] = []
    const x = writable(0)
    function Counter() {
      onMount(() => {
        log.push('counter mount')
      })

      return jsx('b', { children: 'h' })
    }
    const withB = (C: () => VNode) => (props: Props) => jsx(C, props)
    function Parent() {
      let current = 0
      x.subscribe((v) => {
        current = v
      })

      return jsx('div', { children: [String(current), jsx(withB(Counter), {})] })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    x.set(1)
    await tick()
    expect(root.textContent).toBe('1h')
    expect(log).toEqual(['counter mount'])
  })

  it('same-source components from a factory share the slot at one position (the one shared case)', async () => {
    const root = container()
    const log: string[] = []
    const flag = writable(false)
    const make = (label: number) => () => {
      onMount(() => {
        log.push(`mount ${label}`)
      })

      return jsx('b', { children: String(label) })
    }
    const M1 = make(1)
    const M2 = make(2)
    function Parent() {
      let f = false
      flag.subscribe((v) => {
        f = v
      })

      return jsx('div', { children: jsx(f ? M2 : M1, {}) })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    flag.set(true)
    await tick()
    expect(root.textContent).toBe('2')
    expect(log).toEqual(['mount 1'])
  })

  it('a parent rebuild that keeps the child runs neither onDestroy nor the onMount cleanup; removal runs each once', async () => {
    const root = container()
    const log: string[] = []
    const live = new Set<ReturnType<typeof setInterval>>()
    const xStore = writable(0)
    const shownStore = writable(true)
    function Child() {
      onMount(() => {
        // pyreon-lint-disable-next-line pyreon/no-raw-setinterval
        const id = setInterval(() => {}, 10_000)
        live.add(id)
        return () => {
          clearInterval(id)
          live.delete(id)
          log.push('mount cleanup')
        }
      })
      onDestroy(() => log.push('destroy'))

      return jsx('i', { children: 'c' })
    }
    function Parent() {
      let x = 0
      let shown = true
      xStore.subscribe((v) => {
        x = v
      })
      shownStore.subscribe((v) => {
        shown = v
      })

      return jsx('div', { children: [String(x), shown ? jsx(Child, {}) : jsx('s', {})] })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    expect(live.size).toBe(1)
    xStore.set(1)
    await tick()
    xStore.set(2)
    await tick()
    expect(root.textContent).toBe('2c')
    expect(log).toEqual([])
    expect(live.size).toBe(1)
    shownStore.set(false)
    await tick()
    expect(log).toEqual(['mount cleanup', 'destroy'])
    expect(live.size).toBe(0)
  })

  it('a child whose onMount and onDestroy write the parent state settles (the compat example apps hung)', async () => {
    const root = container()
    let parentRenders = 0
    const events = writable<string[]>([])
    const showStore = writable(true)
    type InnerProps = Props & { onEvent: (msg: string) => void }
    function Inner(props: Props) {
      const { onEvent } = props as InnerProps
      onMount(() => {
        onEvent('mounted')
      })
      onDestroy(() => {
        onEvent('destroyed')
      })

      return jsx('p', { children: 'alive' })
    }
    function Parent() {
      parentRenders++
      let list: string[] = []
      let show = true
      events.subscribe((v) => {
        list = v
      })
      showStore.subscribe((v) => {
        show = v
      })
      // Bounded, so the broken version fails on the count instead of hanging the run.
      const onEvent = (msg: string) => {
        if (parentRenders < 50) events.update((l) => [...l, msg])
      }

      return jsx('div', {
        children: [show ? jsx(Inner, { onEvent }) : jsx('s', {}), list.join(',')],
      })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    await tick()
    expect(root.textContent).toBe('alivemounted')
    expect(parentRenders).toBeLessThan(5)
    showStore.set(false)
    await tick()
    expect(root.textContent).toBe('mounted,destroyed')
    showStore.set(true)
    await tick()
    await tick()
    expect(root.textContent).toBe('alivemounted,destroyed,mounted')
    expect(parentRenders).toBeLessThan(10)
  })

  it('an onDestroy registered in a branch that no longer runs is kept; the rest run as their latest closure', async () => {
    const root = container()
    const log: string[] = []
    const onStore = writable(true)
    const shownStore = writable(true)
    let renders = 0
    function Child() {
      let on = true
      onStore.subscribe((v) => {
        on = v
      })
      const r = renders++
      if (on) onDestroy(() => log.push(`A${r}`))
      onDestroy(() => log.push(`B${r}`))

      return jsx('i', { children: String(r) })
    }
    function Parent() {
      let shown = true
      shownStore.subscribe((v) => {
        shown = v
      })

      return jsx('div', { children: shown ? jsx(Child, {}) : jsx('s', {}) })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    onStore.set(false)
    await tick()
    expect(root.textContent).toBe('1')
    expect(log).toEqual([])
    shownStore.set(false)
    await tick()
    expect(log).toEqual(['A0', 'B1'])
  })

  it('two same-source onDestroy callbacks are each replaced in order and each run once', async () => {
    const root = container()
    const log: string[] = []
    const nStore = writable(0)
    const shownStore = writable(true)
    function Child() {
      let n = 0
      nStore.subscribe((v) => {
        n = v
      })
      const track = (id: string) => onDestroy(() => log.push(id))
      track(`first@${n}`)
      track(`second@${n}`)

      return jsx('i', { children: String(n) })
    }
    function Parent() {
      let shown = true
      shownStore.subscribe((v) => {
        shown = v
      })

      return jsx('div', { children: shown ? jsx(Child, {}) : jsx('s', {}) })
    }
    mount(jsx(Parent, {}), root)
    nStore.set(1)
    await tick()
    nStore.set(2)
    await tick()
    expect(root.textContent).toBe('2')
    shownStore.set(false)
    await tick()
    expect(log).toEqual(['first@2', 'second@2'])
  })

  it('a store subscription in a kept child still re-renders it after a parent rebuild', async () => {
    const root = container()
    const xStore = writable(0)
    const value = writable('a')
    function Child() {
      let v = ''
      value.subscribe((next) => {
        v = next
      })

      return jsx('i', { children: v })
    }
    function Parent() {
      let x = 0
      xStore.subscribe((next) => {
        x = next
      })

      return jsx('div', { children: [String(x), jsx(Child, {})] })
    }
    mount(jsx(Parent, {}), root)
    xStore.set(1)
    await tick()
    value.set('b')
    await tick()
    expect(root.textContent).toBe('1b')
  })

  // A child the parent created (called `jsx()` for) but never mounted holds no
  // claim: the mount it replaced is removed, and its onDestroy runs once.
  it('a child hidden by <Show> is destroyed once; unmounting afterwards runs nothing more', async () => {
    const root = container()
    let destroyed = 0
    const sStore = writable(0)
    function Child() {
      onDestroy(() => {
        destroyed++
      })

      return jsx('i', { children: 'c' })
    }
    function Parent() {
      let s = 0
      sStore.subscribe((v) => {
        s = v
      })

      return jsx(Show, { when: s !== 9, children: jsx(Child, {}) })
    }
    const dispose = mount(jsx(Parent, {}), root)
    await tick()
    sStore.set(9)
    await tick()
    expect(root.textContent).toBe('')
    dispose()
    await tick()
    expect(destroyed).toBe(1)
  })

  it('tabs: the tab switched away from and the last one shown are each destroyed once', async () => {
    const root = container()
    const log: string[] = []
    const iStore = writable(0)
    function A() {
      onDestroy(() => log.push('A'))
      return jsx('i', { children: 'a' })
    }
    function B() {
      onDestroy(() => log.push('B'))
      return jsx('i', { children: 'b' })
    }
    function Tabs() {
      let i = 0
      iStore.subscribe((v) => {
        i = v
      })
      const panes = [jsx(A, {}), jsx(B, {})]

      return jsx('div', { children: panes[i] })
    }
    const dispose = mount(jsx(Tabs, {}), root)
    await tick()
    iStore.set(1)
    await tick()
    expect(root.textContent).toBe('b')
    expect(log).toEqual(['A'])
    dispose()
    await tick()
    expect(log).toEqual(['A', 'B'])
  })

  it('a parent re-render that throws after creating the child: the boundary shows its fallback and the child is gone once', async () => {
    const root = container()
    let destroyed = 0
    const boomStore = writable(false)
    function Child() {
      onDestroy(() => {
        destroyed++
      })

      return jsx('i', { children: 'c' })
    }
    function Parent() {
      let boom = false
      boomStore.subscribe((v) => {
        boom = v
      })
      const child = jsx(Child, {})
      if (boom) throw new Error('boom')

      return jsx('div', { children: child })
    }
    const dispose = mount(
      jsx(ErrorBoundary, {
        fallback: () => jsx('b', { children: 'error' }),
        children: jsx(Parent, {}),
      }),
      root,
    )
    await tick()
    boomStore.set(true)
    await tick()
    // The error of a later run reaches the boundary too, which removes what the first run showed.
    expect(root.textContent).toBe('error')
    expect(destroyed).toBe(1)
    dispose()
    await tick()
    expect(destroyed).toBe(1)
  })
  it('a child re-shown by <Show> after its removal starts fresh: new state, onMount again', async () => {
    // The parent renders once; <Show> mounts the same child vnode again. The
    // instance was removed in between, so it must not keep its old state.
    const root = container()
    const on = signal(true)
    const log: string[] = []
    const nStore = writable(0)
    let renders = 0
    function Child() {
      let n = 0
      nStore.subscribe((v) => {
        n = v
      })
      const r = renders++
      onMount(() => {
        log.push(`mount${r}`)
      })
      onDestroy(() => log.push('destroy'))

      return jsx('i', { children: String(n) })
    }
    function Parent() {
      return jsx(Show, { when: () => on(), children: jsx(Child, {}) })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    nStore.set(1)
    await tick()
    expect(root.textContent).toBe('1')
    on.set(false)
    await tick()
    expect(log).toEqual(['mount0', 'destroy'])
    on.set(true)
    await tick()
    // a fresh instance: its onMount runs again (from a new render)
    expect(log.length).toBe(3)
    expect(log[2]).toMatch(/^mount/)
    expect(root.textContent).toBe('1')
  })
})
