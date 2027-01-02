import type { ComponentFn, Props } from '@pyreon/core'
import { ErrorBoundary, For, Match, Show, Switch } from '@pyreon/core'
import * as Vue from 'vue'
import * as Layer from '../../index'
import { createElement } from '../../jsx-runtime'
import { type Api, type Side, type Steps, vue } from './two-sides'

type Shows = () => unknown

/** How a page says each kind of content. */
interface Content {
  list: <T>(each: () => T[], by: (item: T) => string | number, row: (item: T) => unknown) => unknown
  /** `inRender`: the fallback is made by the render around it, not by a function. */
  waiting: (fallback: Shows, inRender: boolean, child: unknown) => unknown
  failing: (fallback: (error: Error) => unknown, child: unknown) => unknown
  when: <T>(value: () => T | null, shown: (value: () => T) => unknown) => unknown
  either: (first: () => boolean, one: Shows, other: Shows) => unknown
  later: (load: Promise<unknown>) => unknown
}

const Catches = Vue.defineComponent({
  props: ['fallback'],
  setup(props: { fallback?: ((error: Error) => unknown) | undefined }, { slots }) {
    const error = Vue.shallowRef<Error | null>(null)
    Vue.onErrorCaptured((thrown) => {
      error.value = thrown

      return false
    })

    return () => (error.value ? props.fallback!(error.value) : slots.default!()) as Vue.VNode
  },
})

const onVue: Content = {
  list: (each, by, row) => each().map((item) => Vue.cloneVNode(row(item) as Vue.VNode, { key: by(item) })),
  waiting: (fallback, _inRender, child) =>
    Vue.h(Vue.Suspense, null, { default: () => child as Vue.VNode, fallback: () => fallback() as Vue.VNode }),
  failing: (fallback, child) => Vue.h(Catches, { fallback }, { default: () => child as Vue.VNode }),
  when: (value, shown) => {
    const now = value()

    return now === null ? null : shown(() => now)
  },
  either: (first, one, other) => (first() ? one() : other()),
  later: (load) => Vue.defineAsyncComponent(() => load as Promise<Vue.Component>),
}

const element = (type: unknown, props: Props, child: unknown): unknown => createElement(type as ComponentFn, props, child as never)

const here: Content = {
  list: (each, by, row) => element(For, { each, by }, row),
  waiting: (fallback, inRender, child) => element(Layer.Suspense, { fallback: inRender ? fallback() : fallback }, child),
  failing: (fallback, child) => element(ErrorBoundary, { fallback }, child),
  when: (value, shown) => element(Show, { when: () => value() !== null }, () => shown(() => value()!)),
  either: (first, one, other) =>
    createElement(
      Switch as ComponentFn,
      null,
      element(Match, { when: first }, one) as never,
      element(Match, { when: () => !first() }, other) as never,
    ),
  later: (load) => Layer.defineAsyncComponent(() => load as Promise<ComponentFn>),
}

type Kit = Api & Content & { say: (what: string) => void; make: (setup: (props: Props) => Shows, props?: string[]) => unknown }
type Page = (kit: Kit) => Steps

/** A button with a count of its own, and what happens to it. */
const counter = ({ make, ref, h, say, onMounted, onUnmounted, onUpdated }: Kit): unknown =>
  make(
    (props) => {
      const n = ref(0)
      onMounted(() => say(`${String(props.label)} mounted`))
      onUpdated(() => say(`${String(props.label)} updated`))
      onUnmounted(() => say(`${String(props.label)} unmounted`))

      return () => h('button', { onClick: () => n.value++ }, [`${String(props.label)}:${n.value}`])
    },
    ['label'],
  )

/** The first click on a button that says `label`. */
const click = (page: Element, label: string): void =>
  [...page.querySelectorAll('button')].find((button) => button.textContent!.startsWith(label))!.click()

const pages: Record<string, (page: Element) => Page> = {
  'a ref that only the rows of a list read': () => (kit) => {
    const { make, ref, h, list } = kit
    const n = ref(0)

    return [
      make(() => () => h('ul', null, [list(() => [1, 2, 3], (id) => id, (id) => h('li', { title: String(n.value) }, [`${id} ${n.value}`]))])),
      () => n.value++,
      () => (n.value += 2),
    ]
  },
  'rows that come, go and move follow the ref as well': () => (kit) => {
    const { make, ref, h, list } = kit
    const [n, ids] = [ref(0), ref([1, 2, 3])]

    return [
      make(() => () => h('ul', null, [list(() => ids.value, (id) => id, (id) => h('li', null, [`${id} ${n.value}`]))])),
      () => (ids.value = [3, 1, 4]),
      () => n.value++,
      () => {
        n.value++
        ids.value = [4, 5, 3]
      },
      () => (ids.value = []),
      () => n.value++,
      () => (ids.value = [2]),
    ]
  },
  'a component in a row keeps its state while the row follows a ref': (page) => (kit) => {
    const { make, ref, h, list } = kit
    const Counter = counter(kit)
    const [n, ids] = [ref(0), ref(['a', 'b'])]

    return [
      make(() => () =>
        h('ul', null, [list(() => ids.value, (id) => id, (id) => h('li', null, [String(n.value), h(Counter, { label: id })]))]),
      ),
      () => click(page, 'b'),
      () => n.value++,
      () => click(page, 'b'),
      () => (ids.value = ['b']),
      () => n.value++,
    ]
  },
  'a row that is a component with a prop from a ref': (page) => (kit) => {
    const { make, ref, h, list } = kit
    const Counter = counter(kit)
    const names = ref<Record<string, string>>({ a: 'first', b: 'second' })

    return [
      make(() => () => h('div', null, [list(() => ['a', 'b'], (id) => id, (id) => h(Counter, { label: names.value[id] }))])),
      () => click(page, 'first'),
      () => (names.value.a = 'other'),
      () => click(page, 'other'),
      () => (names.value = { a: 'one', b: 'two' }),
    ]
  },
  'a row reads its own object': () => (kit) => {
    const { make, reactive, h, list } = kit
    const rows = reactive([
      { id: 1, name: 'one' },
      { id: 2, name: 'two' },
    ])

    return [
      make(() => () => h('ul', null, [list(() => rows, (row) => row.id, (row) => h('li', null, [row.name]))])),
      () => (rows[0]!.name = 'eins'),
      () => rows.push({ id: 3, name: 'three' }),
      () => (rows[2]!.name = 'drei'),
      () => rows.shift(),
      () => (rows[0]!.name = 'zwei'),
    ]
  },
  'a list in a row of a list': () => (kit) => {
    const { make, ref, h, list } = kit
    const [n, inner] = [ref(0), ref([1, 2])]

    return [
      make(() => () =>
        h('div', null, [
          list(
            () => ['a', 'b'],
            (id) => id,
            (id) => h('p', null, [list(() => inner.value, (at) => at, (at) => h('i', null, [`${id}${at}${n.value}`]))]),
          ),
        ]),
      ),
      () => n.value++,
      () => (inner.value = [2, 3]),
      () => n.value++,
    ]
  },
  ...Object.fromEntries(
    [true, false].map((inRender) => [
      `a ref that only the fallback of a Suspense reads, ${inRender ? 'an element' : 'a function'}`,
      (page: Element) => (kit: Kit) => {
        const { make, ref, h, waiting, later } = kit
        const Counter = counter(kit)
        const n = ref(0)
        let load!: (component: unknown) => void
        const Later = later(new Promise((resolve) => (load = resolve)))
        const Loaded = make(() => () => h('b', null, [`loaded ${n.value}`]))

        return [
          make(() => () =>
            h('div', null, [waiting(() => h('p', { title: String(n.value) }, [`wait ${n.value}`, h(Counter, { label: 'c' })]), inRender, h(Later))]),
          ),
          () => n.value++,
          () => click(page, 'c'),
          () => n.value++,
          () => load(Loaded),
          () => n.value++,
        ]
      },
    ]),
  ),
  'a ref that only the fallback of an error reads': () => (kit) => {
    const { make, ref, h, failing } = kit
    const n = ref(0)
    const Broken = make(() => {
      throw new Error('broken')
    })

    return [
      make(() => () => h('div', null, [failing((error) => h('p', null, [`${error.message} ${n.value}`]), h(Broken))])),
      () => n.value++,
      () => n.value++,
    ]
  },
  'a ref that only shown content reads': (page) => (kit) => {
    const { make, ref, h, when } = kit
    const Counter = counter(kit)
    const user = ref<{ name: string } | null>(null)
    const n = ref(0)

    return [
      make(() => () => h('div', null, [when(() => user.value, (value) => h('p', null, [`${value().name} ${n.value}`, h(Counter, { label: 'c' })]))])),
      () => n.value++,
      () => (user.value = { name: 'Ann' }),
      () => (user.value = null),
      () => {
        user.value = { name: 'Ben' }
        n.value++
      },
      () => click(page, 'c'),
    ]
  },
  'one of two contents': () => (kit) => {
    const { make, ref, h, either } = kit
    const [n, other] = [ref(0), ref(0)]

    return [
      make(() => () => h('div', null, [either(() => n.value % 2 === 0, () => h('p', null, ['even']), () => h('b', null, ['odd'])), String(other.value)])),
      () => n.value++,
      () => other.value++,
      () => n.value++,
      () => (n.value += 2),
    ]
  },
}

function kitOf({ api, say }: Side): Kit {
  return {
    ...api,
    ...(api === vue ? onVue : here),
    say,
    make: (setup, props = []) => api.defineComponent({ props, inheritAttrs: false, setup } as never),
  }
}

/** Each page, and how one side opens it. */
export const contentPages = Object.entries(pages).map(([name, page]) => [name, (side: Side): Steps => page(side.page)(kitOf(side))] as const)
