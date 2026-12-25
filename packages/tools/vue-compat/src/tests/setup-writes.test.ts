/**
 * What `setup()` writes is there for the render that follows, so it asks for no
 * other one, as in Vue. `n.value++` in `setup()` asked for a render, which ran
 * `setup()` again, without end. Expected values from Vue 3.5.48. Each writer
 * stops after 20 runs, so a loop fails the test instead of hanging it.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { settle } from '@pyreon/test-utils/render-counter'
import {
  createApp,
  defineComponent,
  reactive,
  type Ref,
  ref,
  shallowRef,
  triggerRef,
  watch,
} from '../index'
import { createElement as h } from '../jsx-runtime'

let writes: number
let renders: number
let el: HTMLElement
let stop: () => void

const write = (change: () => unknown): void => {
  if (writes++ < 20) change()
}

const component = (setup: () => () => VNodeChild): ComponentFn =>
  defineComponent({
    setup() {
      const render = setup()

      return () => {
        renders++

        return h('p', null, render())
      }
    },
  })

async function show(setup: () => () => VNodeChild): Promise<void> {
  stop = createApp(component(setup)).mount(el)
  await settle()
}

beforeEach(() => {
  writes = 0
  renders = 0
  el = document.createElement('div')
})

afterEach(() => stop())

describe('a write in setup()', () => {
  it.each<[string, () => () => VNodeChild, string]>([
    ['to a ref', () => {
      const n = ref(1)
      write(() => n.value++)

      return () => n.value
    }, '2'],
    ['to a reactive object', () => {
      const state = reactive({ n: 1 })
      write(() => state.n++)

      return () => state.n
    }, '2'],
    ['to a reactive list', () => {
      const state = reactive({ rows: ['a'] })
      write(() => state.rows.push('b'))

      return () => state.rows.join()
    }, 'a,b'],
    ['by triggerRef()', () => {
      const box = shallowRef({ n: 1 })
      write(() => {
        box.value.n = 2
        triggerRef(box)
      })

      return () => box.value.n
    }, '2'],
    ['by an immediate watcher', () => {
      const n = ref(1)
      const twice = ref(0)
      watch(n, (value) => write(() => (twice.value = value * 2 + writes)), { immediate: true })

      return () => twice.value
    }, '3'],
  ])('%s: one render, with the new value', async (_what, setup, text) => {
    await show(setup)
    expect(renders).toBe(1)
    expect(el.textContent).toBe(text)
  })

  it('renders the component above whose state it is', async () => {
    const Child = defineComponent<{ found: (n: number) => void }>({
      setup(props) {
        write(() => props.found(5))

        return () => null
      },
    })
    await show(() => {
      const n = ref(1)

      return () => [n.value, h(Child, { found: (value) => (n.value = value) })]
    })
    expect(renders).toBe(2)
    expect(el.textContent).toBe('5')
  })

  it('leaves the writes after it alone: each asks for a render', async () => {
    let n!: Ref<number>
    await show(() => {
      n = ref(1)
      write(() => n.value++)

      return () => n.value
    })
    writes = 20 // the second render runs setup() again
    n.value = 7
    await settle()
    expect(renders).toBe(2)
    expect(el.textContent).toBe('7')
  })
})
