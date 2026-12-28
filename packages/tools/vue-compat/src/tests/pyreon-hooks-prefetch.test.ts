/**
 * Pyreon's own hooks in a component that a server render waits for (`onServerPrefetch()`). A body that returns elements runs
 * again with the data, and only that run may leave something behind. A `setup()` that returns a render function runs once.
 */
import { onMount, onUnmount, type VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { later, serverRenderers } from '@pyreon/test-utils/server'
import { defineComponent, h, onServerPrefetch, ref } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** What the page has registered, as `useHead()` does it: in the body, until `onUnmount`. */
let entries: string[] = []
let log: string[] = []
const outside = signal(0)
let change = (): void => {}

function setup(): () => VNodeChild {
  const user = ref('nobody')
  const n = ref(0)
  change = () => {
    n.value++
  }
  onServerPrefetch(async () => {
    await later()
    user.value = 'Ada'
  })
  entries.push(user.value)
  const entry = user.value
  onUnmount(() => {
    entries.splice(entries.indexOf(entry), 1)
  })
  onMount(() => {
    log.push('mount')
  })
  effect(() => {
    log.push(`effect ${outside()}`)
  })

  return () => h('p', null, `${user.value} ${n.value}`)
}

const Body = (): VNodeChild => setup()()
const Options = defineComponent({ name: 'Options', setup })

beforeEach(() => {
  entries = []
  log = []
  outside.set(0)
})

describe.each(serverRenderers(typedJsx as never))('in %s', (_name, render) => {
  it.each([
    { name: 'a body', component: Body, registered: ['Ada'] },
    { name: 'setup()', component: Options, registered: ['nobody'] },
  ])('$name registers once, and hydrates', async ({ component, registered }) => {
    const App = (): VNodeChild => jsx('main', { children: [jsx(component, {}), jsx('i', { children: 'after' })] })
    const page = document.createElement('div')
    page.innerHTML = await render(App as never)
    expect(page.textContent).toBe('Ada 0after')
    expect(entries).toEqual(registered)
    expect(log).not.toContain('mount')

    entries = []
    log = []
    const stop = hydrateRoot(page, jsx(App, {}))
    await wait()
    expect(entries).toEqual(['nobody'])
    expect(log).toEqual(['effect 0', 'mount'])
    change()
    await wait()
    expect(page.textContent).toBe('nobody 1after')
    expect(entries).toEqual(['nobody'])
    stop()
    log = []
    outside.set(1)
    expect(entries).toEqual([])
    expect(log).toEqual([])
  })
})
