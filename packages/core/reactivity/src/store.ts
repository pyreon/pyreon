/**
 * createStore — deep reactive Proxy store.
 *
 * Wraps a plain object/array in a Proxy that creates a fine-grained signal for
 * every property. Direct mutations (`store.count++`, `store.items[0].label = "x"`)
 * trigger only the signals for the mutated properties — not the whole tree.
 *
 * @example
 * const state = createStore({ count: 0, items: [{ id: 1, text: "hello" }] })
 *
 * effect(() => console.log(state.count))  // tracks state.count only
 * state.count++                           // only the count effect re-runs
 * state.items[0].text = "world"           // only text-tracking effects re-run
 */

import { _t } from './tracking'
import { batch } from './batch'
import { _hasSubscribers, type Signal, signal } from './signal'

// WeakMap: raw object → its reactive proxy (ensures each raw object gets one proxy)
const proxyCache = new WeakMap<object, object>()
// Separate cache for shallow proxies — same raw can produce different proxies
// depending on shallow vs deep mode, so we can't share proxyCache.
const shallowProxyCache = new WeakMap<object, object>()

const IS_STORE = Symbol('pyreon.store')
const IS_RAW = Symbol('pyreon.raw')
// Read through a store proxy, returns the raw object it stands for (see `snapshot`).
const RAW_TARGET = Symbol('pyreon.rawTarget')

/**
 * Mark an object as RAW — `createStore` and `shallowReactive` will return it
 * unwrapped. Useful when storing class instances, third-party objects, or
 * other shapes that shouldn't be deeply proxied (Vue 3 parity).
 *
 * @example
 * const cm = markRaw(new CodeMirrorView(...))
 * const store = createStore({ editor: cm })
 * store.editor === cm  // true (not wrapped)
 *
 * Note: marking is one-way — there's no `unmarkRaw`. Mark BEFORE the object
 * enters a store; marking after wrap doesn't unwrap an existing proxy.
 */
export function markRaw<T extends object>(value: T): T {
  Object.defineProperty(value, IS_RAW, {
    value: true,
    enumerable: false,
    configurable: true,
    writable: false,
  })

  return value
}

/** Returns true if the value was marked with `markRaw()`. */
function isMarkedRaw(value: object): boolean {
  return (value as Record<symbol, unknown>)[IS_RAW] === true
}

// Built-in object types that have internal slots and fail the Proxy
// internal-slot check on every method call (`Map.prototype.set` called on a
// Proxy → `TypeError: Method ... called on incompatible receiver`). Returning
// the raw instance keeps these usable but at the cost of fine-grained
// reactivity for their contents — write replace-the-whole-Map style if you
// need reactivity (`store.users = new Map(store.users)`). A future PR can
// add Vue-style collection-aware wrapping for Map/Set if demand emerges.
function isBuiltinNonProxiable(obj: object): boolean {
  return (
    obj instanceof Map ||
    obj instanceof Set ||
    obj instanceof WeakMap ||
    obj instanceof WeakSet ||
    obj instanceof Date ||
    obj instanceof RegExp ||
    obj instanceof Promise ||
    obj instanceof Error
  )
}

/** Returns true if the value is a createStore proxy. */
export function isStore(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    (value as Record<symbol, unknown>)[IS_STORE] === true
  )
}

/**
 * Create a deep reactive store from a plain object or array.
 * Returns a proxy — mutations to the proxy trigger fine-grained reactive updates.
 * What is a store already, also a shallow one, comes back as it is, here and inside
 * another store: `createStore({ ...store, n })` shares the nested stores of `store`.
 */
export function createStore<T extends object>(initial: T): T {
  return wrap(initial, false) as T
}

/**
 * Create a SHALLOW reactive store — only top-level mutations trigger updates.
 * Nested objects are NOT auto-wrapped; reading a nested object returns the
 * raw reference. Use when:
 *   - the nested objects are immutable (frozen API responses)
 *   - you want explicit control over which subtrees are reactive
 *   - you need to store class instances or third-party objects without
 *     paying the deep-proxy overhead
 *
 * @example
 * const store = shallowReactive({ user: { name: 'Alice' }, count: 0 })
 * effect(() => console.log(store.user))  // tracks store.user reference
 * effect(() => console.log(store.count)) // tracks store.count
 * store.user.name = 'Bob'                // does NOT trigger any effect
 * store.count = 5                        // triggers the count effect
 * store.user = { name: 'Bob' }           // triggers the user effect
 */
export function shallowReactive<T extends object>(initial: T): T {
  return wrap(initial, true) as T
}

/**
 * Whether the store can take whatever comes: not when its object is frozen, or takes no
 * new keys. The proxy cannot say so itself (`standIn`).
 */
export function _isExtensible(store: object): boolean {
  return Object.isExtensible((store as Record<symbol, object>)[RAW_TARGET] ?? store)
}

/**
 * What the proxy of a frozen object stands on. A proxy may not return another value than
 * a fixed property of its target holds, so on the frozen object it could not return a
 * nested store. The traps ask `raw` for everything, so the target can be empty: wrapping
 * an answer with 100,000 rows costs nothing.
 */
function standIn(raw: object): object {
  const target: object = Array.isArray(raw) ? [] : Object.create(Object.getPrototypeOf(raw))
  if (process.env.NODE_ENV !== 'production') {
    // The console shows the target of a proxy, not what the traps say.
    if (Array.isArray(raw)) return raw.slice()
    for (const key of Reflect.ownKeys(raw)) {
      Object.defineProperty(target, key, { ...Object.getOwnPropertyDescriptor(raw, key), configurable: true })
    }
  }

  return target
}

/** The property that `key` names in `raw` or in what it inherits from. */
function propertyOf(from: object | null, key: string): PropertyDescriptor | undefined {
  for (let at = from; at !== null; at = Object.getPrototypeOf(at)) {
    const property = Object.getOwnPropertyDescriptor(at, key)
    if (property !== undefined) return property
  }

  return undefined
}

/** How often anything was written through a store. */
let writes = 0
/** Accessors that a store cannot stand in for (`runAccessor`). */
const needItself = new WeakSet<Accessor>()

type Accessor = (this: unknown, value?: unknown) => unknown

/**
 * Runs a getter or setter with the store as `this`, as a method runs, so that it reads
 * and writes what others follow. A private field and a built-in object (a DOM node, a
 * `URL`) are not to be had through a proxy: there it throws a TypeError, and runs on the
 * object itself. Only when it has written nothing until then, or it would do so twice.
 */
function runAccessor(accessor: Accessor, raw: object, store: unknown, value?: unknown): unknown {
  const before = writes
  if (!needItself.has(accessor)) {
    try {
      return accessor.call(store, value)
    } catch (error) {
      if (!(error instanceof TypeError) || writes !== before) throw error
    }
  }
  // Throws as well when the error is the program's own. Then the store is asked again next time.
  const result = accessor.call(raw, value)
  // Not for a built-in object, which has a tag of its own: nobody can change its class.
  if (process.env.NODE_ENV !== 'production' && !needItself.has(accessor) && Object.prototype.toString.call(raw) === '[object Object]') {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] \`${accessor.name}\` runs on the class instance itself, not on the store around it: it uses a private field or a built-in object, which a store cannot stand in for. What reads it is not updated when it changes. Use an ordinary field instead of the private one, or keep the instance out of the store with \`markRaw()\`.`,
    )
  }
  needItself.add(accessor)

  return result
}

/** What the prototype has: a method (forEach, map, push, …), a getter, or nothing. */
function inherited(raw: object, key: string, store: unknown, signals: Signals): unknown {
  const property = Array.isArray(raw) ? undefined : propertyOf(Object.getPrototypeOf(raw), key)
  if (property?.get !== undefined) return runAccessor(property.get, raw, store)
  if (property !== undefined) signals.set(key, null)

  // Not `property.value`: the prototype may be a store, which wants to be asked.
  return (raw as Record<string, unknown>)[key]
}

/** Nested objects and arrays are stores as well. */
const deep = (value: unknown): unknown => (value !== null && typeof value === 'object' ? wrap(value, false) : value)

/** Whether what JavaScript checks against `target` is checked against `raw` itself. */
const isFixed = (target: object, raw: object): boolean => target === raw || !Object.isExtensible(target)

/** So many signals a store object holds before it looks for ones that nobody needs. */
const SWEEP_FLOOR = 64

/** By key. `null` stands for a method of the class: it is looked up once, not with each call. */
type Signals = Map<PropertyKey, Signal<unknown> | null>

/**
 * A key that is not there keeps its signal while somebody waits for it. Without this, a
 * store that is asked for ever new ids would keep one for each of them. The bound for the
 * next time doubles with what is left, so a new key pays a constant share.
 */
function sweep(signals: Signals, raw: object): number {
  for (const [key, held] of signals) if (!(key in raw) && (held === null || !_hasSubscribers(held))) signals.delete(key)

  return Math.max(SWEEP_FLOOR, signals.size * 2)
}

/**
 * The entries that are cut off an array are gone for their readers too. The shorter way:
 * the array can have a million holes, or a thousand readers and one entry less.
 */
function cutOff(signals: Signals, length: number, before: number): void {
  if (before - length <= signals.size) {
    for (let i = length; i < before; i++) signals.get(`${i}`)?.set(undefined)
  } else {
    for (const [name, sig] of signals) {
      const i = Number(name) >>> 0
      if (i >= length && `${i}` === name) sig?.set(undefined)
    }
  }
}

function wrap(raw: object, shallow: boolean): object {
  // Cache lookup FIRST — the dominant path. A deep store's `get` trap calls
  // `wrap()` on every nested-object property read, so the cache hit is the hot
  // case. A cached `raw` was already validated as proxiable when first wrapped
  // (the cache is only populated at the bottom of this function, AFTER the
  // builtin/markRaw checks), and neither check can flip afterwards — object
  // type is fixed, and markRaw-after-wrap is a documented no-op — so the hit
  // returns without re-running the 8 `instanceof` checks + the markRaw symbol
  // lookup that the builtin/markRaw guards below perform.
  const cache = shallow ? shallowProxyCache : proxyCache
  const cached = cache.get(raw)
  if (cached) return cached

  // It is a store already, of either kind: `{ ...store }` and `[...store.items]` hold
  // the stores of what is in them. One around another would add a layer with every
  // `state = { ...state, n }`, and its readers would not hear of a write to the inner one.
  if ((raw as Record<symbol, unknown>)[IS_STORE] === true) return raw

  // Built-ins with internal slots (Map, Set, Date, …) can't be proxied: their
  // methods fail the receiver check when called on the proxy. Return raw.
  if (isBuiltinNonProxiable(raw)) return raw
  // Vue parity — `markRaw()` opts an object out of proxying entirely. Useful
  // for class instances, third-party objects, or any shape the consumer
  // wants to keep unwrapped.
  if (isMarkedRaw(raw)) return raw

  // Per-property signals. Lazily created on first access.
  const propSignals: Signals = new Map()
  // For arrays: track length changes separately (push/pop/splice affect length)
  const isArray = Array.isArray(raw)
  const lengthSig = isArray ? signal((raw as unknown[]).length) : null
  let sweepAt = SWEEP_FLOOR
  const values = raw as Record<PropertyKey, unknown>
  const proxy = new Proxy(shallow || Object.isExtensible(raw) ? raw : standIn(raw), {
    get(target, key, receiver) {
      // Pass through the identity marker and non-string/number keys (symbols, etc.)
      if (key === IS_STORE) return true
      if (typeof key === 'symbol') return key === RAW_TARGET ? raw : values[key]

      // Array length — tracked via dedicated signal for push/pop/splice reactivity
      if (lengthSig !== null && key === 'length') return lengthSig()

      let sig = propSignals.get(key)
      let value: unknown
      if (sig === null) return values[key]
      if (sig === undefined) {
        const own = Object.getOwnPropertyDescriptor(raw, key)
        // A key that is not there: `undefined`, or what the prototype has. When somebody
        // follows this read of a key that is nowhere, it gets a signal: adding the
        // property has to reach him. Nobody does: no signal, or probing a store for keys
        // would fill it.
        if (own === undefined && (_t.e === null || key in raw)) return inherited(raw, key, receiver, propSignals)
        if (own === undefined || own.writable) {
          if (propSignals.size >= sweepAt) sweepAt = sweep(propSignals, raw)
          sig = signal(own?.value)
          propSignals.set(key, sig)
        } else if (own.get !== undefined) value = runAccessor(own.get, raw, receiver)
        else {
          // A constant, or only a setter: there is nothing to follow. A proxy may not
          // return another value than the one that is fixed for good in its target.
          if (isFixed(target, raw) && !own.configurable) return own.value
          value = own.value
        }
      }
      if (sig !== undefined) value = sig()

      // Nested objects and arrays are stores as well. Shallow mode returns them raw, so
      // consumers can mutate them without triggering effects.
      return shallow ? value : deep(value)
    },

    // One write tells each reader once: where two signals change, it batches.
    // pyreon-lint-disable-next-line pyreon/no-unbatched-updates
    set(_, key, value, receiver) {
      writes++
      if (typeof key === 'symbol') return Reflect.set(raw, key, value)

      // Defense-in-depth against prototype pollution: a bare
      // `target.__proto__ = obj` here would mutate the store object's
      // prototype rather than set a property. `reconcile()` already
      // filters these, but the proxy is the public write surface
      // (`store.__proto__ = …`, spread of untrusted data) so guard here
      // too. Silently ignore — assigning these through a store is never
      // a legitimate operation.
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return true
      }

      // A key without a signal gets it with its first read. It may be a setter.
      const existing = propSignals.get(key)
      const setter = isArray || existing ? undefined : propertyOf(raw, key)?.set
      if (setter !== undefined) {
        batch(() => runAccessor(setter, raw, receiver, value))

        return true
      }

      if (existing === null) propSignals.delete(key)
      const prevLength = isArray ? raw.length : 0
      values[key] = value

      // Array length set directly (e.g. arr.length = 0)
      if (isArray && key === 'length') {
        batch(() => {
          cutOff(propSignals, value as number, prevLength)
          lengthSig?.set(value as number)
        })

        return true
      }

      // An array that grew (push, splice, an index past the end).
      const length = isArray ? raw.length : 0
      if (length === prevLength) existing?.set(value)
      else if (!existing) lengthSig?.set(length)
      // Somebody waits for this entry: he may read the length as well.
      else {
        batch(() => {
          existing.set(value)
          lengthSig?.set(length)
        })
      }

      return true
    },

    deleteProperty(_, key) {
      writes++
      delete values[key]
      // Its readers get `undefined`, and the signal stays: they still follow it when
      // the key is set again. Once nobody does, `sweep` takes it. A symbol has none.
      propSignals.get(key)?.set(undefined)
      if (isArray) lengthSig?.set(raw.length)

      return true
    },

    // `Object.freeze(store)` comes here with every key.
    defineProperty(_, key, property) {
      writes++
      const sig = propSignals.get(key)
      const done = Reflect.defineProperty(raw, key, property)
      // Fixed, or a getter: the next read asks again what the key is. The readers of a key
      // that became a getter read it anew, also when it gives the value they have.
      if (sig === null || !Object.getOwnPropertyDescriptor(raw, key)?.writable) propSignals.delete(key)
      if (done) sig?.set(property.get ?? values[key])

      return done
    },

    // `Object.freeze` on a part that is frozen already. The stand-in becomes what it stands for.
    preventExtensions(target) {
      if (target !== raw) Object.defineProperties(target, Object.getOwnPropertyDescriptors(raw))

      return Reflect.preventExtensions(raw) && Reflect.preventExtensions(target)
    },

    has: (_, key) => key in raw,

    ownKeys: () => Reflect.ownKeys(raw),

    getOwnPropertyDescriptor(target, key) {
      const own = Object.getOwnPropertyDescriptor(raw, key)
      // A proxy may not call fixed what its target does not have. The `length` of an
      // array is always there, and may only be called writable.
      if (own !== undefined && !isFixed(target, raw)) own[isArray && key === 'length' ? 'writable' : 'configurable'] = true

      return own
    },
  })

  cache.set(raw, proxy)

  return proxy
}

/**
 * A plain, non-reactive deep copy of a store (or of any value holding stores),
 * for logging, `JSON.stringify`, `structuredClone`, `postMessage`, history
 * entries or a form's initial values.
 *
 * - Reads the stores' raw targets, so it tracks nothing (calling it inside an
 *   effect does not subscribe) and creates no per-property signals.
 * - Copies plain objects and arrays at every depth, unwrapping any store proxy
 *   it meets, including one assigned into another store.
 * - Keeps every other object by reference, unwrapped: class instances, `Map`,
 *   `Set`, `Date`, and `markRaw()` objects.
 * - Preserves shared references and cycles, like `structuredClone`.
 * - Drops an own `__proto__` key, as the store's `set` trap does.
 *
 * @example
 * const store = createStore({ user: { name: 'Ann' }, tags: ['a'] })
 * const copy = snapshot(store)   // { user: { name: 'Ann' }, tags: ['a'] }
 * isStore(copy)                  // false
 * structuredClone(copy)          // works; structuredClone(store) throws
 */
export function snapshot<T>(value: T): T {
  return copyPlain(value, new Map()) as T
}

function copyPlain(value: unknown, seen: Map<object, unknown>): unknown {
  if (value === null || typeof value !== 'object') return value
  const raw = ((value as Record<symbol, unknown>)[RAW_TARGET] as object | undefined) ?? value
  const isArray = Array.isArray(raw)
  const proto = Object.getPrototypeOf(raw)
  if ((!isArray && proto !== Object.prototype && proto !== null) || isMarkedRaw(raw)) return raw
  const done = seen.get(raw)
  if (done !== undefined) return done
  if (isArray) {
    const out: unknown[] = []
    seen.set(raw, out)
    for (let i = 0; i < raw.length; i++) out.push(copyPlain(raw[i], seen))

    return out
  }
  const out: Record<string, unknown> = proto === null ? Object.create(null) : {}
  seen.set(raw, out)
  for (const key of Object.keys(raw)) {
    // An own `__proto__` key (JSON.parse output) is dropped, as the store's
    // `set` trap and `reconcile` drop it: assigning it would set the copy's
    // prototype instead of a property.
    if (key !== '__proto__') out[key] = copyPlain((raw as Record<string, unknown>)[key], seen)
  }

  return out
}
