import { signal } from './signal'
import { _isUnsafeKey } from './unsafe-key'

/**
 * What `@pyreon/router` and `@pyreon/url-state` share about the address,
 * without depending on each other: how to find the router a component is in,
 * and how the search of an address is read through a schema.
 */

/** What a URL cell uses of a router. `@pyreon/router`'s router has this shape. */
export interface AddressHost {
  /** Path, query and fragment of the current route, without the router's base. */
  _currentPath: { peek(): string; subscribe(listener: () => void): () => void }
  /** Tells when a navigation starts or settles. */
  _loadingSignal: { subscribe(listener: () => void): () => void }
  /** The number of the newest navigation while it is under way, else 0. */
  _busy(): number
  mode: 'hash' | 'history' | 'memory'
  /** A promise that settles when the navigation did; nothing when it is done at once. */
  push(path: string, options?: AddressEdit): Promise<unknown> | void
  replace(path: string, options?: AddressEdit): Promise<unknown> | void
  _reportFailure(error: unknown, path: string): void
}

/** The navigation options an edit of the current page's query is made with. */
export interface AddressEdit {
  scroll?: boolean
  viewTransition?: boolean
}

/**
 * Finds the router of the calling component: the one of the `<RouterProvider>`
 * above it, else, in a browser, the active one. It never holds a router: on a
 * server many are alive at once.
 */
export type AddressLookup = () => AddressHost | null

/**
 * Set once, by `@pyreon/router`, when it loads. `null` in an app without it.
 * A signal, so that a cell made before the router (in a module) hears of it:
 * the router triggers it in the browser when the active router changes.
 */
export const _address = signal<AddressLookup | null>(null)

/** A Standard Schema (https://standardschema.dev), as far as a search needs it. */
export interface SearchSchema {
  readonly '~standard': {
    readonly validate: (value: unknown) => unknown
    readonly types?: { readonly input: unknown; readonly output: unknown } | undefined
  }
}

/** The search of an address in, the typed search out, at once. Throw to refuse it. */
export type SearchReader = (raw: Record<string, string>) => object & { readonly then?: never }

/** The typed search a schema or a reader function gives. */
export type InferSearch<S> = S extends { readonly '~standard': { readonly types?: infer T } }
  ? NonNullable<T> extends { readonly output: infer O }
    ? O
    : Record<string, unknown>
  : S extends (raw: never) => infer O
    ? O
    : S

/** The key under which a search carries the code that reads it, see {@link defineSearch}. A symbol: no key of a search or of an object of defaults is one. */
export const DEFINE_SEARCH: unique symbol = Symbol.for('pyreon.search')

/** What {@link defineSearch} makes: a Standard Schema of the typed search `T` that brings the code that reads an address by it. */
export interface DefinedSearch<T = unknown> {
  readonly '~standard': {
    readonly version: 1
    readonly vendor: string
    readonly validate: (value: unknown) => unknown
    readonly types?: { readonly input: unknown; readonly output: T } | undefined
  }
  /** @internal */
  readonly [DEFINE_SEARCH]: { readonly read: typeof _readSearch; readonly text: typeof _searchText }
}

/** The longest value a search parameter may have, in characters. */
export const _MAX_PARAM = 8192

interface Issue {
  path?: readonly unknown[] | undefined
  /** The keys a strict schema does not know: Zod names them here, for the object at `path`. */
  keys?: readonly unknown[] | undefined
}

/** The keys the issues are about, with `undefined` for one that names none. */
const issueKeys = (issues: readonly Issue[]): unknown[] =>
  issues.flatMap(({ path, keys }) => {
    const first = path?.[0]

    return first === undefined && keys ? keys : [typeof first === 'object' && first !== null ? (first as { key?: unknown }).key : first]
  })

/** Development: the async schemas that were reported. */
const _reported = new WeakSet<object>()

/** Is `answer` a promise? Then nobody waits for it, and it may not fail unheard. */
function isLate(answer: unknown, schema: object): boolean {
  if (typeof (answer as { then?: unknown } | null | undefined)?.then !== 'function') return false
  Promise.resolve(answer).then(
    () => {
      // Only one that is kept is async: a library that answers at once
      // otherwise (Zod) gives a rejected one when a transform throws.
      if (process.env.NODE_ENV !== 'production' && !_reported.has(schema)) {
        _reported.add(schema)
        console.error('[Pyreon] A `search` must be synchronous, and this one answers with a promise: it refuses every address. Do async checks in the loader.')
      }
    },
    () => {},
  )

  return true
}

/**
 * `input` through `schema`, in the form of a Standard Schema's result. The
 * input is the text of a stranger: a schema that throws on it, or answers with
 * a promise, refuses it. This never throws.
 */
export function _checkSearch(
  schema: SearchSchema | SearchReader,
  input: Record<string, string>,
): { value: unknown } | { issues: readonly Issue[] } {
  let issues: unknown
  try {
    const isSchema = '~standard' in schema
    const answer = isSchema ? schema['~standard'].validate(input) : schema(input)
    if (!isLate(answer, schema)) {
      if (!isSchema) return { value: answer }
      const result = answer as { value: unknown; issues?: readonly Issue[] }
      if (result.issues) return { issues: result.issues }
      if (!isLate(result.value, schema)) return { value: result.value }
    }
  } catch (err) {
    // `(raw) => schema.parse(raw)` throws an error that carries the issues.
    issues = (err as { issues?: unknown } | null)?.issues
  }

  return { issues: Array.isArray(issues) ? (issues as Issue[]) : [{}] }
}

/** The values of `from` that `keep` lets through, without a prototype. */
const pick = (from: Record<string, string>, keep: (key: string, value: string) => unknown): Record<string, string> =>
  Object.assign(Object.create(null), Object.fromEntries(Object.entries(from).filter(([key, value]) => keep(key, value))))

/**
 * Read `raw`, the search of an address, through `schema`. A refused value
 * counts as ABSENT: the keys the schema refuses are left out (all of them,
 * when the refusal names no key) and the rest is read once more. `null` when
 * that is refused too: a required key is missing. A value longer than
 * {@link _MAX_PARAM} is refused before the schema sees it. Two passes at
 * most, whatever the address holds.
 */
export function _readSearch(
  schema: SearchSchema | SearchReader,
  raw: Record<string, string>,
): Record<string, unknown> | null {
  const input = pick(raw, (key, value) => key && value.length <= _MAX_PARAM && !_isUnsafeKey(key))
  let result = _checkSearch(schema, input)
  if ('issues' in result) {
    const refused = new Set(issueKeys(result.issues))
    const all = refused.has(undefined)
    result = _checkSearch(
      schema,
      pick(input, (key) => !all && !refused.has(key)),
    )
  }

  return 'value' in result && typeof result.value === 'object'
    ? (result.value as Record<string, unknown> | null)
    : null
}

/**
 * Development only: the keys `schema` refuses to be without, `null` when it
 * accepts the empty search. An issue that names no key gives `''`.
 */
export function _requiredSearchKeys(schema: SearchSchema | SearchReader): string[] | null {
  const result = _checkSearch(schema, Object.create(null))

  return 'issues' in result ? [...new Set(issueKeys(result.issues).map((key) => String(key ?? '')))] : null
}

/**
 * A checked search as text: equal searches give equal text, in any order of
 * their keys. `null` when it holds something its text cannot tell apart (a
 * function, a Map, a class instance, a number JSON has no text for).
 */
export function _searchText(search: Record<string, unknown>): string | null {
  let exact = true
  const text = JSON.stringify(search, (_key, value: unknown) => {
    if (Array.isArray(value)) return value
    const proto = typeof value === 'object' && value !== null ? (Object.getPrototypeOf(value) as object | null) : undefined
    if (proto === null || proto === Object.prototype) {
      return Object.fromEntries(Object.entries(value as object).sort(([a], [b]) => (a < b ? -1 : 1)))
    }
    const type = typeof value
    if (value === null || type === 'string' || type === 'boolean' || type === 'undefined' || Number.isFinite(value)) return value
    exact = false

    return undefined
  })

  return exact ? text : null
}

/** A search of its own check: `validate` answers as a Standard Schema does. */
export const _searchOf = (validate: (raw: Record<string, string>) => unknown): DefinedSearch => ({
  '~standard': { version: 1, vendor: 'pyreon', validate: validate as (value: unknown) => unknown },
  [DEFINE_SEARCH]: { read: _readSearch, text: _searchText },
})

/**
 * What an address may hold, from any synchronous Standard Schema (Zod, Valibot,
 * ArkType, `s` of `@pyreon/validate`, …) or a function from the search of the
 * address to the typed search. Both get one string per key (a repeated key
 * gives its first value). Hand it to `useUrlState`.
 *
 * In an app with `@pyreon/router` take `defineSearch` from there: what that one
 * makes is the `search` of a route as well.
 *
 * @example
 * const search = defineSearch(z.object({ page: z.coerce.number().int().min(1).default(1) }))
 * const { page } = useUrlState(search)
 */
export function defineSearch<S extends SearchSchema | SearchReader>(schema: S): DefinedSearch<InferSearch<S>> {
  return _searchOf((raw) => _checkSearch(schema, raw)) as DefinedSearch<InferSearch<S>>
}
