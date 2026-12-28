/**
 * What a watcher or a `computed` makes in it must not take the place of the
 * component's own refs, which are found again by their order in `setup()`.
 * Every case runs on Vue and on this layer.
 */
import type { ComponentFn } from '@pyreon/core'
import { settle } from '@pyreon/test-utils/render-counter'
import * as Vue from 'vue'
import * as Layer from '../index'
import { createElement } from '../jsx-runtime'

type Api = Pick<
  typeof Vue,
  'computed' | 'defineComponent' | 'effectScope' | 'reactive' | 'ref' | 'watch' | 'watchEffect'
> & { h: typeof Vue.h }

let page: HTMLElement
let stop: () => void

beforeEach(() => {
  page = document.createElement('div')
})

afterEach(() => stop())

describe.each<[string, Api, (component: unknown) => () => void]>([
  ['Vue', Vue, (component) => {
    const app = Vue.createApp(component as Vue.Component)
    app.mount(page)

    return () => app.unmount()
  }],
  [
    'this layer',
    { ...Layer, h: createElement } as unknown as Api,
    (component) => Layer.createApp(component as ComponentFn).mount(page) as () => void,
  ],
])('on %s', (_name, api, mount) => {
  const { computed, defineComponent, effectScope, h, reactive, ref, watch, watchEffect } = api

  // `make` may return what the render function reads too
  it.each<[string, () => (() => unknown) | void]>([
    ['a ref in a computed', () => void computed(() => ref('inner').value).value],
    ['a ref in a computed that only the page reads', () => {
      const inner = computed(() => ref('inner').value)

      return () => inner.value
    }],
    ['a ref in watchEffect()', () => void watchEffect(() => void ref('inner'))],
    ['a computed in watchEffect()', () => void watchEffect(() => void computed(() => 1).value)],
    ['a watcher in a watcher', () => void watchEffect(() => void watchEffect(() => {}))],
    ['a ref in an immediate callback', () => void watch(() => 1, () => void ref('inner'), { immediate: true })],
    ['a ref in the callback of a list', () => void watch([() => 1], () => void ref('inner'), { immediate: true })],
    ['reactive() in the getter of a watcher', () => void watch(() => reactive({ a: 1 }).a, () => {})],
    ['a ref in effectScope()', () => void effectScope().run(() => ref('inner'))],
  ])('%s leaves the refs after it alone', async (_what, make) => {
    let own!: { value: string }
    stop = mount(
      defineComponent({
        setup() {
          const read = make()
          own = ref('own')

          return () => {
            read?.()

            return h('p', null, own.value)
          }
        },
      }),
    )
    for (const text of ['changed', 'changed again']) {
      own.value = text
      await settle()
      expect(page.textContent).toBe(text)
    }
  })
})
