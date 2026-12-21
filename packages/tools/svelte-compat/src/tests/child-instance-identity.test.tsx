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
})

