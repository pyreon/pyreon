/**
 * Random programs run on Vue itself and on this layer, step by step: objects,
 * lists, maps, sets, class instances, dates, frozen and marked objects, refs,
 * and every proxy around them, read and written in a mix, while effects follow
 * them. After each step both must agree on the result, on what every effect has
 * seen and how often, and on what is stored. `ref()` keeps its value as it is
 * here, so on Vue's side it is a `shallowRef()`.
 *
 * A failure prints its seed and the steps. `FUZZ_SEED=<n>` runs that program
 * alone, `FUZZ_RUNS=<n>` runs so many, from that seed or from 0.
 */
import * as Vue from 'vue'
import * as Layer from '../index'

type Api = Pick<
  typeof Vue,
  | 'isProxy'
  | 'isReactive'
  | 'isReadonly'
  | 'isRef'
  | 'isShallow'
  | 'markRaw'
  | 'reactive'
  | 'readonly'
  | 'ref'
  | 'shallowReactive'
  | 'shallowReadonly'
  | 'shallowRef'
  | 'toRaw'
  | 'watchSyncEffect'
>

type Loose = Record<PropertyKey, unknown>
type Callback = (...args: unknown[]) => unknown

const { FUZZ_SEED, FUZZ_RUNS } = process.env
const FIRST = Number(FUZZ_SEED ?? 0)
const RUNS = Number(FUZZ_RUNS ?? (FUZZ_SEED === undefined ? 400 : 1))
const STEPS = 60
const MARK = Symbol('mark')

class Point {
  list = [1, 2]

  constructor(public n: number) {}

  get double(): number {
    return numeric(this.n) * 2
  }

  set double(value: number) {
    this.n = value / 2
  }

  inc(): number {
    return (this.n = numeric(this.n) + 1)
  }
}

const isObject = (value: unknown): value is Loose => value !== null && typeof value === 'object'
const numeric = (value: unknown): number => (typeof value === 'number' && !Number.isNaN(value) ? value : 0)

/** One side of the comparison: a library, the values the program holds, and names for its objects. */
class World {
  slots: unknown[] = []
  seen: string[][] = []
  stops: (() => void)[] = []
  private names = new Map<object, string>()

  constructor(readonly api: Api) {}

  /** Name an object the program made. Both worlds make them in the same order. */
  name(value: unknown): void {
    const raw = this.api.toRaw(value)
    if (isObject(raw) && !this.names.has(raw)) this.names.set(raw, `#${this.names.size}`)
  }

  /** The result of a step. A ref out of a list or a Map is itself here; Vue puts a proxy around it. */
  result(step: Step): unknown {
    const value = step.run(this)

    return this.api.isRef(value) ? this.api.toRaw(value) : value
  }

  /** A value as text: which object it is, and through which proxy. */
  show(value: unknown): string {
    if (typeof value === 'function') return 'function'
    if (!isObject(value)) return Object.is(value, -0) ? '-0' : `${typeof value}:${String(value)}`
    const { api } = this
    const raw = api.toRaw(value) as object
    const name = this.names.get(raw)
    if (api.isRef(raw)) return `ref${name}`
    const flags = `${api.isReactive(value) ? 'R' : ''}${api.isReadonly(value) ? 'O' : ''}${api.isProxy(value) ? 'P' : ''}`
    if (name === undefined && Array.isArray(raw)) return `${flags}[${raw.map((item) => this.show(item)).join(' ')}]`

    return `${flags}${name ?? Object.prototype.toString.call(raw)}`
  }

  /** Everything that is stored, read past the proxies. */
  dump(): string {
    return [...this.names]
      .map(([raw, name]) => {
        if (this.api.isRef(raw)) return `${name}=${this.show(raw.value)}`
        const own = Reflect.ownKeys(raw)
          .filter((key) => typeof key === 'string' ? !key.startsWith('__v') : key === MARK)
          .map((key) => `${String(key)}:${this.show((raw as Loose)[key])}`)
        const held =
          raw instanceof Map || raw instanceof Set
            ? [...raw.entries()].map(([key, value]) => `${this.show(key)}=>${this.show(value)}`)
            : []

        return `${name}{${[...own, ...held].join(', ')}}`
      })
      .join('\n')
  }
}

/** A step: what it does, in words, and how to do it in a world. */
interface Step {
  text: string
  run: (world: World) => unknown
}

class Program {
  private state: number

  constructor(seed: number) {
    this.state = seed * 2654435761 + 1
  }

  random(): number {
    this.state = (this.state + 0x6d2b79f5) | 0
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  int(below: number): number {
    return Math.floor(this.random() * below)
  }

  pick<T>(from: readonly T[]): T {
    return from[this.int(from.length)] as T
  }

  /** A primitive, or something the program holds. */
  value(slots: number): Step {
    if (slots === 0 || this.random() < 0.5) {
      const value = this.pick([0, 1, 2, 3, 'a', 'b', null, undefined, Number.NaN, true])

      return { text: String(value), run: () => value }
    }

    return this.slot(slots)
  }

  slot(slots: number): Step {
    const index = this.int(slots)

    return { text: `v${index}`, run: (world) => world.slots[index] }
  }

  key(of: unknown): PropertyKey {
    if (Array.isArray(of)) return this.pick(['0', '1', '2', '3', '5', 'length', 'extra'])

    return this.pick(['a', 'b', 'c', 'n', 'list', 'double', 'value', MARK])
  }

  make(slots: number): Step {
    const [a, b, c] = [this.value(slots), this.value(slots), this.value(slots)]
    const text = `(${a.text}, ${b.text}, ${c.text})`
    const of = (world: World) => [a.run(world), b.run(world), c.run(world)] as const

    return this.pick<Step>([
      { text: `object${text}`, run: (w) => ({ a: of(w)[0], b: of(w)[1], n: 1 }) },
      { text: `object with a list${text}`, run: (w) => ({ a: { n: 1, b: of(w)[0] }, list: [of(w)[1], { n: 2 }] }) },
      { text: `list${text}`, run: (w) => [...of(w)] },
      { text: `list of rows${text}`, run: (w) => [{ n: 1, a: of(w)[0] }, { n: 2 }, { n: 0, b: of(w)[1] }] },
      { text: `Map${text}`, run: (w) => new Map<unknown, unknown>([['a', of(w)[0]], [of(w)[1], of(w)[2]]]) },
      { text: `Set${text}`, run: (w) => new Set(of(w)) },
      { text: 'Point', run: () => new Point(1) },
      { text: 'Date', run: () => new Date(0) },
      { text: `frozen${text}`, run: (w) => Object.freeze({ a: of(w)[0], n: 1 }) },
      { text: `marked${text}`, run: (w) => w.api.markRaw({ a: of(w)[0], n: 1 }) },
      { text: `ref${text}`, run: (w) => w.api.ref(of(w)[0]) },
      { text: `ref of an object${text}`, run: (w) => w.api.ref({ n: 1, a: of(w)[0], list: [of(w)[1]] }) },
      { text: `shallowRef${text}`, run: (w) => w.api.shallowRef(of(w)[0]) },
    ])
  }

  wrap(vue: World): Step {
    const slot = this.slot(vue.slots.length)
    const name = this.pick(['reactive', 'reactive', 'reactive', 'readonly', 'shallowReactive', 'shallowReadonly', 'toRaw'] as const)
    const value = slot.run(vue)
    // There Vue's list methods hand out other proxies of the rows than its indexes
    const isOdd = (name === 'shallowReadonly' && Vue.isReactive(value)) || (name === 'readonly' && Vue.isShallow(value))
    if (!isObject(value) || Vue.isRef(value) || isOdd) return slot

    return { text: `${name}(${slot.text})`, run: (world) => (world.api[name] as Callback)(slot.run(world)) }
  }

  /** Read or call something on what a slot holds. `writes` allows a change. */
  use(target: unknown, slot: Step, slots: number, writes: boolean): Step {
    const on = (text: string, run: (target: never, world: World) => unknown): Step => ({
      text: `${slot.text}${text}`,
      run: (world) => run(slot.run(world) as never, world),
    })
    if (!isObject(target)) return on('', (value) => value)
    if (Vue.isRef(target)) {
      if (!writes || this.random() < 0.4) return on('.value', (r: { value: unknown }) => r.value)
      const value = this.value(slots)

      return on(`.value = ${value.text}`, (r: { value: unknown }, world) => {
        const next = value.run(world)
        // Vue calls effects for the readonly or shallow proxy that the ref was made with, though it holds it already
        const isHeld = (world.api.isReadonly(next) || world.api.isShallow(next)) && next === r.value
        // A ref in a ref may be the same one, which Vue follows without end
        if (!world.api.isRef(next) && !isHeld) r.value = next

        return r.value
      })
    }
    const raw = Vue.toRaw(target)
    if (raw instanceof Date) return on('.getTime()', (date: Date) => date.getTime())
    if (raw instanceof Map || raw instanceof Set) return this.useCollection(raw, on, slots, writes)
    if (Array.isArray(raw) && this.random() < 0.75) return this.useList(on, slots, writes)
    if (raw instanceof Point && writes && this.random() < 0.3) return on('.inc()', (point: Point) => point.inc())

    const key = this.key(raw)
    const value = this.value(slots)
    const reads: Step[] = [
      on(`[${String(key)}]`, (o: Loose) => o[key]),
      on(`[${String(key)}]`, (o: Loose) => o[key]),
      on(` has ${String(key)}`, (o: Loose) => key in o),
      on('.keys', (o: Loose) => Object.keys(o).join()),
      on(`.hasOwnProperty(${String(key)})`, (o: Loose) => Object.hasOwn(o, 'hasOwnProperty') || (o.hasOwnProperty as Callback)(key)),
      on('.values', (o: Loose) => Object.values(o)),
      on('.for in', (o: Loose) => {
        const keys = []
        for (const name in o) keys.push(name)

        return keys.join()
      }),
    ]
    if (!writes || this.random() < 0.4) return this.pick(reads)
    if (key === 'length') {
      const length = this.int(5)

      return on(`.length = ${length}`, (list: unknown[]) => (list.length = length))
    }

    return this.random() < 0.8
      ? on(`[${String(key)}] = ${value.text}`, (o: Loose, world) => (o[key] = value.run(world)))
      : on(` delete ${String(key)}`, (o: Loose) => delete o[key])
  }

  useList(
    on: (text: string, run: (target: never, world: World) => unknown) => Step,
    slots: number,
    writes: boolean,
  ): Step {
    const [a, b] = [this.value(slots), this.value(slots)]
    const at = this.int(4)
    const call = (name: string, args: (world: World) => unknown[], text = ''): Step =>
      on(`.${name}(${text})`, (list: Record<string, Callback>, world) => list[name]!(...args(world)))
    const is = (world: World) => (item: unknown) => world.show(item) === world.show(a.run(world))
    // A ref out of a list is itself here; Vue puts a proxy around it, and does not find that one
    const wanted = (world: World) => {
      const value = a.run(world)

      return [world.api.isRef(value) ? 0 : value]
    }
    const big = () => [(item: unknown) => numeric(isObject(item) ? item.n : item) > 0]
    const all = (world: World, log: string[]) => (item: unknown, index: unknown, list: unknown) => {
      log.push(`${String(index)} ${world.show(item)} ${world.show(list)}`)
    }
    const reads: Step[] = [
      on('.map', (list: unknown[]) => list.map((item) => item)),
      on('.map rows', (list: unknown[]) => list.map((item) => (isObject(item) ? item.n : item))),
      on('.forEach', (list: unknown[], world) => {
        const log: string[] = []
        list.forEach(all(world, log))

        return log.join()
      }),
      on('.for of', (list: unknown[]) => [...list]),
      on('.entries', (list: unknown[], world) => [...list.entries()].map(([i, item]) => `${i}${world.show(item)}`).join()),
      on('.values', (list: unknown[]) => [...list.values()]),
      call('filter', big),
      call('find', big),
      call('findLast', big),
      call('findIndex', big),
      call('some', (w) => [is(w)], a.text),
      call('every', (w) => [is(w)], a.text),
      call('includes', wanted, a.text),
      call('indexOf', wanted, a.text),
      call('lastIndexOf', wanted, a.text),
      call('slice', () => [at]),
      call('at', () => [-1]),
      call('concat', (w) => [a.run(w), [b.run(w)]], `${a.text}, [${b.text}]`),
      on('.reduce', (list: unknown[], world) => list.reduce((text, item) => `${String(text)} ${world.show(item)}`, '')),
      on('.reduce without a start', (list: unknown[]) => (list.some(() => true) ? list.reduce((_, item) => item) : 'empty')),
      on('.reduceRight without a start', (list: unknown[]) => (list.some(() => true) ? list.reduceRight((first) => first) : 'empty')),
      on('.length', (list: unknown[]) => list.length),
      on('.toSorted', (list: unknown[]) => list.toSorted((x, y) => numeric(x) - numeric(y))),
      on('.toReversed', (list: unknown[]) => list.toReversed()),
      on(`.toSpliced(${at}, 1, ${a.text})`, (list: unknown[], world) => list.toSpliced(at, 1, a.run(world))),
      on('.map.join', (list: unknown[], world) => list.map((item) => world.show(item)).join()),
    ]
    if (!writes || this.random() < 0.4) return this.pick(reads)

    return this.pick([
      call('push', (w) => [a.run(w)], a.text),
      call('push', (w) => [a.run(w), b.run(w)], `${a.text}, ${b.text}`),
      call('pop', () => []),
      call('shift', () => []),
      call('unshift', (w) => [a.run(w)], a.text),
      call('splice', () => [at, 1], `${at}, 1`),
      call('splice', (w) => [at, 0, a.run(w), b.run(w)], `${at}, 0, ${a.text}, ${b.text}`),
      call('reverse', () => []),
      call('sort', () => [(x: unknown, y: unknown) => numeric(x) - numeric(y)]),
      call('fill', (w) => [a.run(w), at], a.text),
      on('.push in forEach', (list: unknown[], world) => {
        const log: string[] = []
        list.forEach((item, index) => {
          log.push(world.show(item))
          if (index < 2 && list.length < 8) list.push(a.run(world))
        })

        return log.join()
      }),
      on('.splice in for of', (list: unknown[], world) => {
        const log: string[] = []
        for (const item of list) {
          log.push(world.show(item))
          if (log.length === 1) list.splice(0, 1)
        }

        return log.join()
      }),
    ])
  }

  useCollection(
    raw: Map<unknown, unknown> | Set<unknown>,
    on: (text: string, run: (target: never, world: World) => unknown) => Step,
    slots: number,
    writes: boolean,
  ): Step {
    type Both = Map<unknown, unknown> & Set<unknown>
    const key = this.random() < 0.5 ? { text: 'a', run: () => 'a' } : this.value(slots)
    const value = this.value(slots)
    const reads: Step[] = [
      on(`.has(${key.text})`, (all: Both, world) => all.has(key.run(world))),
      on('.size', (all: Both) => all.size),
      on('.for of', (all: Both) => [...all].flat()),
      on('.keys', (all: Both) => [...all.keys()]),
      on('.values', (all: Both) => [...all.values()]),
      on('.entries', (all: Both) => [...all.entries()].flat()),
      on('.forEach', (all: Both, world) => {
        const log: string[] = []
        all.forEach((item: unknown, at: unknown, whole: unknown) => {
          log.push(`${world.show(at)} ${world.show(item)} ${world.show(whole)}`)
        })

        return log.join()
      }),
    ]
    if (raw instanceof Map) reads.push(on(`.get(${key.text})`, (all: Both, world) => all.get(key.run(world))))
    if (!writes || this.random() < 0.4) return this.pick(reads)

    return this.pick([
      raw instanceof Map
        ? on(`.set(${key.text}, ${value.text})`, (all: Both, world) => all.set(key.run(world), value.run(world)))
        : on(`.add(${key.text})`, (all: Both, world) => all.add(key.run(world))),
      on(`.delete(${key.text})`, (all: Both, world) => all.delete(key.run(world))),
      ...(this.random() < 0.2 ? [on('.clear()', (all: Both) => all.clear())] : []),
    ])
  }

  /** An effect that reads up to three things, one of them two levels deep. */
  effect(vue: World): Step {
    const reads = Array.from({ length: 1 + this.int(3) }, () => {
      const slot = this.slot(vue.slots.length)
      const first = this.use(slot.run(vue), slot, vue.slots.length, false)
      const key = this.pick(['n', 'a', 'length', 'size', 'value'])

      return { text: `${first.text}.${key}`, run: (world: World) => [world.result(first), key] as const }
    })

    return {
      text: `effect(${reads.map(({ text }) => text).join(' + ')})`,
      run: (world) => {
        const log: string[] = []
        world.seen.push(log)
        const stop = world.api.watchSyncEffect(() => {
          log.push(
            reads
              .map(({ run }) => {
                const [value, key] = run(world)

                return `${world.show(value)}/${isObject(value) ? world.show(value[key]) : ''}`
              })
              .join(' + '),
          )
        })
        world.stops.push(stop)
      },
    }
  }

  next(vue: World): Step {
    const slots = vue.slots.length
    const turn = this.random()
    if (slots === 0 || turn < 0.15) return this.make(slots)
    if (turn < 0.3) return this.wrap(vue)
    if (turn < 0.42) return this.effect(vue)
    if (turn < 0.44 && vue.stops.length > 0) {
      const index = this.int(vue.stops.length)

      return { text: `stop effect ${index}`, run: (world) => world.stops[index]!() }
    }
    const slot = this.slot(slots)

    return this.use(slot.run(vue), slot, slots, true)
  }
}

/** A write through `readonly()` throws here, while Vue warns and goes on. */
const refused = (error: unknown): boolean => error instanceof Error && error.message.startsWith('[Pyreon] Cannot')

interface Outcome {
  value?: unknown
  error?: unknown
}

function attempt(world: World, step: Step): Outcome {
  try {
    return { value: world.result(step) }
  } catch (error) {
    return { error }
  }
}

const told = (world: World, { value, error }: Outcome): string =>
  error === undefined ? world.show(value) : `throws ${error instanceof Error ? error.name : 'something'}`

function run(seed: number): void {
  const program = new Program(seed)
  const vue = new World({ ...Vue, ref: Vue.shallowRef as typeof Vue.ref })
  const layer = new World(Layer as unknown as Api)
  const steps: string[] = []
  const agree = (what: string, ours: unknown, theirs: unknown): void => {
    if (ours !== theirs) {
      throw new Error(`seed ${seed}, ${what}\n${steps.join('\n')}\n--- Vue\n${String(theirs)}\n--- here\n${String(ours)}`)
    }
  }
  try {
    for (let step = 0; step < STEPS; step++) {
      const next = program.next(vue)
      steps.push(`v${vue.slots.length} = ${next.text}`)
      const [theirs, ours] = [attempt(vue, next), attempt(layer, next)]
      if (refused(ours.error)) {
        theirs.value = undefined
      } else {
        vue.name(theirs.value)
        layer.name(ours.value)
        agree('result', told(layer, ours), told(vue, theirs))
      }
      vue.slots.push(theirs.value)
      layer.slots.push(ours.value)
      vue.seen.forEach((log, index) => agree(`effect ${index}`, layer.seen[index]?.join('\n'), log.join('\n')))
      agree('stored', layer.dump(), vue.dump())
    }
  } finally {
    for (const stop of [...vue.stops, ...layer.stops]) stop()
  }
}

describe('random programs', () => {
  it('do the same as on Vue', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (let seed = FIRST; seed < FIRST + RUNS; seed++) run(seed)
    warn.mockRestore()
  })
})
