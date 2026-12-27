/** `createStore`, `produce`, `reconcile` and `unwrap`, as `solid-js/store` has them. */
import { batch, type Signal, signal } from '@pyreon/reactivity'
import { _hasSubscribers, _isPlainRecord, _isUnsafeKey, _t } from '@pyreon/reactivity/internal'
import { getCurrentCtx, instanceSlot } from './jsx-runtime'
import { _STORE_SIGNAL_CACHE } from './store-signal-cache'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

type Data = Record<PropertyKey, unknown>

/**
 * An array or a plain object of a store. `now` is its data, which nobody writes
 * into: a change makes new data, and for every object around it. What did not
 * change stays the same data, with the same proxy.
 *
 * So a changed object is a new one to who reads it, and rows that show it are
 * made again. Solid gives an object one proxy for good, and relies on its
 * compiler, which keeps every read in JSX live. Here `{row.name}` is read once.
 * That is also why this is not the `createStore` of `@pyreon/reactivity`, which
 * keeps the proxy as well, and is written into directly.
 *
 * JSX reads `each={state.items}` once as well, so a part of the page has the
 * proxy that it was given first. That is why a list or an object at a key goes
 * with the key: what takes its place is behind its proxies from then on. Only a
 * row of a list goes with its data, so it is itself wherever it moves.
 */
interface StoreObject {
  now: Data
  proxy: object | undefined
  signals: Map<PropertyKey, Signal<unknown>>
  /** With so many signals or parts it looks for ones that nobody needs. */
  limit: number
  /** What was read at its keys, each one for its key. A list has none: its rows go with their data. */
  parts: Map<PropertyKey, StoreObject>
  /** What it is a part of. */
  owner: StoreObject | undefined
}

const objectOf = (now: Data, owner?: StoreObject): StoreObject => ({
  now,
  proxy: undefined,
  signals: new Map(),
  limit: 64,
  parts: new Map(),
  owner,
})

/** By proxy, for the proxies of all stores. */
const objects = new WeakMap<object, StoreObject>()

/** For who reads all of an object. */
const ALL = Symbol('all')

/** The data of all stores. It may be in several of them, as nobody writes into it. */
const stored = new WeakSet<object>()

/** What a store copies and wraps. Anything else, such as a `Date`, a class instance or JSX, is one value. */
const isCopied = (value: unknown): value is Data =>
  Array.isArray(value) || _isPlainRecord(value) || stored.has(value as object)

const has = (data: Data, key: PropertyKey): boolean => Object.hasOwn(data, key)

const isSameKind = (a: Data, b: Data): boolean => Array.isArray(a) === Array.isArray(b)
const emptyOf = (data: Data): Data => (Array.isArray(data) ? [] : {}) as Data

/** Data with getters. They stay getters, and are not called while a store copies or compares. */
const withGetters = new WeakSet<Data>()

function valueAt(data: Data, key: PropertyKey): unknown {
  if (key === ALL) return data
  if (!withGetters.has(data)) return has(data, key) ? data[key] : undefined
  const prop = Object.getOwnPropertyDescriptor(data, key)

  return prop && (prop.get ?? prop.value)
}

/** Never through a setter that something put on `Object.prototype`. `undefined` takes the key away, as in Solid. */
function write(data: Data, key: PropertyKey, value: unknown): void {
  if (value === undefined) delete data[key]
  else if (has(data, key)) data[key] = value
  else Object.defineProperty(data, key, { value, writable: true, enumerable: true, configurable: true })
}

/** A copy of data that came from outside, with what `each` makes of the values. `done` has it first: data may hold itself. */
function copyAll(data: Data, done: Map<Data, Data>, each: (value: unknown) => unknown): Data {
  if (Array.isArray(data)) {
    const list = new Array<unknown>(data.length) as unknown as Data
    done.set(data, list)
    for (const at of data.keys()) if (at in data) list[at] = each(data[at])

    return list
  }
  const keys = Object.keys(data)
  const getters = keys.filter((key) => !('value' in (Object.getOwnPropertyDescriptor(data, key) as PropertyDescriptor)))
  const copy = getters.length > 0 ? copyWithGetters(data) : copyValues(data)
  done.set(data, copy)
  delete copy['__proto__']
  for (const key of Object.keys(copy)) if (!getters.includes(key)) copy[key] = each(copy[key])

  return copy
}

/** Never through a setter that something put on a prototype. What was frozen can change in the copy. */
const copyValues = (data: Data): Data =>
  Object.getPrototypeOf(data) === Object.prototype ? { ...data } : copyProperties(data)

function copyWithGetters(data: Data): Data {
  const copy = copyProperties(data)
  withGetters.add(copy)

  return copy
}

function copyProperties(data: Data): Data {
  const copy = Object.create(Object.getPrototypeOf(data)) as Data
  for (const key of Object.keys(data)) {
    const prop = Object.getOwnPropertyDescriptor(data, key) as PropertyDescriptor
    Object.defineProperty(copy, key, { ...prop, ...('value' in prop && { writable: true }), configurable: true })
  }

  return copy
}

/** A copy of data of a store, with the same values. */
function copyOf(data: Data): Data {
  if (Array.isArray(data)) return data.slice() as unknown as Data

  return withGetters.has(data) ? copyWithGetters(data) : copyValues(data)
}

/** The keys whose values are not the same in both, those of `before` only first. */
function changedKeys(draft: Data, before: Data): { gone: string[]; changed: string[] } {
  const gone: string[] = []
  const changed: string[] = []
  if (Array.isArray(draft) && Array.isArray(before)) {
    // By number, as the keys of a long list as text take longer than all the rest.
    for (let at = 0; at < Math.max(draft.length, before.length); at++) {
      if (Object.is(draft[at], before[at]) && at in draft === at in before) continue
      if (at in draft) changed.push(String(at))
      else gone.push(String(at))
    }

    return { gone, changed }
  }
  for (const key of Object.keys(before)) if (!has(draft, key)) gone.push(key)
  for (const key of Object.keys(draft)) {
    if (!has(before, key) || !Object.is(valueAt(draft, key), valueAt(before, key))) changed.push(key)
  }

  return { gone, changed }
}

/** Whether an object is at more than one place in `data`. */
function isLinked(data: Data): boolean {
  const seen = new Set<unknown>()
  const isSeen = (value: unknown): boolean => {
    if (!isCopied(value)) return false
    if (seen.has(value)) return true
    seen.add(value)

    return Object.keys(value).some((key) => isSeen(valueAt(value, key)))
  }

  return isSeen(data)
}

// ─── Reading ─────────────────────────────────────────────────────────────────

function dropUnused(object: StoreObject): void {
  for (const [key, held] of object.signals) {
    if (_hasSubscribers(held)) continue
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('solid-compat.createStore.signalEvicted')
    object.signals.delete(key)
  }
  // One whose key is empty waits there for the next object.
  for (const key of object.parts.keys()) if (!isCopied(valueAt(object.now, key))) object.parts.delete(key)
  object.limit = Math.max(64, object.signals.size * 2, object.parts.size * 2)
}

/** What runs now runs again when that changes. */
function follow(object: StoreObject, key: PropertyKey): void {
  if (_t.e === null) return
  let held = object.signals.get(key)
  if (!held) {
    if (object.signals.size >= object.limit) dropUnused(object)
    object.signals.set(key, (held = signal(valueAt(object.now, key))))
  }
  held()
}

function refuse(): true {
  if (process.env.NODE_ENV !== 'production') {
    // oxlint-disable-next-line no-console
    console.warn('[Pyreon] Direct mutation on store is not supported. Use the setter function.')
  }

  return true
}

function makeProxy(object: StoreObject, proxyAt: (owner: StoreObject, key: PropertyKey, data: Data) => object): object {
  const isList = Array.isArray(object.now)
  const proxy = new Proxy(
    // Not the data: a proxy has to report what cannot change on its target as
    // it is there. An array for an array, as `length` is such a property.
    isList ? [] : (Object.create(Object.getPrototypeOf(object.now)) as object),
    {
      get(_target, key, receiver) {
        // @internal: for tests
        if (key === _STORE_SIGNAL_CACHE) return object.signals
        const prop = Object.getOwnPropertyDescriptor(object.now, key)
        const value = Reflect.get(object.now, key, receiver)
        if (prop?.get) return value
        // A method that every array has does not change.
        if (prop || typeof value !== 'function') follow(object, key)

        return isCopied(value) ? proxyAt(object, key, value) : value
      },
      has(_target, key) {
        follow(object, ALL)

        return key in object.now
      },
      ownKeys() {
        follow(object, ALL)

        return Reflect.ownKeys(object.now)
      },
      getOwnPropertyDescriptor(_target, key) {
        const prop = Object.getOwnPropertyDescriptor(object.now, key)
        if (!prop || (isList && key === 'length')) return prop

        // A getter, so that a copy of it is live, for example that of `mergeProps`.
        return { get: () => (proxy as Data)[key], enumerable: prop.enumerable as boolean, configurable: true }
      },
      set: refuse,
      defineProperty: refuse,
      deleteProperty: refuse,
    },
  )
  objects.set(proxy, object)

  return proxy
}

// ─── setStore ────────────────────────────────────────────────────────────────

/** What an updater of this file does with a draft. A `lazy` one opens only what it reads. */
interface Updater {
  change: (draft: never, update?: Update) => unknown
  lazy: boolean
}

const updaters = new WeakMap<object, Updater>()

/** On its own an updater leaves what it is given, and returns a changed copy. */
function updater<T>(change: (draft: T, update?: Update) => T, lazy: boolean): (state: T) => T {
  const update = (state: T) => change(unwrap(state))
  updaters.set(update, { change, lazy })

  return update
}

/** The draft behind the proxy that `produce` gives its function. */
const draftBy = new WeakMap<object, Data>()

/** What a proxy stands for. Anything else is itself. */
const behind = (value: unknown): unknown => draftBy.get(value as object) ?? objects.get(value as object)?.now ?? value

interface Change {
  before: Data
  after: Data
  keys: string[]
}

/** One update of a store. It writes into drafts, so an update that throws changes nothing. */
class Update {
  changes: Change[] = []
  /** Objects came in, so one of them may be at two places now. */
  mayLink = false
  /** By what they are a draft of. */
  private drafts = new Map<Data, Data>()
  /** The data of the store that is behind a draft, or `null` when that came from outside. */
  private sources = new Map<Data, Data | null>()
  private whole = new Set<Data>()
  private proxies = new Map<Data, object>()
  private done = new Map<Data, Data>()

  /** What may be written into in place of `value`. The objects in it are still those of the store. */
  open(value: unknown): unknown {
    const data = behind(value)
    if (!isCopied(data) || this.sources.has(data)) return data
    let draft = this.drafts.get(data)
    if (!draft) {
      const isOurs = stored.has(data)
      draft = isOurs ? copyOf(data) : copyAll(data, new Map(), (item) => item)
      this.drafts.set(data, draft)
      this.sources.set(draft, isOurs ? data : null)
    }

    return draft
  }

  /** The same for the value at `key`, which is put there. */
  openAt(draft: Data, key: PropertyKey): unknown {
    const value = valueAt(draft, key)
    const own = this.open(value)
    if (own !== value) draft[key] = own

    return own
  }

  /** The same with all that is in it, for a function that gets plain data and may write anywhere. */
  openAll(value: unknown): unknown {
    const draft = this.open(value) as Data
    if (this.sources.has(draft) && !this.whole.has(draft)) {
      this.whole.add(draft)
      for (const key of Object.keys(draft)) {
        if (isCopied(valueAt(draft, key))) this.openAll(this.openAt(draft, key))
      }
    }

    return draft
  }

  /** The data of the store that is behind a draft. Anything else is itself. */
  sourceOf(draft: unknown): unknown {
    return this.sources.get(draft as Data) ?? draft
  }

  private lazily(draft: Data): object {
    let proxy = this.proxies.get(draft)
    if (!proxy) {
      proxy = new Proxy(draft, {
        get: (_draft, key, receiver) => {
          const value = isCopied(valueAt(draft, key)) ? this.openAt(draft, key) : Reflect.get(draft, key, receiver)

          return this.sources.has(value as Data) ? this.lazily(value as Data) : value
        },
        set(_draft, key, value) {
          if (!isUnsafe(key)) write(draft, key, value)

          return true
        },
      })
      this.proxies.set(draft, proxy)
      draftBy.set(proxy, draft)
    }

    return proxy
  }

  /** What `setStore` was given for a place where `draft` is. */
  apply(draft: unknown, value: unknown): unknown {
    if (typeof value !== 'function') return behind(value)
    const { change, lazy } = updaters.get(value) ?? { change: value as Updater['change'], lazy: false }

    const given = lazy && this.sources.has(draft as Data) ? this.lazily(draft as Data) : this.openAll(draft)

    return behind(change(given as never, this))
  }

  /**
   * The only way into a store. A proxy is never saved: it stands for data, or
   * for the draft of that. What did not change is the same data as before.
   */
  save(value: unknown): unknown {
    const data = behind(value) as Data
    const draft = this.sources.has(data) ? data : this.drafts.get(data)
    if (draft) return this.done.get(draft) ?? this.finish(draft, this.sources.get(draft) ?? null)
    if (!isCopied(data)) return data
    this.mayLink = true
    if (stored.has(data)) return data
    const known = this.done.get(data)
    if (known) return known
    const copy = copyAll(data, this.done, (item) => this.save(item))
    stored.add(copy)

    return copy
  }

  private finish(draft: Data, before: Data | null): Data {
    this.done.set(draft, draft)
    if (!before) this.mayLink = true
    const { gone: keys, changed } = before ? changedKeys(draft, before) : { gone: [], changed: Object.keys(draft) }
    for (const key of changed) {
      const value = valueAt(draft, key)
      const next = this.save(value)
      if (next !== value) draft[key] = next
      if (!before || !has(before, key) || !Object.is(next, valueAt(before, key))) keys.push(key)
    }
    if (!before) {
      stored.add(draft)

      return draft
    }
    if (Array.isArray(draft) && draft.length !== (before as unknown as unknown[]).length) keys.push('length')
    if (keys.length === 0) {
      this.done.set(draft, before)

      return before
    }
    stored.add(draft)
    this.changes.push({ before, after: draft, keys })

    return draft
  }
}

/** Refused at any depth: a path and an object may come from a user. */
const isUnsafe = (key: PropertyKey): boolean => _isUnsafeKey(key as string)

/** The keys that a part of a path stands for: one, a list of them, a filter or a range. */
function keysOf(data: Data, part: unknown): PropertyKey[] {
  if (Array.isArray(part)) return part.flatMap((each) => keysOf(data, each))
  if (typeof part === 'function') {
    return Array.isArray(data) ? [...data.keys()].filter((at) => part(data[at], at)) : []
  }
  if (typeof part === 'symbol' || typeof part === 'number') return [part]
  if (typeof part !== 'object' || part === null || !Array.isArray(data)) return [String(part)]
  const { from = 0, to = data.length - 1, by = 1 } = part as { from?: number; to?: number; by?: number }
  const keys: number[] = []
  for (let at = from; at <= to; at += by) keys.push(at)

  return keys
}

function mergeInto(draft: Data, data: Data): void {
  for (const key of Object.keys(data)) if (!isUnsafe(key)) write(draft, key, data[key])
}

function writeAt(update: Update, draft: Data, path: readonly unknown[], value: unknown): void {
  const [part, ...rest] = path
  for (const key of keysOf(draft, part)) {
    // Written out for CodeQL, which does not see through `isUnsafe`.
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    const before = update.openAt(draft, key)
    if (rest.length > 0) {
      writeAt(update, before as Data, rest, value)
      continue
    }
    const next = update.apply(before, value)
    // Solid's rule: a plain object goes INTO the object or list that is there, anything else takes its place.
    if (next !== before && isCopied(before) && _isPlainRecord(next)) mergeInto(before, next)
    else write(draft, key, next)
  }
}

function writeRoot(update: Update, draft: Data, value: unknown): void {
  const next = update.apply(draft, value)
  // Not in Solid: a function may write into the draft and return nothing.
  if (next === draft || next === null || typeof next !== 'object') return
  if (Array.isArray(draft) && Array.isArray(next)) draft.length = next.length
  mergeInto(draft, next as Data)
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

/**
 * Solid-compatible `createStore`: reactive data that is changed with its setter.
 * The store has a copy of what it is given.
 */
export function createStore<T extends object>(initialValue: T): [T, SetStoreFunction<T>] {
  const ctx = getCurrentCtx()

  return ctx ? instanceSlot(ctx, () => makeStore(initialValue)) : makeStore(initialValue)
}

function makeStore<T extends object>(initialValue: T): [T, SetStoreFunction<T>] {
  /** The rows of lists, and the whole state, by data. Another store may have the same data. */
  const rows = new WeakMap<Data, StoreObject>()
  const rowOf = (data: Data): StoreObject => {
    let row = rows.get(data)
    if (!row) rows.set(data, (row = objectOf(data)))

    return row
  }
  const partOf = (owner: StoreObject, key: PropertyKey, data: Data): StoreObject => {
    if (Array.isArray(owner.now)) return rowOf(data)
    // In itself it is itself, or a walk through data that holds itself has no end.
    for (let around: StoreObject | undefined = owner; around; around = around.owner) {
      if (around.now === data) return around
    }
    let part = owner.parts.get(key)
    if (!part || !isSameKind(part.now, data)) {
      if (owner.parts.size >= owner.limit) dropUnused(owner)
      owner.parts.set(key, (part = objectOf(data, owner)))
    }

    return part
  }
  const proxyOf = (object: StoreObject): object =>
    (object.proxy ??= makeProxy(object, (owner, key, data) => proxyOf(partOf(owner, key, data))))

  // A class instance is a value, but not when it is the store.
  if (!isCopied(initialValue)) stored.add(initialValue)
  let state = new Update().save(initialValue) as Data
  let mayLink = true
  let running: { update: Update; draft: Data } | undefined
  const root = proxyOf(rowOf(state)) as T

  const commit = ({ update, draft }: { update: Update; draft: Data }): void => {
    state = update.save(draft) as Data
    mayLink ||= update.mayLink
    const changes = new Map(update.changes.map((change) => [change.after, change]))
    /** An object goes on with new data, and so do its parts. */
    const moveOn = (object: StoreObject, data: Data): void => {
      const change = changes.get(data)
      // Of data that is no change of what it had, any key may have another value.
      const keys = change?.before === object.now ? change.keys : [...object.signals.keys(), ...object.parts.keys()]
      object.now = data
      object.proxy = undefined
      for (const key of [...keys, ALL]) {
        const value = valueAt(data, key)
        object.signals.get(key)?.set(value)
        const part = object.parts.get(key)
        if (!part || part.now === value) continue
        // Without an object it is an empty one, and waits for the next.
        moveOn(part, isCopied(value) && isSameKind(part.now, value) ? value : emptyOf(part.now))
      }
    }
    batch(() => {
      for (const { before, after } of update.changes) {
        const row = rows.get(before)
        if (!row) continue
        rows.delete(before)
        rows.set(after, row)
        moveOn(row, after)
      }
    })
  }

  const setStore: SetStoreFunction<T> = (...args) => {
    if (args.length === 0) return
    const outer = running
    if (!outer) {
      const update = new Update()
      // A change of an object that is at two places is a change at both.
      if (mayLink && (mayLink = isLinked(state))) update.openAll(state)
      running = { update, draft: update.open(state) as Data }
    }
    const { update, draft } = running as { update: Update; draft: Data }
    try {
      if (args.length === 1) writeRoot(update, draft, args[0])
      else writeAt(update, draft, args.slice(0, -1), args.at(-1))
    } finally {
      running = outer
    }
    // Called by an updater of this store: that one saves both.
    if (!outer) commit({ update, draft })
  }

  return [root, setStore]
}

// ─── produce / reconcile / unwrap ────────────────────────────────────────────

/** Solid-compatible `produce`: `change` writes into the state that it is given. */
export function produce<T extends object>(change: (state: T) => void): (state: T) => T {
  return updater((draft) => {
    change(draft)

    return draft
  }, true)
}

export interface ReconcileOptions {
  /** Which key tells that two objects of a list are the same one. `null`: only the same object is. */
  key?: string | null
  /** Objects of a list that have no key go by their place in it. */
  merge?: boolean
}

/**
 * Solid-compatible `reconcile`: the state becomes `value`. What did not change
 * stays the same object, and so does its row in a `<For>`.
 */
export function reconcile<T extends object>(value: T, { key = 'id', merge }: ReconcileOptions = {}): (state: T) => T {
  const keyOf = (item: unknown): unknown => {
    const data = key === null ? null : behind(item)

    return isCopied(data) ? data[key as string] : undefined
  }

  return updater((state, update) => {
    /** What a draft was made. Data may hold itself. */
    const taken = new Map<Data, Data>()
    const sourceOf = (item: unknown): unknown => (update ? update.sourceOf(item) : item)

    /** Makes `draft` what `next` is. Where it cannot, `next` takes its place. */
    const take = (draft: unknown, next: unknown): unknown => {
      const data = behind(next)
      if (!isCopied(draft) || !isCopied(data) || Array.isArray(draft) !== Array.isArray(data)) return data
      if (taken.get(draft) === data || sourceOf(draft) === data) return draft
      taken.set(draft, data)
      if (Array.isArray(draft)) takeList(draft, data as unknown as unknown[])
      else takeObject(draft, data)

      return draft
    }
    const takeItem = (item: unknown, next: unknown): unknown => (keyOf(item) === keyOf(next) ? take(item, next) : next)

    const takeObject = (draft: Data, data: Data): void => {
      for (const name of Object.keys(draft)) if (!has(data, name)) delete draft[name]
      for (const name of Object.keys(data)) {
        if (!isUnsafe(name)) write(draft, name, takeItem(draft[name], data[name]))
      }
    }

    const takeList = (draft: unknown[], list: unknown[]): void => {
      // Spread, because a list may have gaps, and `map` would leave them out.
      const items = [...draft]
      draft.length = 0
      if (merge && keyOf(list[0]) == null) {
        for (const [at, next] of list.entries()) draft.push(takeItem(items[at], next))

        return
      }
      // An object that is still in the list stays itself. The others go by their key, the first with the first.
      const wanted = new Set(list.map(behind))
      const bySource = new Map(items.map((item) => [sourceOf(item), item]))
      const byKey = new Map<unknown, unknown[]>()
      if (key !== null) {
        for (const item of items) {
          if (wanted.has(sourceOf(item))) continue
          const id = keyOf(item)
          const same = byKey.get(id)
          if (same) same.push(item)
          else byKey.set(id, [item])
        }
      }
      for (const next of list) {
        draft.push(bySource.get(behind(next)) ?? takeItem(byKey.get(keyOf(next))?.shift(), next))
      }
    }

    return take(state, value) as T
  }, false)
}

/** Solid-compatible `unwrap`: the data without proxies. A copy, so that nothing changes a store past its setter. */
export function unwrap<T>(value: T): T {
  const done = new Map<Data, Data>()
  const copy = (item: unknown): unknown => {
    const object = objects.get(item as object)
    if (object) follow(object, ALL)
    const data = behind(item)

    return isCopied(data) ? (done.get(data) ?? copyAll(data, done, copy)) : data
  }

  return copy(value) as T
}
