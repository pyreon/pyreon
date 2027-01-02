/**
 * Random pages run on Vue itself and on this layer: components with state,
 * props, slots, hooks, watchers and provided values, in lists with and without
 * keys and below conditions. After each step both must agree on what the page
 * shows, on which elements were kept and which are new, and for each component
 * on every setup, render, hook and watcher in its order, and on every call of a
 * function ref.
 *
 * Not compared is what comes first of several new children, of several refs and
 * of several watchers with `flush: 'sync'`: Vue goes through a list from both
 * ends, sets a ref while it goes on with the other elements, and calls those
 * watchers in the order in which they follow a value. So they write nothing
 * here, and no watcher does while a component is set up. A `computed()` that changes and changes back before the flush asks for a
 * render here and not in Vue, so none follows a value that is written twice. Of
 * two watchers of a component, one that follows a value through a `computed()`
 * comes second here. Vue calls a function ref after each render with the element
 * it has already; compared is that it gets each element, and `null` for each. It
 * also renders a component with children again whenever a slot shows it again.
 * That is not needed here, so there is none in a slot.
 *
 * A failure prints its seed, the page and the steps. `FUZZ_SEED=<n>` runs that
 * page alone, `FUZZ_RUNS=<n>` runs so many, from that seed or from 0.
 */
import type { Ref } from 'vue'
import { type Api, layer, Side, vue } from './fixtures/two-sides'

const { FUZZ_SEED, FUZZ_RUNS } = process.env
const FIRST = Number(FUZZ_SEED ?? 0)
const RUNS = Number(FUZZ_RUNS ?? (FUZZ_SEED === undefined ? 150 : 1))
const STEPS = 6
const COMPONENTS = 4
const SHARED = 3
/** The one of them that watchers write. */
const WATCHED = SHARED - 1
const LISTS = 2

/**
 * Where a value comes from: `s0` the page, `o0` the component itself, `c0` a computed of it, `a` a prop, `i` what was
 * injected, `row`.
 */
type Read = string

/** The number makes it another one than those of its siblings. */
type Key = [number: number, read: Read]

type View =
  | { is: 'text'; read: Read }
  | { is: 'element'; tag: string; key?: Key; title?: Read; /** The number of its function ref. */ watched?: number; kids: View[] }
  | { is: 'component'; at: number; key?: Key; props: Record<string, Read>; kids?: View[] }
  | { is: 'if'; read: Read; yes: View; no: View | null }
  | { is: 'list'; list: number; row: View }
  | { is: 'group'; kids: View[] }
  | { is: 'slot' }

interface Watcher {
  /** `watchEffect()` instead of `watch()`. */
  effect: boolean
  read: Read
  flush: 'pre' | 'post' | 'sync'
  immediate: boolean
  /** Writes this number to a value of the page. */
  writes?: number
}

interface Component {
  own: number[]
  computed: Read[]
  /** Declares only `a`: `b` is one of its `attrs`. */
  declares: boolean
  provides?: Read
  hooks: string[]
  watchers: Watcher[]
  view: View[]
  /** The render function returns a list. */
  many: boolean
}

/** `at` goes round when there are not that many values. */
interface Write {
  to: 'shared' | 'own' | 'lists'
  at: number
  value: number | number[]
}

const HOOKS = ['onBeforeMount', 'onMounted', 'onBeforeUpdate', 'onUpdated', 'onBeforeUnmount', 'onUnmounted'] as const

class Random {
  private state: number

  constructor(seed: number) {
    this.state = seed * 2654435761 + 1
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  int(below: number): number {
    return Math.floor(this.next() * below)
  }

  chance(of: number): boolean {
    return this.next() < of
  }

  pick<T>(from: readonly T[]): T {
    return from[this.int(from.length)] as T
  }

  times<T>(below: number, make: (index: number) => T): T[] {
    return Array.from({ length: this.int(below + 1) }, (_, index) => make(index))
  }

  shuffled<T>(from: readonly T[]): T[] {
    const left = [...from]

    return Array.from(from, () => left.splice(this.int(left.length), 1)[0] as T)
  }
}

/** Makes the page and what is done to it. */
class Program {
  readonly components: Component[]
  readonly shared: number[]
  readonly lists: number[][]
  readonly steps: Write[][]
  private refs = 0
  private keys = 0
  private inSlot = false

  constructor(private readonly r: Random) {
    this.shared = Array.from({ length: SHARED }, () => r.int(3))
    this.lists = Array.from({ length: LISTS }, () => this.list())
    this.components = Array.from({ length: COMPONENTS }, (_, at) => this.component(at))
    this.steps = Array.from({ length: STEPS }, () => Array.from({ length: 1 + r.int(3) }, () => this.write()))
  }

  private list(): number[] {
    return this.r.shuffled([1, 2, 3, 4, 5]).slice(0, this.r.int(6))
  }

  private write(): Write {
    const { r } = this
    if (r.chance(0.35)) return { to: 'lists', at: r.int(LISTS), value: this.list() }

    return { to: r.chance(0.5) ? 'shared' : 'own', at: r.int(60), value: r.int(4) }
  }

  private component(at: number): Component {
    const { r } = this
    const own = r.times(2, () => r.int(3))
    const plain = (): Read => {
      const from = this.read(own.length, 0, at > 0)

      return from === `s${WATCHED}` ? 's0' : from
    }
    const computed = r.times(1, plain)
    const read = (): Read => this.read(own.length, computed.length, at > 0)

    return {
      own,
      computed,
      declares: r.chance(0.5),
      ...(r.chance(0.3) ? { provides: plain() } : {}),
      hooks: HOOKS.filter(() => r.chance(0.5)),
      watchers: this.watchers(read),
      view: Array.from({ length: 1 + r.int(3) }, () => this.view(at, [own.length, computed.length], 3, false)),
      many: r.chance(0.3),
    }
  }

  private watchers(read: () => Read): Watcher[] {
    const { r } = this
    const all = r.times(2, () => {
      const flush = r.pick(['pre', 'pre', 'post', 'sync'] as const)

      const immediate = r.chance(0.3)

      return {
        effect: r.chance(0.3),
        read: read(),
        flush,
        immediate,
        ...(flush !== 'sync' && !immediate && r.chance(0.3) ? { writes: r.int(4) } : {}),
      }
    })

    return all.some((one) => /^[ci]/.test(one.read)) ? all.slice(0, 1) : all
  }

  private read(own: number, computed: number, below: boolean, row = false): Read {
    const { r } = this
    if (row && r.chance(0.6)) return 'row'
    if (computed && r.chance(0.2)) return `c${r.int(computed)}`
    if (own && r.chance(0.35)) return `o${r.int(own)}`
    if (below && r.chance(0.5)) return r.pick(['a', 'b', 'i'])

    return `s${r.int(SHARED)}`
  }

  private key(read: Read): Key {
    return [this.keys++, read]
  }

  private slot(make: () => View[]): View[] {
    this.inSlot = true
    const kids = make()
    this.inSlot = false

    return kids
  }

  private element(read: () => Read, kids: () => View[]): View {
    const { r } = this

    return {
      is: 'element',
      tag: r.pick(['p', 'b']),
      ...(r.chance(0.2) ? { key: this.key(read()) } : {}),
      ...(r.chance(0.4) ? { title: read() } : {}),
      ...(r.chance(0.2) ? { watched: this.refs++ } : {}),
      kids: kids(),
    }
  }

  private child(at: number, read: () => Read, kids: () => View[]): View {
    const { r } = this

    return {
      is: 'component',
      at: at + 1 + r.int(COMPONENTS - at - 1),
      ...(r.chance(0.2) ? { key: this.key(read()) } : {}),
      props: { ...(r.chance(0.6) ? { a: read() } : {}), ...(r.chance(0.4) ? { b: read() } : {}) },
      ...(!this.inSlot && r.chance(0.35) ? { kids: this.slot(kids) } : {}),
    }
  }

  private view(at: number, own: [own: number, computed: number], depth: number, row: boolean): View {
    const { r } = this
    const read = (): Read => this.read(...own, at > 0, row)
    const kids = (): View[] => r.times(2, () => this.view(at, own, depth - 1, row))
    const turn = r.next()
    if (depth === 0 || turn < 0.2) return { is: 'text', read: read() }
    if (turn < 0.4) return this.element(read, kids)
    if (turn < 0.65 && at + 1 < COMPONENTS) return this.child(at, read, kids)
    if (turn < 0.78) {
      return {
        is: 'if',
        read: read(),
        yes: this.view(at, own, depth - 1, row),
        no: r.chance(0.5) ? this.view(at, own, depth - 1, row) : null,
      }
    }
    if (turn < 0.9 && !row) {
      const view = this.view(at, own, depth - 1, true)
      if (r.chance(0.7) && (view.is === 'element' || view.is === 'component')) view.key = this.key('row')
      else if ('key' in view) delete view.key

      return { is: 'list', list: r.int(LISTS), row: view }
    }

    return turn < 0.95 && at > 0 ? { is: 'slot' } : { is: 'group', kids: kids() }
  }
}

/** The program on one side. Its components start with an element that says which one it is. */
class World extends Side {
  readonly shared: Ref<number>[]
  readonly lists: Ref<number[]>[]
  /** The own state of every component that lives. */
  readonly living = new Map<number, Ref<number>[]>()
  /** The elements that their function ref got. */
  private readonly known = new WeakSet<Element>()
  private readonly types: unknown[]
  private made = 0
  /** The number of each component on the page, by its place when it is first seen. */
  private readonly names = new Map<string, number>()
  stop = (): void => {}

  constructor(
    name: string,
    api: Api,
    private readonly program: Program,
  ) {
    super(name, api)
    this.shared = program.shared.map((value) => api.ref(value))
    this.lists = program.lists.map((value) => api.ref(value))
    this.types = program.components.map((component, at) => this.define(component, at))
  }

  private define(of: Component, at: number): unknown {
    const { api } = this

    return api.defineComponent({
      name: `C${at}`,
      inheritAttrs: false,
      ...(of.declares ? { props: ['a'] } : { props: ['a', 'b'] }),
      setup: (props: Record<string, unknown>, context: { attrs: Record<string, unknown>; slots: { default?: () => unknown } }) => {
        const id = this.made++
        const own = of.own.map((value) => api.ref(value))
        const injected = api.inject<Ref<number> | null>('value', null)
        const read = (from: Read, row?: number): unknown => {
          if (from === 'row') return row
          if (from === 'i') return injected?.value ?? 'none'
          if (from === 'a' || from === 'b') return (from === 'b' && of.declares ? context.attrs : props)[from] ?? '-'

          return { s: this.shared, o: own, c: computed }[from[0] as 's' | 'o' | 'c'][Number(from[1])]?.value
        }
        const computed = of.computed.map((from) => api.computed(() => Number(read(from)) % 2 || 0))
        const say = (what: string): void => this.say(`${id} C${at} ${what}`)
        say('setup')
        this.living.set(id, own)
        api.onUnmounted(() => this.living.delete(id))
        for (const hook of of.hooks) api[hook as 'onMounted'](() => say(hook))
        if (of.provides) {
          const from = of.provides
          api.provide('value', api.computed(() => read(from)))
        }
        of.watchers.forEach(({ effect, read: from, flush, immediate, writes }, index) => {
          const name = `${flush} ${index}`
          if (effect) {
            api.watchEffect(
              (onCleanup) => {
                say(`${name} effect ${String(read(from))}`)
                onCleanup(() => say(`${name} cleanup`))
              },
              { flush },
            )

            return
          }
          api.watch(
            () => read(from),
            (now: unknown, before: unknown, onCleanup: (fn: () => void) => void) => {
              say(`${name} watcher ${String(before)} -> ${String(now)}`)
              onCleanup(() => say(`${name} cleanup`))
              if (writes !== undefined) this.shared[WATCHED]!.value = writes
            },
            { flush, immediate },
          )
        })

        return () => {
          say('render')
          const views = [
            api.h('i', { 'data-id': String(id) }),
            ...of.view.map((view) => this.make(view, read, say, context.slots, undefined)),
          ]

          return of.many ? views : api.h('div', null, views)
        }
      },
    } as never)
  }

  private make(
    view: View,
    read: (from: Read, row?: number) => unknown,
    say: (what: string) => void,
    slots: { default?: () => unknown },
    row: number | undefined,
  ): unknown {
    const { h } = this.api
    const make = (kid: View): unknown => this.make(kid, read, say, slots, row)
    const key = (from: Key | undefined): Record<string, unknown> =>
      from ? { key: `${from[0]} ${row ?? ''} ${String(read(from[1], row))}` } : {}
    switch (view.is) {
      case 'text':
        return `${String(read(view.read, row))};`
      case 'element':
        return h(
          view.tag,
          {
            ...key(view.key),
            ...(view.title ? { title: String(read(view.title, row)) } : {}),
            ...(view.watched === undefined
              ? {}
              : {
                  ref: (el: Element | null) => {
                    if (el && this.known.has(el)) return
                    if (el) this.known.add(el)
                    say(`ref ${view.watched} ${el ? 'set' : 'null'}`)
                  },
                }),
          },
          view.kids.map(make),
        )
      case 'component':
        return h(
          this.types[view.at],
          { ...key(view.key), ...Object.fromEntries(Object.entries(view.props).map(([name, from]) => [name, read(from, row)])) },
          view.kids?.map(make),
        )
      case 'if':
        return Number(read(view.read, row)) > 1 ? make(view.yes) : view.no && make(view.no)
      case 'list':
        return this.lists[view.list]!.value.map((item) => this.make(view.row, read, say, slots, item))
      case 'group':
        return view.kids.map(make)
      case 'slot':
        return slots.default?.()
    }
  }

  /** The page and the log, with the numbers of the components by their place on the page. */
  told(): string {
    for (const el of this.page.querySelectorAll('[data-id]')) {
      const id = el.getAttribute('data-id') as string
      if (!this.names.has(id)) this.names.set(id, this.names.size)
    }
    const name = (id: string): string => (this.names.has(id) ? `#${this.names.get(id)}` : 'gone')
    const parts = new Map<string, string[]>()
    for (const line of this.logged()) {
      const [id = '', what = ''] = [line.slice(0, line.indexOf(' ')), line.slice(line.indexOf(' '))]
      const part = `${name(id)}${what.match(/ (?:ref|sync) \S+/)?.[0] ?? ''}`
      const lines = [...(parts.get(part) ?? []), what]
      parts.set(part, what.includes(' ref ') ? lines.sort() : lines)
    }
    const log = [...parts].map(([part, lines]) => `${part}\n${lines.join('\n')}`).sort()

    return `${this.shown().replace(/data-id=(\d+)/g, (_, id: string) => name(id))}\n${log.join('\n')}`
  }

  start(): void {
    this.stop = this.api.mount(this.types[0], this.page)
  }

  /** Write what a step says, to each value once. */
  write(step: Write[]): void {
    const place = (id: number): number => this.names.get(String(id)) ?? -1
    const own = [...this.living].sort(([a], [b]) => place(a) - place(b)).flatMap(([, values]) => values)
    const done = new Set<Ref>()
    for (const { to, at, value } of step) {
      const all: Ref[] = to === 'own' ? own : this[to]
      const target = all[at % all.length]
      if (!target || done.has(target)) continue
      done.add(target)
      target.value = value
    }
  }
}

async function run(seed: number): Promise<void> {
  const program = new Program(new Random(seed))
  const sides = [new World('Vue', vue, program), new World('here', layer, program)] as const
  const done: string[] = []
  const agree = (): void => {
    const [theirs, ours] = sides.map((side) => side.told())
    if (ours !== theirs) {
      throw new Error(
        `seed ${seed}\n${program.components.map((component, at) => `C${at} ${JSON.stringify(component)}`).join('\n')}\n` +
          `shared ${JSON.stringify(program.shared)}, lists ${JSON.stringify(program.lists)}\n${done.join('\n')}\n--- Vue\n${theirs}\n--- here\n${ours}`,
      )
    }
  }
  const both = async (what: string, act: (side: World) => void): Promise<void> => {
    done.push(what)
    for (const side of sides) {
      act(side)
      await side.settle()
    }
    agree()
  }
  await both('mount', (side) => side.start())
  for (const step of program.steps) await both(JSON.stringify(step), (side) => side.write(step))
  await both('unmount', (side) => side.stop())
}

describe('random pages', () => {
  it('do the same as on Vue', async () => {
    for (let seed = FIRST; seed < FIRST + RUNS; seed++) await run(seed)
  })
})
