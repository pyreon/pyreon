/**
 * `onErrorCaptured()`, measured against `vue` 3.5.48 with the same cases: which
 * hooks are called, with what `info`, and what the page shows. Two differences
 * stay: an error that nobody stops is contained where it happened (vue rejects
 * the mount), and one inside a `computed` is logged there.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, h as pyreonH, nativeCompat, registerErrorHandler } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _b, _markFlowControl } from '@pyreon/reactivity/internal'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { serverRenderers } from '@pyreon/test-utils/server'
import {
  createApp,
  defineAsyncComponent,
  defineComponent,
  h,
  onBeforeMount,
  onBeforeUnmount,
  onErrorCaptured,
  onMounted,
  onServerPrefetch,
  onUnmounted,
  onUpdated,
  type Ref,
  ref,
  watch,
  watchEffect,
} from '../index'
import { jsx } from '../jsx-runtime'

const settle = (ms = 5) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const component = (setup: () => () => VNodeChild): ComponentFn => defineComponent({ name: 'Test', setup })
const withoutMarkers = (html: string) => html.replace(/<!--.*?-->/g, '')

const fail = (message: unknown = 'x'): never => {
  throw typeof message === 'string' ? new Error(message) : message
}

let calls: string[]
let logged: string[]
let el: HTMLElement
const cleanups: (() => void)[] = []

/** Register a hook that notes what it gets and returns `answer`. */
const capture = (name: string, answer?: boolean) =>
  onErrorCaptured((error, instance, info) => {
    calls.push(`${name}: ${error.message} in ${info}${instance === null ? '' : ' with an instance'}`)

    return answer
  })

/** `<p>` around `children` of a component that stops every error. */
const guard = (...children: ComponentFn[]) =>
  component(() => {
    capture('page', false)

    return () => h('p', null, ...children.map((child) => h(child, null)))
  })

const show = (page: ComponentFn) => {
  const unmount = createApp(page).mount(el)
  cleanups.push(unmount)

  return unmount
}

const page = () => withoutMarkers(el.innerHTML)
const Broken = component(() => () => fail('broken'))

beforeEach(() => {
  calls = []
  logged = []
  el = document.createElement('div')
  document.body.append(el)
  spyOnErrors().mockImplementation((...args) => {
    logged.push(args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' '))
  })
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  el.remove()
  vi.restoreAllMocks()
})

describe('onErrorCaptured()', () => {
  it.each([
    ['setup function', () => fail()],
    ['render function', () => () => fail()],
    ['mounted hook', () => onMounted(() => fail())],
    ['mounted hook', () => onMounted(() => settle(1).then(() => fail()))],
    ['beforeMount hook', () => onBeforeMount(() => fail())],
    ['watcher callback', () => watch(ref(0), () => fail(), { immediate: true })],
    ['watcher callback', () => watchEffect(() => fail())],
    ['watcher getter', () => watch(() => fail(), () => {})],
    ['watcher getter', () => watch([() => fail()], () => {})],
    ['ref function', () => () => h('b', { ref: () => fail() }, 'child')],
  ])('is asked for an error in a %s', async (info, setup) => {
    const Child = component(() => {
      const render = setup()

      return typeof render === 'function' && /render|ref/.test(info) ? render : () => h('b', null, 'child')
    })
    show(guard(Child))
    await settle()
    expect(calls).toEqual([`page: x in ${info}`])
    expect(page()).toBe(/setup|render/.test(info) ? '<p></p>' : '<p><b>child</b></p>')
    expect(logged).toEqual([])
  })

  it.each([
    ['updated', (n: Ref<number>) => (onUpdated(() => fail()), () => h('b', null, n.value))],
    ['watcher callback', (n: Ref<number>) => (watch(n, () => fail()), () => h('b', null, n.value))],
    ['watcher callback', (n: Ref<number>) => (watch(n, () => settle(1).then(() => fail())), () => h('b', null, n.value))],
    ['watcher getter', (n: Ref<number>) => (watch(() => n.value && fail(), () => {}), () => h('b', null, n.value))],
    ['native event handler', (n: Ref<number>) => () => h('b', { onClick: () => fail() }, n.value)],
  ])('is asked for an error in a %s after the mount', async (info, setup) => {
    let n!: Ref<number>
    show(
      guard(
        component(() => {
          n = ref(0)

          return setup(n)
        }),
      ),
    )
    await settle()
    expect(calls).toEqual([])
    if (info === 'native event handler') el.querySelector('b')?.click()
    else n.value = 1
    await settle()
    expect(calls).toEqual([`page: x in ${info}`])
    expect(logged).toEqual([])
  })

  it.each([
    ['unmounted hook', onUnmounted],
    ['beforeUnmount hook', onBeforeUnmount],
  ])('is asked for an error in an %s, also when the whole app goes', async (info, hook) => {
    const unmount = show(
      guard(
        component(() => {
          hook(() => fail())

          return () => h('b', null)
        }),
      ),
    )
    await settle()
    unmount()
    expect(calls).toEqual([`page: x in ${info}`])
    expect(logged).toEqual([])
  })

  it('is asked for an async component that does not load', async () => {
    show(guard(defineAsyncComponent(() => Promise.reject(new Error('offline')))))
    await settle()
    expect(calls).toEqual(['page: offline in async component loader'])
    expect(page()).toBe('<p></p>')
  })

  it('goes from the nearest component outwards until one returns false', async () => {
    const level = (name: string, child: ComponentFn, answer?: boolean) =>
      component(() => {
        capture(`${name} 1`)
        capture(`${name} 2`, answer)
        capture(`${name} 3`)

        return () => h('p', null, h(child, null))
      })
    show(level('outer', level('stops', level('inner', Broken), false)))
    await settle()
    expect(calls).toEqual(
      ['inner 1', 'inner 2', 'inner 3', 'stops 1', 'stops 2'].map((name) => `${name}: broken in render function`),
    )
  })

  it('is not asked for an error of its own component', async () => {
    const Own = component(() => {
      capture('own', false)

      return () => fail('own')
    })
    show(guard(Own))
    await settle()
    expect(calls).toEqual(['page: own in render function'])
  })

  it('hands on what a hook throws, and then the error itself', async () => {
    const Throws = component(() => {
      onErrorCaptured(() => fail('in the hook'))

      return () => h('i', null, h(Broken, null))
    })
    show(guard(Throws))
    await settle()
    expect(calls).toEqual(['page: in the hook in errorCaptured hook', 'page: broken in render function'])
    expect(page()).toBe('<p><i></i></p>')
  })

  it('takes a thrown value that is no Error', async () => {
    const values: unknown[] = []
    const Page = component(() => {
      onErrorCaptured<unknown>((error, _instance, info) => {
        values.push([error, info])

        return false
      })
      const Mounted = component(() => {
        onMounted(() => fail(7))

        return () => null
      })
      const Rendered = component(() => () => fail(null))

      return () => h('p', null, h(Mounted, null), h(Rendered, null))
    })
    show(Page)
    await settle()
    expect(values).toEqual([
      [null, 'render function'],
      [7, 'mounted hook'],
    ])
  })

  it('shows nothing for a component that fails, and its next good render again', async () => {
    let n!: Ref<number>
    const Child = component(() => {
      n = ref(0)
      onMounted(() => calls.push('mounted'))

      return () => (n.value % 2 === 0 ? fail(`${n.value}`) : h('b', null, `v${n.value}`))
    })
    show(guard(Child))
    await settle()
    expect(page()).toBe('<p></p>')
    n.value = 1
    await settle()
    expect(page()).toBe('<p><b>v1</b></p>')
    n.value = 2
    await settle()
    expect(page()).toBe('<p></p>')
    expect(calls).toEqual(['page: 0 in render function', 'mounted', 'page: 2 in render function'])
  })

  it('is asked once for a setup() that fails: it does not run again, and its hooks do', async () => {
    let setups = 0
    let k!: Ref<number>
    const Child = defineComponent({
      name: 'Test',
      props: ['k'],
      setup() {
        setups++
        onMounted(() => calls.push('mounted'))
        onUnmounted(() => calls.push('unmounted'))

        return fail('setup')
      },
    })
    const unmount = show(
      component(() => {
        k = ref(0)
        capture('page', false)

        return () => h('p', null, h(Child, { k: k.value }))
      }),
    )
    k.value++
    await settle()
    expect([setups, page()]).toEqual([1, '<p></p>'])
    unmount()
    expect(calls).toEqual(['page: setup in setup function', 'mounted', 'unmounted'])
  })

  it('says "render function" for a component that is a plain function, as Vue does', async () => {
    show(guard(() => fail()))
    await settle()
    expect(calls).toEqual(['page: x in render function'])
  })

  it('can show the error', async () => {
    const Page = component(() => {
      const message = ref('')
      onErrorCaptured((error) => {
        message.value = error.message

        return false
      })

      return () => h('p', null, message.value ? `failed: ${message.value}` : h(Broken, null))
    })
    show(Page)
    await settle()
    expect(page()).toBe('<p>failed: broken</p>')
  })

  it('is asked once for an error that nobody stops, which stays in its place', async () => {
    const Page = component(() => {
      capture('page')

      return () => h('p', null, 'before', h(Broken, null), 'after')
    })
    show(Page)
    await settle()
    expect(calls).toEqual(['page: broken in render function'])
    // Development shows the error in the component's place.
    expect(page()).toMatch(/^<p>before<pre [^>]*>\[Test\] broken.*<\/pre>after<\/p>$/s)
    expect(logged).toEqual([expect.stringContaining('<Test> threw during setup: broken')])
  })

  it('works together with <ErrorBoundary>, inside it and around it', async () => {
    const boundary = (child: ComponentFn, fallback: (error: unknown) => VNodeChild) =>
      component(() => () => h(ErrorBoundary, { fallback }, h(child, null)))
    const Asks = component(() => {
      capture('inside')

      return () => h('i', null, h(Broken, null))
    })
    show(guard(boundary(Asks, (error) => h('u', null, (error as Error).message)), boundary(Broken, () => fail('fallback'))))
    await settle()
    expect(calls).toEqual(['inside: broken in render function', 'page: fallback in render function'])
    expect(page()).toBe('<p><u>broken</u></p>')
  })

  it('lets an <ErrorBoundary> take an error in an update', async () => {
    let n!: Ref<number>
    const Child = component(() => {
      n = ref(0)

      return () => (n.value ? fail('update') : h('b', null, 'fine'))
    })
    show(component(() => () => h(ErrorBoundary, { fallback: () => h('u', null, 'fallback') }, h(Child, null))))
    await settle()
    n.value = 1
    await settle()
    expect(page()).toBe('<u>fallback</u>')
  })

  it('is asked for an update in a component of Pyreon, on a page without an <ErrorBoundary>', async () => {
    // As on a page just loaded: no boundary of an earlier test has asked for it.
    _b.x = null
    const bad = signal(false)
    show(guard(nativeCompat(() => pyreonH('b', null, () => (bad() ? fail('update') : 'fine')))))
    await settle()
    expect(page()).toBe('<p><b>fine</b></p>')
    bad.set(true)
    await settle()
    expect(calls).toEqual(['page: update in render function'])
    expect(logged).toEqual([])
  })

  it('never gets a redirect', async () => {
    const redirect = new Error('to /login')
    _markFlowControl(redirect)
    show(guard(component(() => () => fail(redirect))))
    await settle()
    expect(calls).toEqual([])
  })

  it('reports an error that a hook stopped', async () => {
    const reported: unknown[] = []
    cleanups.push(registerErrorHandler(({ error }) => void reported.push(String(error))))
    show(guard(Broken))
    await settle()
    expect(reported).toEqual(['Error: broken'])
  })

  it('reports it once when the component is one of Pyreon', async () => {
    const reported: string[] = []
    cleanups.push(registerErrorHandler(({ component, error }) => void reported.push(`${component}: ${error}`)))
    show(guard(nativeCompat(function Native() {
      return fail('broken')
    })))
    await settle()
    expect(calls).toEqual(['page: broken in render function'])
    expect(reported).toEqual(['Native: Error: broken'])
  })

  it('takes an error while it hydrates', async () => {
    let onServer = true
    const Child = component(() => () => (onServer ? h('b', null, 'server') : fail('browser')))
    const Page = guard(Child)
    el.innerHTML = await renderToString(h(Page, null))
    expect(page()).toBe('<p><b>server</b></p>')
    onServer = false
    cleanups.push(hydrateRoot(el, h(Page, null)))
    await settle()
    expect(calls).toEqual(['page: browser in render function'])
    // As in Vue, a component that fails shows nothing, also in the place of what the server sent.
    expect(page()).toBe('<p></p>')
  })
})

describe.each(serverRenderers(jsx))('onErrorCaptured() in %s', (_name, render) => {
  const html = async (component: ComponentFn) => withoutMarkers(await render(component))

  it('stops an error in setup, in a render and in onServerPrefetch()', async () => {
    const Setup = component(() => fail('setup'))
    const Fetch = component(() => {
      onServerPrefetch(() => settle(1).then(() => fail('offline')))

      return () => h('b', null, 'no data')
    })
    expect(await html(guard(Setup, Broken, Fetch))).toBe('<p><b>no data</b></p>')
    expect(calls).toEqual([
      'page: setup in setup function',
      'page: broken in render function',
      'page: offline in serverPrefetch hook',
    ])
    expect(logged).toEqual([])
  })

  it('leaves an error that nobody stops to the <ErrorBoundary> around it', async () => {
    const Asks = component(() => {
      capture('inside')

      return () => h('i', null, h(Broken, null))
    })
    const Page = component(
      () => () => h(ErrorBoundary, { fallback: () => h('u', null, 'fallback') }, h(Asks, null)),
    )
    expect(await html(Page)).toBe('<u>fallback</u>')
    expect(calls).toEqual(['inside: broken in render function'])
  })

  it('keeps the requests apart', async () => {
    const [one, two] = await Promise.all([html(guard(Broken)), html(component(() => () => h('p', null, 'fine')))])
    expect([one, two]).toEqual(['<p></p>', '<p>fine</p>'])
  })
})
