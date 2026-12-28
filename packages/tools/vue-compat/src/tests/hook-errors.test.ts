/** A lifecycle hook that throws does not stop the hooks after it, as in the production build of `vue` 3.5.48. */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { createApp, defineComponent, h, onBeforeUpdate, onMounted, onUnmounted, onUpdated, ref } from '../index'

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const component = (setup: () => () => VNodeChild): ComponentFn => defineComponent({ setup })

afterEach(() => vi.restoreAllMocks())

it.each([
  ['onMounted', onMounted],
  ['onBeforeUpdate', onBeforeUpdate],
  ['onUpdated', onUpdated],
  ['onUnmounted', onUnmounted],
])('%s: the hook after one that throws runs, and the error is logged once', async (_name, hook) => {
  const logged: unknown[] = []
  spyOnErrors().mockImplementation((...args) => void logged.push(args.at(-1)))
  const error = new Error('failed')
  const lines: string[] = []
  const n = ref(1)
  const Child = component(() => {
    const m = ref(1)
    onMounted(() => (m.value = n.value + 1))
    hook(() => {
      throw error
    })
    hook(() => void lines.push('next'))

    return () => h('b', null, m.value)
  })
  const Sibling = component(() => {
    hook(() => void lines.push('sibling'))
    const m = ref(1)
    onMounted(() => (m.value = 2))

    return () => h('b', null, m.value)
  })
  const el = document.createElement('div')
  const unmount = createApp(component(() => () => h('p', null, h(Child, null), h(Sibling, null)))).mount(el)
  await settle()
  expect(el.textContent).toBe('22')
  unmount()
  expect(lines).toEqual(['next', 'sibling'])
  expect(logged).toEqual([error])
})
