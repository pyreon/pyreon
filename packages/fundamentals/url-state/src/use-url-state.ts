import { batch, effect, isClient, signal, wrapSignal } from '@pyreon/reactivity'
import {
  _address,
  _MAX_PARAM,
  type DefinedSearch,
  type InferSearch,
} from '@pyreon/reactivity/internal'
import { INVALID, inferElementCodec, inferSerializer } from './serializers'
import { type AddressStore, connect, same, type Values } from './store'
import type { UrlCells, UrlStateOptions, UrlStateSignal, UrlWriteOptions } from './types'

/**
 * One parameter of the address as a writable signal. The type comes from the
 * default; text that does not fit it reads as the default.
 *
 * @example
 * ```ts
 * const page = useUrlState('page', 1)
 * page()        // read reactively (number)
 * page.set(2)   // ?page=2
 * page.reset()  // back to 1
 * ```
 */
export function useUrlState<T>(key: string, defaultValue: T, options?: UrlStateOptions<T>): UrlStateSignal<T>

/**
 * The cells of a `search`, one per key. `defineSearch` makes it from a schema or
 * a function: the one of `@pyreon/router` for a search that also validates the
 * address for the loader of its route, the one of this package without a router.
 *
 * @example
 * ```ts
 * export const search = defineSearch(s.object({ q: s.string().default(''), page: s.coerce.number().default(1) }))
 *
 * const { q, page } = useUrlState(search, { resets: 'page' })
 * q.set('hi')   // ?q=hi, and the page is 1 again
 * ```
 */
export function useUrlState<S extends DefinedSearch>(
  search: S,
  options?: UrlWriteOptions<keyof InferSearch<S> & string>,
): UrlCells<S>

/**
 * Several parameters at once, each with its default.
 *
 * @example
 * ```ts
 * const { page, q } = useUrlState({ page: 1, q: '' })
 * ```
 */
export function useUrlState<T extends object>(
  defaults: (T extends (...args: never[]) => unknown ? never : T) & {
    readonly '~standard'?: never
    readonly _defineSearch?: never
  },
  options?: UrlStateOptions,
): { [K in keyof T]: UrlStateSignal<T[K]> }

export function useUrlState(
  what: string | DefinedSearch | Record<string, unknown>,
  second?: unknown,
  third?: UrlStateOptions,
): unknown {
  if (typeof what === 'string') return single(what, second, third)
  const options = second as UrlStateOptions | undefined
  if ('_defineSearch' in what) return fromSearch(what as DefinedSearch, options)
  // TypeScript says it. A JavaScript caller would get no cells for a function, and those of its own fields for a schema.
  if (process.env.NODE_ENV !== 'production' && (typeof what === 'function' || isSchema(what['~standard']))) {
    throw new Error(
      '[Pyreon] url-state: `useUrlState` got a plain schema or function. Write `const search = defineSearch(…)` around it and ' +
        "`useUrlState(search)`, with `defineSearch` from '@pyreon/router', or from '@pyreon/url-state' in an app without a router.",
    )
  }

  return Object.fromEntries(Object.keys(what).map((key) => [key, single(key, (what as Record<string, unknown>)[key], options)]))
}

/** Development: is `standard` the `~standard` of a schema? A default under that name is none. */
const isSchema = (standard: unknown): boolean => typeof (standard as { validate?: unknown } | undefined)?.validate === 'function'

/** How a cell reads its value from the address and writes it there. */
interface Codec<T> {
  /** The parameter's own text decides the value, no other parameter does. */
  alone: boolean
  /** The value the address gives now. */
  read(): T
  /** `value` as text, to tell whether two are equal; `null` when that cannot be told. */
  text(value: T): string | null
  /** What a write of `value` leaves in the address. */
  toUrl(value: T): Values
  /** The value without the parameter. */
  fallback(): T
  /** The value a reload gives when the address holds `values`. May throw. */
  readBack(values: Values): T
}

/**
 * Stop with the component, scope or effect run the cell is made in; a cell made
 * in a module stays. On a server the store goes with the request.
 */
function connected(sync: () => void): () => AddressStore {
  const [store, end] = connect(sync)
  if (isClient) effect(() => end)

  return store
}

function makeCell<T>(
  key: string,
  codec: Codec<T>,
  store: () => AddressStore,
  options: UrlStateOptions<T> = {},
): [UrlStateSignal<T>, sync: () => void] {
  // `debounce` was renamed `debounceMs`. TypeScript rejects the old key in a
  // literal, but a JavaScript caller (or a non-literal options object) still
  // passing it would get undebounced URL writes with nothing saying why.
  /* v8 ignore next — the production arm of a dev gate. */
  if (process.env.NODE_ENV !== 'production') {
    if ('debounce' in options) {
      console.warn(
        `[Pyreon] url-state: useUrlState("${key}") was passed \`debounce\`, which is not an option any more and is ignored — URL writes are NOT debounced. Rename it to \`debounceMs\` (same value, in milliseconds).`,
      )
    }
  }
  if (process.env.NODE_ENV !== 'production' && store().closed) warnDefault(key)
  const { debounceMs = 0, onChange } = options
  const resets = ([] as string[]).concat(options.resets ?? [])
  const state = signal(codec.read())
  /** What the address held when last looked at, and the value it gave. */
  let shown = store().read(key)
  let last = codec.text(state.peek())
  let writing = false

  const sync = (): void => {
    const values = store().read(key)
    const unchanged = same(values, shown)
    shown = values
    // The cell that writes keeps the very value it was given.
    if (codec.alone && (unchanged || writing)) return
    const value = codec.read()
    const text = codec.text(value)
    const still = unchanged && text !== null && text === last
    last = text
    if (still || writing || (text !== null && text === codec.text(state.peek()))) return
    state.set(value)
    onChange?.(value)
  }

  const write = (value: T, values: Values, delay: number): void => {
    if (store().closed) {
      if (process.env.NODE_ENV !== 'production') {
        console.error(
          `[Pyreon] url-state: a write to ?${key} on the server was ignored: the cell was made outside of a component, so every request would see it. ` +
            'Call `useUrlState` in the component that needs it (before its first `await`), or in a store.',
        )
      }

      return
    }
    batch(() => {
      writing = true
      try {
        state.set(value)
        store().write(key, values, resets, options.replace === false, delay)
      } finally {
        writing = false
      }
    })
  }

  const cell = wrapSignal(state, {
    set(value) {
      const values = codec.toUrl(value)
      /* v8 ignore next — the production arm of a dev gate. */
      if (process.env.NODE_ENV !== 'production') warnLost(key, codec, value, values)
      write(value, values, debounceMs)
    },
  }) as UrlStateSignal<T>
  cell.reset = () => {
    const value = codec.fallback()
    write(value, codec.toUrl(value), debounceMs)
  }
  cell.remove = () => write(codec.fallback(), [], 0)

  return [cell, sync]
}

/** Development, on a server: say so when a cell without an owner shows its default and the address has a value. */
function warnDefault(key: string): void {
  const address = _address.peek()?.()?._currentPath.peek() ?? ''
  if (process.env.NODE_ENV !== 'production' && new URLSearchParams(address.split('#', 1)[0]!.split(/\?(.*)/s)[1]).has(key)) {
    console.warn(
      `[Pyreon] url-state: ?${key} is in the address, and the server renders its default: the cell was made outside of a component's body. ` +
        'Call `useUrlState` in the body of the component (before its first `await`), or in a store.',
    )
  }
}

/** Development: say so when a reload would not show `value` again. */
function warnLost<T>(key: string, codec: Codec<T>, value: T, values: Values): void {
  let lost: string | undefined
  try {
    const back = codec.text(codec.readBack(values))
    if (back !== codec.text(value)) lost = `it reads back as ${back}`
  } catch (err) {
    lost = err instanceof Error ? err.message : String(err)
  }
  if (process.env.NODE_ENV !== 'production' && lost !== undefined) {
    console.warn(
      `[Pyreon] url-state: a reload does not show the value just set for ?${key}: ${lost}. ` +
        'Give the default the shape of every value you set (leave an optional field out, use `null` for a ' +
        'nullable one), or pass your own `serialize` and `deserialize`.',
    )
  }
}

/** A cell whose type comes from its default. */
function single<T>(key: string, fallback: T, options: UrlStateOptions<T> = {}): UrlStateSignal<T> {
  const isRepeat = Array.isArray(fallback) && options.arrayFormat === 'repeat'
  // Each half of a custom codec stands on its own; the missing one is inferred
  // from the default. The repeat format writes one `?k=` per ELEMENT, so there
  // both work on an element, and so do the inferred ones.
  const inferred = (isRepeat ? inferElementCodec(fallback) : inferSerializer(fallback)) as {
    serialize: (value: unknown) => string
    deserialize: (raw: string) => unknown
  }
  const serialize = (options.serialize as typeof inferred.serialize | undefined) ?? inferred.serialize
  const deserialize = options.deserialize ?? inferred.deserialize

  const write = (value: T): Values => (isRepeat ? (value as unknown[]).map(serialize) : [serialize(value)])
  // Throws, or gives the default, when `values` stands for no value.
  const parse = (values: Values): T => {
    if (values.length === 0) return fallback
    if (values.some((value) => value.length > _MAX_PARAM)) throw new RangeError(`it is longer than ${_MAX_PARAM} characters`)
    if (!isRepeat) return deserialize(values[0]!) as T
    const out = values.map(deserialize)

    return out.includes(INVALID) ? fallback : (out as T)
  }
  // The inferred codecs carry JSON data, so its JSON tells whether two values are
  // equal; a custom one may drop detail on purpose (a date without its time).
  const custom = options.serialize !== undefined || options.deserialize !== undefined
  const text = (value: T): string | null => {
    try {
      return String(JSON.stringify(!custom ? value : isRepeat ? write(value) : serialize(value)))
    } catch {
      return null
    }
  }
  const isDefault = (values: Values): boolean => {
    try {
      return same(values, write(fallback))
    } catch {
      return false
    }
  }
  const store = connected(() => sync())
  const codec: Codec<T> = {
    alone: true,
    // An address is the input of a stranger: hand-edited, cut off by a chat
    // client, shared from an older version of the app. What does not parse
    // costs this one parameter, never the page.
    read() {
      const values = store().read(key)
      try {
        return parse(values)
      } catch (err) {
        // Loud in development: the other reason to get here is a codec that
        // disagrees with what the app writes.
        /* v8 ignore next — the production arm of a dev gate. */
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon] url-state: could not deserialize ?${key}=${values.join().slice(0, 100)} — using the default. ${String(err)}`,
          )
        }

        return fallback
      }
    },
    text,
    toUrl(value) {
      const values = write(value)

      return options.clearOnDefault !== false && isDefault(values) ? [] : values
    },
    fallback: () => fallback,
    readBack: parse,
  }
  const [cell, sync] = makeCell(key, codec, store, options)

  return cell
}

/** The cells of a search, made when they are first asked for. It brings the code that reads the address. */
function fromSearch(search: DefinedSearch, options: UrlWriteOptions = {}): Record<string, UrlStateSignal<unknown>> {
  const made = new Map<string, [cell: UrlStateSignal<unknown>, sync: () => void]>()
  const store = connected(() => {
    for (const [, sync] of made.values()) sync()
  })
  const code = search._defineSearch
  let raw: Readonly<Record<string, string>> | undefined
  let view: Record<string, unknown> | null = null
  /** The whole search, validated once per change. A refused one keeps the last valid. */
  const read = (): Record<string, unknown> => {
    const now = store().all()
    if (now !== raw) {
      raw = now
      view = code.parse(search, now) ?? view
    }
    if (!view) {
      throw new Error(
        '[Pyreon] url-state: the `search` accepts neither this address nor one without parameters. Give every key a default, or make it optional.',
      )
    }

    return view
  }
  read()
  const codecOf = (key: string): Codec<unknown> => {
    const readBack = (values: Values): unknown => {
      const { [key]: _, ...rest } = store().all()
      const [value] = values

      return code.parse(search, value === undefined ? rest : { ...rest, [key]: value })?.[key]
    }
    const text = (value: unknown): string | null => code.print({ value })
    const fallback = (): unknown => readBack([])

    return {
      // A refusal of one key can take out another (see `_readSearch`).
      alone: false,
      read: () => read()[key],
      text,
      toUrl(value) {
        if (value == null) return []
        const own = text(value)

        return options.clearOnDefault !== false && own !== null && own === text(fallback()) ? [] : [format(value)]
      },
      fallback,
      readBack,
    }
  }

  return new Proxy(Object.create(null) as Record<string, UrlStateSignal<unknown>>, {
    get(_target, key) {
      // `then`: the cells may pass through an `await`.
      if (typeof key !== 'string' || key === 'then') return undefined
      let entry = made.get(key)
      if (!entry) made.set(key, (entry = makeCell(key, codecOf(key), store, options)))

      return entry[0]
    },
  })
}

/** A typed value as a schema reads it from an address: text, a list with commas. */
function format(value: unknown): string {
  if (value instanceof Date) return value.toISOString()

  return typeof value === 'object' && !Array.isArray(value) ? JSON.stringify(value) : String(value)
}
