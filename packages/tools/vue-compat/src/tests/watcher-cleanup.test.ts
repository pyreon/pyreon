/** `onCleanup` of the watchers, measured against `vue` 3.5.48 with the same cases, in a component and outside one. */
import { createApp, defineComponent, h, onErrorCaptured, type Ref, ref, watch, watchEffect } from '../index'

type Register = (fn: () => void) => void
type Watcher = (n: Ref<number>, run: (value: number, onCleanup: Register) => void) => () => void

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

const inComponent = (start: (n: Ref<number>) => () => void): [n: Ref<number>, stop: () => void] => {
  let made!: [Ref<number>, () => void]
  const Page = defineComponent({
    setup() {
      const n = ref(0)
      made = [n, start(n)]

      return () => h('b', null)
    },
  })
  createApp(Page).mount(document.createElement('div'))

  return made
}

const outside = (start: (n: Ref<number>) => () => void): [n: Ref<number>, stop: () => void] => {
  const n = ref(0)

  return [n, start(n)]
}

const watchers: [name: string, watcher: Watcher][] = [
  ['watch', (n, run) => watch(n, (value, _old, onCleanup) => run(value, onCleanup), { immediate: true })],
  ['watch of a list', (n, run) => watch([n], ([value], _old, onCleanup) => run(value!, onCleanup), { immediate: true })],
  ['watchEffect', (n, run) => watchEffect((onCleanup) => run(n.value, onCleanup))],
]

afterEach(() => vi.restoreAllMocks())

describe.each([
  ['in a component', inComponent],
  ['outside a component', outside],
])('onCleanup %s', (_place, create) => {
  it.each(watchers)('%s runs every cleanup, before the next run and when it stops', async (_name, watcher) => {
    const lines: string[] = []
    const [n, stop] = create((source) =>
      watcher(source, (value, onCleanup) => {
        lines.push(`run ${value}`)
        onCleanup(() => lines.push(`first ${value}`))
        onCleanup(() => lines.push(`second ${value}`))
      }),
    )
    n.value = 1
    await settle()
    expect(lines).toEqual(['run 0', 'first 0', 'second 0', 'run 1'])
    stop()
    stop()
    expect(lines.slice(4)).toEqual(['first 1', 'second 1'])
  })

  it.each(watchers)('%s does not follow what a cleanup reads', async (_name, watcher) => {
    const lines: string[] = []
    const other = ref(0)
    const [n, stop] = create((source) =>
      watcher(source, (value, onCleanup) => {
        lines.push(`run ${value}`)
        onCleanup(() => lines.push(`cleanup ${other.value}`))
      }),
    )
    n.value = 1
    await settle()
    other.value = 1
    await settle()
    expect(lines).toEqual(['run 0', 'cleanup 0', 'run 1'])
    stop()
  })
})

it('hands a cleanup that throws to onErrorCaptured() and runs the next one', async () => {
  const lines: string[] = []
  let n!: Ref<number>
  const Child = defineComponent({
    setup() {
      n = ref(0)
      watch(n, (_value, _old, onCleanup) => {
        onCleanup(() => {
          throw new Error('failed')
        })
        onCleanup(() => lines.push('next'))
      })

      return () => h('b', null)
    },
  })
  const Page = defineComponent({
    setup() {
      onErrorCaptured((error, _instance, info) => {
        lines.push(`${error.message} in ${info}`)

        return false
      })

      return () => h('p', null, h(Child, null))
    },
  })
  createApp(Page).mount(document.createElement('div'))
  for (const value of [1, 2]) {
    n.value = value
    await settle()
  }
  expect(lines).toEqual(['failed in watcher cleanup function', 'next'])
})
