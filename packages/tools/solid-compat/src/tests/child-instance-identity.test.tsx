/**
 * A preserved child slot belongs to one component and one key (#5249).
 *
 * The wrapper keeps a child's hooks across a parent re-render by storing the
 * child's instance in the parent's hooks, at the position of the `jsx()` call.
 * Position alone is not identity: `f() ? jsx(B, {}) : jsx(A, {})` renders B at
 * A's position, and reusing A's instance handed B A's signals. A different
 * component, or the same component with a different key, must start fresh,
 * and the instance it replaces must unmount (its cleanups run once).
 */
import type { Props, VNode } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { createEffect, createSignal, ErrorBoundary, onCleanup, onMount, Show } from '../index'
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

describe('solid-compat child instance identity', () => {
  it('a different component at the same position starts from its own state', async () => {
    const root = container()
    const log: string[] = []
    let flip!: () => void
    let bumpA!: () => void
    function A() {
      const [a, setA] = createSignal(1)
      bumpA = () => setA(a() + 1)
      onCleanup(() => log.push('A cleanup'))

      return jsx('b', { children: `A${a()}` })
    }
    function B() {
      const [b] = createSignal('fresh')
      onCleanup(() => log.push('B cleanup'))
      return jsx('b', { children: `B:${String(b())}` })
    }
    function Parent() {
      const [f, setF] = createSignal(false)
      flip = () => setF(!f())
      return jsx('div', { children: f() ? jsx(B, {}) : jsx(A, {}) })
    }
    mount(jsx(Parent, {}), root)
    bumpA()
    await tick()
    expect(root.textContent).toBe('A2')

    flip()
    await tick()
    expect(root.textContent).toBe('B:fresh')
    expect(log).toEqual(['A cleanup'])

    flip()
    await tick()
    expect(root.textContent).toBe('A1')
    expect(log).toEqual(['A cleanup', 'B cleanup'])
  })

  it('the same component with a different key starts fresh', async () => {
    const root = container()
    const log: string[] = []
    let next!: () => void
    let bump!: () => void
    function Item(props: Props) {
      const [n, setN] = createSignal(0)
      bump = () => setN(n() + 1)
      onCleanup(() => log.push(`cleanup ${String(props.id)}`))

      return jsx('b', { children: `${String(props.id)}:${n()}` })
    }
    function Parent() {
      const [id, setId] = createSignal('x')
      next = () => setId('y')
      return jsx('div', { children: jsx(Item, { id: id() }, id()) })
    }
    mount(jsx(Parent, {}), root)
    bump()
    await tick()
    expect(root.textContent).toBe('x:1')

    next()
    await tick()
    expect(root.textContent).toBe('y:0')
    expect(log).toEqual(['cleanup x'])
  })

  it('the same component with the same key keeps its state, as before', async () => {
    const root = container()
    let bumpParent!: () => void
    let bumpChild!: () => void
    function Child() {
      const [c, setC] = createSignal(100)
      bumpChild = () => setC(c() + 1)
      return jsx('i', { children: String(c()) })
    }
    function Parent() {
      const [n, setN] = createSignal(0)
      bumpParent = () => setN(n() + 1)
      return jsx('div', { children: [String(n()), jsx(Child, {})] })
    }
    mount(jsx(Parent, {}), root)
    bumpChild()
    await tick()
    bumpParent()
    await tick()
    expect(root.textContent).toBe('1101')
  })

  it('a component defined inside the parent body keeps its state across parent re-renders', async () => {
    const root = container()
    let sx!: (v: number) => void
    let bumpRow!: () => void
    function Parent() {
      const [x, setX] = createSignal(0)
      sx = setX
      const Row = () => {
        const [n, setN] = createSignal(0)
        bumpRow = () => setN(n() + 1)

        return jsx('b', { children: `row:${n()}` })
      }

      return jsx('div', { children: [String(x()), jsx(Row, {})] })
    }
    mount(jsx(Parent, {}), root)
    bumpRow()
    await tick()
    bumpRow()
    await tick()
    sx(1)
    await tick()
    expect(root.textContent).toBe('1row:2')
  })

  it('a HOC applied during render keeps the wrapped component state', async () => {
    const root = container()
    let sx!: (v: number) => void
    let bump!: () => void
    function Counter() {
      const [n, setN] = createSignal(0)
      bump = () => setN(n() + 1)

      return jsx('b', { children: `h:${n()}` })
    }
    const withB = (C: () => VNode) => (props: Props) => jsx(C, props)
    function Parent() {
      const [x, setX] = createSignal(0)
      sx = setX

      return jsx('div', { children: [String(x()), jsx(withB(Counter), {})] })
    }
    mount(jsx(Parent, {}), root)
    bump()
    await tick()
    sx(1)
    await tick()
    expect(root.textContent).toBe('1h:1')
  })

  it('same-source components from a factory share the slot at one position (the one shared case)', async () => {
    const root = container()
    let flip!: () => void
    let bump!: () => void
    const make = (label: number) => () => {
      const [n, setN] = createSignal(0)
      bump = () => setN(n() + 1)

      return jsx('b', { children: `${label}:${n()}` })
    }
    const M1 = make(1)
    const M2 = make(2)
    function Parent() {
      const [f, setF] = createSignal(false)
      flip = () => setF(!f())

      return jsx('div', { children: jsx(f() ? M2 : M1, {}) })
    }
    mount(jsx(Parent, {}), root)
    bump()
    await tick()
    flip()
    await tick()
    expect(root.textContent).toBe('2:1')
  })

  it('a parent rebuild that keeps the child does not run its onCleanup; removal runs it once', async () => {
    const root = container()
    let cleanups = 0
    let sx!: (v: number) => void
    let hide!: () => void
    function Child() {
      onCleanup(() => {
        cleanups++
      })

      return jsx('i', { children: 'c' })
    }
    function Parent() {
      const [x, setX] = createSignal(0)
      const [shown, setShown] = createSignal(true)
      sx = setX
      hide = () => setShown(false)

      return jsx('div', { children: [String(x()), shown() ? jsx(Child, {}) : jsx('s', {})] })
    }
    mount(jsx(Parent, {}), root)
    sx(1)
    await tick()
    sx(2)
    await tick()
    expect(root.textContent).toBe('2c')
    expect(cleanups).toBe(0)
    hide()
    await tick()
    expect(cleanups).toBe(1)
  })

  it('a child whose onMount and onCleanup write the parent state settles (the solid-compat example app hung)', async () => {
    // The LifecycleDemo shape: the child reports its lifecycle to the parent,
    // whose state change re-renders the parent. A cleanup run by that rebuild
    // wrote the parent state again, which rebuilt it again: an endless loop.
    const root = container()
    let parentRenders = 0
    let toggle!: () => void
    type InnerProps = Props & { onEvent: (msg: string) => void }
    function Inner(props: Props) {
      const { onEvent } = props as InnerProps
      onMount(() => {
        onEvent('mounted')
      })
      onCleanup(() => {
        onEvent('cleaned up')
      })

      return jsx('p', { children: 'alive' })
    }
    function Parent() {
      parentRenders++
      const [show, setShow] = createSignal(true)
      const [events, setEvents] = createSignal<string[]>([])
      toggle = () => setShow(!show())
      // Bounded, so the broken version fails on the count instead of hanging the run.
      const onEvent = (msg: string) => {
        if (parentRenders < 50) setEvents([...events(), msg])
      }

      return jsx('div', {
        children: [show() ? jsx(Inner, { onEvent }) : jsx('s', {}), events().join(',')],
      })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    await tick()
    expect(root.textContent).toBe('alivemounted')
    expect(parentRenders).toBeLessThan(5)
    toggle()
    await tick()
    expect(root.textContent).toBe('mounted,cleaned up')
    toggle()
    await tick()
    await tick()
    expect(root.textContent).toBe('alivemounted,cleaned up,mounted')
    expect(parentRenders).toBeLessThan(10)
  })

  it('a cleanup registered in a branch that no longer runs is kept; the rest run as their latest closure', async () => {
    const root = container()
    const log: string[] = []
    let turnOff!: () => void
    let hide!: () => void
    function Child() {
      const [on, setOn] = createSignal(true)
      const [renders, setRenders] = createSignal(0)
      turnOff = () => {
        setOn(false)
        setRenders(renders() + 1)
      }
      const r = renders()
      if (on()) onCleanup(() => log.push(`A${r}`))
      onCleanup(() => log.push(`B${r}`))

      return jsx('i', { children: String(r) })
    }
    function Parent() {
      const [shown, setShown] = createSignal(true)
      hide = () => setShown(false)

      return jsx('div', { children: shown() ? jsx(Child, {}) : jsx('s', {}) })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    turnOff()
    await tick()
    expect(root.textContent).toBe('1')
    expect(log).toEqual([])
    hide()
    await tick()
    // A from the first render (its branch no longer runs), B from the latest render; each once
    expect(log).toEqual(['A0', 'B1'])
  })

  it('two same-source cleanups are each replaced in order and each run once', async () => {
    const root = container()
    const log: string[] = []
    let bump!: () => void
    let hide!: () => void
    function Child() {
      const [n, setN] = createSignal(0)
      bump = () => setN(n() + 1)
      const track = (id: string) => onCleanup(() => log.push(id))
      track(`first@${n()}`)
      track(`second@${n()}`)

      return jsx('i', { children: String(n()) })
    }
    function Parent() {
      const [shown, setShown] = createSignal(true)
      hide = () => setShown(false)

      return jsx('div', { children: shown() ? jsx(Child, {}) : jsx('s', {}) })
    }
    mount(jsx(Parent, {}), root)
    bump()
    await tick()
    bump()
    await tick()
    expect(root.textContent).toBe('2')
    hide()
    await tick()
    expect(log).toEqual(['first@2', 'second@2'])
  })

  it('a createEffect in a kept child keeps running after a parent rebuild', async () => {
    const root = container()
    const [source, setSource] = createSignal(0)
    const seen: number[] = []
    let rebuild!: () => void
    function Child() {
      createEffect(() => {
        seen.push(source())
      })

      return jsx('i', { children: 'c' })
    }
    function Parent() {
      const [x, setX] = createSignal(0)
      rebuild = () => setX(x() + 1)

      return jsx('div', { children: [String(x()), jsx(Child, {})] })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    rebuild()
    await tick()
    setSource(1)
    await tick()
    expect(seen).toEqual([0, 1])
  })

  // A child the parent created (called `jsx()` for) but never mounted holds no
  // claim: the mount it replaced is removed, and its cleanup runs once.
  it('a child hidden by <Show> is cleaned up once; unmounting afterwards runs nothing more', async () => {
    const root = container()
    let cleanups = 0
    let hide!: () => void
    function Child() {
      onCleanup(() => {
        cleanups++
      })

      return jsx('i', { children: 'c' })
    }
    function Parent() {
      const [s, setS] = createSignal(0)
      hide = () => setS(9)

      return jsx(Show, { when: s() !== 9, children: jsx(Child, {}) })
    }
    const dispose = mount(jsx(Parent, {}), root)
    await tick()
    hide()
    await tick()
    expect(root.textContent).toBe('')
    dispose()
    await tick()
    expect(cleanups).toBe(1)
  })

  it('tabs: the tab switched away from and the last one shown are each cleaned up once', async () => {
    const root = container()
    const log: string[] = []
    let select!: (i: number) => void
    function A() {
      onCleanup(() => log.push('A'))
      return jsx('i', { children: 'a' })
    }
    function B() {
      onCleanup(() => log.push('B'))
      return jsx('i', { children: 'b' })
    }
    function Tabs() {
      const [i, setI] = createSignal(0)
      select = setI
      const panes = [jsx(A, {}), jsx(B, {})]

      return jsx('div', { children: panes[i()] })
    }
    const dispose = mount(jsx(Tabs, {}), root)
    await tick()
    select(1)
    await tick()
    expect(root.textContent).toBe('b')
    expect(log).toEqual(['A'])
    dispose()
    await tick()
    expect(log).toEqual(['A', 'B'])
  })

  it.each([
    // The boundary replaces what threw, as in Solid.
    { name: 'below an ErrorBoundary', caught: true, shows: 'boom', cleaned: 1 },
    // Nobody takes the error: what the first render mounted stays.
    { name: 'without one', caught: false, shows: 'c', cleaned: 0 },
  ])('a parent re-render that throws after creating the child cleans the child up once, $name', async (given) => {
    const error = spyOnErrors()
    const root = container()
    let cleanups = 0
    let explode!: () => void
    function Child() {
      onCleanup(() => {
        cleanups++
      })

      return jsx('i', { children: 'c' })
    }
    function Parent() {
      const [boom, setBoom] = createSignal(false)
      explode = () => setBoom(true)
      const child = jsx(Child, {})
      if (boom()) throw new Error('boom')

      return jsx('div', { children: child })
    }
    const page = jsx(Parent, {})
    const fallback = (err: unknown) => jsx('b', { children: (err as Error).message })
    const dispose = mount(given.caught ? jsx(ErrorBoundary, { fallback, children: page }) : page, root)
    await tick()
    explode()
    await tick()
    expect(root.textContent).toBe(given.shows)
    expect(cleanups).toBe(given.cleaned)
    expect(error).toHaveBeenCalledTimes(given.caught ? 0 : 1)
    dispose()
    await tick()
    expect(cleanups).toBe(1)
    error.mockRestore()
  })

  it('a child re-shown by <Show> after its removal starts fresh: new state, onMount again', async () => {
    // The parent renders once; <Show> mounts the same child vnode again. The
    // instance was removed in between, so it must not keep its old state.
    const root = container()
    const [on, setOn] = createSignal(true)
    const log: string[] = []
    let bump!: () => void
    function Child() {
      const [n, setN] = createSignal(0)
      bump = () => setN(n() + 1)
      onMount(() => {
        log.push('mount')
      })
      onCleanup(() => log.push('cleanup'))

      return jsx('i', { children: String(n()) })
    }
    function Parent() {
      return jsx(Show, { when: () => on(), children: jsx(Child, {}) })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    bump()
    await tick()
    expect(root.textContent).toBe('1')
    setOn(false)
    await tick()
    expect(log).toEqual(['mount', 'cleanup'])
    setOn(true)
    await tick()
    expect(root.textContent).toBe('0')
    expect(log).toEqual(['mount', 'cleanup', 'mount'])
    bump()
    await tick()
    expect(root.textContent).toBe('1')
  })
})
