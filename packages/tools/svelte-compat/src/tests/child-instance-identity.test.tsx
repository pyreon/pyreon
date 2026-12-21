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
import type { Props } from '@pyreon/core'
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
})
