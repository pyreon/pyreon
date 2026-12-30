/**
 * A component of the React and Vue layers runs its body again when its state changes, and calls `onBeforeRouteLeave` anew.
 * Its registration lasts, so a navigation asks each hook of the page once, and never leaves one out.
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
  /**
   * `runs`: the hooks of each run. `form` is one of a component inside the page; `x` and `y` come from a hook of the app's own,
   * so their functions have one text.
   */
  function open(runs: string[][], onAsk: (hook: string) => void = () => {}) {
    const asked: string[] = []
    const ask = async (hook: string): Promise<undefined> => {
      asked.push(hook)
      onAsk(hook)
      await wait()
    }
    const useOwn = (hook: string) => onBeforeRouteLeave(() => ask(hook))
    const hooks: Record<string, () => void> = {
      a: () => onBeforeRouteLeave(() => ask('a')),
      b: () => onBeforeRouteLeave(() => ask('b')),
      c: () => onBeforeRouteLeave(() => ask('c')),
      x: () => useOwn('x'),
      y: () => useOwn('y'),
    }
    const Form = nativeCompat(() => {
      onBeforeRouteLeave(() => ask('form'))

      return 'form'
    })
    const { Page, change } = layers[name]!((run) => {
      const names = runs[run]!
      for (const hook of names) hooks[hook]?.()

      return h('p', null, `run ${run} `, names.includes('form') ? h(Form, null) : null)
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
    ['whose next run has one hook more before it is asked by that one', [['a'], ['b', 'a']], ['a', 'b']],
    ['whose next run has another hook is asked by that one', [['a'], ['b']], ['a', 'b']],
    ['whose own hook is there twice is not asked twice', [['x', 'y'], ['x', 'y']], ['x', 'y']],
    ['whose own hook comes a second time is asked by both, because nobody knows which is new', [['x'], ['y', 'x']], ['x', 'y', 'x']],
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

  it('shows another component of the same kind while the next page loads, and that one is asked', async () => {
    const asked: string[] = []
    const Step = nativeCompat((props: { nth: number }) => {
      onBeforeRouteLeave(() => void asked.push(`step ${props.nth}`))

      return `step ${props.nth}`
    })
    const { Page, change } = layers[name]!((run) => h('p', null, h(Step, { key: run, nth: run })))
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
    const end = router.push('/slow')
    await wait()
    change()
    await vi.waitFor(() => expect(el.textContent).toBe('step 1'))
    answer(1)
    expect(await end).toBe('committed')
    expect(asked).toEqual(['step 0', 'step 1'])
    unmount()
    router.destroy()
  })

  it('asks with the function of the run that is on the page', async () => {
    const seen: number[] = []
    const { Page, change } = layers[name]!((run) => {
      onBeforeRouteLeave(() => void seen.push(run))

      return `run ${run}`
    })
    const router = createRouter({ url: '/', mode: 'memory', routes: [{ path: '/', component: Page }, { path: '/b', component: () => 'b' }] })
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    change()
    await vi.waitFor(() => expect(el.textContent).toBe('run 1'))
    expect(await router.push('/b')).toBe('committed')
    expect(seen).toEqual([1])
    unmount()
    router.destroy()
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
