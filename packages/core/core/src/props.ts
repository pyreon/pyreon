// Prop utilities for component authoring.
import { CAMEL_HANDLER_RE } from './url-guard'

/**
 * @internal Copy one own property descriptor onto `target`, forcing
 * `configurable: true`.
 *
 * Every prop pipeline (split/merge/omit/pick/forward) copies DESCRIPTORS so
 * getter-backed reactive props survive. But almost every prop is a plain
 * data value, and `Object.defineProperty` with a freshly spread descriptor
 * costs ~2x a plain assignment on V8 and JSC. A plain assignment onto an own
 * key creates exactly `{ value, writable: true, enumerable: true,
 * configurable: true }` — the same property the defineProperty path makes —
 * so the fast path is taken only when the source is writable + enumerable.
 * Getters, setters and any unusual data descriptor keep the defineProperty
 * path. `__proto__` is excluded: assigning it would set the prototype.
 */
export function _copyProp(target: object, key: PropertyKey, desc: PropertyDescriptor): void {
  if (desc.writable === true && desc.enumerable === true && key !== '__proto__') {
    ;(target as Record<PropertyKey, unknown>)[key] = desc.value
  } else {
    Object.defineProperty(target, key, { ...desc, configurable: true })
  }
}

/**
 * Split props into two groups: keys you want and the rest.
 * Unlike destructuring, this preserves reactivity (getters on the original object).
 *
 * @example
 * const [own, html] = splitProps(props, ["label", "icon"])
 * return <button {...html}><Icon name={own.icon} /> {own.label}</button>
 */
export function splitProps<T extends object, K extends (keyof T)[]>(
  props: T,
  keys: K,
): [Pick<T, K[number]>, Omit<T, K[number]>] {
  const picked = {} as Pick<T, K[number]>
  const rest = {} as Omit<T, K[number]>
  // A linear `includes` scan, not a Set: callers pass short key lists (often
  // an inline literal, so nothing could be cached per array), and building a
  // Set per call costs more than scanning — measured never slower on V8 and
  // 25-45% faster on JSC up to 20 keys. Same SameValueZero membership.
  const keyList = keys as (string | symbol)[]

  // Reflect.ownKeys includes symbol-keyed properties; Object.keys drops them
  // silently. Without this, symbol-keyed props (e.g. branded reactive props
  // under Symbol.for('pyreon.reactiveProp')) would vanish from both picked
  // and rest.
  for (const key of Reflect.ownKeys(props)) {
    const desc = Object.getOwnPropertyDescriptor(props, key)
    // `desc` is only undefined if the key was deleted between ownKeys and
    // the descriptor read — unreachable for a stable props object.
    /* v8 ignore next */
    if (!desc) continue
    // Force configurable: true when copying to a fresh object. Source descriptors
    // may be non-configurable (default when created with `Object.defineProperty`
    // and the caller omitted `configurable`). If we preserved that, any later
    // `Object.defineProperty` on the same key — including subsequent splitProps
    // post-processing or test mocks — would throw "Cannot redefine property".
    _copyProp(keyList.includes(key) ? picked : rest, key, desc)
  }

  return [picked, rest]
}

/** Merge a getter-backed source property with an existing getter or value. */
function mergeGetterWithExisting(
  result: Record<string, unknown>,
  key: string,
  desc: PropertyDescriptor,
  existing: PropertyDescriptor,
): void {
  const prevGet = existing.get ?? (() => existing.value)
  const nextGet = desc.get as () => unknown
  Object.defineProperty(result, key, {
    get: () => {
      const v = nextGet()
      return v !== undefined ? v : prevGet()
    },
    enumerable: true,
    configurable: true,
  })
}

/** Merge a static source property when the existing property has a getter. */
function mergeStaticWithGetter(
  result: Record<string, unknown>,
  key: string,
  desc: PropertyDescriptor,
  existingGet: () => unknown,
): void {
  if (desc.value !== undefined) {
    Object.defineProperty(result, key, { ...desc, configurable: true })
  } else {
    Object.defineProperty(result, key, {
      get: existingGet,
      enumerable: true,
      configurable: true,
    })
  }
}

/** Apply a single source property onto the result object, handling getter/static combos. */
function mergeProperty(
  result: Record<string, unknown>,
  key: string,
  desc: PropertyDescriptor,
): void {
  // No collision (the common case): copy straight across without allocating
  // the existing key's descriptor. Same outcome as the branches below with
  // `existing` undefined.
  if (!Object.hasOwn(result, key)) {
    if (desc.get) Object.defineProperty(result, key, { ...desc, configurable: true })
    else _copyProp(result, key, desc)

    return
  }
  const existing = Object.getOwnPropertyDescriptor(result, key)
  if (desc.get && existing) {
    mergeGetterWithExisting(result, key, desc, existing)
  } else if (desc.get) {
    // Force configurable: true — source getters may have been defined via
    // `Object.defineProperty` without an explicit configurable flag (which
    // defaults to false). Without this, a later source in the same mergeProps
    // call that overrides the same key would crash with TypeError:
    // "Cannot redefine property".
    Object.defineProperty(result, key, { ...desc, configurable: true })
  } else if (existing?.get) {
    mergeStaticWithGetter(result, key, desc, existing.get)
  } else if (desc.value !== undefined || !existing) {
    // Both static — later value wins if defined. `existing` is a data property
    // this merge created, so it is configurable — but NOT necessarily writable:
    // a frozen or read-only earlier source is copied with `writable: false`, and
    // the assignment fast path in `_copyProp` throws on that in strict mode. A
    // non-writable existing key is replaced by redefining it instead.
    if (existing?.writable === false) Object.defineProperty(result, key, { ...desc, configurable: true })
    else _copyProp(result, key, desc)
  }
}

/**
 * @internal `omit(mergeProps(...sources), omitKeys)` in ONE pass — the shape
 * every rocketstyle component runs on each render. Merging into a full copy
 * and then copying it again minus the reserved keys allocated every prop's
 * descriptor twice; skipping omitted keys during the merge produces the
 * identical object (each key merges independently, so dropping it before or
 * after the merge is the same). Like `omit`, only STRING keys are kept —
 * `omit` iterates `Object.getOwnPropertyNames` — so symbol keys are skipped
 * here too. `omitKeys` must be non-empty: `omit` with an empty key set takes a
 * different path that also copies symbol keys.
 */
export function _mergePropsOmit<T extends Record<string, unknown>>(
  omitKeys: ReadonlySet<string>,
  ...sources: T[]
): T {
  const result = {} as T
  for (const source of sources) {
    for (const key of Reflect.ownKeys(source)) {
      if (typeof key !== 'string' || omitKeys.has(key)) continue
      const desc = Object.getOwnPropertyDescriptor(source, key)
      /* v8 ignore next */
      if (!desc) continue
      mergeProperty(result, key, desc)
    }
  }

  return result
}

/**
 * @internal The `picked` half of `splitProps(props, keys)` alone, for callers
 * that never use the `rest` copy (they merge from `props` with
 * {@link _mergePropsExcept} instead). Same keys, order and descriptors.
 * Takes a `Set` built once by the caller (a module constant), so membership
 * is O(1) per prop — callers have long own-key lists.
 */
export function _pickProps<T extends object>(props: T, keys: ReadonlySet<PropertyKey>): Partial<T> {
  const picked = {} as Partial<T>
  for (const key of Reflect.ownKeys(props)) {
    if (!keys.has(key)) continue
    const desc = Object.getOwnPropertyDescriptor(props, key)
    /* v8 ignore next */
    if (!desc) continue
    _copyProp(picked, key, desc)
  }

  return picked
}

/**
 * @internal `mergeProps(rest, ...others)` where `rest` is the `rest` half of
 * `splitProps(first, exclude)` — without building `rest`. Keys of `first`
 * listed in `exclude` are skipped (symbol keys are kept, exactly as
 * `splitProps` keeps them in `rest`); `others` merge in full, so a later
 * source may still supply an excluded key. Identical result: `rest` held each
 * descriptor with `configurable` forced, and every merge path forces it too.
 */
export function _mergePropsExcept<T extends Record<string, unknown>>(
  exclude: ReadonlySet<PropertyKey>,
  first: T,
  ...others: Record<string, unknown>[]
): T {
  const result = {} as T
  for (const key of Reflect.ownKeys(first)) {
    if (exclude.has(key)) continue
    const desc = Object.getOwnPropertyDescriptor(first, key)
    /* v8 ignore next */
    if (!desc) continue
    mergeProperty(result, key as string, desc)
  }
  for (const source of others) {
    for (const key of Reflect.ownKeys(source)) {
      const desc = Object.getOwnPropertyDescriptor(source, key)
      /* v8 ignore next */
      if (!desc) continue
      mergeProperty(result, key as string, desc)
    }
  }

  return result
}

/** A list that is written in the call (`['a']`) is `readonly` in the inferred type. It has to fit where a list is asked for. */
type Writable<T> = T extends readonly unknown[]
  ? number extends T['length']
    ? T
    : { -readonly [I in keyof T]: Writable<T[I]> }
  : T

/** The props that are always there. */
type RequiredKeys<A> = { [K in keyof A]-?: {} extends Pick<A, K> ? never : K }[keyof A]

/** A prop `V` that can be left out, over a default `D`. */
type WithDefault<D, V> = [D] extends [V] ? V : D | V

type Filled<A, B, K extends keyof B> = K extends keyof A
  ? undefined extends B[K]
    ? WithDefault<Writable<A[K]>, Exclude<B[K], undefined>>
    : Writable<B[K]>
  : Writable<B[K]>

type Flat<T> = { [K in keyof T]: T[K] }

type IsSame<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

/** The props of `B` over the ones of `A`: where `B` leaves one `undefined`, that of `A` stays. */
export type PropsOver<A extends object, B extends object> =
  IsSame<A, B> extends true
    ? B
    : // Not `A & B`: with `'a'` in one and `'b'` in the other, TypeScript makes `never` of the whole.
      Flat<
        { [K in keyof A as Exclude<K, keyof B>]: Writable<A[K]> } & {
          [K in keyof B as Exclude<K, RequiredKeys<A>>]: Filled<A, B, K>
        } & { [K in keyof B as Extract<K, RequiredKeys<A>>]-?: Filled<A, B, K> }
      >

/** What `mergeProps(...sources)` returns: the props of all sources, a later one over an earlier one. */
export type MergedProps<S extends readonly object[]> = S extends readonly [
  infer A extends object,
  infer B extends object,
  ...infer Rest extends readonly object[],
]
  ? MergedProps<[PropsOver<A, B>, ...Rest]>
  : S[number]

/**
 * Merge default values with component props. Defaults are used when
 * the prop is `undefined`. Preserves getter reactivity.
 *
 * With a type of its own (`mergeProps<TagProps>(…)`) the last source has all
 * props of it, and the ones before it as many as they like.
 *
 * @example
 * const merged = mergeProps({ size: "md", variant: "primary" }, props)
 * // merged.size is reactive — falls back to "md" when props.size is undefined
 */
export function mergeProps<const S extends readonly object[]>(...sources: S): MergedProps<S>
export function mergeProps<T extends object>(...sources: T[] | [...Partial<T>[], T]): T
export function mergeProps(...sources: object[]): object {
  const result: Record<string, unknown> = {}
  for (const source of sources) {
    // See splitProps for why this uses Reflect.ownKeys instead of Object.keys.
    for (const key of Reflect.ownKeys(source)) {
      const desc = Object.getOwnPropertyDescriptor(source, key)
      // Unreachable for a stable source (deleted-key-mid-iteration only).
      /* v8 ignore next */
      if (!desc) continue
      mergeProperty(result, key as string, desc)
    }
  }

  return result
}

/**
 * Copy a props object, dropping keys whose DATA value is `undefined` while
 * preserving every getter-shaped (reactive) prop verbatim.
 *
 * This is the descriptor-aware filter every prop-forwarding HOC needs BEFORE
 * merging consumer props over defaults: an `undefined` value from the consumer
 * must not shadow a default, but a compiler-emitted reactive prop
 * (`_rp(() => signal())` that {@link makeReactiveProps} converts to a property
 * getter) must survive with its subscription intact. A plain
 * `result[key] = props[key]` value-copy would FIRE each getter at HOC-setup
 * time (outside any tracking scope), capture the resolved value, and store it
 * as a static data property — collapsing the live signal to a one-shot
 * snapshot so the downstream `applyProp` / `_bind` has nothing to track.
 *
 * Getter descriptors are kept as-is (we can't peek the value without firing
 * the getter, so the `undefined` filter doesn't apply to them). Data
 * descriptors are dropped only when their value is exactly `undefined` —
 * `null`, `0`, `''`, `false` are kept.
 *
 * Lives here, next to {@link mergeProps} / {@link splitProps} / {@link makeReactiveProps},
 * because filtering this object is an operation on `@pyreon/core`'s own
 * reactive-prop encoding — `@pyreon/attrs` and `@pyreon/rocketstyle` both
 * hand-rolled it before, and one copy silently shipped the value-copy bug.
 *
 * @example
 * const filtered = removeUndefinedProps(props) // undefined keys gone, getters live
 * const merged = mergeProps(defaults, filtered)
 */
type RemoveUndefinedProps = <T extends Record<string, any>>(
  props: T,
) => { [I in keyof T as T[I] extends undefined ? never : I]: T[I] }

export const removeUndefinedProps = (<T extends Record<string, any>>(props: T) => {
  const result: Record<string, unknown> = {}
  const descriptors = Object.getOwnPropertyDescriptors(props)
  for (const key of Object.keys(descriptors)) {
    const d = descriptors[key] as PropertyDescriptor
    // Keep getter-shaped descriptors verbatim (reactive props). For data
    // descriptors, drop `value === undefined` so they don't shadow defaults.
    if (d.get || d.value !== undefined) {
      // Verbatim copy (no forced `configurable`): assignment reproduces the
      // descriptor exactly only when the source is a plain writable,
      // enumerable, configurable data property — the overwhelming case.
      if (
        d.writable === true &&
        d.enumerable === true &&
        d.configurable === true &&
        key !== '__proto__'
      ) {
        result[key] = d.value
      } else {
        Object.defineProperty(result, key, d)
      }
    }
  }

  return result
}) as RemoveUndefinedProps

/**
 * Brand symbol for compiler-emitted reactive prop wrappers.
 * Distinguishes `() => expr` wrappers from user-written accessor props
 * (like Show's `when={() => condition()}`).
 *
 * @internal
 */
export const REACTIVE_PROP = Symbol.for('pyreon.reactiveProp')

/** Symbol to access the underlying props signal for updates. */
export const PROPS_SIGNAL = Symbol.for('pyreon.propsSignal')

/**
 * Create a branded reactive prop wrapper.
 * Called by the compiler for component prop expressions containing signal reads.
 */
export function _rp<T>(fn: () => T): () => T {
  ;(fn as any)[REACTIVE_PROP] = true
  return fn
}

/**
 * The only child of a component, when it can be a function:
 * `<Async of={props.user}>{props.children}</Async>`.
 *
 * Called without arguments it gives the child of now, as the accessor in it
 * does, so a component that places its child once keeps following it. Called
 * with arguments it hands them on when the child is a function.
 *
 * It has no `length` of the function behind it: a getter for that takes ten
 * times as long to make as the rest, for every such child.
 *
 * Emitted by the compiler — not meant for hand-written code.
 */
export function _child(read: () => unknown): (...args: unknown[]) => unknown {
  return (...args) => {
    const child = read()

    return args.length > 0 && typeof child === 'function' ? child(...args) : child
  }
}

/**
 * STATIC-PROP FOLD, runtime half (the compiler's component-attribute emit is
 * the other). `<Child depth={props.depth - 1} />` inside a component lowers to
 *
 *     depth: _pk(props, "depth") ? props.depth - 1 : _rp(() => props.depth - 1)
 *
 * `_pk` is true when `key` is an own DATA property of `props` holding a
 * primitive (string, number, boolean, null or undefined). A props object's data
 * properties are fixed when it is created (a reactive prop is a GETTER), so the
 * expression can never change and is evaluated once, as a plain value: no thunk,
 * no getter on the child, and no O(depth) getter chain when the same prop is
 * threaded through many levels. The compiler only emits this for operators that
 * cannot run user code on primitives, and the primitive check excludes objects
 * (`valueOf`), BigInt (mixing throws) and symbols, so evaluating early is
 * unobservable. Anything else keeps today's `_rp` thunk.
 *
 * The descriptor is read, never the property, so a getter does not fire (and
 * is not tracked) at the call site.
 *
 * Emitted by the compiler — not meant for hand-written code.
 */
export function _pk(props: object, key: string): boolean {
  const d = Object.getOwnPropertyDescriptor(props, key)
  if (d === undefined || d.get !== undefined || d.set !== undefined) return false
  const v = d.value as unknown
  const t = typeof v

  return v == null || t === 'string' || t === 'number' || t === 'boolean'
}

/**
 * STATIC-PROP FOLD for an exact pass-through, `<Child x={props.x} />`.
 *
 * - An own data property is returned as its value (it can never change; a
 *   branded thunk stored as data is excluded, since passing it on would turn
 *   it into a getter on the child).
 * - A getter that is itself a compiler thunk (`REACTIVE_PROP`-branded: `_rp`,
 *   `_rpd`, `_wrapSpread`'s) is FORWARDED: the child installs the same
 *   `this`-free thunk, so a prop threaded through N levels is one call deep
 *   instead of N, and an `_rpd` getter keeps its direct tier at every level.
 * - Anything else (a missing key, a hand-written or `mergeProps` getter) gets
 *   today's `_rp(() => props[key])`.
 *
 * Emitted by the compiler — not meant for hand-written code.
 */
export function _pp(props: object, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(props, key)
  if (d !== undefined) {
    const g = d.get as (Record<symbol, unknown> & (() => unknown)) | undefined
    if (g === undefined) {
      if (d.set === undefined) {
        const v = d.value as unknown
        if (typeof v !== 'function' || !(v as unknown as Record<symbol, unknown>)[REACTIVE_PROP]) return v
      }
    } else if (g[REACTIVE_PROP] === true) {
      return g
    }
  }

  return _rp(() => (props as Record<string, unknown>)[key])
}

/**
 * The reactive-prop wrapper for a prop whose expression is EXACTLY a bare
 * signal/computed call — `<Row value={sig()} />`. Same contract as `_rp`
 * (a branded thunk that `makeReactiveProps` turns into a getter), plus the
 * signal's DIRECT-tier surface (`.direct` / `._v` / `.peek`) delegated to the
 * source, so a consumer that receives the getter itself (`_bindProp`) can
 * subscribe on the O(1) `_d1` slot instead of a tracked effect. Measured on
 * the dispose-500 ladder: with the prop holding the signal instead of an
 * opaque wrapper, the row's text bind drops ~20µs/500 rows on teardown —
 * half the residual over Solid. The signal itself is never branded (a
 * shared object passed elsewhere as a plain value would then be misread as
 * a reactive prop); this allocates one thunk per prop, as `_rp` does.
 */
export function _rpd<T>(
  sig: (() => T) & { direct?: unknown; _v?: unknown; peek?: unknown },
): () => T {
  const t = (() => sig()) as (() => T) & Record<string | symbol, unknown>
  t[REACTIVE_PROP] = true
  // `direct`/`peek` are METHODS on the signal (they read `this`), so they are
  // re-targeted, not copied — a copied reference would run against the thunk.
  const direct = sig.direct as ((fn: () => void, isBinding?: true) => () => void) | undefined
  if (direct !== undefined) t.direct = (fn: () => void, isBinding?: true) => direct.call(sig, fn, isBinding)
  const peek = sig.peek as (() => T) | undefined
  if (peek !== undefined) t.peek = () => peek.call(sig)
  Object.defineProperty(t, '_v', { get: () => sig._v, configurable: true })

  return t
}

/**
 * TEXT FUSION runtime half (the compiler's `fuseTextChildren` is the other).
 *
 * `<p>Hello {name}!</p>` lowers to ONE accessor child,
 * `() => _fuse("Hello ", name(), "!")`, so every consumer sees the sole-child
 * shape that renders and hydrates without `<!--$-->` range markers. Returns
 * the joined STRING when every part is text-ish — `null`/`undefined`/`false`
 * and `true` contribute nothing, numbers stringify — which is exactly how a
 * lone `{x}` child coerces in `createPolyTextCore` and `_esc`, so a fused
 * element renders the same characters its unfused twin did.
 *
 * The moment ANY part is a VNode, an array, a NativeItem or a function, the
 * PARTS ARRAY is returned instead: `bindPolymorphicText` mounts an array as a
 * subtree (and swaps back to text on a later string), and `renderNode` renders
 * one — so `{sig()}` holding a VNode still MOUNTS inside a fused run, and a
 * `{fn}` part still becomes its own reactive child. Nothing is ever coerced to
 * "[object Object]". The text-ish parts inside that array stay primitives; the
 * consumers stringify them exactly as the string branch would have.
 *
 * Emitted by the compiler — not meant for hand-written code.
 */
export function _fuse(...parts: unknown[]): string | unknown[] {
  let s = ''
  for (let i = 0; i < parts.length; i++) {
    const v = parts[i]
    if (v == null || typeof v === 'boolean') continue
    if (typeof v === 'object' || typeof v === 'function') return parts
    s += v as string | number | true
  }

  return s
}

/**
 * SSR half of the compiled-template placeholder contract (#4385). A fixed
 * child the client template lowers to a `<!>` placeholder must be a
 * `<!--$-->…<!--/$-->` range in the server HTML, and `renderNode` brackets
 * exactly the children that are functions. So the SSR compile emits
 * `{_slot(x)}` there: an accessor around a plain value (one range), and the
 * value itself when it already is one (still one range, never two).
 *
 * The value is read where the compile put it, as the plain child was, so
 * nothing about evaluation order changes. Emitted by the compiler only.
 *
 * A list comes as the one item of another: it stays a plain value in the browser,
 * so its keys are not written, as those of an accessor's list are (`_ssrRows`).
 */
export function _slot(v: unknown): () => unknown {
  return typeof v === 'function' ? (v as () => unknown) : () => (Array.isArray(v) ? [v] : v)
}

function hasOwnGetter(source: object): boolean {
  const names = Object.getOwnPropertyNames(source)
  for (let i = 0; i < names.length; i++) {
    if (Object.getOwnPropertyDescriptor(source, names[i]!)!.get !== undefined) return true
  }
  // String keys only — exactly the set the previous `for…in` over the
  // descriptor map visited. A symbol-keyed getter was never a trigger.
  return false
}

/**
 * What an element's attribute gets from a GETTER in its props: the accessor
 * itself, so the attribute follows it. A handler is attached once and calls the
 * getter's current one when it fires, so a source that changes its handler
 * needs no re-attach.
 */
export function _liveAttr(key: string, get: () => unknown): unknown {
  return CAMEL_HANDLER_RE.test(key)
    ? (event: unknown) => {
        const handler = get()
        if (typeof handler === 'function') handler(event)
      }
    : get
}

/**
 * Wrap a JSX spread source so its getter-shaped reactive props survive
 * the JS-level object spread that esbuild's automatic JSX runtime emits
 * for `<Comp {...source}>`.
 *
 * Without this wrapper, esbuild compiles `<Comp {...source}>` to
 * `jsx(Comp, { ...source })` — and JS spread fires every getter on
 * `source`, storing the resolved values as plain data properties. Any
 * compiler-emitted reactive prop (`_rp(() => signal())` converted to a
 * getter by `makeReactiveProps`) on `source` is collapsed to its
 * initial value before the receiving component ever sees it.
 *
 * `_wrapSpread(source)` walks `source`'s own keys via `Reflect.ownKeys`
 * (no getter firing) and returns a new object whose values are
 * `_rp`-branded thunks `() => source[key]`. When `{ ..._wrapSpread(s) }`
 * is spread by esbuild, the thunks are stored as plain data property
 * values (no getters to fire), then `makeReactiveProps` in `mount.ts`
 * converts the brands back into getters that lazily read from the
 * original `source` — preserving the reactive subscription end-to-end.
 *
 * Fast path: when `source` has no getter descriptors, return the
 * source object unchanged. JS spread will work correctly in that case
 * because there's nothing reactive to preserve. Saves N thunk
 * allocations per component render in the 99% case.
 *
 * An ELEMENT's spread passes `element`: `applyProp` takes a plain accessor, not
 * a branded one (`_liveAttr`). `ref` and `key` are values, read once.
 *
 * Emitted by the compiler — not generally meant for hand-written code.
 */
export function _wrapSpread(
  source: Record<string, unknown> | null | undefined,
  element?: 1,
): Record<string, unknown> | null | undefined {
  if (!source || typeof source !== 'object') return source
  // Getter scan one descriptor at a time: the dominant input is a getter-free
  // literal (often `{}` from `{...(cond ? { x } : {})}`), and building the
  // whole `getOwnPropertyDescriptors` map just to find nothing measured ~88 ns
  // per call against ~32 ns for this loop (Node 26). The map is built only
  // once a getter is known to exist.
  if (!hasOwnGetter(source)) return source

  const descriptors = Object.getOwnPropertyDescriptors(source)
  const result: Record<string, unknown> = {}
  // Reflect.ownKeys covers symbol keys too — REACTIVE_PROP brands and
  // other framework symbols must round-trip through the wrap.
  for (const key of Reflect.ownKeys(source)) {
    const desc = descriptors[key as string]
    // `getOwnPropertyDescriptors` already enumerated every own key, so a
    // missing descriptor here is unreachable — defensive guard only.
    /* v8 ignore next */
    if (!desc) continue
    if (desc.get) {
      const fn: () => unknown = () => source[key as string]
      if (!element) (fn as unknown as Record<symbol, boolean>)[REACTIVE_PROP] = true
      result[key as string] =
        !element || typeof key === 'symbol'
          ? fn
          : key === 'ref' || key === 'key'
            ? fn()
            : _liveAttr(key, fn)
    } else {
      // Static data property — copy through as-is.
      result[key as string] = desc.value
    }
  }

  return result
}

/**
 * Convert compiler-emitted `_rp(() => expr)` prop values into getter properties.
 *
 * Only converts functions branded with REACTIVE_PROP — user-written accessor
 * props (like Show's when, For's each) are left as-is.
 *
 * Returns the same object if no reactive props found (fast path).
 *
 * The converted object has a NULL prototype (see the comment at the
 * allocation). Read props with `Object.hasOwn(props, k)` / `k in props`,
 * never `props.hasOwnProperty(k)`.
 */
export function makeReactiveProps(raw: Record<string, unknown>): Record<string, unknown> {
  // SINGLE pass, copy-on-first-reactive-prop.
  //
  // All-static components (the majority — buttons, icons, layout) are unchanged:
  // one scan, then `raw` itself is returned with no result object and no
  // property copying. That is the property the previous scan-first shape existed
  // to guarantee and it is preserved exactly.
  //
  // What the second pass cost was borne entirely by components that DO carry a
  // reactive prop — i.e. every component under a compiler-wrapped
  // `foo={props.x}` — which used to have every key read twice. Now the copy
  // starts at the first reactive prop, the static keys scanned before it are
  // backfilled, and the rest are copied as the same pass continues.
  const keys = Object.keys(raw)
  let result: Record<string, unknown> | null = null
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!
    const val = raw[key]
    if (typeof val === 'function' && (val as any)[REACTIVE_PROP]) {
      if (result === null) {
        // NULL prototype, deliberately (measured, 2026-11). Every result gets
        // an ACCESSOR whose getter is a fresh closure, so on a `{}` V8 cannot
        // share a map between two props objects: each `defineProperty` mints a
        // new hidden class (`%HaveSameMap` is false for any two results). A
        // null-prototype object starts in dictionary mode, so the accessor is
        // a dictionary insert and no map is built. On the 2,047-component
        // deep-tree mount this took `makeReactiveProps` from ~165 to ~75 µs
        // on-CPU and the board from 3.70-3.72 to 3.57-3.59 ms (two runs, CIs
        // disjoint); retained size per object is unchanged (268-272 B).
        // Reads are no slower: the old per-object maps made every props read
        // site megamorphic anyway. `{ __proto__: … }`-style workarounds that
        // keep `Object.prototype` (dictionary via `delete`, setPrototypeOf)
        // measured no faster than `{}`. The cost: `props.hasOwnProperty` /
        // `props.toString` are undefined on a component that received a
        // reactive prop — use `Object.hasOwn` / `String(…)` instead.
        result = Object.create(null) as Record<string, unknown>
        // Backfill the static keys already scanned. Same value-copy the
        // second pass performed for them before.
        for (let j = 0; j < i; j++) {
          const k = keys[j]!
          result[k] = raw[k]
        }
      }
      Object.defineProperty(result, key, {
        get: val as () => unknown,
        enumerable: true,
        configurable: true,
      })
    } else if (result !== null) {
      result[key] = val
    }
  }

  return result ?? raw
}

/**
 * @internal Give a props object back the normal `Object.prototype`.
 *
 * `makeReactiveProps` returns a NULL-prototype object whenever a component
 * received a reactive prop (a V8 hidden-class win). Pyreon components are
 * told to use `Object.hasOwn` / `key in props`; a `*-compat` layer cannot ask
 * that of third-party React/Preact/Vue/Solid/Svelte code, which may call
 * `props.hasOwnProperty(k)` or interpolate `props`. The compat wrappers call
 * this ONCE per instance at setup. It re-links the prototype in place, so the
 * getters stay live — never value-copy props here.
 */
export function _compatProps<T extends object>(props: T): T {
  if (props !== null && typeof props === 'object' && Object.getPrototypeOf(props) === null) {
    Object.setPrototypeOf(props, Object.prototype)
  }

  return props
}
