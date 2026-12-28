/**
 * `flushSync`, with the results of `svelte` 5.60.2 for the same components.
 */
import type { VNodeChild } from '@pyreon/core'
import { flushSync, mount, onMount, tick, unmount, writable } from '../index'
import { jsx } from '../jsx-runtime'

const text = (el: Element) => el.innerHTML.replace(/<!--.*?-->/g, '')

const shown: ReturnType<typeof mount>[] = []
afterEach(() => shown.splice(0).forEach(unmount))

function show(App: () => VNodeChild) {
  const target = document.createElement('div')
  shown.push(mount(App, { target }))

  return target
}

function counter() {
  const count = writable(0)
  const App = () => {
    let value = 0
    count.subscribe((next) => (value = next))

    return jsx('p', { children: String(value) })
  }

  return { count, App }
}

describe('svelte-compat flushSync', () => {
  it('runs onMount', () => {
    const ran: string[] = []
    const App = () => {
      onMount(() => void ran.push('mounted'))

      return null
    }
    show(App)
    ran.push('before')
    flushSync()
    ran.push('after')

    expect(ran).toEqual(['before', 'mounted', 'after'])
  })

  it('the page has what the function wrote', () => {
    const { count, App } = counter()
    const el = show(App)
    const during: string[] = []
    const result = flushSync(() => {
      count.set(1)
      during.push(text(el))

      return 'value'
    })

    expect([...during, result, text(el)]).toEqual(['<p>0</p>', 'value', '<p>1</p>'])
    count.set(2)
    expect(text(el)).toBe('<p>1</p>')
    flushSync()
    expect(text(el)).toBe('<p>2</p>')
  })

  it('goes on until nothing waits: onMount writes a store', () => {
    const { count, App } = counter()
    const Page = () => {
      onMount(() => count.update((value) => value + 1))

      return jsx(App, {})
    }
    const el = show(Page)
    flushSync()

    expect(text(el)).toBe('<p>1</p>')
  })

  it('works in a flush that runs', () => {
    const { count, App } = counter()
    const el = show(App)
    const during: string[] = []
    flushSync(() => {
      count.set(1)
      flushSync(() => count.set(2))
      during.push(text(el))
      count.set(3)
    })

    expect([...during, text(el)]).toEqual(['<p>2</p>', '<p>3</p>'])
  })

  it('works in onMount, and runs every onMount once', () => {
    const { count, App } = counter()
    const seen: string[] = []
    const Writer = () => {
      onMount(() => {
        flushSync(() => count.set(1))
        seen.push(text(el))
      })

      return null
    }
    const After = () => {
      onMount(() => void seen.push('after'))

      return null
    }
    const el = show(() => jsx('div', { children: [jsx(App, {}), jsx(Writer, {}), jsx(After, {})] }))
    flushSync()

    expect(seen).toEqual(['after', '<div><p>1</p></div>'])
  })

  it('an error goes to the caller, and what waits behind it runs later', async () => {
    const ran: string[] = []
    const Broken = () => {
      onMount(() => {
        throw new Error('no start')
      })

      return null
    }
    const After = () => {
      onMount(() => void ran.push('after'))

      return null
    }
    show(() => [jsx(Broken, {}), jsx(After, {})])

    expect(() => flushSync()).toThrow('no start')
    await tick()
    expect(ran).toEqual(['after'])
  })

  it('an error in a flush that nobody called keeps nothing behind it from running', async () => {
    const errors: string[] = []
    const later = queueMicrotask
    vi.stubGlobal('queueMicrotask', (job: () => void) =>
      later(() => {
        try {
          job()
        } catch (error) {
          errors.push((error as Error).message)
        }
      }),
    )
    onTestFinished(() => void vi.unstubAllGlobals())
    const ran: string[] = []
    const Broken = () => {
      onMount(() => {
        throw new Error('no start')
      })

      return null
    }
    const After = () => {
      onMount(() => void ran.push('after'))

      return null
    }
    show(() => [jsx(Broken, {}), jsx(After, {})])
    await new Promise((done) => setTimeout(done))

    expect([errors, ran]).toEqual([['no start'], ['after']])
  })

  it('an error of the function leaves what it wrote waiting', () => {
    const { count, App } = counter()
    const el = show(App)
    const broken = () => {
      count.set(5)
      throw new Error('stop')
    }

    expect(() => flushSync(broken)).toThrow('stop')
    expect(text(el)).toBe('<p>0</p>')
    flushSync()
    expect(text(el)).toBe('<p>5</p>')
  })

  it('in a ref callback of a new render it only runs the function', () => {
    const { count, App } = counter()
    const page = writable(1)
    const ran: string[] = []
    const Kept = () => {
      onMount(() => {
        ran.push('mount')

        return () => ran.push('destroy')
      })

      return null
    }
    const Page = () => {
      let now = 0
      page.subscribe((next) => (now = next))
      const ref = (el: Element | null) => {
        if (el && now === 2) flushSync(() => count.set(1))
      }

      return jsx('div', { children: [jsx('b', { ref }), jsx(Kept, {}), jsx(App, {})] })
    }
    const el = show(Page)
    flushSync()
    flushSync(() => page.set(2))

    expect(ran).toEqual(['mount'])
    expect(text(el)).toBe('<div><b></b><p>1</p></div>')
  })

  it('in a body it only runs the function', () => {
    const ran: unknown[] = []
    const Beside = () => {
      onMount(() => void ran.push('mounted'))

      return null
    }
    const App = () => {
      ran.push(flushSync(() => 'in the body'))
      onMount(() => void ran.push('own hook'))

      return null
    }
    show(() => [jsx(Beside, {}), jsx(App, {})])

    expect(ran).toEqual(['in the body'])
    flushSync()
    expect(ran).toEqual(['in the body', 'mounted', 'own hook'])
  })
})
