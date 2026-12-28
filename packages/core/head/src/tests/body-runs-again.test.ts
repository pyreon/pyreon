/**
 * The body of a React or Preact component runs again with every state change, and calls `useHead()` again. A layout around a page
 * does so while the page does not. What the page says goes on winning.
 */
import { h, nativeCompat, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { useState, wrapComponent } from '@pyreon/runtime-dom/compat'
import { createHeadContext, type UseHeadInput } from '../context'
import { HeadProvider } from '../provider'
import { useHead } from '../use-head'

const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))

const head = (name: string): UseHeadInput => ({
  title: name,
  titleTemplate: `%s | ${name}`,
  meta: [{ name: 'description', content: name }],
  htmlAttrs: { lang: name },
  bodyAttrs: { 'data-of': name },
})

const shown = (): (string | null | undefined)[] => [
  document.title,
  document.head.querySelector('meta[name=description]')?.getAttribute('content'),
  document.documentElement.getAttribute('lang'),
  document.body.getAttribute('data-of'),
]

const of = (name: string): string[] => [`${name} | ${name}`, name, name, name]

const forms = {
  'an object': (name: string) => useHead(head(name)),
  'a function': (name: string) => useHead(() => head(name)),
}

describe.each(Object.entries(forms))('useHead() with %s in a body that runs again', (_, use) => {
  let change = (): void => {}
  let open = (_page: boolean): void => {}
  let runs = 0
  let pages = 0

  const Page = (): VNodeChild => {
    pages++
    useState(0)
    use('page')

    return h('i', null)
  }
  const PyreonPage = nativeCompat(() => {
    pages++
    use('page')

    return h('i', null)
  })
  const byState = (): number => {
    const [n, set] = useState(0)
    change = () => set(n + 1)

    return n
  }
  const ticks = signal(0)
  const bySignal = (): number => {
    change = () => ticks.set(ticks.peek() + 1)

    return ticks()
  }

  /** The page is made outside of the layout, as a router does: it does not run again with it. */
  function start(type: Function, count: () => number): () => void {
    runs = pages = 0
    const Layout = ({ children }: { children?: VNodeChild }): VNodeChild => {
      runs++
      const [page, setPage] = useState(true)
      open = setPage
      use('layout')

      return h('p', { title: String(count()) }, page && children)
    }

    return mount(h(HeadProvider, null, h(wrapComponent(Layout), null, h(wrapComponent(type), null))), document.createElement('div'))
  }

  it.each([
    ['a state', 'a page of the layer', byState, Page],
    ['a state', 'a page of Pyreon', byState, PyreonPage],
    ['a signal', 'a page of the layer', bySignal, Page],
    ['a signal', 'a page of Pyreon', bySignal, PyreonPage],
  ])('%s of the layout changes: %s keeps the head', async (_by, _page, count, type) => {
    const stop = start(type, count)
    await wait()
    expect(shown()).toEqual(of('page'))
    for (let i = 0; i < 3; i++) {
      change()
      await wait()
      expect(shown()).toEqual(of('page'))
    }
    expect([runs, pages]).toEqual([4, 1])
    // The page goes: the layout has the head, with what its last run said.
    open(false)
    await wait()
    expect(shown()).toEqual(of('layout'))
    open(true)
    await wait()
    expect(shown()).toEqual(of('page'))
    stop()
  })

  it('leaves nothing behind when it is gone', async () => {
    const context = createHeadContext()
    const Layout = (): VNodeChild => {
      const n = byState()
      use('layout')

      return h('p', null, String(n))
    }
    const stop = mount(h(HeadProvider, { context }, h(wrapComponent(Layout), null)), document.createElement('div'))
    for (let i = 0; i < 3; i++) {
      change()
      await wait()
    }
    expect(context.resolve()).toHaveLength(2)
    stop()
    expect(context.resolve()).toEqual([])
    expect(context.resolveTitleTemplate()).toBeUndefined()
  })
})
