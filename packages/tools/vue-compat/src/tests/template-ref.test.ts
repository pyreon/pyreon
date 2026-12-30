/**
 * A template ref made in a component re-rendered it without end (#5447): the
 * element it got asked for a render, which made a new element. An element stays
 * over the renders now, and a write asks for a render only when a render has
 * read the ref and the value is another one. The cases run through `createApp().mount()`, the first ones through
 * hydration too, with a render counter that ends a loop by throwing.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { For, h, lazy, nativeCompat, Show, Suspense } from '@pyreon/core'
import { computed as pyreonComputed, signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { renderCounter, settle } from '@pyreon/test-utils/render-counter'
import {
  computed,
  createApp,
  defineComponent,
  onMounted,
  onUpdated,
  type Ref,
  ref,
  shallowRef,
  TransitionGroup,
  watch,
  watchEffect,
} from '../index'
import { jsx } from '../jsx-runtime'

type ElementRef = Ref<Element | null>
type Start = (component: ComponentFn) => Promise<() => void>

const renders = renderCounter()
let el: HTMLElement

const mounted: Start = async (component) => {
  const stop = createApp(component).mount(el)
  await settle()

  return stop
}

const hydrated: Start = async (component) => {
  el.innerHTML = await renderToString(jsx(component, {}))
  await settle()
  renders.reset()
  const stop = hydrateRoot(el, jsx(component, {}))
  await settle()

  return stop
}

beforeEach(() => {
  renders.reset()
  el = document.createElement('div')
  document.body.append(el)
})

afterEach(() => el.remove())

const height = (node: Element | null): number => (node === null ? 0 : node.tagName.length * 10)

/** A component whose render function counts, as `setup` returning a function. */
const counted = (setup: () => () => VNodeChild): ComponentFn =>
  defineComponent({
    setup() {
      const render = setup()

      return () => {
        renders.hit()

        return render()
      }
    },
  })

describe.each([
  ['mounted', mounted],
  ['hydrated', hydrated],
])('a template ref that no render reads, %s', (_name, start) => {
  it.each([
    ['ref', ref],
    ['shallowRef', shallowRef],
  ])('%s() holds the element in onMounted, after one render', async (_kind, create) => {
    let seen: Element | null = null
    await start(
      counted(() => {
        const input = create<Element | null>(null)
        onMounted(() => {
          seen = input.value
        })

        return () => jsx('input', { ref: input })
      }),
    )
    expect(renders.count()).toBe(1)
    expect(seen).toBe(el.querySelector('input'))
  })

  it('takes a function that writes the ref', async () => {
    let input!: ElementRef
    await start(
      counted(() => {
        input = ref<Element | null>(null)

        return () =>
          jsx('input', {
            ref: (node: Element | null) => {
              input.value = node
            },
          })
      }),
    )
    expect(renders.count()).toBe(1)
    expect(input.value).toBe(el.querySelector('input'))
  })

  it.each<[string, (box: ElementRef, found: (node: Element) => void) => void]>([
    ['watch', (box, found) => {
      watch(box, (node) => {
        if (node) found(node)
      })
    }],
    ['watchEffect', (box, found) => {
      watchEffect(() => {
        if (box.value) found(box.value)
      })
    }],
  ])('%s() sees the element', async (_kind, follow) => {
    let seen: Element | null = null
    await start(
      counted(() => {
        const box = ref<Element | null>(null)
        follow(box, (node) => {
          seen = node
        })

        return () => jsx('p', { ref: box })
      }),
    )
    expect(renders.count()).toBe(1)
    expect(seen).toBe(el.querySelector('p'))
  })
})

const found = (box: { value: unknown }): string => (box.value ? 'has it' : 'none')
const Finder = nativeCompat<ComponentFn>((props) => h('i', null, () => found(props.box as ElementRef)))

describe('a template ref on updates', () => {
  it('holds the element on the page, and null after the removal', async () => {
    let input!: ElementRef
    let n!: Ref<number>
    const stop = await mounted(
      counted(() => {
        input = ref<Element | null>(null)
        n = ref(0)

        return () => jsx('p', { ref: input, children: `n ${n.value}` })
      }),
    )
    n.value++
    await settle()
    expect(renders.count()).toBe(2)
    expect(el.textContent).toBe('n 1')
    expect(input.value).toBe(el.querySelector('p'))

    stop()
    expect(input.value).toBeNull()
  })

  it.each<[string, (box: ElementRef) => () => VNodeChild]>([
    ['itself', (box) => () => found(box)],
    ['through a computed that onMounted read first', (box) => {
      const known = computed(() => box.value)
      onMounted(() => void known.value)

      return () => found(known)
    }],
  ])('renders again when a later render reads it %s and the element goes', async (_how, reader) => {
    let shown!: Ref<boolean>
    let open!: Ref<boolean>
    await mounted(
      counted(() => {
        const box = ref<Element | null>(null)
        const read = reader(box)
        shown = ref(false)
        open = ref(true)

        return () => [
          jsx('b', { children: shown.value ? read() : 'off' }),
          open.value ? jsx('i', { ref: box }) : null,
        ]
      }),
    )
    expect(renders.count()).toBe(1)

    // The element goes in the render that reads the ref for the first time.
    shown.value = true
    open.value = false
    await settle()
    expect(el.querySelector('b')?.textContent).toBe('none')
  })

  it('renders for an element that another template ref brings', async () => {
    await mounted(
      counted(() => {
        const first = ref<Element | null>(null)
        const second = ref<Element | null>(null)

        return () => [
          jsx('p', { ref: first }),
          first.value ? jsx('q', { ref: second }) : null,
          jsx('b', { children: found(second) }),
        ]
      }),
    )
    expect(el.textContent).toBe('has it')
    expect(renders.count()).toBe(3)
  })

  it('renders once more for what a function ref measures', async () => {
    await mounted(
      counted(() => {
        const width = ref(0)
        const measure = (node: Element | null) => {
          width.value = node ? 7 : 0
        }

        return () => jsx('p', { ref: measure, children: width.value })
      }),
    )
    expect(el.textContent).toBe('7')
    expect(renders.count()).toBe(2)
  })

  // Vue calls a function ref after every render, so this one asks for the next.
  it('is stopped as in Vue when a function ref stores a new object each time', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    let count = 0
    await mounted(
      defineComponent({
        setup() {
          const box = ref({ size: 0 })
          const store = () => {
            box.value = { size: 7 }
          }

          return () => {
            if (++count > 200) throw new Error('endless')

            return jsx('p', { ref: store, children: box.value.size })
          }
        },
      }),
    )
    const messages = said.mock.calls.join()
    said.mockRestore()
    expect(messages).toContain('after 100 renders in a row')
    expect(el.textContent).toBe('7')
    expect(count).toBeLessThan(110)
  })

  it('renders once for another change when the page shows it', async () => {
    let n!: Ref<number>
    await mounted(
      counted(() => {
        const box = ref<Element | null>(null)
        n = ref(0)

        return () => jsx('p', { ref: box, children: [n.value, found(box)] })
      }),
    )
    renders.reset()
    n.value++
    await settle()
    expect(el.textContent).toBe('1has it')
    expect(renders.count()).toBe(1)
  })
})

// A Pyreon component is no part of a render here. What it reads in a function,
// and what its row reads, follows the ref by itself.
describe.each<[string, (box: ElementRef) => VNodeChild]>([
  ['a native component', (box) => jsx(Finder, { box })],
  ['a <For> row', (box) => jsx(For, {
    each: () => ['row'],
    by: (row: string) => row,
    children: () => jsx('i', { children: found(box) }),
  })],
])('a template ref that only %s shows', (_what, view) => {
  it('is right when an element after it stores itself, once', async () => {
    await mounted(
      counted(() => {
        const box = ref<Element | null>(null)
        const store = (node: Element | null) => {
          if (node && !box.value) box.value = node
        }

        return () => [view(box), jsx('b', { ref: store })]
      }),
    )
    expect(el.textContent).toBe('has it')
    // The component around it does not render for that.
    expect(renders.count()).toBe(1)
  })

  it('is right when a signal takes the element away without a render', async () => {
    const open = signal(true)
    await mounted(
      counted(() => {
        const box = ref<Element | null>(null)

        return () => [jsx(Show, { when: () => open(), children: jsx('b', { ref: box }) }), view(box)]
      }),
    )
    expect(el.textContent).toBe('has it')

    open.set(false)
    await settle()
    expect(el.textContent).toBe('none')
  })
})

it('a Pyreon component that reads a template ref in its body keeps what it was then', async () => {
  const Reads = nativeCompat<ComponentFn>((props) => h('i', null, found(props.box as ElementRef)))
  await mounted(
    counted(() => {
      const box = ref<Element | null>(null)

      return () => [jsx(Reads, { box }), jsx('b', { ref: box })]
    }),
  )
  expect(el.textContent).toBe('none')
  expect(renders.count()).toBe(1)
})

/**
 * Each of these reads or measures a template ref in a way that used to ask for
 * a render per new element. `after` is the number of renders until it is quiet,
 * first after the start and then after one update.
 */
describe.each([
  ['mounted', mounted],
  ['hydrated', hydrated],
])('a template ref settles when it is only watched or measured, %s', (_name, start) => {
  it.each<[string, number, number, (box: ElementRef, h: Ref<number>) => void]>([
    ['a watcher writes the measured height', 2, 3, (box, h) => {
      watch(box, (node) => {
        h.value = height(node)
      })
    }],
    ['onUpdated writes the measured height', 1, 3, (box, h) => {
      onUpdated(() => {
        h.value = height(box.value)
      })
    }],
    ['an immediate watcher reads it in its callback', 1, 2, (box, h) => {
      watch(h, () => void box.value, { immediate: true })
    }],
    ['an immediate watcher has it as its source', 1, 2, (box) => {
      watch(() => box.value, () => {}, { immediate: true })
    }],
    ['an immediate watcher has it in its list of sources', 1, 2, (box, h) => {
      watch([box, h], () => {}, { immediate: true })
    }],
    ['an immediate watcher of a list reads it in its callback', 1, 2, (box, h) => {
      watch([h], () => void box.value, { immediate: true })
    }],
    ['a sync watcher reads it while the body runs', 1, 2, (box) => {
      const turn = ref(0)
      watch(turn, () => void box.value, { flush: 'sync' })
      turn.value = 1
    }],
    ['a computed that only onMounted reads', 1, 2, (box) => {
      const ready = computed(() => box.value !== null)
      onMounted(() => void ready.value)
    }],
    ['a computed over a computed that only onMounted reads', 1, 2, (box) => {
      const ready = computed(() => box.value !== null)
      const label = computed(() => (ready.value ? 'ready' : 'waits'))
      onMounted(() => void label.value)
    }],
  ])('%s', async (_what, first, afterUpdate, use) => {
    let n!: Ref<number>
    await start(
      counted(() => {
        const box = ref<Element | null>(null)
        const h = ref(0)
        n = ref(0)
        use(box, h)

        return () => jsx('p', { ref: box, children: `${n.value} ${h.value}` })
      }),
    )
    expect(renders.count()).toBe(first)

    n.value++
    await settle()
    expect(renders.count()).toBe(afterUpdate)
  })
})

describe('a computed over a template ref', () => {
  it.each<[string, (box: ElementRef) => () => unknown]>([
    ['read by a render from its cache', (box) => {
      const known = computed(() => box.value)
      onMounted(() => void known.value)

      return () => known.value
    }],
    ['read by a render through a second computed', (box) => {
      const known = computed(() => box.value)
      const label = computed(() => (known.value ? 'has it' : null))
      onMounted(() => void label.value)

      return () => label.value
    }],
  ])('%s: the render that loses the element shows it', async (_how, reader) => {
    let open!: Ref<boolean>
    let shown!: Ref<boolean>
    await mounted(
      counted(() => {
        const box = ref<Element | null>(null)
        const read = reader(box)
        open = ref(true)
        shown = ref(false)

        return () => [
          jsx('b', { children: !shown.value ? 'off' : read() ? 'has it' : 'none' }),
          open.value ? jsx('i', { ref: box }) : null,
        ]
      }),
    )
    shown.value = true
    open.value = false
    await settle()
    expect(el.querySelector('b')?.textContent).toBe('none')
  })

  it('a shown one starts to read it in the render that loses the element', async () => {
    let on!: Ref<boolean>
    let open!: Ref<boolean>
    await mounted(
      counted(() => {
        const box = ref<Element | null>(null)
        on = ref(false)
        open = ref(true)
        const label = computed(() => (!on.value ? 'off' : box.value ? 'has it' : 'none'))

        return () => [
          jsx('b', { children: label.value }),
          open.value ? jsx('i', { ref: box }) : null,
        ]
      }),
    )
    expect(el.textContent).toBe('off')

    on.value = true
    open.value = false
    await settle()
    expect(el.textContent).toBe('none')
  })
})

const Reader: ComponentFn = (props) => h('i', null, String((props.n as Ref<number>).value))
const Follower: ComponentFn = (props) => h('i', null, () => String((props.n as Ref<number>).value))
/** Runs its body once, as every component of Pyreon's own does. */
const NativeReader = nativeCompat<ComponentFn>((props) => Follower(props))

/** Mounts a tree of its own into its element, as a wrapper around a chart or an editor does. */
const MountsInside = nativeCompat<ComponentFn>((props) => {
  let stop: (() => void) | undefined

  return h('div', {
    ref: (node: Element | null) => {
      stop?.()
      stop = node ? mount(Follower(props), node) : undefined
    },
  })
})

const Never = lazy(() => new Promise<{ default: ComponentFn }>(() => {}))

describe('a write to a ref', () => {
  it.each<[string, (n: Ref<number>) => unknown, number, string]>([
    ['that the render reads', (n) => n.value, 2, '1'],
    ['that only a watcher reads', () => 'x', 1, 'x'],
  ])('%s', async (_what, read, count, text) => {
    let seen = 0
    await mounted(
      counted(() => {
        const n = ref(0)
        watchEffect(() => {
          seen = n.value
        })
        onMounted(() => {
          n.value = 1
        })

        return () => jsx('p', { children: String(read(n)) })
      }),
    )
    expect(seen).toBe(1)
    expect(renders.count()).toBe(count)
    expect(el.textContent).toBe(text)
  })

  it('that a function reads which a <TransitionGroup> calls for its rows', async () => {
    let n!: Ref<number>
    let rows!: Ref<string[]>
    await mounted(
      counted(() => {
        n = ref(0)
        rows = ref<string[]>([])

        return () =>
          jsx(TransitionGroup, {
            items: () => rows.value,
            by: (row: string) => row,
            render: () => jsx('i', { children: String(n.value) }),
          })
      }),
    )
    rows.value = ['row']
    await settle()
    expect(el.textContent).toBe('0')

    n.value = 1
    await settle()
    expect(el.textContent).toBe('1')
  })

  // Pyreon calls these readers itself, outside of a render: from an effect, or
  // later. Nothing tells the ref about them.
  describe.each<[string, number, (n: Ref<number> | Ref<number | null>) => () => VNodeChild]>([
    ['the function fallback of a <Suspense>', 1, (n) => () => jsx(Suspense, {
      fallback: () => jsx('i', { children: String(n.value) }),
      children: jsx(Never, {}),
    })],
    // The render calls this one.
    ['a computed of @pyreon/reactivity', 2, (n) => {
      const label = pyreonComputed(() => `${n.value}`)

      return () => jsx('i', { children: label() })
    }],
    ['a tree that an element ref mounts', 1, (n) => () => jsx(MountsInside, { n })],
  ])('that only %s reads', (_what, each, setup) => {
    it('from outside', async () => {
      let n!: Ref<number>
      await mounted(
        counted(() => {
          n = ref(0)

          return setup(n)
        }),
      )
      expect(el.textContent).toBe('0')

      n.value = 1
      await settle()
      expect(el.textContent).toBe('1')
    })

    it('from the function ref of an element that measures it, first 7 and then 8', async () => {
      let size = 7
      let turn!: Ref<number>
      await mounted(
        counted(() => {
          const n = ref(0)
          turn = ref(0)
          const view = setup(n)
          const measure = (node: Element | null) => {
            if (node) n.value = size
          }

          return () => [view(), jsx('p', { ref: measure, title: String(turn.value) })]
        }),
      )
      expect(renders.count()).toBe(each)
      expect(el.textContent).toBe('7')

      size = 8
      turn.value++
      await settle()
      expect(renders.count()).toBe(2 * each)
      expect(el.textContent).toBe('8')
    })

    it('a number that comes and goes with its element', async () => {
      let open!: Ref<boolean>
      await mounted(
        counted(() => {
          const n = ref<number | null>(null)
          open = ref(true)
          const view = setup(n)
          const measure = (node: Element | null) => {
            if (node) n.value = height(node)
            else if (!open.value) n.value = null
          }

          return () => [view(), open.value ? jsx('p', { ref: measure }) : null]
        }),
      )
      expect(el.textContent).toBe('10')

      open.value = false
      await settle()
      expect(el.textContent).toBe('null')
    })
  })

  // The body of the component that made the ref never reads it here.
  describe.each<[string, (n: Ref<number>) => VNodeChild]>([
    ['a child', (n) => jsx(Reader, { n })],
    ['a native component', (n) => jsx(NativeReader, { n })],
    ['a <For> row', (n) => jsx(For, {
      each: () => ['row'],
      by: (row: string) => row,
      children: () => jsx('i', { children: String(n.value) }),
    })],
  ])('that only %s reads', (_what, view) => {
    it('from outside', async () => {
      let n!: Ref<number>
      await mounted(
        counted(() => {
          n = ref(0)

          return () => view(n)
        }),
      )
      expect(el.textContent).toBe('0')

      n.value = 1
      await settle()
      expect(el.textContent).toBe('1')
    })

    it('from the function ref of an element that measures it', async () => {
      await mounted(
        counted(() => {
          const n = ref(0)
          const measure = (node: Element | null) => {
            if (node) n.value = height(node)
          }

          return () => [view(n), jsx('p', { ref: measure })]
        }),
      )
      expect(renders.count()).toBe(1)
      expect(el.textContent).toBe('10')
    })
  })

  it.each<[string, () => unknown, number]>([
    ['a number', () => 7, 1],
    ['a string', () => 'same', 1],
    ['null', () => null, 1],
    ['an object', () => ({ a: 1 }), 1],
  ])('that is shown, writing back %s', async (_what, make, count) => {
    const value = make()
    let box!: Ref<unknown>
    await mounted(
      counted(() => {
        box = ref<unknown>(value)

        return () => jsx('p', { children: String(box.value) })
      }),
    )
    box.value = value
    await settle()
    expect(renders.count()).toBe(count)
  })
})
