/** What React has besides hooks and classes. The expected values are what React 19.3.1 does. */
import { describe, expect, it } from 'vitest'
import type { CompatLayer } from './layer'
import { type Setter, stage } from './stage'

export function apiCases(layer: CompatLayer): void {
  const { act, flushSync, h, root, startTransition, StrictMode, unstable_batchedUpdates, useState } = layer
  const { page, html } = stage(layer)

  /** Shows a component with two numbers and gives back their setters. */
  const numbers = async () => {
    const app = { a: null as unknown as Setter<number>, b: null as unknown as Setter<number>, bodies: 0 }
    const App = () => {
      const [a, setA] = useState(0)
      const [b, setB] = useState(0)
      Object.assign(app, { a: setA, b: setB, bodies: app.bodies + 1 })

      return h('i', null, `${a} ${b}`)
    }
    await act(() => root(page.el).render(h(App)))

    return app
  }

  describe('updates', () => {
    it('flushSync has the change on the page when it returns', async () => {
      const app = await numbers()

      expect(flushSync(() => {
        app.a(1)

        return 'the result'
      })).toBe('the result')
      expect(html()).toBe('<i>1 0</i>')
    })

    it('unstable_batchedUpdates makes one update of two, and hands its argument and result on', async () => {
      const app = await numbers()

      await act(() => {
        expect(unstable_batchedUpdates((n: number) => {
          app.a(n)
          app.b(n)

          return n * 2
        }, 21)).toBe(42)
      })
      expect([html(), app.bodies]).toEqual(['<i>21 21</i>', 2])
    })

    it('startTransition runs its function at once and returns nothing', async () => {
      const app = await numbers()

      await act(() => expect(startTransition(() => app.a(1))).toBeUndefined())
      expect(html()).toBe('<i>1 0</i>')
    })
  })

  it('StrictMode shows its children', async () => {
    await act(() => root(page.el).render(h(StrictMode, null, h('i', null, 'a'), 'b')))
    expect(html()).toBe('<i>a</i>b')
  })
}
