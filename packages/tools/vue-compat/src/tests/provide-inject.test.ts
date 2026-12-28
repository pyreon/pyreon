/**
 * What `inject()` finds, measured against `vue` 3.5.48 with the same cases:
 * only what a component above the caller, or its own app, provided. `provide()`
 * used one list for the whole page, so a sibling, a second app or a component
 * that rendered again got the value that was provided last.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h as coreH, For } from '@pyreon/core'
import { getContextStackLength } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import {
  createApp,
  defineComponent,
  h,
  inject,
  onBeforeMount,
  onMounted,
  onUnmounted,
  onUpdated,
  provide,
  type Ref,
  ref,
} from '../index'
import { jsx } from '../jsx-runtime'

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const component = (setup: () => () => VNodeChild): ComponentFn => defineComponent({ setup })

/** Shows what it injects. */
const Shown = component(() => {
  const value = inject<unknown>('k', 'none')

  return () => h('b', null, String(value))
})

/** Provides `value` to its children. */
const Provider = defineComponent({
  props: ['value'],
  setup(props: { value?: unknown; children?: VNodeChild }) {
    provide('k', props.value)

    return () => h('i', null, props.children)
  },
})

const provider = (value: unknown, ...children: VNodeChild[]) => h(Provider, { value }, ...children)
const shown = () => h(Shown, null)

let el: HTMLElement

const page = () => el.innerHTML.replace(/<!--.*?-->/g, '')

beforeEach(() => {
  el = document.createElement('div')
  document.body.append(el)
})

afterEach(() => el.remove())

describe('vue-compat provide / inject', () => {
  const trees: [string, () => VNodeChild, string][] = [
    ['a sibling after the provider', () => [provider('A'), shown()], '<i></i><b>none</b>'],
    [
      'two providers side by side',
      () => [provider('A', shown()), provider('B', shown())],
      '<i><b>A</b></i><i><b>B</b></i>',
    ],
    [
      'a provider in a provider',
      () => provider('A', provider('B', shown()), shown()),
      '<i><i><b>B</b></i><b>A</b></i>',
    ],
    ['undefined is a value too', () => provider('A', provider(undefined, shown())), '<i><i><b>undefined</b></i></i>'],
  ]

  describe.each(trees)('%s', (_name, tree, expected) => {
    const Root = component(() => () => h('p', null, tree()))

    it('mounted', async () => {
      const stop = createApp(Root).mount(el)
      await settle()
      expect(page()).toBe(`<p>${expected}</p>`)
      stop()
    })

    it('on the server, and hydrated on the same elements', async () => {
      el.innerHTML = await renderToString(jsx(Root, {}))
      expect(page()).toBe(`<p>${expected}</p>`)
      const first = [...el.querySelectorAll('*')]
      const stop = hydrateRoot(el, jsx(Root, {}))
      await settle()
      expect(page()).toBe(`<p>${expected}</p>`)
      expect([...el.querySelectorAll('*')]).toEqual(first)
      stop()
    })
  })

  it('a child that comes later gets the value of its own provider', async () => {
    let more!: Ref<boolean>
    const First = component(() => {
      more = ref(false)
      provide('k', 'A')

      return () => h('i', null, more.value ? shown() : 'no')
    })
    const stop = createApp(component(() => () => [h(First, null), provider('B', shown())])).mount(el)
    await settle()
    expect(page()).toBe('<i>no</i><i><b>B</b></i>')
    more.value = true
    await settle()
    expect(page()).toBe('<i><b>A</b></i><i><b>B</b></i>')
    stop()
  })

  it('a component does not inject what it provides itself', async () => {
    const seen: unknown[] = []
    const Own = component(() => {
      provide('k', 'own')
      seen.push(inject('k', 'default'))
      onMounted(() => void seen.push(inject('k', 'default')))

      return () => shown()
    })
    const stop = createApp(Own).mount(el)
    await settle()
    expect([seen, page()]).toEqual([['default', 'default'], '<b>own</b>'])
    stop()
  })

  it('a component that counts its level keeps it when it renders again', async () => {
    const ticks: Ref<number>[] = []
    const Level: ComponentFn = component(() => {
      const level = inject<number>('level', 0) as number
      const tick = ref(0)
      ticks[level] = tick
      provide('level', level + 1)

      return () => h('i', null, `${level}/${tick.value}`, level < 2 ? h(Level, null) : null)
    })
    const stop = createApp(Level).mount(el)
    await settle()
    expect(page()).toBe('<i>0/0<i>1/0<i>2/0</i></i></i>')
    ticks[1]!.value = 5
    await settle()
    expect(page()).toBe('<i>0/0<i>1/5<i>2/0</i></i></i>')
    stop()
  })

  it('a row that is added later gets the value from above the list', async () => {
    const rows = signal(['a'])
    const Rows = component(() => () => h('p', null, coreH(For, { each: rows, by: (id: string) => id, children: shown })))
    const stop = createApp(component(() => () => [provider('A', h(Rows, null)), provider('B', shown())])).mount(el)
    await settle()
    rows.set(['a', 'b'])
    await settle()
    expect(page()).toBe('<i><p><b>A</b><b>A</b></p></i><i><b>B</b></i>')
    stop()
  })

  it('a ref that is provided stays live', async () => {
    const Root = component(() => {
      const count = ref(1)
      provide('count', count)

      return () => h('button', { onClick: () => count.value++ }, h(Count, null))
    })
    const Count = component(() => {
      const count = inject<Ref<number>>('count')

      return () => String(count?.value)
    })
    const stop = createApp(Root).mount(el)
    await settle()
    el.querySelector('button')!.click()
    await settle()
    expect(page()).toBe('<button>2</button>')
    stop()
  })

  it('inject works in every life cycle hook', async () => {
    const seen: string[] = []
    const log = (hook: string) => () => void seen.push(`${hook} ${inject<string>('k', 'none')}`)
    let count!: Ref<number>
    const Child = component(() => {
      count = ref(0)
      onBeforeMount(log('beforeMount'))
      onMounted(log('mounted'))
      onUpdated(log('updated'))
      onUnmounted(log('unmounted'))

      return () => String(count.value)
    })
    const stop = createApp(component(() => () => provider('A', h(Child, null)))).provide('k', 'app').mount(el)
    await settle()
    count.value = 1
    await settle()
    expect(seen).toEqual(['beforeMount A', 'mounted A', 'updated A'])
    stop()
    expect(seen).toHaveLength(4)
  })

  it('each app has its own values', async () => {
    const more: Ref<boolean>[] = []
    const Root = component(() => {
      const on = ref(false)
      more.push(on)

      return () => (on.value ? shown() : 'no')
    })
    const second = document.createElement('div')
    const before = getContextStackLength()
    const stops = [
      createApp(Root).provide('k', 'zero').provide('k', 'one').mount(el),
      createApp(Root).provide('k', 'two').mount(second),
    ]
    more[0]!.value = true
    await settle()
    expect([page(), second.textContent]).toEqual(['<b>one</b>', 'no'])
    expect(getContextStackLength()).toBe(before)
    for (const stop of stops) stop()
  })
})
