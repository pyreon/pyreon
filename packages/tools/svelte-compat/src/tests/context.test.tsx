/**
 * Contexts, with the results of `svelte` 5.60.2 for the same components.
 */
import type { VNodeChild } from '@pyreon/core'
import { serverRenderers } from '@pyreon/test-utils/server'
import {
  createContext,
  getAllContexts,
  getContext,
  hasContext,
  mount,
  setContext,
  unmount,
  writable,
} from '../index'
import { jsx } from '../jsx-runtime'

const plain = (html: string) => html.replace(/<!--.*?-->/g, '')
const text = (el: Element) => plain(el.innerHTML)
const settle = () => new Promise<void>((resolve) => setTimeout(resolve))
const words = (...values: unknown[]) => values.map(String).join(' ')

const shown: ReturnType<typeof mount>[] = []
afterEach(() => shown.splice(0).forEach(unmount))

function show(App: () => VNodeChild, context?: Map<unknown, unknown>) {
  const target = document.createElement('div')
  shown.push(mount(App, context ? { target, context } : { target }))

  return target
}

describe('svelte-compat contexts', () => {
  it('hasContext is true for a context that was set to undefined', () => {
    const Child = () =>
      words(hasContext('k'), getContext('k'), hasContext('n'), getContext('n'), hasContext('other'))
    const App = () => {
      setContext('k', undefined)
      setContext('n', null)

      return jsx(Child, {})
    }

    expect(text(show(App))).toBe('true undefined true null false')
  })

  it('getAllContexts has what is set here and above, the nearest first', () => {
    const all = () => [...getAllContexts()].join(' ')
    const Child = () => {
      setContext('b', 3)
      setContext('c', 4)

      return all()
    }
    const App = () => {
      setContext('a', 1)
      setContext('b', 2)

      return jsx('p', { children: [all(), jsx('i', { children: jsx(Child, {}) }), jsx(None, {})] })
    }
    const None = () => jsx('b', { children: all() })

    expect(text(show(App))).toBe('<p>a,1 b,2<i>a,1 b,3 c,4</i><b>a,1 b,2</b></p>')
  })

  it('mount() takes the contexts of the root', () => {
    const App = () =>
      words(getContext('k'), hasContext('k'), hasContext('x'), getAllContexts().size)

    expect(text(show(App, new Map([['k', 'from mount']])))).toBe('from mount true false 1')
  })

  it('createContext gives get, set and has of one context', () => {
    const [get, set, has] = createContext<string>()
    const before: unknown[] = []
    const Child = () => words(has(), get())
    const App = () => {
      before.push(has())
      try {
        get()
      } catch (error) {
        before.push((error as Error).message)
      }
      const returned = set('v')

      return jsx('p', { children: [words(returned, get(), has()), jsx('i', { children: jsx(Child, {}) })] })
    }

    expect(text(show(App))).toBe('<p>v v true<i>true v</i></p>')
    expect(before).toEqual([false, expect.stringMatching(/^\[Pyreon\] This context was not set/)])
  })

  it('createContext: undefined is a value, and every context is its own', () => {
    const [get, set, has] = createContext<string | undefined>()
    const [getOther, , hasOther] = createContext<string>()
    const App = () => {
      set(undefined)
      expect(getOther).toThrow('[Pyreon] This context was not set')

      return words(has(), get(), hasOther())
    }

    expect(text(show(App))).toBe('true undefined false')
  })

  it('getAllContexts passes the contexts on to a component of another root', () => {
    const Other = () => {
      setContext('own', 1)

      return getContext<string>('k')
    }
    let contexts = new Map<unknown, unknown>()
    const App = () => {
      setContext('k', 'passed on')
      contexts = getAllContexts()

      return null
    }
    show(App)

    expect(text(show(Other, contexts))).toBe('passed on')
    expect([...contexts.keys()]).toEqual(['k'])
  })

  it('a body that runs again reads the value from above, not its own of the last run', async () => {
    const tick = writable(0)
    const Level = (): VNodeChild => {
      const level = getContext<number>('level') ?? 0
      let count = 0
      if (level === 1) tick.subscribe((value) => (count = value))
      setContext('level', level + 1)

      return jsx('i', { children: [words(level, count), level < 2 ? jsx(Level, {}) : null] })
    }
    const el = show(() => jsx(Level, {}))

    expect(text(el)).toBe('<i>0 0<i>1 0<i>2 0</i></i></i>')
    tick.set(5)
    await settle()

    expect(text(el)).toBe('<i>0 0<i>1 5<i>2 0</i></i></i>')
  })

  it.each(serverRenderers(jsx))('are the same in %s', async (_name, render) => {
    const Child = () => {
      setContext('b', 3)

      return words(hasContext('u'), [...getAllContexts()].join(' '))
    }
    const Beside = () => words(getContext('a'), hasContext('b'))
    const App = () => {
      setContext('a', 1)
      setContext('u', undefined)

      return jsx('p', { children: [jsx(Child, {}), '|', jsx(Beside, {})] })
    }

    expect(plain(await render(App))).toContain('<p>true a,1 u, b,3|1 false</p>')
  })
})
