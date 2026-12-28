/**
 * `ref()` and `reactive()` in components: what a page shows after a change
 * inside an object. Every case of the first part runs on Vue and on this layer,
 * and both must show the same. `ref()` is deep in Vue and shallow here, so the
 * objects of these cases are in a `reactive()`. The last part says what differs.
 * `vue-parity-fuzz.test.ts` compares the objects alone.
 */
import type { ComponentFn } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { settle } from '@pyreon/test-utils/render-counter'
import * as Vue from 'vue'
import * as Layer from '../index'
import { createElement, getCurrentCtx } from '../jsx-runtime'
import { type Home, homeOf } from '../reactive'

type Api = Pick<
  typeof Vue,
  | 'computed'
  | 'defineComponent'
  | 'isReadonly'
  | 'markRaw'
  | 'onBeforeUpdate'
  | 'onMounted'
  | 'reactive'
  | 'readonly'
  | 'ref'
  | 'shallowReactive'
  | 'shallowRef'
  | 'toRaw'
  | 'triggerRef'
  | 'watch'
> & { h: typeof Vue.h }

interface Row {
  n: number
  text?: string
}

let page: HTMLElement
let renders: number

beforeEach(() => {
  renders = 0
  page = document.createElement('div')
  document.body.append(page)
})

afterEach(() => page.remove())

const text = (): string => page.textContent ?? ''

const layer = { ...Layer, h: createElement } as unknown as Api

describe.each<[string, Api, (component: unknown) => () => void]>([
  ['Vue', Vue, (component) => {
    const app = Vue.createApp(component as Vue.Component)
    app.mount(page)

    return () => app.unmount()
  }],
  ['this layer', layer, (component) => Layer.createApp(component as ComponentFn).mount(page) as () => void],
])('on %s', (_name, api, mount) => {
  const { computed, defineComponent, h, onBeforeUpdate, onMounted, reactive, ref, shallowRef } = api

  /** Mounts a component of this `setup()`, whose render function counts. */
  async function show(setup: () => () => unknown): Promise<() => void> {
    const stop = mount(
      defineComponent({
        setup() {
          const render = setup()

          return () => {
            renders++

            return h('div', null, [render()] as Vue.VNodeArrayChildren)
          }
        },
      }),
    )
    await settle()

    return stop
  }

  describe('a change inside a reactive() object is shown', () => {
    it.each<[string, () => object, (value: never) => unknown, (value: never) => unknown, string]>([
      ['push', () => [1], (list: number[]) => list.join(), (list: number[]) => list.push(2), '1,2'],
      ['splice', () => [1, 2, 3], (list: number[]) => list.join(), (list: number[]) => list.splice(0, 2), '3'],
      ['a new length', () => [1, 2, 3], (list: number[]) => list.length, (list: number[]) => (list.length = 1), '1'],
      ['a row', () => [{ n: 1 }], (list: Row[]) => list[0]!.n, (list: Row[]) => list[0]!.n++, '2'],
      ['a found row', () => [{ n: 1 }], (list: Row[]) => list[0]!.n, (list: Row[]) => (list.find((row) => row.n === 1)!.n = 5), '5'],
      ['a row in a loop', () => [{ n: 1 }, { n: 2 }], (list: Row[]) => list.map((row) => row.n).join(), (list: Row[]) => {
        for (const row of list) row.n *= 2
      }, '2,4'],
      ['a new property', () => ({ n: 1 }), (row: Row) => row.text ?? 'none', (row: Row) => (row.text = 'new'), 'new'],
      ['a deleted one', () => ({ n: 1, text: 'old' }), (row: Row) => row.text ?? 'none', (row: Row) => delete row.text, 'none'],
      ['a Map', () => new Map([['a', { n: 1 }]]), (map: Map<string, Row>) => map.get('a')!.n, (map: Map<string, Row>) => map.get('a')!.n++, '2'],
      ['a Set', () => new Set([1]), (set: Set<number>) => set.size, (set: Set<number>) => set.add(2), '2'],
    ])('%s', async (_what, make, read, change, shown) => {
      let state!: object
      await show(() => {
        state = reactive(make())

        return () => String(read(state as never))
      })
      change(state as never)
      await settle()
      expect(text()).toBe(shown)
      expect(renders).toBe(2)
    })

    it('through a computed', async () => {
      let rows!: Row[]
      await show(() => {
        rows = reactive([{ n: 1 }, { n: 0 }])
        const open = computed(() => rows.filter((row) => row.n > 0).length)

        return () => String(open.value)
      })
      rows[1]!.n = 1
      await settle()
      expect(text()).toBe('2')
      rows.push({ n: 3 })
      await settle()
      expect(text()).toBe('3')
    })

    it('not when it is written back as it is', async () => {
      let state!: { rows: Row[] }
      const raw = [{ n: 1 }]
      await show(() => {
        state = reactive({ rows: raw })

        return () => String(state.rows[0]!.n)
      })
      state.rows[0]!.n = 1
      state.rows = raw
      state.rows = api.toRaw(state.rows)
      await settle()
      expect(renders).toBe(1)
    })
  })

  it('shallowRef() shows a change inside after triggerRef()', async () => {
    let row!: { value: Row }
    await show(() => {
      row = shallowRef({ n: 1 })

      return () => String(row.value.n)
    })
    row.value.n = 2
    await settle()
    expect(text()).toBe('1')
    api.triggerRef(row as Vue.Ref<Row>)
    await settle()
    expect(text()).toBe('2')
  })

  it('shallowReactive() shows a change of its own properties only', async () => {
    let state!: { row: Row }
    await show(() => {
      state = api.shallowReactive({ row: { n: 1 } })

      return () => String(state.row.n)
    })
    state.row.n = 2
    await settle()
    expect(text()).toBe('1')
    state.row = { n: 3 }
    await settle()
    expect(text()).toBe('3')
  })

  it('a row is the same one in the list, in a ref and in a property', async () => {
    await show(() => {
      const rows = reactive([{ n: 1 }])
      const chosen = ref<Row | null>(null)
      const state = reactive({ chosen: null as Row | null })
      chosen.value = rows[0]!
      state.chosen = rows[0]!

      return () => String(chosen.value === rows[0] && state.chosen === rows[0] && rows.includes(chosen.value!))
    })
    expect(text()).toBe('true')
  })

  it('a row that a component made and gave away is shown after that component is gone', async () => {
    let rows!: Row[]
    let open!: { value: boolean }
    const Dialog = defineComponent({
      props: ['add'],
      setup(props: { add: (row: Row) => void }) {
        const draft = reactive({ n: 1 })
        onMounted(() => props.add(draft))

        return () => h('i', null, [`draft ${draft.n}`])
      },
    } as never)
    const add = (row: Row) => {
      rows.push(row)
      open.value = false
    }
    await show(() => {
      rows = reactive([])
      open = ref(true)

      return () => (open.value ? h(Dialog, { add }) : rows.map((row) => row.n).join())
    })
    expect(text()).toBe('1')
    rows[0]!.n = 2
    await settle()
    expect(text()).toBe('2')
  })

  describe('elements that store themselves in an object', () => {
    type Store = (el: Element | null, index: number) => unknown

    /** Two list items that go through `store`, next to what `label` shows. */
    const items = (store: Store, label: () => unknown = () => '') =>
      h('ul', null, [
        ...[0, 1].map((index) => h('li', { ref: ((el: Element | null) => store(el, index)) as never })),
        String(label()),
      ])

    it.each<[string, () => [store: Store, elements: () => (Element | null)[]]]>([
      ['a list in a ref', () => {
        const elements = ref<(Element | null)[]>([])

        return [(el, index) => (elements.value[index] = el), () => elements.value]
      }],
      ['a list', () => {
        const elements = reactive<(Element | null)[]>([])

        return [(el, index) => (elements[index] = el), () => elements]
      }],
      ['a record', () => {
        const elements = reactive<Record<number, Element | null>>({})

        return [(el, index) => (elements[index] = el), () => Object.values(elements)]
      }],
      ['a Map', () => {
        const elements = reactive(new Map<number, Element | null>())

        return [(el, index) => elements.set(index, el), () => [...elements.values()]]
      }],
      ['a list in a reactive object', () => {
        const state = reactive({ elements: [] as (Element | null)[], error: null as string | null })

        return [(el, index) => (state.elements[index] = el), () => (state.error === null ? state.elements : [])]
      }],
    ])('%s: one render, and onMounted() sees the ones on the page', async (_what, make) => {
      let seen: (Element | null)[] = []
      await show(() => {
        const [store, elements] = make()
        onMounted(() => {
          seen = [...elements()]
        })

        return () => items(store)
      })
      expect(renders).toBe(1)
      expect(seen).toEqual([...page.querySelectorAll('li')])
    })

    it('one render when the same state has a property that is shown while it is empty', async () => {
      await show(() => {
        const state = reactive({ el: null as Element | null, error: null as string | null })

        return () => items((el, index) => index === 0 && (state.el = el), () => state.error ?? 'fine')
      })
      expect(renders).toBe(1)
      expect(text()).toBe('fine')
    })

    it.each<[string, () => [store: Store, label: () => unknown], string]>([
      ['how many there are', () => {
        const elements = reactive<(Element | null)[]>([])

        return [(el, index) => (elements[index] = el), () => elements.length]
      }, '2'],
      ['the names in a record', () => {
        const elements = reactive<Record<string, Element | null>>({})

        return [(el, index) => (elements[`e${index}`] = el), () => Object.keys(elements).join()]
      }, 'e0,e1'],
      ['the size of a Map', () => {
        const elements = reactive(new Map<number, Element | null>())

        return [(el, index) => elements.set(index, el), () => elements.size]
      }, '2'],
      ['a property', () => {
        const state = reactive({ el: null as Element | null })

        return [(el, index) => index === 0 && (state.el = el), () => state.el?.tagName ?? 'none']
      }, 'LI'],
      ['a ref', () => {
        const box = ref<Element | null>(null)

        return [(el, index) => index === 0 && (box.value = el), () => box.value?.tagName ?? 'none']
      }, 'LI'],
    ])('two renders when a render shows %s', async (_what, make, shown) => {
      await show(() => {
        const [store, label] = make()
        const guarded = (el: Element | null, index: number) => {
          if (renders < 20) store(el, index)
        }

        return () => items(guarded, label)
      })
      expect(text()).toBe(shown)
      expect(renders).toBe(2)
    })

    it('are gone for a render that reads them for the first time while they go', async () => {
      let isRead!: { value: boolean }
      let isThere!: { value: boolean }
      await show(() => {
        const state = reactive({ el: null as Element | null })
        isRead = ref(false)
        isThere = ref(true)
        const label = () => (state.el ? 'has it' : 'none')

        return () =>
          h('div', null, [
            isThere.value ? h('i', { ref: ((el: Element | null) => (state.el = el)) as never }) : null,
            isRead.value ? label() : 'closed',
          ])
      })
      isThere.value = false
      isRead.value = true
      await settle()
      expect(text()).toBe('none')
      expect(renders).toBe(3)
    })

    it('a list that onBeforeUpdate() empties holds the new ones after an update', async () => {
      let n!: { value: number }
      let elements!: { value: Element[] }
      await show(() => {
        n = ref(0)
        elements = ref([])
        onBeforeUpdate(() => {
          elements.value = []
        })

        return () => items((el) => el && elements.value.push(el), () => n.value)
      })
      n.value++
      await settle()
      expect(text()).toBe('1')
      expect(elements.value).toEqual([...page.querySelectorAll('li')])
      expect(renders).toBe(2)
    })
  })

  it('a change after the component is gone renders nothing', async () => {
    let state!: Row
    const stop = await show(() => {
      state = reactive({ n: 1 })

      return () => String(state.n)
    })
    stop()
    state.n = 2
    await settle()
    expect(renders).toBe(1)
  })

  describe('watch() follows', () => {
    it.each<[string, () => [source: unknown, options: object | undefined, change: () => unknown], number]>([
      ['a ref of a reactive() object with deep: true', () => {
        const row = ref(reactive({ inner: { n: 1 } }))

        return [row, { deep: true }, () => row.value.inner.n++]
      }, 1],
      ['not a ref of a reactive() object without it', () => {
        const row = ref(reactive({ inner: { n: 1 } }))

        return [row, undefined, () => row.value.inner.n++]
      }, 0],
      ['the first level with deep: 1', () => {
        const state = reactive({ inner: { n: 1 } })

        return [() => state, { deep: 1 }, () => (state.inner = { n: 2 })]
      }, 1],
      ['not the second level with deep: 1', () => {
        const state = reactive({ inner: { n: 1 } })

        return [() => state, { deep: 1 }, () => state.inner.n++]
      }, 0],
      ['a ref in a list with deep: true', () => {
        const n = ref(1)
        const list = ref([n])

        return [list, { deep: true }, () => n.value++]
      }, 1],
      ['the properties of a shallowReactive()', () => {
        const state = api.shallowReactive({ n: 1 })

        return [state, undefined, () => state.n++]
      }, 1],
      ['not a getter that gives the same object again', () => {
        const state = reactive({ n: 1, row: { n: 1 } })

        return [() => (state.n, state.row), undefined, () => state.n++]
      }, 0],
      ['a shallowRef() that triggerRef() triggers', () => {
        const row = shallowRef({ n: 1 })

        return [row, undefined, () => api.triggerRef(row)]
      }, 1],
      ['a list of sources, one of them the same object again', () => {
        const state = reactive({ n: 1, row: { n: 1 } })

        return [[() => (state.n, state.row)], undefined, () => state.n++]
      }, 0],
      ['a list of sources with a reactive() one', () => {
        const state = reactive({ n: 1 })

        return [[state], undefined, () => state.n++]
      }, 1],
      ['a reactive() no deeper than deep: false says', () => {
        const state = reactive({ inner: { n: 1 } })

        return [state, { deep: false }, () => state.inner.n++]
      }, 0],
    ])('%s', async (_what, make, times) => {
      const [source, options, change] = make()
      const called = vi.fn()
      const stop = api.watch(source as never, called, options)
      change()
      await settle()
      expect(called).toHaveBeenCalledTimes(times)
      stop()
    })
  })
})

describe('unlike Vue', () => {
  const { computed, defineComponent, reactive, ref, triggerRef, watch } = Layer
  const h = createElement

  const showLayer = async (render: () => unknown): Promise<() => void> => {
    const Page = defineComponent({
      setup: () => () => {
        renders++

        return h('div', null, render() as string)
      },
    })
    const stop = Layer.createApp(Page).mount(page) as () => void
    await settle()

    return stop
  }

  it('a change inside the object of a ref is none, until triggerRef() tells of it', async () => {
    const raw = [{ n: 1 }]
    let rows!: Layer.Ref<Row[]>
    const seen = vi.fn()
    await showLayer(() => {
      rows = ref(raw)
      const sum = computed(() => rows.value.reduce((all, row) => all + row.n, 0))
      watch(rows, () => seen('the ref'))
      watch([rows], () => seen('in a list'))
      watch(rows, () => seen('deep'), { deep: true })

      return `${rows.value.length} ${sum.value}`
    })
    expect(rows.value).toBe(raw)
    rows.value[0]!.n = 5
    rows.value.push({ n: 1 })
    rows.value = raw
    await settle()
    expect([text(), renders]).toEqual(['1 1', 1])
    expect(seen).not.toHaveBeenCalled()

    triggerRef(rows)
    await settle()
    expect([text(), renders]).toEqual(['2 6', 2])
    expect(seen.mock.calls.flat().sort()).toEqual(['deep', 'in a list', 'the ref'])
    rows.value = [{ n: 9 }]
    await settle()
    expect([text(), renders]).toEqual(['1 9', 3])
  })

  it('a write asks the component for a render whose state it goes through, not another one that holds the object', async () => {
    const store = reactive({ row: { n: 1 } })
    let own!: { row: Row }
    await showLayer(() => {
      const whole = reactive(store)
      own = reactive({ row: store.row })

      return `${whole.row.n} ${own.row.n}`
    })
    store.row.n = 2
    await settle()
    expect([text(), renders]).toEqual(['1 1', 1])
    own.row.n = 3
    await settle()
    expect([text(), renders]).toEqual(['3 3', 2])
    expect(Layer.toRaw(own.row)).toBe(Layer.toRaw(store.row))
  })

  describe('state asks for no render', () => {
    let home!: Home
    const page = () => {
      reactive({ n: 1 })
      home = homeOf(getCurrentCtx())

      return 'x'
    }

    it('when its component is gone', async () => {
      const stop = await showLayer(page)
      expect(home.render).not.toBeNull()
      stop()
      expect(home.render).toBeNull()
    })

    it('on a server', async () => {
      await renderToString(h(defineComponent({ setup: () => () => h('p', null, page()) }), null))
      expect(home.render).toBeNull()
    })
  })
})

it('what nobody follows any more is dropped from an object with many keys', () => {
  const kept = new Set<Map<unknown, unknown>>()
  const set = Map.prototype.set
  const spy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, key, value) {
    if ('limit' in this) kept.add(this)

    return set.call(this, key, value)
  })
  const state = Layer.reactive<Record<string, number>>({})
  for (let i = 0; i < 1000; i++) Layer.watchEffect(() => state[`key${i}`])()
  spy.mockRestore()
  const [signals] = kept
  expect(kept.size).toBe(1)
  expect(signals!.size).toBeLessThanOrEqual(16)
})

it('a key from outside never reaches the prototype', () => {
  const state = Layer.reactive<Record<string, unknown>>({})
  const raw = Layer.toRaw(state)
  for (const [key, value] of Object.entries(JSON.parse('{ "__proto__": { "admin": true }, "n": 1 }'))) state[key] = value
  expect(state.admin).toBeUndefined()
  expect(Object.getPrototypeOf(raw)).toBe(Object.prototype)
  expect(raw).toEqual({ n: 1 })
})
