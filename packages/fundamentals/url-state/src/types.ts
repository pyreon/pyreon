import type { Signal } from '@pyreon/reactivity'
import type { InferSearch, SearchReader, SearchSchema } from '@pyreon/reactivity/internal'

/**
 * A URL cell: a writable `Signal` whose value lives in the address. It fits
 * wherever a signal fits.
 */
export interface UrlStateSignal<T> extends Signal<T> {
  /** Back to the default value. */
  reset(): void
  /** Take the parameter out of the address, even with `clearOnDefault: false`. */
  remove(): void
}

/** Encoding strategy for array values in the URL. */
export type ArrayFormat =
  /** Comma-separated: `?tags=a,b` */
  | 'comma'
  /** Repeated keys: `?tags=a&tags=b` */
  | 'repeat'

/** The options every form of `useUrlState` takes. */
export interface UrlWriteOptions<K extends string = string> {
  /**
   * `false` makes a history entry, so Back undoes the change; `true` rewrites
   * the current one. All writes of one tick make one entry.
   * @default true
   */
  replace?: boolean
  /**
   * Wait this many milliseconds after the last write before the address
   * follows. The cell itself changes at once.
   * @default 0
   */
  debounceMs?: number
  /**
   * Leave the parameter out of the URL when its value is the default. `false`
   * always writes it.
   * @default true
   */
  clearOnDefault?: boolean
  /**
   * The parameters a change of this cell removes, in the same history entry:
   * a filter resets the page number with `resets: 'page'`. A cell never
   * resets itself.
   */
  resets?: K | readonly K[]
}

/** Options for `useUrlState`. */
export interface UrlStateOptions<T = unknown> extends UrlWriteOptions {
  /**
   * Custom serializer — converts value to a URL-safe string. May be given
   * without `deserialize` (the other half is inferred from the default). With
   * `arrayFormat: 'repeat'` it is applied to each ELEMENT.
   */
  serialize?: (value: T) => string
  /**
   * Custom deserializer — converts URL string back to a value. May be given
   * without `serialize`. With `arrayFormat: 'repeat'` it receives each
   * repeated value and returns one ELEMENT. Throw to refuse the text: the
   * cell has its default then.
   */
  deserialize?: (raw: string) => T
  /**
   * Encoding strategy for array values.
   * - `"comma"` — comma-separated: `?tags=a,b` (default)
   * - `"repeat"` — repeated keys: `?tags=a&tags=b`
   * @default "comma"
   */
  arrayFormat?: ArrayFormat
  /**
   * Called when the value changes from outside this cell: back/forward, a
   * navigation, or another cell of the same parameter. NOT called for this
   * cell's own `.set()` / `.reset()` / `.remove()`.
   */
  onChange?: (value: T) => void
}

/** The cells of a route's `search`: one per key of what the schema gives. */
export type UrlCells<S extends SearchSchema | SearchReader> = {
  readonly [K in keyof InferSearch<S> & string]-?: UrlStateSignal<InferSearch<S>[K]>
}

/** Serializer pair for a given type. */
export interface Serializer<T> {
  serialize: (value: T) => string
  deserialize: (raw: string) => T
}
