/**
 * `onServerPrefetch()`: a server render waits for it before it renders the
 * component. The expected values are those of `vue` and `@vue/server-renderer`
 * 3.5.48 (production build) with the same cases.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { registerErrorHandler } from '@pyreon/core'
import { _markFlowControl } from '@pyreon/reactivity/internal'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { later, serverRenderers } from '@pyreon/test-utils/server'
import { defineComponent, h, inject, onServerPrefetch, provide, ref, Suspense } from '../index'
import { jsx } from '../jsx-runtime'

const component = (setup: () => () => VNodeChild): ComponentFn => defineComponent({ name: 'Page', setup })
const withoutMarkers = (html: string) => html.replace(/<!--.*?-->/g, '')

const fail = (message: string): never => {
  throw new Error(message)
}

let logged: string[]

beforeEach(() => {
  logged = []
  spyOnErrors().mockImplementation((...args) => {
    logged.push(args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' '))
  })
})

afterEach(() => vi.restoreAllMocks())

describe.each(serverRenderers(jsx))('onServerPrefetch() in %s', (_name, render) => {
  const html = async (setup: () => () => VNodeChild) => withoutMarkers(await render(component(setup)))

  it('runs after setup and before the render function', async () => {
    const lines: string[] = []
    expect(
      await html(() => {
        const data = ref('none')
        onServerPrefetch(async () => {
          lines.push('fetch')
          await later()
          data.value = 'loaded'
        })
        lines.push('setup')

        return () => {
          lines.push('render')

          return h('p', null, data.value)
        }
      }),
    ).toBe('<p>loaded</p>')
    expect(lines).toEqual(['setup', 'fetch', 'render'])
  })

  it('never calls a render function that needs the data without it', async () => {
    expect(
      await html(() => {
        const user = ref<{ name: string } | null>(null)
        let greeting = ''
        onServerPrefetch(async () => {
          await later()
          user.value = { name: 'Ada' }
          greeting = 'Hello'
        })

        return () => h('p', null, `${greeting} ${user.value!.name}`)
      }),
    ).toBe('<p>Hello Ada</p>')
  })

  it('runs all callbacks of a component together', async () => {
    const lines: string[] = []
    expect(
      await html(() => {
        const text = ref('')
        const add = (name: string, ms: number) =>
          onServerPrefetch(async () => {
            lines.push(name)
            await later(ms)
            text.value += name
          })
        add('a', 20)
        add('b', 1)

        return () => h('p', null, text.value)
      }),
    ).toBe('<p>ba</p>')
    expect(lines).toEqual(['a', 'b'])
  })

  it('takes a callback that is not async', async () => {
    expect(
      await html(() => {
        const text = ref('none')
        onServerPrefetch(() => {
          text.value = 'at once'
        })

        return () => h('p', null, text.value)
      }),
    ).toBe('<p>at once</p>')
  })

  it('waits for a component before the components in it', async () => {
    const lines: string[] = []
    const loads = (name: string, tag: string, ...children: ComponentFn[]) =>
      component(() => {
        const text = ref('')
        onServerPrefetch(async () => {
          lines.push(name)
          await later()
          text.value = name
        })

        return () => h(tag, null, text.value, ...children.map((child) => h(child, null)))
      })
    const Page = loads('page', 'p', loads('one', 'i'), loads('two', 'b'))
    expect(withoutMarkers(await render(Page))).toBe('<p>page<i>one</i><b>two</b></p>')
    expect(lines).toEqual(['page', 'one', 'two'])
  })

  it.each([
    ['rejects', () => later(1).then(() => fail('offline'))],
    ['throws', () => fail('offline')],
  ])('renders without the data of a callback that %s, and reports it', async (_how, load) => {
    const reported: unknown[] = []
    const stop = registerErrorHandler(({ component: name, error }) => void reported.push([name, String(error)]))
    expect(
      await html(() => {
        const text = ref('none')
        onServerPrefetch(load)
        onServerPrefetch(() => {
          text.value = 'second'
        })

        return () => h('p', null, text.value)
      }),
    ).toBe('<p>second</p>')
    stop()
    expect(logged).toEqual(['[Pyreon] onServerPrefetch() failed in <Page>, which renders without that data: offline'])
    expect(reported).toEqual([['Page', 'Error: offline']])
  })

  it('does not wait for the others when one has failed', async () => {
    expect(
      await html(() => {
        const text = ref('none')
        onServerPrefetch(() => fail('offline'))
        onServerPrefetch(async () => {
          await later(30)
          text.value = 'late'
        })

        return () => h('p', null, text.value)
      }),
    ).toBe('<p>none</p>')
  })

  it('injects what setup() injects, and provides what it loaded', async () => {
    const Child = component(() => {
      const box = inject<{ text: string }>('box')

      return () => h('i', null, box?.text)
    })
    const Middle = component(() => {
      const box = { text: 'none' }
      provide('box', box)
      onServerPrefetch(async () => {
        const outer = inject<{ text: string }>('box')
        await later()
        box.text = `${outer?.text} and loaded`
      })

      return () => h(Child, null)
    })
    expect(
      await html(() => {
        provide('box', { text: 'outer' })

        return () => h('p', null, h(Middle, null), h(Child, null))
      }),
    ).toBe('<p><i>outer and loaded</i><i>outer</i></p>')
  })

  it('renders a component that returns its elements again with the data', async () => {
    let calls = 0
    const Page = () => {
      const text = ref('none')
      onServerPrefetch(async () => {
        calls++
        await later()
        text.value = 'loaded'
      })

      return h('p', null, text.value)
    }
    expect(withoutMarkers(await render(Page))).toBe('<p>loaded</p>')
    expect(calls).toBe(1)
  })

  it('shows the fallback of a <Suspense> only while a stream waits', async () => {
    const Late = component(() => {
      const text = ref('none')
      onServerPrefetch(async () => {
        await later(20)
        text.value = 'loaded'
      })

      return () => h('p', null, text.value)
    })
    const out = await render(component(() => () => h(Suspense, { fallback: h('i', null, 'wait') }, h(Late, null))))
    expect(out).toContain('<p>loaded</p>')
    expect(out).not.toContain('none')
  })
})

describe('onServerPrefetch()', () => {
  it('passes a redirect on to the server', async () => {
    const redirect = new Error('to /login')
    _markFlowControl(redirect)
    const Page = component(() => {
      onServerPrefetch(() => Promise.reject(redirect))

      return () => h('p', null, 'secret')
    })
    await expect(renderToString(h(Page, null))).rejects.toBe(redirect)
    expect(logged).toEqual([])
  })

  it('is never called in a browser, which takes over what the server rendered', async () => {
    let calls = 0
    const Page = ({ start }: { start: string }) => {
      const text = ref(start)
      onServerPrefetch(async () => {
        calls++
        await later()
        text.value = 'loaded'
      })

      return h('button', { onClick: () => (text.value = 'clicked') }, text.value)
    }
    const el = document.createElement('div')
    document.body.append(el)
    el.innerHTML = await renderToString(jsx(Page, { start: 'none' }))
    expect(calls).toBe(1)
    const button = el.querySelector('button')
    const unmount = hydrateRoot(el, jsx(Page, { start: 'loaded' }))
    await later()
    expect(el.querySelector('button')).toBe(button)
    button?.click()
    await later()
    expect(el.textContent).toBe('clicked')
    unmount()

    const remove = mount(jsx(Page, { start: 'fresh' }), el)
    await later()
    expect(el.textContent).toBe('fresh')
    expect(calls).toBe(1)
    remove()
    el.remove()
    expect(logged).toEqual([])
  })

  it('warns when no component is being set up', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    onServerPrefetch(() => {})
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[Pyreon] onServerPrefetch() was called outside'))
  })
})
