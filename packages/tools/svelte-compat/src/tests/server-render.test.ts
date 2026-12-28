/**
 * What a component runs during a server render, measured against `svelte` and
 * `svelte/server` 5.63.0: only `onDestroy`, when the render has ended, which
 * is also when the component lets go of its stores.
 */
import { type ComponentFn, h, nativeCompat } from '@pyreon/core'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { later, lateRequests, serverRenderers } from '@pyreon/test-utils/server'
import {
  afterUpdate,
  beforeUpdate,
  getContext,
  hasContext,
  mount,
  onDestroy,
  onMount,
  readable,
  setContext,
  unmount,
} from '../index'
import { getCurrentCtx, jsx } from '../jsx-runtime'

describe.each(serverRenderers(jsx))('svelte-compat in %s', (_name, render) => {
  it('runs onDestroy, after the render, and no other hook', async () => {
    const ran: string[] = []
    const Page = () => {
      onMount(() => {
        ran.push('mount')

        return () => ran.push('mount cleanup')
      })
      beforeUpdate(() => void ran.push('before update'))
      afterUpdate(() => void ran.push('after update'))
      onDestroy(() => void ran.push('destroy'))
      ran.push('body')

      return jsx('p', { children: 'page' })
    }

    expect(await render(Page)).toContain('<p>page</p>')
    await later()
    expect(ran).toEqual(['body', 'destroy'])
  })

  it('lets go of a store the body subscribed to', async () => {
    const ran: string[] = []
    const store = readable('value', () => {
      ran.push('first subscriber')

      return () => ran.push('no subscriber')
    })
    const Page = () => {
      let value = ''
      store.subscribe((v) => {
        value = v
      })

      return jsx('p', { children: value })
    }

    expect(await render(Page)).toContain('<p>value</p>')
    expect(ran).toEqual(['first subscriber', 'no subscriber'])
  })

  it('runs onDestroy of a component whose body failed', async () => {
    const report = spyOnErrors()
    const destroyed = vi.fn()
    const Page = () => {
      onDestroy(destroyed)
      throw new Error('no page')
    }

    await render(Page).catch(() => {})
    report.mockRestore()
    expect(destroyed).toHaveBeenCalledTimes(1)
    expect(getCurrentCtx()).toBe(null)
  })
})

/** A store that says how many subscribers it has, and a component that is one of them. */
function counted() {
  const live = { count: 0 }
  const store = readable('value')
  const Page = () => {
    onDestroy(store.subscribe(() => {}))
    live.count++
    onDestroy(() => void live.count--)

    return jsx('p', { children: 'page' })
  }

  return { live, Page }
}

describe('svelte-compat, when the request ends', () => {
  it.each(lateRequests)('late content is destroyed too: %s', async (_name, run) => {
    const { live, Page } = counted()
    let rendered = 0
    await run(() => {
      rendered++

      return jsx(Page, {})
    })

    expect(rendered).toBe(1)
    expect(live.count).toBe(0)
  })

  it('a hook that throws is reported, and the others run', async () => {
    const report = spyOnErrors()
    const { live, Page } = counted()
    await renderToString(
      jsx(() => {
        onDestroy(() => {
          throw new Error('no goodbye')
        })

        return Page()
      }, {}),
    )

    expect(live.count).toBe(0)
    expect(report.mock.calls.flat().join(' ')).toContain('no goodbye')
    report.mockRestore()
  })

  it('two requests at once end each their own components', async () => {
    const log: string[] = []
    const Page = ({ name }: { name: string }) => {
      onDestroy(() => void log.push(`end ${name}`))

      return jsx('p', { children: name })
    }
    const request = async (name: string, ms: number) => {
      const Slow = nativeCompat(async () => {
        await later(ms)

        return jsx(Page, { name })
      })
      await renderToString(h(Slow as unknown as ComponentFn, null))
      log.push(`answer ${name}`)
    }
    await Promise.all([request('slow', 20), request('fast', 5)])

    expect(log).toEqual(['end fast', 'answer fast', 'end slow', 'answer slow'])
  })

  it('in a request of a server the hooks run when the request ends, not the render', async () => {
    const log: string[] = []
    await runWithRequestContext(async () => {
      await renderToString(
        jsx(() => {
          onDestroy(() => void log.push('destroy'))

          return null
        }, {}),
      )
      log.push('rendered')
    })

    expect(log).toEqual(['rendered', 'destroy'])
  })
})

describe('svelte-compat in a browser', () => {
  it('a hook that throws is reported, and the others run', () => {
    const report = spyOnErrors()
    const { live, Page } = counted()
    const target = document.createElement('div')
    const mounted = mount(
      () => {
        onDestroy(() => {
          throw new Error('no goodbye')
        })

        return Page()
      },
      { target },
    )
    expect(live.count).toBe(1)
    unmount(mounted)

    expect(live.count).toBe(0)
    expect(report.mock.calls.flat().join(' ')).toContain('no goodbye')
    report.mockRestore()
  })
})

describe('svelte-compat context', () => {
  it('keeps no list of the keys', async () => {
    const keys = new Set<unknown>()
    const held = new Map<unknown, number>()
    const { set } = Map.prototype
    const spy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, key, value) {
      if (keys.has(key)) set.call(held, this, (held.get(this) ?? 0) + 1)

      return set.call(this, key, value)
    })
    for (let i = 0; i < 5; i++) {
      const key = {}
      keys.add(key)
      const Page = () => {
        setContext(key, 'value')

        return null
      }
      await renderToString(jsx(Page, {}))
    }
    spy.mockRestore()

    expect(keys.size).toBe(5)
    expect(Math.max(...held.values())).toBe(1)
  })

  it('takes any value as a key, and the nearest value wins', async () => {
    const keys = ['text', 7, Symbol('own'), { an: 'object' }, () => {}]
    const Reader = () =>
      jsx('p', { children: keys.map((key) => `${getContext(key)}${hasContext(key)}`).join(' ') })
    const Inner = () => {
      setContext(keys[3], 'inner')

      return jsx(Reader, {})
    }
    const Outer = () => {
      keys.forEach((key, i) => setContext(key, i))

      return jsx(Inner, {})
    }

    expect(await renderToString(jsx(Outer, {}))).toContain('<p>0true 1true 2true innertrue 4true</p>')
    expect(await renderToString(jsx(Reader, {}))).toContain('undefinedfalse')
  })
})
