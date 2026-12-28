/**
 * `hasInjectionContext()`, measured against `vue` 3.5.48: true in setup, in a
 * render function and in a lifecycle hook, false in an event handler and after
 * an `await`. A server render answers true until it ends, because `inject()`
 * finds what the page provided there.
 */
import { serverRenderers } from '@pyreon/test-utils/server'
import {
  createApp,
  defineComponent,
  h,
  hasInjectionContext,
  inject,
  onBeforeMount,
  onMounted,
  onServerPrefetch,
  onUnmounted,
  onUpdated,
  provide,
  ref,
} from '../index'
import { jsx } from '../jsx-runtime'

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

describe('hasInjectionContext()', () => {
  it('tells where inject() finds what the parents provide', async () => {
    const lines: string[] = []
    const note = (where: string) => void lines.push(`${where} ${hasInjectionContext()}`)
    const Page = defineComponent({
      setup() {
        const n = ref(1)
        note('setup')
        onBeforeMount(() => note('beforeMount'))
        onMounted(() => note('mounted'))
        onUpdated(() => note('updated'))
        onUnmounted(() => note('unmounted'))
        if (n.value === 1) void Promise.resolve().then(() => note('after an await'))

        return () => {
          note('render')

          return h('button', { onClick: () => (note('click'), n.value++) }, n.value)
        }
      },
    })
    note('outside')
    const el = document.createElement('div')
    document.body.append(el)
    const unmount = createApp(Page).mount(el)
    await settle()
    el.querySelector('button')?.click()
    await settle()
    unmount()
    el.remove()
    note('outside')
    expect(new Set(lines)).toEqual(
      new Set([
        'outside false',
        'setup true',
        'render true',
        'beforeMount true',
        'mounted true',
        'after an await false',
        'click false',
        'updated true',
        'unmounted true',
      ]),
    )
  })

  it.each(serverRenderers(jsx))('is true for a store that is used in onServerPrefetch() in %s', async (_name, render) => {
    const useStore = (): string => (hasInjectionContext() ? inject('store', 'nothing') : 'no context') as string
    const Child = defineComponent({
      setup() {
        let store = ''
        onServerPrefetch(async () => {
          await settle()
          store = useStore()
        })

        return () => h('i', null, store)
      },
    })
    const Page = defineComponent({
      setup() {
        provide('store', 'of this request')

        return () => h('p', null, h(Child, null))
      },
    })
    expect(await render(Page)).toContain('of this request')
    expect(hasInjectionContext()).toBe(false)
  })
})
