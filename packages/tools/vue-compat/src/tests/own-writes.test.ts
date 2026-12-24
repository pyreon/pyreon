/**
 * As in Vue, what a watcher writes itself does not ask for another run, also when it
 * has read it. A change from outside does. All numbers are those of Vue 3.5.48.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { computed, nextTick, reactive, ref, watch, watchEffect } from '../index'
import { jsx } from '../jsx-runtime'

interface Watched {
  change: () => void
  shown: () => unknown
}

/** `ran` counts the runs, and ends a watcher that does not stop by itself. */
type Setup = (ran: () => void) => Watched

const outside = (setup: Setup, ran: () => void): Watched => setup(ran)

const inComponent = (setup: Setup, ran: () => void): Watched => {
  let watched: Watched | undefined
  const Watcher = () => {
    const made = setup(ran)
    watched ??= made

    return h('p', null)
  }
  onTestFinished(mount(jsx(Watcher, {}), document.createElement('div')))

  return watched!
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn')
})

afterEach(() => warn.mockRestore())

describe.each([
  ['outside of a component', outside],
  ['in a component', inComponent],
])('%s', (_, make) => {
  /** The runs and what is shown: at the start, after a change, and after another one. */
  const follow = async (setup: Setup): Promise<unknown[]> => {
    let runs = 0
    const { change, shown } = make(setup, () => {
      if (++runs > 200) throw new Error('it does not stop')
    })
    await nextTick()
    const seen: unknown[] = [[runs, shown()]]
    for (let i = 0; i < 2; i++) {
      change()
      await nextTick()
      seen.push([runs, shown()])
    }
    expect(warn).not.toHaveBeenCalled()

    return seen
  }

  it.each([undefined, 'sync'] as const)('a counter of its own runs, flush: %s', async (flush) => {
    const seen = await follow((ran) => {
      const a = ref(0)
      const n = ref(0)
      watchEffect(
        () => {
          ran()
          n.value = n.value + 1
          void a.value
        },
        flush && { flush },
      )

      return { change: () => a.value++, shown: () => n.value }
    })
    expect(seen).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ])
  })

  it('a counter with a limit takes one step in a run', async () => {
    const seen = await follow((ran) => {
      const a = ref(0)
      const n = ref(0)
      watchEffect(() => {
        ran()
        void a.value
        if (n.value < 5) n.value++
      })

      return { change: () => a.value++, shown: () => n.value }
    })
    expect(seen).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ])
  })

  it('a flag that the cleanup takes back', async () => {
    const seen = await follow((ran) => {
      const a = ref(0)
      const busy = ref(false)
      watchEffect((onCleanup) => {
        ran()
        void a.value
        if (!busy.value) busy.value = true
        onCleanup(() => {
          busy.value = false
        })
      })

      return { change: () => a.value++, shown: () => busy.value }
    })
    expect(seen).toEqual([
      [1, true],
      [2, true],
      [3, true],
    ])
  })

  it('a property of a reactive object, and a list', async () => {
    const seen = await follow((ran) => {
      const a = ref(0)
      const state = reactive({ n: 0, list: [] as number[] })
      watchEffect(() => {
        ran()
        state.n++
        state.list.push(a.value)
      })

      return { change: () => a.value++, shown: () => `${state.n} ${state.list.join()}` }
    })
    expect(seen).toEqual([
      [1, '1 0'],
      [2, '2 0,1'],
      [3, '3 0,1,2'],
    ])
  })

  it('a computed of what it writes', async () => {
    const seen = await follow((ran) => {
      const a = ref(0)
      const n = ref(0)
      const double = computed(() => n.value * 2)
      watchEffect(() => {
        ran()
        void a.value
        n.value = double.value + 1
      })

      return { change: () => a.value++, shown: () => n.value }
    })
    expect(seen).toEqual([
      [1, 1],
      [2, 3],
      [3, 7],
    ])
  })

  it('a write from outside runs it, directly and through computeds', async () => {
    let next = 10
    const seen = await follow((ran) => {
      const n = ref(0)
      const double = computed(() => n.value * 2)
      const more = computed(() => double.value + 1)
      watchEffect(() => {
        ran()
        n.value = more.value
      })

      return { change: () => (n.value = next++), shown: () => n.value }
    })
    expect(seen).toEqual([
      [1, 1],
      [2, 21],
      [3, 23],
    ])
  })

  it('two that feed each other go on until nothing changes', async () => {
    const seen = await follow((ran) => {
      const a = ref(0)
      const x = ref(0)
      const y = ref(0)
      watchEffect(() => {
        ran()
        void a.value
        x.value = y.value + 1
      })
      watchEffect(() => {
        y.value = Math.min(x.value, 3)
      })

      return { change: () => a.value++, shown: () => [x.value, y.value] }
    })
    expect(seen).toEqual([
      [4, [4, 3]],
      [5, [4, 3]],
      [6, [4, 3]],
    ])
  })

  it('the getter of `watch`', async () => {
    let calls = 0
    const seen = await follow((ran) => {
      const a = ref(0)
      const n = ref(0)
      watch(
        () => {
          ran()
          void a.value

          return ++n.value
        },
        () => {
          calls++
        },
      )

      return { change: () => a.value++, shown: () => [n.value, calls] }
    })
    expect(seen).toEqual([
      [1, [1, 0]],
      [2, [2, 1]],
      [3, [3, 2]],
    ])
  })

  it('a `sync` callback that writes its own source is called again', async () => {
    const seen = await follow((ran) => {
      const a = ref(0)
      watch(
        a,
        () => {
          ran()
          if (a.value < 5) a.value++
        },
        { flush: 'sync' },
      )

      return { change: () => a.value++, shown: () => a.value }
    })
    expect(seen).toEqual([
      [0, 0],
      [5, 5],
      [6, 6],
    ])
  })
})
