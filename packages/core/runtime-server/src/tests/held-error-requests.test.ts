/**
 * Two concurrent requests, one of which throws mid-render through a flush that
 * holds an error: the error stays in its own request. Held errors are reported
 * by the flush that held them (even when the drain itself throws), so nothing
 * is left in module state for the other request's next write.
 */
import { h } from '@pyreon/core'
import { computed, effect, renderEffect, signal } from '@pyreon/reactivity'
import { renderToString } from '../index'

const pause = () => new Promise((r) => setTimeout(r, 0))

describe('a request that throws mid-render leaves nothing for a concurrent one', () => {
  it('request A fails with its own error; request B renders and writes cleanly', async () => {
    const A = async () => {
      await pause()
      // A flush that holds a binding's error and whose drain then throws.
      const s = signal(0)
      const t = signal(0)
      const c = computed(() => t(), {
        equals: (x: number, y: number) => {
          if (y === 1) throw new Error('A: equals threw')

          return x === y
        },
      })
      effect(() => {
        c()
      })
      renderEffect(() => {
        if (s() === 1) throw new Error('A: binding threw')
      })
      effect(() => {
        if (s() === 1) t.set(1)
      })
      s.set(1)

      return h('p', null, 'never')
    }
    const B = async () => {
      await pause()
      await pause()
      const n = signal(0)
      let seen = -1
      renderEffect(() => {
        seen = n()
      })
      n.set(7)

      return h('p', null, `B ${seen}`)
    }
    const [a, b] = await Promise.allSettled([renderToString(h(A as never, null)), renderToString(h(B as never, null))])
    expect(a.status).toBe('rejected')
    expect(String((a as PromiseRejectedResult).reason)).toContain('A: binding threw')
    expect(b.status).toBe('fulfilled')
    expect((b as PromiseFulfilledResult<string>).value).toContain('B 7')
    // And a later, unrelated write in either "request" is clean.
    const u = signal(0)
    renderEffect(() => {
      u()
    })
    expect(() => u.set(1)).not.toThrow()
  })
})
