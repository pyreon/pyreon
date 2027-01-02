/**
 * The proxies of `ref()`, `reactive()` and `readonly()`. An object has one of
 * each kind, whoever asks for it, as in Vue.
 *
 * A property gets a signal when something that follows changes reads it: a
 * render, an effect, a `computed` or a watcher. On a server nothing does, so a
 * list costs a proxy per row there and nothing else.
 */

import { _isVNodeLike } from '@pyreon/core/internal'
import { runUntracked, type Signal, signal } from '@pyreon/reactivity'
import { _hasSubscribers, _t } from '@pyreon/reactivity/internal'
import { asOneWrite } from './own-writes'

// ─── Marks ───────────────────────────────────────────────────────────────────

export const V_IS_REF = Symbol.for('__v_isRef')
const V_SKIP = Symbol('__v_skip')
/** Read through a proxy: what is behind it. */
const V_RAW = Symbol('__v_raw')
const V_IS_READONLY = Symbol('__v_isReadonly')
export const V_IS_SHALLOW = Symbol('__v_isShallow')
const V_IS_REACTIVE = Symbol('__v_isReactive')
/** Read through a proxy: what it does to a value on its way out. */
const V_WRAP = Symbol('wrap')

const MARKS = new Set<symbol>([V_IS_REF, V_SKIP, V_RAW, V_IS_READONLY, V_IS_SHALLOW, V_IS_REACTIVE, V_WRAP])

type State = Record<PropertyKey, unknown>
type Collection = Map<unknown, unknown> & Set<unknown>
type Wrap = (value: unknown) => unknown

/** A reactive or readonly proxy, as the methods below get it for `this`. */
interface Proxied {
  [V_RAW]: object
  [V_IS_REACTIVE]: true | undefined
  [V_WRAP]: Wrap
}

export interface Ref<T = unknown, S = T> {
  get value(): T
  set value(value: S)
  readonly [V_IS_REF]: true
}

const isObject = (value: unknown): value is object => value !== null && typeof value === 'object'

const read = (value: unknown, mark: symbol): unknown => (isObject(value) ? (value as State)[mark] : undefined)

/**
 * Returns `true` if the value is a ref (created by `ref()` or `computed()`).
 */
export const isRef = (value: unknown): value is Ref => read(value, V_IS_REF) === true

/**
 * Returns `true` if the value was created by `readonly()`.
 */
export const isReadonly = (value: unknown): boolean => read(value, V_IS_READONLY) === true

/**
 * Returns `true` if the value was created by `reactive()`, or by `readonly()` from such a one.
 */
export const isReactive = (value: unknown): boolean => read(value, V_IS_REACTIVE) === true

/**
 * Returns `true` if the value is either reactive or readonly.
 */
export const isProxy = (value: unknown): boolean => read(value, V_RAW) !== undefined

/** Whether the value was created by `shallowReactive()`, `shallowReadonly()` or `shallowRef()`. */
export const isShallow = (value: unknown): boolean => read(value, V_IS_SHALLOW) === true

/**
 * Returns the raw (unwrapped) object behind a reactive or readonly proxy.
 */
export function toRaw<T>(value: T): T {
  const raw = read(value, V_RAW)

  return raw === undefined ? value : toRaw(raw as T)
}

/**
 * Marks an object so that `ref()`, `reactive()` and `readonly()` hand it out
 * as it is, also from inside another object.
 */
export function markRaw<T extends object>(obj: T): T {
  if (!Object.hasOwn(obj, V_SKIP) && Object.isExtensible(obj)) {
    Object.defineProperty(obj, V_SKIP, { value: true, configurable: true })
  }

  return obj
}

type Kind = 'object' | 'collection' | undefined

const KINDS: Record<string, Kind> = {
  '[object Object]': 'object',
  '[object Array]': 'object',
  '[object Map]': 'collection',
  '[object Set]': 'collection',
  '[object WeakMap]': 'collection',
  '[object WeakSet]': 'collection',
}

/** Which proxy an object gets. A date, an element, a VNode, a frozen object and a marked one get none. */
function kindOf(value: object): Kind {
  if ((value as State)[V_SKIP] === true || _isVNodeLike(value) || !Object.isExtensible(value)) return undefined

  return KINDS[Object.prototype.toString.call(value)]
}

const isIndex = (key: PropertyKey): boolean =>
  typeof key === 'string' && key !== 'NaN' && key[0] !== '-' && String(Number.parseInt(key, 10)) === key

// ─── What effects follow ─────────────────────────────────────────────────────

/** Stands for the keys of an object, or everything in a collection. */
const ALL = Symbol('all')
/** Stands for the keys of a Map. */
const KEYS = Symbol('keys')
/** Stands for the elements of a list. */
const ITEMS = Symbol('items')

/** The signals of one object, by what an effect has read of it. */
class Followed extends Map<unknown, Signal<number>> {
  /** At this size the signals that nobody follows any more are dropped. */
  limit = 16
}

const followed = new WeakMap<object, Followed>()

function dropUnread(signals: Followed): void {
  for (const [key, changes] of signals) if (!_hasSubscribers(changes)) signals.delete(key)
  signals.limit = 2 * signals.size + 16
}

function track(raw: object, key: unknown): void {
  if (_t.e === null) return
  let signals = followed.get(raw)
  if (signals === undefined) followed.set(raw, (signals = new Followed()))
  let changes = signals.get(key)
  if (changes === undefined) {
    if (signals.size >= signals.limit) dropUnread(signals)
    signals.set(key, (changes = signal(0)))
  }
  changes()
}

type Change = 'set' | 'add' | 'delete' | 'clear'

/** Tell what follows `key` of `raw` that it changed. */
export function trigger(raw: object, key: unknown, change: Change): void {
  const signals = followed.get(raw)
  if (signals === undefined) return
  const bump = (changed: unknown): void => {
    const changes = signals.get(changed)
    if (changes !== undefined) changes.set(changes.peek() + 1)
  }

  asOneWrite(() => {
    if (change === 'clear') {
      for (const known of signals.keys()) bump(known)
    } else if (!Array.isArray(raw)) {
      bump(key)
      if (change !== 'set' || raw instanceof Map) bump(ALL)
      if (change !== 'set') bump(KEYS)
    } else if (key === 'length') {
      for (const known of signals.keys()) {
        if (known === key || known === ITEMS || (typeof known === 'string' && Number(known) >= raw.length)) bump(known)
      }
    } else {
      bump(key)
      if (!isIndex(key as PropertyKey)) return
      bump(ITEMS)
      if (change === 'add') bump('length')
    }
  })
}

// ─── Objects and lists ───────────────────────────────────────────────────────

/** Object → its proxy. An entry lives as long as the object. */
const proxies = new WeakMap<object, object>()
const shallowProxies = new WeakMap<object, object>()
const readonlyProxies = new WeakMap<object, object>()
const shallowReadonlyProxies = new WeakMap<object, object>()

const asIs: Wrap = (value) => value

/** The proxy of `value` that is reactive at every depth, or `value` when it gets none. */
export function toReactive(value: unknown): unknown {
  if (!isObject(value) || isProxy(value) || isRef(value)) return value
  let proxy = proxies.get(value)
  const kind = proxy ? undefined : kindOf(value)
  if (kind !== undefined) proxies.set(value, (proxy = new Proxy(value, reactiveHandlers[kind])))

  return proxy ?? value
}

/** The proxy that follows only the properties of `value` itself. */
export function toShallowReactive<T extends object>(value: T): T {
  if (isProxy(value)) return value
  let proxy = shallowProxies.get(value)
  const kind = proxy ? undefined : kindOf(value)
  if (kind !== undefined) shallowProxies.set(value, (proxy = new Proxy(value, shallowHandlers[kind])))

  return (proxy ?? value) as T
}

/** `receiver` is another object when `target` is its prototype: that one is no proxy of `target`. */
const isProxyOf = (receiver: unknown, target: object, known: WeakMap<object, object>): boolean =>
  receiver === known.get(target) || Object.getPrototypeOf(target) === Object.getPrototypeOf(receiver)

class ObjectHandler implements ProxyHandler<State> {
  constructor(private readonly shallow: boolean) {}

  /** What the proxy tells about itself. */
  private mark(raw: State, key: symbol, receiver: unknown): unknown {
    const { shallow } = this
    switch (key) {
      case V_RAW:
        return isProxyOf(receiver, raw, shallow ? shallowProxies : proxies) ? raw : undefined
      case V_IS_REACTIVE:
        return true
      case V_IS_SHALLOW:
        return shallow
      case V_WRAP:
        return shallow ? asIs : toReactive
      default:
        return raw[key]
    }
  }

  get(raw: State, key: PropertyKey, receiver: unknown): unknown {
    if (typeof key === 'symbol' && MARKS.has(key)) return this.mark(raw, key, receiver)
    if (key === 'hasOwnProperty') return hasOwnProperty
    const list = Array.isArray(raw)
    const method = list ? listMethods[key] : undefined
    if (method !== undefined && raw[key] === Array.prototype[key as never]) return method
    const value = Reflect.get(raw, key, receiver)
    if (key === '__proto__') return value
    track(raw, key)
    if (this.shallow || !isObject(value)) return value
    if (isRef(value)) return list && isIndex(key) ? value : value.value

    return toReactive(value)
  }

  set(raw: State, key: PropertyKey, given: unknown, receiver: unknown): boolean {
    // Never the prototype: `state[key] = value` with a key from outside must not reach it
    if (key === '__proto__') return true
    let value = given
    let old = raw[key]
    const index = Array.isArray(raw) && isIndex(key)
    if (!this.shallow) {
      if (isReadonly(old) && isRef(old) && !index && !isRef(value)) throw readonlyWriteError(`set property "${String(key)}" of`)
      if (!isShallow(value) && !isReadonly(value)) {
        old = toRaw(old)
        value = toRaw(value)
      }
      if (!index && isRef(old) && !isRef(value)) {
        old.value = value

        return true
      }
    }
    const had = index ? Number(key) < (raw as unknown as unknown[]).length : Object.hasOwn(raw, key)
    const done = Reflect.set(raw, key, value, receiver)
    if (done && toRaw(receiver) === raw && !(had && Object.is(value, old))) {
      trigger(raw, key, had ? 'set' : 'add')
    }

    return done
  }

  deleteProperty(raw: State, key: PropertyKey): boolean {
    const had = Object.hasOwn(raw, key)
    const done = Reflect.deleteProperty(raw, key)
    if (done && had) trigger(raw, key, 'delete')

    return done
  }

  has(raw: State, key: PropertyKey): boolean {
    track(raw, key)

    return Reflect.has(raw, key)
  }

  ownKeys(raw: State): (string | symbol)[] {
    track(raw, Array.isArray(raw) ? 'length' : ALL)

    return Reflect.ownKeys(raw)
  }
}

function hasOwnProperty(this: Proxied, key: PropertyKey): boolean {
  const raw = toRaw(this) as unknown as State
  track(raw, typeof key === 'symbol' ? key : String(key))

  return Object.hasOwn(raw, key)
}

/** What is behind a list or a collection, read as a whole. */
function readAll<T extends object>(proxy: Proxied, key: symbol): T {
  const raw = toRaw(proxy as object) as T
  if (proxy[V_IS_REACTIVE]) track(raw, key)

  return raw
}

type ListMethod = (...args: unknown[]) => unknown
type Each = (item: unknown, index: number, list: unknown) => unknown
type Reducer = (result: unknown, item: unknown, index: number, list: unknown) => unknown

const listMethod = (raw: unknown[], name: string): ListMethod =>
  (raw as unknown as Record<string, ListMethod>)[name]!.bind(raw)

/** One signal for the whole list, not one per element; the elements come out as proxies. */
const iterating = (name: string) =>
  function (this: Proxied, each: Each, self?: unknown): unknown {
    const raw = readAll<unknown[]>(this, ITEMS)
    const wrap = this[V_WRAP]
    const result = listMethod(raw, name)((item: unknown, index: number) => each.call(self, wrap(item), index, this))
    if (name === 'filter') return (result as unknown[]).map(wrap)

    return name === 'find' || name === 'findLast' ? wrap(result) : result
  }

const reducing = (name: string) =>
  function (this: Proxied, reduce: Reducer, ...initial: unknown[]): unknown {
    const raw = readAll<unknown[]>(this, ITEMS)
    const wrap = this[V_WRAP]
    // Without an initial value the first result is an element
    let first = initial.length === 0
    const step: Reducer = (result, item, index) => {
      const before = first ? wrap(result) : result
      first = false

      return reduce(before, wrap(item), index, this)
    }
    const result = listMethod(raw, name)(step, ...initial)

    return first ? wrap(result) : result
  }

const elements = (list: Proxied): unknown[] => {
  const raw = readAll<unknown[]>(list, ITEMS)
  const wrap = list[V_WRAP]

  return wrap === asIs ? raw : raw.map((item) => wrap(item))
}

/** These make something new out of the whole list. */
const copying = (name: string) =>
  function (this: Proxied, ...args: unknown[]): unknown {
    const given =
      name === 'concat' ? args.map((arg) => (Array.isArray(arg) && isProxy(arg) ? elements(arg as unknown as Proxied) : arg)) : args

    return listMethod(elements(this), name)(...given)
  }

/** Search for the object itself and for its proxy alike. */
const searching = (name: string) =>
  function (this: Proxied, wanted: unknown, ...from: unknown[]): unknown {
    const search = listMethod(readAll(this, ITEMS), name)
    const found = search(wanted, ...from)

    return (found === -1 || found === false) && isProxy(wanted) ? search(toRaw(wanted), ...from) : found
  }

/** These read the length they change: an effect that calls one must not follow it. */
const mutating = (name: string) =>
  function (this: Proxied, ...args: unknown[]): unknown {
    let result: unknown
    asOneWrite(() => {
      result = runUntracked(() => (Array.prototype as unknown as Record<string, ListMethod>)[name]!.apply(this, args))
    })

    return result
  }

function wrapIterator(from: Iterator<unknown>, wrap: Wrap): IterableIterator<unknown> {
  const iterator = Object.create(Object.getPrototypeOf(from)) as IterableIterator<unknown>
  iterator.next = () => {
    const step = from.next()

    return step.done ? step : { done: false, value: wrap(step.value) }
  }

  return iterator
}

const listIterator = (name: 'values' | 'entries') =>
  function (this: Proxied): IterableIterator<unknown> {
    const raw = readAll<unknown[]>(this, ITEMS)
    const wrap = this[V_WRAP]

    return wrapIterator(raw[name](), name === 'values' ? wrap : (entry) => [(entry as unknown[])[0], wrap((entry as unknown[])[1])])
  }

/** All of them in one call that a bundler can drop, for an app that makes no proxy. */
function makeListMethods(): Record<PropertyKey, unknown> {
  const methods: Record<PropertyKey, unknown> = {
    __proto__: null,
    [Symbol.iterator]: listIterator('values'),
    values: listIterator('values'),
    entries: listIterator('entries'),
  }

  for (const name of ['forEach', 'map', 'filter', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex']) {
    methods[name] = iterating(name)
  }

  for (const name of ['reduce', 'reduceRight']) methods[name] = reducing(name)
  for (const name of ['concat', 'join', 'toReversed', 'toSorted', 'toSpliced']) methods[name] = copying(name)
  for (const name of ['includes', 'indexOf', 'lastIndexOf']) methods[name] = searching(name)
  for (const name of ['push', 'pop', 'shift', 'unshift', 'splice']) methods[name] = mutating(name)

  return methods
}

const listMethods = /* @__PURE__ */ makeListMethods()

// ─── Map and Set ─────────────────────────────────────────────────────────────

/** The key as the collection holds it: as given, or the object behind a proxy. */
const heldKey = (raw: Collection, key: unknown): unknown => (raw.has(key) ? key : toRaw(key))

/** The collection to change, or the error of a readonly one. */
function writable(proxy: Proxied, method: string): Collection {
  if (isReadonly(proxy)) throw readonlyWriteError(`${method}() on`)

  return toRaw(proxy as object) as Collection
}

/** What a collection stores for `value`: the object behind a proxy, unless one of the two is shallow or readonly. */
const stored = (proxy: Proxied, value: unknown): unknown =>
  isShallow(proxy) || isShallow(value) || isReadonly(value) ? value : toRaw(value)

const collectionIterator = (name: 'keys' | 'values' | 'entries' | typeof Symbol.iterator) =>
  function (this: Proxied): IterableIterator<unknown> {
    const isMap = toRaw(this as object) instanceof Map
    const raw = readAll<Collection>(this, name === 'keys' && isMap ? KEYS : ALL)
    const wrap = this[V_WRAP]
    const pairs = name === 'entries' || (name === Symbol.iterator && isMap)

    return wrapIterator(raw[name](), pairs ? (pair) => (pair as unknown[]).map(wrap) : wrap)
  }

const collectionMethods = {
  get size(): number {
    return readAll<Collection>(this as unknown as Proxied, ALL).size
  },
  has(this: Proxied, key: unknown): boolean {
    const [raw, held] = followKey(this, key)

    return raw.has(held)
  },
  get(this: Proxied, key: unknown): unknown {
    const [raw, held] = followKey(this, key)

    return raw.has(held) ? this[V_WRAP](raw.get(held)) : undefined
  },
  forEach(this: Proxied, each: (value: unknown, key: unknown, all: unknown) => void, self?: unknown): void {
    const wrap = this[V_WRAP]
    readAll<Collection>(this, ALL).forEach((value: unknown, key: unknown) => {
      each.call(self, wrap(value), wrap(key), this)
    })
  },
  set(this: Proxied, given: unknown, value: unknown): unknown {
    const raw = writable(this, 'set')
    const key = heldKey(raw, given)
    const had = raw.has(key)
    const old = raw.get(key)
    const next = stored(this, value)
    raw.set(key, next)
    if (!had || !Object.is(next, old)) trigger(raw, key, had ? 'set' : 'add')

    return this
  },
  add(this: Proxied, given: unknown): unknown {
    const raw = writable(this, 'add')
    const value = stored(this, given)
    if (!raw.has(value) && !raw.has(given) && !raw.has(toRaw(given))) {
      raw.add(value)
      trigger(raw, value, 'add')
    }

    return this
  },
  delete(this: Proxied, given: unknown): boolean {
    const raw = writable(this, 'delete')
    const key = heldKey(raw, given)
    const done = raw.delete(key)
    if (done) trigger(raw, key, 'delete')

    return done
  },
  clear(this: Proxied): void {
    const raw = writable(this, 'clear')
    if (raw.size === 0) return
    raw.clear()
    trigger(raw, ALL, 'clear')
  },
  keys: /* @__PURE__ */ collectionIterator('keys'),
  values: /* @__PURE__ */ collectionIterator('values'),
  entries: /* @__PURE__ */ collectionIterator('entries'),
  [Symbol.iterator]: /* @__PURE__ */ collectionIterator(Symbol.iterator),
}

function followKey(proxy: Proxied, key: unknown): [raw: Collection, held: unknown] {
  const raw = toRaw(proxy as object) as Collection
  if (proxy[V_IS_REACTIVE]) {
    track(raw, key)
    if (isProxy(key)) track(raw, toRaw(key))
  }

  return [raw, heldKey(raw, key)]
}

/** The method for `key`, or what the collection has there. Newer methods, such as `union()`, read all of it. */
function collectionMember(proxy: unknown, target: object, key: PropertyKey): unknown {
  if (Object.hasOwn(collectionMethods, key) && key in target) return Reflect.get(collectionMethods, key, proxy)
  const member = Reflect.get(target, key, proxy)
  const raw = toRaw(target)
  const own = raw instanceof Map ? Map.prototype : Set.prototype
  if (typeof member !== 'function' || key === 'constructor' || !(key in own) || member !== own[key as never]) return member

  return (...args: unknown[]) => (member as ListMethod).apply(readAll(proxy as Proxied, ALL), args)
}

class CollectionHandler implements ProxyHandler<object> {
  constructor(private readonly shallow: boolean) {}

  get(raw: object, key: PropertyKey, receiver: unknown): unknown {
    switch (key) {
      case V_RAW:
        return raw
      case V_IS_REACTIVE:
        return true
      case V_IS_SHALLOW:
        return this.shallow
      case V_WRAP:
        return this.shallow ? asIs : toReactive
      default:
        return collectionMember(receiver, raw, key)
    }
  }
}

const reactiveHandlers = {
  object: /* @__PURE__ */ new ObjectHandler(false),
  collection: /* @__PURE__ */ new CollectionHandler(false),
}

const shallowHandlers = {
  object: /* @__PURE__ */ new ObjectHandler(true),
  collection: /* @__PURE__ */ new CollectionHandler(true),
}

// ─── readonly() ──────────────────────────────────────────────────────────────

const readonlyWriteError = (what: string): Error =>
  new Error(`[Pyreon] Cannot ${what} a readonly object. Mutate the source passed to readonly() instead.`)

/**
 * The write traps every readonly proxy (deep or shallow) shares.
 *
 * A readonly proxy must reject EVERY operation that would change the target,
 * not just `[[Set]]` and `[[Delete]]`: a Proxy forwards each internal method
 * it does not trap straight to the target, so `Object.defineProperty(ro, k, d)`
 * (also the path `Object.assign`-free libraries, `Object.freeze` and decorators
 * take), `Object.setPrototypeOf(ro, p)` and `Object.preventExtensions(ro)`
 * mutated the "readonly" source. Vue 3's own readonly handler traps only
 * `set`/`deleteProperty` too, so there is no upstream behaviour to mirror for
 * these three; this compat layer already THROWS on a readonly write (see the
 * module header), and every write path now does the same.
 */
class ReadonlyHandler implements ProxyHandler<object> {
  constructor(
    private readonly shallow: boolean,
    private readonly kind: Kind,
  ) {}

  get(target: object, key: PropertyKey, receiver: unknown): unknown {
    const { shallow } = this
    const wrap: Wrap = shallow ? asIs : toReadonly
    switch (key) {
      case V_IS_READONLY:
        return true
      case V_IS_SHALLOW:
        return shallow
      case V_RAW:
        return isProxyOf(receiver, target, shallow ? shallowReadonlyProxies : readonlyProxies) ? target : undefined
      case V_IS_REACTIVE:
      case V_SKIP:
      case V_IS_REF:
        return (target as State)[key]
      case V_WRAP: {
        const inner = (target as Proxied)[V_WRAP] as Wrap | undefined

        return inner ? (value: unknown) => wrap(inner(value)) : wrap
      }
    }
    if (this.kind === 'collection') return collectionMember(receiver, target, key)
    // A ref reads its own signal; a getter of the object reads through the proxy
    const value = Reflect.get(target, key, isRef(target) ? target : receiver)
    if (shallow || key === '__proto__') return value

    return wrap(isRef(value) && !(Array.isArray(target) && isIndex(key)) ? value.value : value)
  }

  // A descriptor read is the second way to reach a nested object:
  // `Object.getOwnPropertyDescriptor(ro, 'nested').value` handed out the RAW
  // nested source, writable through ordinary assignment. Wrap the value as
  // `get` does. The Proxy invariant only pins `value` for a property that is
  // both non-configurable and non-writable, so that one case (whose nested
  // object is still reachable read-only through `get`) is returned as is.
  getOwnPropertyDescriptor(target: object, key: PropertyKey): PropertyDescriptor | undefined {
    const descriptor = Reflect.getOwnPropertyDescriptor(target, key)
    if (!this.shallow && descriptor && 'value' in descriptor && (descriptor.configurable || descriptor.writable)) {
      descriptor.value = toReadonly(descriptor.value)
    }

    return descriptor
  }

  set(_target: object, key: PropertyKey): never {
    throw readonlyWriteError(`set property "${String(key)}" on`)
  }

  deleteProperty(_target: object, key: PropertyKey): never {
    throw readonlyWriteError(`delete property "${String(key)}" from`)
  }

  defineProperty(_target: object, key: PropertyKey): never {
    throw readonlyWriteError(`define property "${String(key)}" on`)
  }

  setPrototypeOf(): never {
    throw readonlyWriteError('set the prototype of')
  }

  // Also the path Object.freeze / Object.seal take.
  preventExtensions(): never {
    throw readonlyWriteError('prevent extensions on')
  }
}

const readonlyHandlers = {
  object: /* @__PURE__ */ new ReadonlyHandler(false, 'object'),
  collection: /* @__PURE__ */ new ReadonlyHandler(false, 'collection'),
}

const shallowReadonlyHandlers = {
  object: /* @__PURE__ */ new ReadonlyHandler(true, 'object'),
  collection: /* @__PURE__ */ new ReadonlyHandler(true, 'collection'),
}

function readonlyProxy(value: unknown, known: WeakMap<object, object>, handlers: typeof readonlyHandlers): unknown {
  if (!isObject(value) || isReadonly(value)) return value
  let proxy = known.get(value)
  const kind = proxy ? undefined : kindOf(toRaw(value))
  if (kind !== undefined) known.set(value, (proxy = new Proxy(value, handlers[kind])))

  return proxy ?? value
}

/** The proxy that refuses every write, at every depth. */
export const toReadonly = (value: unknown): unknown => readonlyProxy(value, readonlyProxies, readonlyHandlers)

/** The proxy that refuses every write to the properties of `value` itself. */
export const toShallowReadonly = (value: unknown): unknown =>
  readonlyProxy(value, shallowReadonlyProxies, shallowReadonlyHandlers)
