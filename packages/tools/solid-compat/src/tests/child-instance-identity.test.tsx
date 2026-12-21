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
import type { Props } from '@pyreon/core'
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
})
