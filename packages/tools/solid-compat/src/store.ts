/** `createStore`, `produce`, `reconcile` and `unwrap`, as `solid-js/store` has them. */
import { batch, runUntracked, type Signal, signal } from '@pyreon/reactivity'
import { _hasSubscribers, _isPlainRecord, _isUnsafeKey, _t } from '@pyreon/reactivity/internal'
import { runOwned } from './owner'
import { $PROXY } from './props'
import { $TRACK } from './rows'
import { _STORE_SIGNAL_CACHE } from './store-signal-cache'
import { noteRead } from './reads'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

type Data = Record<PropertyKey, unknown>
type Reads = Map<PropertyKey, Signal<number>>

/** An object or a list that was read through a store. It has one proxy for good, so who holds it, holds it. */
interface StoreObject {
  proxy: object
  /** Who follows the value at a key, and who follows whether it is there. */
  values: Reads
  presence: Reads
  /** With so many signals it looks for ones that nobody needs. */
  limit: number
}

/** By their data. */
const objects = new WeakMap<Data, StoreObject>()
/** The data behind a proxy, that of a store or the one that `produce` gives its function. */
const dataOf = new WeakMap<object, Data>()

/** For who reads all of an object. */
const ALL = Symbol('all')

/** What a store wraps. Anything else, such as a `Date`, a class instance or JSX, is one value. */
const isWrapped = (value: unknown): value is Data => Array.isArray(value) || _isPlainRecord(value) || objects.has(value as Data)

const isSameKind = (a: Data, b: Data): boolean => Array.isArray(a) === Array.isArray(b)

// ─── Reading ─────────────────────────────────────────────────────────────────

function dropUnused(object: StoreObject): void {
  for (const reads of [object.values, object.presence]) {
    for (const [key, held] of reads) {
      if (_hasSubscribers(held)) continue
      if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('solid-compat.createStore.signalEvicted')
      reads.delete(key)
    }
  }
  object.limit = Math.max(64, (object.values.size + object.presence.size) * 2)
}

/** What runs now runs again when that changes. */
function follow(data: Data, of: 'values' | 'presence', key: PropertyKey): void {
  noteRead()
  if (_t.e === null) return
  const object = objects.get(data) as StoreObject
  let held = object[of].get(key)
  if (!held) {
    if (object.values.size + object.presence.size >= object.limit) dropUnused(object)
    object[of].set(key, (held = signal(0)))
  }
  held()
}

function refuse(): true {
  if (process.env.NODE_ENV !== 'production') {
    // oxlint-disable-next-line no-console
    console.warn('[Pyreon] A store is not written into directly, so this changes nothing. Use its setter: setStore(…).')
  }

  return true
}

const reader: ProxyHandler<Data> = {
  get(data, key, receiver) {
    if (key === $TRACK) {
      follow(data, 'values', ALL)

      return receiver
    }
    if (key === $PROXY) return receiver
    // @internal: for tests
    if (key === _STORE_SIGNAL_CACHE) return objects.get(data)?.values
    const value: unknown = Reflect.get(data, key, receiver)
    const own = Object.getOwnPropertyDescriptor(data, key)
    // What a getter reads is followed by itself, and a method that every list has does not change.
    if (own ? !own.get : typeof value !== 'function') follow(data, 'values', key)

    return isWrapped(value) ? proxyOf(value) : value
  },
  has(data, key) {
    if (key === $PROXY) return true
    follow(data, 'presence', key)

    return key in data
  },
  ownKeys(data) {
    follow(data, 'values', ALL)

    return Reflect.ownKeys(data)
  },
  getOwnPropertyDescriptor(data, key) {
    const own = Object.getOwnPropertyDescriptor(data, key)
    if (!own || own.get || !own.configurable) return own

    // A getter, so that a copy of it is live, for example that of `mergeProps`.
    return { get: () => (proxyOf(data) as Data)[key], enumerable: own.enumerable as boolean, configurable: true }
  },
  set: refuse,
  defineProperty: refuse,
  deleteProperty: refuse,
}

function proxyOf(data: Data): object {
  if (dataOf.has(data)) return data
  let object = objects.get(data)
  if (!object) {
    object = { proxy: new Proxy(data, reader), values: new Map(), presence: new Map(), limit: 64 }
    objects.set(data, object)
    dataOf.set(object.proxy, data)
  }

  return object.proxy
}

/**
 * Solid's `unwrap`: the data behind a store. Not a copy: what writes into it changes the store, and nobody hears of it. Stores
 * inside other data are replaced by their data there. What is frozen is copied, as a store has to write into it.
 */
export function unwrap<T>(value: T): T {
  return dataBehind(value, new Set()) as T
}

function dataBehind(value: unknown, seen: Set<unknown>): unknown {
  const data = dataOf.get(value as object)
  if (data) return data
  if (!isWrapped(value) || seen.has(value)) return value
  const own = !Object.isFrozen(value) ? value : Array.isArray(value) ? (value.slice() as unknown as Data) : { ...value }
  seen.add(own)
  for (const key of Object.keys(own)) {
    if (Object.getOwnPropertyDescriptor(own, key)?.get) continue
    const inner = own[key]
    const next = dataBehind(inner, seen)
    if (next !== inner) own[key] = next
  }

  return own
}

// ─── Writing ─────────────────────────────────────────────────────────────────

/** Refused at any depth: a path and an object may come from a user. */
const isUnsafe = (key: PropertyKey): boolean => _isUnsafeKey(key as string)

const tell = (held: Signal<number> | undefined): void => void held?.update((n) => n + 1)

/** The only way into the data of a store. `undefined` takes the key away, as in Solid. */
function write(data: Data, name: PropertyKey, value: unknown, isGone = false): void {
  const key = typeof name === 'number' ? String(name) : name
  if (isUnsafe(key)) return
  const before = data[key]
  if (!isGone && before === value) return
  const length = data.length as number
  if (value === undefined) delete data[key]
  // Never through a setter that something put on `Object.prototype`.
  else if (Object.hasOwn(data, key) || !(Array.isArray(data) || _isPlainRecord(data))) data[key] = value
  else Object.defineProperty(data, key, { value, writable: true, enumerable: true, configurable: true })
  const object = objects.get(data)
  if (!object) return
  const { values, presence } = object
  tell(values.get(key))
  if ((before === undefined) !== (value === undefined)) tell(presence.get(key))
  if (Array.isArray(data) && data.length !== length) {
    if (key !== 'length') tell(values.get('length'))
    // Who reads a place that was cut off. A symbol is no place, and one behind the old end was empty before.
    else for (const [at, held] of values) if (typeof at === 'string' && Number(at) >= data.length && Number(at) < length) tell(held)
  }
  tell(values.get(ALL))
}

function mergeInto(data: Data, more: Data): void {
  for (const key of Object.keys(more)) write(data, key, more[key])
}

function replaceList(list: Data, next: unknown[]): void {
  for (const [at, value] of next.entries()) write(list, at, value)
  write(list, 'length', next.length)
}

/** The keys that a part of a path stands for: one, a list of them, a filter or a range. */
function keysOf(data: Data, part: unknown): PropertyKey[] {
  if (Array.isArray(part)) return part.flatMap((each) => keysOf(data, each))
  if (!Array.isArray(data)) return [part as PropertyKey]
  if (typeof part === 'function') return [...data.keys()].filter((at) => part(data[at], at))
  if (typeof part !== 'object' || part === null) return [part as PropertyKey]
  const { from = 0, to = data.length - 1, by = 1 } = part as { from?: number; to?: number; by?: number }
  const keys: number[] = []
  for (let at = from; at <= to; at += by) keys.push(at)

  return keys
}

/** What the last argument of `setStore` makes of `before`. */
function nextOf(value: unknown, before: unknown, path: readonly unknown[]): unknown {
  if (typeof value !== 'function') return unwrap(value)
  const next: unknown = value(before, path)
  if (process.env.NODE_ENV !== 'production' && next === undefined && isWrapped(before)) warnNothing()

  return unwrap(next)
}

function warnNothing(): void {
  // oxlint-disable-next-line no-console
  console.warn(
    '[Pyreon] A function in setStore returned nothing for an object or a list. Return the new value, or wrap the function in `produce()` when it writes into what it is given.',
  )
}

function writeAt(data: Data, [part, ...rest]: readonly unknown[], value: unknown, above: readonly unknown[]): void {
  for (const key of keysOf(data, part)) {
    // Written out for CodeQL, which does not see through `isUnsafe`.
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    const before = data[key]
    const path = [key, ...above]
    if (rest.length > 0) {
      writeAt(before as Data, rest, value, path)
      continue
    }
    const next = nextOf(value, before, path)
    if (next === before) continue
    // Solid's rule: a plain object goes INTO the object or list that is there, anything else takes its place.
    if (isWrapped(before) && isWrapped(next) && !Array.isArray(next)) mergeInto(before, next)
    else write(data, key, next)
  }
}

function writeRoot(data: Data, value: unknown): void {
  const next = nextOf(value, data, [])
  if (next === data || next === undefined || next === null) return
  if (Array.isArray(data) && Array.isArray(next)) replaceList(data, next)
  else mergeInto(data, next as Data)
}

/**
 * Changes a store. Its arguments are those of Solid:
 * - `setStore('key', value)`, `setStore('nested', 'key', value)`
 * - `setStore('key', (before) => next)`
 * - `setStore('todos', 0, 'done', true)`; also a list of keys, a range
 *   `{ from, to, by }` or a filter `(todo) => todo.done`
 * - `setStore({ key: value })`, `setStore((state) => ({ key: value }))`
 */
export type SetStoreFunction<_T> = {
  (...args: unknown[]): void
}

/** One update: what follows the store hears of it at the end, and belongs to its own owner. */
const change = (run: () => void): void => runOwned(null, () => batch(() => runUntracked(run)))

/**
 * Solid's `createStore`: data that is followed at every key, with the setter that changes it. An object in it stays the same
 * object while its values change. The store writes into the data that it is given.
 */
export function createStore<T extends object>(initialValue: T = {} as T): [T, SetStoreFunction<T>] {
  const data = unwrap(initialValue) as Data
  const setStore: SetStoreFunction<T> = (...args) => {
    if (args.length > 0) change(() => (args.length === 1 ? writeRoot(data, args[0]) : writeAt(data, args.slice(0, -1), args.at(-1), [])))
  }

  return [proxyOf(data) as T, setStore]
}

// ─── produce / reconcile ─────────────────────────────────────────────────────

const writers = new WeakMap<Data, object>()

const writer: ProxyHandler<Data> = {
  get(data, key) {
    const value = data[key]

    return isWrapped(value) ? writerOf(value) : value
  },
  set(data, key, value) {
    write(data, key, unwrap(value))

    return true
  },
  deleteProperty(data, key) {
    write(data, key, undefined, true)

    return true
  },
}

/** What `produce` gives its function: it reads and writes the data, and who follows that hears of it. */
function writerOf(data: Data): object {
  let proxy = writers.get(data)
  if (!proxy) {
    writers.set(data, (proxy = new Proxy(data, writer)))
    dataOf.set(proxy, data)
  }

  return proxy
}

/** Solid's `produce`: `fn` writes into the state that it is given. */
export function produce<T extends object>(fn: (state: T) => void): (state: T) => T {
  return (state) => {
    if (isWrapped(state)) fn(writerOf(state) as T)

    return state
  }
}

export interface ReconcileOptions {
  /** Which key tells that two objects of a list are the same one. `null`: only the same object is. */
  key?: string | null
  /** Objects of a list that have no key go by their place in it. */
  merge?: boolean
}

/**
 * Solid's `reconcile`: the state becomes `value`. An object that is still there stays the same one, and so does its row in a
 * `<For>`: only what changed in it is written.
 */
export function reconcile<T extends object>(value: T, { key = 'id', merge }: ReconcileOptions = {}): (state: T) => T {
  const goal = unwrap(value)
  const keyOf = (item: unknown): unknown => (key !== null && item ? (item as Data)[key] : undefined)
  /** Whether the object that is there can become the wanted one. */
  const isSame = (before: unknown, next: unknown): before is Data =>
    isWrapped(before) && isWrapped(next) && isSameKind(before, next) && keyOf(before) === keyOf(next)

  /** Makes the value at `at` what `next` is. */
  const take = (data: Data, at: PropertyKey, next: unknown): void => {
    const before = data[at]
    if (before === next || isUnsafe(at)) return
    if (isSame(before, next)) become(before, next as Data)
    else write(data, at, next)
  }

  const become = (data: Data, next: Data): void => {
    if (Array.isArray(data)) becomeList(data, next as unknown as unknown[])
    else {
      for (const name of Object.keys(next)) take(data, name, next[name])
      for (const name of Object.keys(data)) if (next[name] === undefined) write(data, name, undefined)
    }
  }

  const becomeList = (list: Data & unknown[], next: unknown[]): void => {
    const isByPlace = merge && (key === null || keyOf(next[0]) == null)
    // An object that is still in the list stays itself. The others go by their key, the first with the first.
    const idOf = (item: unknown): unknown => (key !== null && item ? keyOf(item) : item)
    const wanted = new Set(next)
    const had = new Set<unknown>(list)
    const free = new Map<unknown, unknown[]>()
    for (const item of had) {
      if (wanted.has(item)) continue
      const same = free.get(idOf(item))
      if (same) same.push(item)
      else free.set(idOf(item), [item])
    }
    for (const [at, item] of next.entries()) {
      if (!isByPlace) write(list, at, (had.has(item) ? null : free.get(idOf(item))?.shift()) ?? item)
      take(list, at, item)
    }
    write(list, 'length', next.length)
  }

  return (state) => {
    if (!isWrapped(state) || !isWrapped(goal) || !isSameKind(state, goal)) return goal
    become(state, goal)

    return state
  }
}
