/** @jsxImportSource @pyreon/solid-compat */
/**
 * Pyreon's own hooks in the components of a Solid app. A body runs once, as one of Pyreon does, so a hook begins once and ends
 * with its component. That is so for hooks that keep a part of their own (`useQuery`, `useForm`) too.
 */
import { createContext, Dynamic, nativeCompat, onMount, onUnmount, onUpdate, provide, useContext, type VNodeChild } from '@pyreon/core'
import { effect, onScopeDispose, signal } from '@pyreon/reactivity'
import { _hasSubscribers, _lasting } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { loadStreamed } from '@pyreon/test-utils/load-streamed'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { later, serverRenderers } from '@pyreon/test-utils/server'
import { createResource, createSignal, hydrate, Suspense } from '../index'
import { jsx } from '../jsx-runtime'

const wait = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const outside = signal(0)
const [n, setN] = createSignal(0)
const Word = createContext('none')
/** What a page has registered, as `useHead()` does it: in the body, until `onUnmount`. */
let entries: string[] = []
let log: string[] = []
let root: HTMLElement
let warnings: ReturnType<typeof vi.spyOn>[]

function useEverything(name: string): void {
  entries.push(name)
  onUnmount(() => {
    entries.splice(entries.indexOf(name), 1)
    log.push('unmount')
  })
  onMount(() => {
    log.push('mount')

    return () => {
      log.push('mount ends')
    }
  })
  effect(() => {
    log.push(`effect ${outside()}`)
  })
}

/** A hook that keeps a part for all runs of a body, for the layers whose bodies run again. */
function useLast(value: () => unknown): string {
  return _lasting(useLast, value, (now) => {
    entries.push('last')
    onScopeDispose(() => void entries.splice(entries.indexOf('last'), 1))
    effect(() => {
      log.push(`last ${String(now()())} ${outside()}`)
    })

    return useContext(Word)
  })
}

beforeEach(() => {
  entries = []
  log = []
  outside.set(0)
  setN(0)
  root = document.body.appendChild(document.createElement('div'))
  warnings = [vi.spyOn(console, 'warn').mockImplementation(() => {}), spyOnErrors()]
})

afterEach(() => {
  root.remove()
  for (const spy of warnings) spy.mockRestore()
})

describe('in a component', () => {
  const Page = () => {
    useEverything('page')

    return <p>page {n()}</p>
  }
  const ways: [string, () => VNodeChild][] = [
    ['as JSX', () => <Page />],
    ['mounted by the framework', () => <Dynamic component={Page} />],
  ]

  it.each(ways)('begin once and end with it, %s', async (_name, tree) => {
    const stop = mount(tree() as never, root)
    await wait()
    expect(log).toEqual(['effect 0', 'mount'])
    setN(1)
    setN(2)
    outside.set(1)
    await wait()
    expect(root.textContent).toBe('page 2')
    expect(log).toEqual(['effect 0', 'mount', 'effect 1'])
    expect(entries).toEqual(['page'])

    log = []
    stop()
    outside.set(2)
    expect([...log].sort()).toEqual(['mount ends', 'unmount'])
    expect(entries).toEqual([])
    expect(_hasSubscribers(outside)).toBe(false)
    for (const spy of warnings) expect(spy).not.toHaveBeenCalled()
  })

  it.each(ways)('render on a server without a complaint, %s', async (_name, tree) => {
    expect((await renderToString(tree() as never)).replace(/<!--.*?-->/g, '')).toContain('page 0')
    expect(log).not.toContain('mount')
    for (const spy of warnings) expect(spy).not.toHaveBeenCalled()
  })

  it('let provide() reach what is in it, and nothing beside it', () => {
    const Reader = nativeCompat(() => <i>{useContext(Word)}</i>)
    const Provides = () => {
      provide(Word, 'given')

      return <p><Reader /></p>
    }
    const stop = mount(<div><Provides /><Reader /></div>, root)
    expect([...root.querySelectorAll('i')].map((it) => it.textContent)).toEqual(['given', 'none'])
    stop()
  })

  it('call onUpdate() after an effect of the component', async () => {
    const Updates = () => {
      effect(() => {
        log.push(`effect ${outside()}`)
      })
      onUpdate(() => {
        log.push('update')
      })

      return <p />
    }
    const stop = mount(<Updates />, root)
    await wait()
    log = []
    outside.set(1)
    await wait()
    expect(log).toEqual(['effect 1', 'update'])
    stop()
  })
})

describe('a hook with a part that lasts', () => {
  const Page = () => {
    const word = useLast(n)

    return <p>{word}</p>
  }

  it('has one, that is live and finds the contexts, until the component goes', () => {
    const Given = nativeCompat((props: { children?: VNodeChild }) => {
      provide(Word, 'given')

      return props.children
    })
    const stop = mount(<Given><Page /></Given>, root)
    setN(1)
    outside.set(1)
    expect([root.textContent, entries, log]).toEqual(['given', ['last'], ['last 0 0', 'last 1 0', 'last 1 1']])
    stop()
    outside.set(2)
    expect([entries, log.length]).toEqual([[], 3])
  })

  it('leaves none behind when the body throws after it', () => {
    const Throws = () => {
      useLast(n)
      throw new Error('boom')
    }
    const stop = mount(<div><Throws /></div>, root)
    expect(entries).toEqual([])
    expect(_hasSubscribers(outside)).toBe(false)
    stop()
  })

  it('is made for the one run of a server', async () => {
    expect(await renderToString(<Page />)).toContain('none')
  })
})

describe.each(serverRenderers(jsx as never))('in a component that waits for its data, in %s', (_name, render) => {
  const Page = () => {
    const [user] = createResource(() => later().then(() => 'Ada'))
    useEverything('page')

    return <p>{user()} {n()}</p>
  }
  const App = () => <main><Suspense fallback="wait"><Page /></Suspense><i>after</i></main>

  it('begin once, and go on from the page of the server', async () => {
    const page = loadStreamed(await render(App as never))
    expect(page.innerHTML.replace(/<!--.*?-->/g, '')).toBe('<main><p>Ada 0</p><i>after</i></main>')
    // A server runs no `onUnmount`: what a hook registered there is that of the request.
    expect(entries).toEqual(['page'])
    expect(log).not.toContain('mount')

    const p = page.querySelector('p')
    entries = []
    log = []
    const stop = hydrate(() => <App />, page)
    await wait()
    expect(page.querySelector('p')).toBe(p)
    expect(entries).toEqual(['page'])
    expect(log).toEqual(['effect 0', 'mount'])
    setN(1)
    expect(page.textContent).toBe('Ada 1after')
    stop()
    expect(entries).toEqual([])
    expect(_hasSubscribers(outside)).toBe(false)
  })

  it('leave nothing when it goes before the data is there', async () => {
    const page = loadStreamed(await render(App as never))
    entries = []
    log = []
    hydrate(() => <App />, page)()
    await wait()
    expect(entries).toEqual([])
    expect(_hasSubscribers(outside)).toBe(false)
  })
})
