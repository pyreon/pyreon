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
import { createSignal, onCleanup } from '../index'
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

  it('onCleanup runs on each parent rebuild and once more when the child is removed', async () => {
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
    expect(cleanups).toBe(2)
    hide()
    await tick()
    expect(cleanups).toBe(3)
  })

  it('each render registers its own onCleanup: a conditional one does not leave a stale slot', async () => {
    const root = container()
    const log: string[] = []
    let turnOff!: () => void
    let hide!: () => void
    function Child(props: Props) {
      if (props.on) onCleanup(() => log.push('A'))
      onCleanup(() => log.push('B'))

      return jsx('i', { children: 'c' })
    }
    function Parent() {
      const [on, setOn] = createSignal(true)
      const [shown, setShown] = createSignal(true)
      turnOff = () => setOn(false)
      hide = () => setShown(false)

      return jsx('div', { children: shown() ? jsx(Child, { on: on() }) : jsx('s', {}) })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    turnOff()
    await tick()
    // the first render registered A and B; its teardown runs both
    expect(log).toEqual(['A', 'B'])
    hide()
    await tick()
    // the second render registered only B
    expect(log).toEqual(['A', 'B', 'B'])
  })

  it('onCleanup clears what its own render created: one live interval between rebuilds, none after removal', async () => {
    const root = container()
    const live = new Set<ReturnType<typeof setInterval>>()
    let rebuild!: () => void
    let hide!: () => void
    function Child() {
      // The shape under test: a resource made in the component body, released by its cleanup.
      // pyreon-lint-disable-next-line pyreon/no-raw-setinterval
      const id = setInterval(() => {}, 10_000)
      live.add(id)
      onCleanup(() => {
        clearInterval(id)
        live.delete(id)
      })

      return jsx('i', { children: 'c' })
    }
    function Parent() {
      const [x, setX] = createSignal(0)
      const [shown, setShown] = createSignal(true)
      rebuild = () => setX(x() + 1)
      hide = () => setShown(false)

      return jsx('div', { children: [String(x()), shown() ? jsx(Child, {}) : jsx('s', {})] })
    }
    mount(jsx(Parent, {}), root)
    await tick()
    expect(live.size).toBe(1)
    for (let i = 0; i < 3; i++) {
      rebuild()
      await tick()
      expect(live.size).toBe(1)
    }
    hide()
    await tick()
    expect(live.size).toBe(0)
  })
})

