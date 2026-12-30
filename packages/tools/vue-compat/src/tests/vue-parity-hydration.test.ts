/**
 * A page from the server: Vue renders and hydrates it, and so does this layer.
 * Both must take over every element the server sent, with what the user has
 * typed before the script arrived, and after that update these elements.
 */
import { type ComponentFn, h as pyreonH } from '@pyreon/core'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { createSSRApp } from 'vue'
import { renderToString as renderVue } from 'vue/server-renderer'
import { toCompatComponent } from '../jsx-runtime'
import { type Api, Side, type Steps, vue, layer } from './fixtures/two-sides'

type Make = (setup: (props: Record<string, unknown>, context: { slots: { default?: () => unknown } }) => () => unknown, props?: string[]) => unknown
type Page = (kit: Api & { make: Make; say: (what: string) => void }, page: Element) => Steps

const render = (side: Side, component: unknown): Promise<string> =>
  side.api === vue ? renderVue(createSSRApp(component as ComponentFn as never)) : renderToString(pyreonH(toCompatComponent(component as ComponentFn), null))

function hydrate({ api, page }: Side, component: unknown): () => void {
  if (api !== vue) return hydrateRoot(page, pyreonH(toCompatComponent(component as ComponentFn), null)) as () => void
  const app = createSSRApp(component as never)
  app.mount(page)

  return () => app.unmount()
}

const pages: Record<string, Page> = {
  'a list of components below provide(), with a slot and a field': ({ make, h, ref, provide, inject, say, onMounted, onUpdated }) => {
    const n = ref(1)
    const Row = make(
      (props) => {
        const given = inject<{ value: number }>('n')!
        onMounted(() => say(`row ${String(props.row)} mounted`))
        onUpdated(() => say(`row ${String(props.row)} updated`))

        return () => h('li', null, [`${String(props.row)} ${given.value}`])
      },
      ['row'],
    )
    const Box = make((_props, { slots }) => () => h('section', null, [slots.default?.()]))

    return [
      make(() => {
        provide('n', n)
        onMounted(() => say('page mounted'))

        return () =>
          h('div', null, [
            h('p', { title: String(n.value) }, [`n ${n.value}`]),
            h('input'),
            h('ul', null, [1, 2].map((row) => h(Row, { key: row, row }))),
            h(Box, null, [h('b', null, [String(n.value)])]),
          ])
      }),
      () => n.value++,
    ]
  },
  'state that a component has of its own': ({ make, h, ref, watch, say, reactive }, page) => {
    const Counter = make(() => {
      const n = ref(0)
      const list = reactive<string[]>(['a'])
      watch(n, (now) => {
        say(`watch ${now}`)
        list.push(String(now))
      })

      return () => h('p', null, [h('button', { onClick: () => n.value++ }, [String(n.value)]), list.map((item) => h('i', { key: item }, [item]))])
    })

    return [
      make(() => () => [h(Counter), 'text', h(Counter)]),
      () => page.querySelector('button')!.click(),
      () => page.querySelectorAll('button')[1]!.click(),
    ]
  },
  'a component that shows nothing, text or a list': ({ make, h, ref }) => {
    const at = ref(0)
    const Part = make((props) => () => [null, 'text', [h('i'), h('b')], ''][(at.value + Number(props.from)) % 4], ['from'])

    // Not `''` from the server: it sends nothing for that, and Vue then takes the next node for it.
    return [
      make(() => () => h('div', null, [0, 1, 2].flatMap((from) => [h(Part, { from }), h('hr')]))),
      () => at.value++,
      () => at.value++,
    ]
  },
  'refs of the elements that the server sent': ({ make, h, ref, onMounted, say }) => {
    const n = ref(0)

    return [
      make(() => {
        const box = ref<Element | null>(null)
        onMounted(() => say(`${box.value!.localName} ${box.value!.textContent}`))

        return () => h('div', null, [h('p', { ref: box }, [`n ${n.value}`]), box.value ? h('b', null, ['has it']) : null])
      }),
      () => n.value++,
    ]
  },
}

it.each(Object.entries(pages))('hydration as on Vue: %s', async (_name, page) => {
  const messages = vi.spyOn(console, 'error').mockImplementation(() => {})
  const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const told: string[][] = []
  for (const side of [new Side('Vue', vue), new Side('here', layer)]) {
    const { api, say } = side
    const make: Make = (setup, props = []) => api.defineComponent({ props, inheritAttrs: false, setup } as never)
    const [component, ...acts] = page({ ...api, make, say }, side.page)
    side.page.innerHTML = await render(side, component)
    document.body.append(side.page)
    // Gives each element of the server its number.
    const steps = [`server: ${side.shown()}`, ...side.logged()]
    const field = side.page.querySelector('input')
    if (field) field.value = 'typed early'
    const stop = hydrate(side, component)
    for (const act of [() => {}, ...acts]) {
      act()
      await side.settle()
      steps.push(`${side.shown()} ${field ? `${field.value} ${field.isConnected}` : ''}`, ...side.logged())
    }
    stop()
    side.page.remove()
    told.push(steps)
  }
  expect(messages.mock.calls).toEqual([])
  expect(warnings.mock.calls).toEqual([])
  vi.restoreAllMocks()
  expect(told[1]).toEqual(told[0])
})
