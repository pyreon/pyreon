/**
 * A component of the React and Vue layers runs its body again when its state changes, and registers its `onBeforeRouteLeave` anew.
 * The new one stands in for the one that was asked, so a navigation asks each hook of the page once.
 */
import { h, nativeCompat, onUnmount, type VNodeChild } from '@pyreon/core'
import { _compatRuns } from '@pyreon/core/compat'
import { runUntracked, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { useState, wrapComponent } from '@pyreon/runtime-dom/compat'
import { createRouter, onBeforeRouteLeave, RouterProvider, RouterView } from '../index'

const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))

/** A component that runs `body` with the number of the run, and what starts the next run. */
type Layer = (body: (run: number) => VNodeChild) => { Page: () => VNodeChild; change: () => void }

const layers: Record<string, Layer> = {
  React: (body) => {
    let change = (): void => {}
    const Page = wrapComponent(() => {
      const [n, set] = useState(0)
      change = () => set(n + 1)

      return body(n)
    }) as unknown as () => VNodeChild

    return { Page, change: () => change() }
  },
  // Solid and Svelte run a body in the same way.
  Vue: (body) => {
    const n = signal(0)
    const Page = nativeCompat(() => {
      const instance = { unmounted: false, unmountCallbacks: [] as (() => void)[] }
      onUnmount(() => {
        for (const end of instance.unmountCallbacks) end()
      })
      const start = _compatRuns(instance, Page, () => runUntracked(() => body(n.peek())))

      return () => {
        n()

        return start().show()
      }
    }) as () => VNodeChild

    return { Page, change: () => n.update((last) => last + 1) }
  },
}

describe.each(Object.keys(layers))('a component of the %s layer', (name) => {
  /** `runs`: the hooks of each run. `form` is one of a component inside the page. */
  function open(runs: string[][], onAsk: (hook: string) => void = () => {}) {
    const asked: string[] = []
    const ask = (hook: string) =>
      onBeforeRouteLeave(async () => {
        asked.push(hook)
        onAsk(hook)
        await wait()
      })
    const Form = nativeCompat(() => {
      ask('form')

      return 'form'
    })
    const { Page, change } = layers[name]!((run) => {
      const hooks = runs[run]!
      for (const hook of hooks) if (hook !== 'form') ask(hook)

      return h('p', null, `run ${run} `, hooks.includes('form') ? h(Form, null) : null)
    })
    let answer!: (data: number) => void
    const router = createRouter({
      url: '/',
      mode: 'memory',
      routes: [
        { path: '/', component: Page },
        { path: '/slow', component: () => 'slow', loader: () => new Promise<number>((resolve) => (answer = resolve)) },
      ],
    })
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)

    return { router, el, asked, change, answer: () => answer(1), close: () => (unmount(), router.destroy()) }
  }

  it.each([
    ['that runs again is not asked twice', [['a', 'b'], ['a', 'b']], ['a', 'b']],
    ['that opens a form is not asked twice, and the form is asked', [['a'], ['a', 'form']], ['a', 'form']],
    ['whose next run has one hook more is asked by that one', [['a'], ['a', 'b']], ['a', 'b']],
  ])('%s, while the next page loads', async (_what, runs, expected) => {
    const { router, el, asked, change, answer, close } = open(runs)
    const end = router.push('/slow')
    await vi.waitFor(() => expect(asked).toEqual(runs[0]))
    await wait()
    change()
    await vi.waitFor(() => expect(el.textContent).toContain('run 1'))
    answer()
    expect(await end).toBe('committed')
    expect(asked).toEqual(expected)
    close()
  })

  it('that runs again with each question is asked by every hook once', async () => {
    const page = open([['a'], ['a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c']], () => page.change())
    const end = page.router.push('/slow')
    await vi.waitFor(() => expect(page.asked).toEqual(['a', 'b', 'c']))
    await wait()
    page.answer()
    expect(await end).toBe('committed')
    expect(page.asked).toEqual(['a', 'b', 'c'])
    page.close()
  })
})
