/**
 * What `onMounted()` and `onUpdated()` make ends with the component. The expected values are those of `vue` 3.5.48 with the same cases.
 */
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { computed, onMounted, onUpdated, ref, watch, watchEffect } from '../index'
import { jsx } from '../jsx-runtime'

const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))
const store = signal(0)
let log: string[] = []

beforeEach(() => {
  store.set(0)
  log = []
})

it.each([
  {
    name: 'watch()',
    make: () => {
      watch(store, (value) => {
        log.push(`${value}`)
      })
    },
    lines: ['1', 'gone'],
  },
  {
    name: 'watchEffect() of a computed()',
    make: () => {
      const doubled = computed(() => store() * 2)
      watchEffect(() => {
        log.push(`${doubled.value}`)
      })
    },
    lines: ['0', '2', 'gone'],
  },
  {
    name: 'the cleanup of a watchEffect()',
    make: () => {
      watchEffect((onCleanup) => {
        const value = store()
        onCleanup(() => {
          log.push(`end ${value}`)
        })
      })
    },
    lines: ['end 0', 'end 1', 'gone'],
  },
])('$name in onMounted() ends with the component', async ({ make, lines }) => {
  const Page = (): VNodeChild => {
    onMounted(make)

    return jsx('p', { children: 'x' })
  }
  const stop = mount(jsx(Page, {}), document.createElement('div'))
  await wait()
  store.set(1)
  await wait()
  expect(_hasSubscribers(store)).toBe(true)
  stop()
  await wait()
  log.push('gone')
  store.set(2)
  await wait()
  expect(log).toEqual(lines)
  expect(_hasSubscribers(store)).toBe(false)
})

it('a watcher made in onUpdated() ends with the component', async () => {
  let change!: () => void
  const Page = (): VNodeChild => {
    const count = ref(0)
    change = () => {
      count.value++
    }
    onUpdated(() => {
      const at = count.value
      watchEffect(() => {
        log.push(`${at}: ${store()}`)
      })
    })

    return jsx('p', { children: String(count.value) })
  }
  const stop = mount(jsx(Page, {}), document.createElement('div'))
  await wait()
  change()
  await wait()
  store.set(1)
  await wait()
  expect(log).toEqual(['1: 0', '1: 1'])
  stop()
  await wait()
  expect(_hasSubscribers(store)).toBe(false)
})
