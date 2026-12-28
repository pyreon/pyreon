/** `onMount` runs with the component as its owner, as in Solid: what it starts ends with the component (#5435). */
import { createEffect, createMemo, createSignal, onCleanup, onMount, render } from '../index'
import { jsx } from '../jsx-runtime'

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 2))

/** Mounts a component that calls `onMount(fn)`, and returns how to remove it. */
async function mounted(fn: () => (() => void) | void) {
  const remove = render(() => {
    const Page = () => {
      onMount(fn)

      return jsx('p', { children: 'page' })
    }

    return jsx(Page, {})
  }, document.createElement('div'))
  await later()

  return remove
}

describe('onMount', () => {
  it('runs its cleanups when the component is removed, each once', async () => {
    const lines: string[] = []
    const remove = await mounted(() => {
      lines.push('mounted')
      onCleanup(() => lines.push('onCleanup'))

      return () => lines.push('returned')
    })

    expect(lines).toEqual(['mounted'])
    remove()
    expect([...lines].sort()).toEqual(['mounted', 'onCleanup', 'returned'])
  })

  it('ends the effects and memos it made', async () => {
    const [n, setN] = createSignal(0)
    const effect = vi.fn(() => void n())
    const memo = vi.fn(() => n())
    const remove = await mounted(() => {
      createEffect(effect)
      createMemo(memo)
    })
    setN(1)
    expect([effect.mock.calls.length, memo.mock.calls.length]).toEqual([2, 2])

    remove()
    setN(2)
    expect([effect.mock.calls.length, memo.mock.calls.length]).toEqual([2, 2])
  })

  it('ends with a component that its parent takes out', async () => {
    const ended = vi.fn()
    let takeOut = () => {}
    const Clock = () => {
      onMount(() => {
        onCleanup(ended)
      })

      return jsx('p', { children: 'on' })
    }
    const Page = () => {
      const [on, setOn] = createSignal(true)
      takeOut = () => setOn(false)

      return jsx('div', { children: on() ? jsx(Clock, {}) : 'gone' })
    }
    const host = document.createElement('div')
    const remove = render(() => jsx(Page, {}), host)
    await later()
    expect(ended).not.toHaveBeenCalled()

    takeOut()
    await later()
    expect(host.textContent).toBe('gone')
    expect(ended).toHaveBeenCalledTimes(1)
    remove()
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it('runs once and keeps its cleanup when the component renders again', async () => {
    const mountedOnce = vi.fn()
    const ended = vi.fn()
    let again = () => {}
    const Page = () => {
      const [n, setN] = createSignal(0)
      again = () => setN(n() + 1)
      onMount(() => {
        mountedOnce()
        onCleanup(ended)
      })

      return jsx('p', { children: n() })
    }
    const host = document.createElement('div')
    const remove = render(() => jsx(Page, {}), host)
    await later()
    again()
    await later()

    expect(host.textContent).toBe('1')
    expect([mountedOnce.mock.calls.length, ended.mock.calls.length]).toEqual([1, 0])
    remove()
    expect(ended).toHaveBeenCalledTimes(1)
  })
})
