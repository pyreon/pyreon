/**
 * A route's `search`: how the address is read, checked and told apart. All of
 * it is reached through the value {@link defineSearch} and {@link lazySearch}
 * return, so an app that declares no `search` bundles none of it.
 */
import {
  _checkSearch,
  _readSearch,
  _requiredSearchKeys,
  _searchText,
  type InferSearch,
  type SearchReader,
  type SearchSchema,
} from '@pyreon/reactivity/internal'
import { isRefused, servedBy, unserved } from './match'
import { encodeQueryKeys } from './query-keys'
import type { AnyLoaderContext, RouteRecord, RouteSearch, SearchCode } from './types'

type Search = Record<string, unknown>

/** What each record of a chain with several `search`es read, by the merged result. */
const _parts = new WeakMap<object, Map<RouteRecord, Search>>()

/** What `record`'s own `search` read, out of the search of its route. */
const ownOf = (record: RouteRecord, search: Search): Search => _parts.get(search)?.get(record) ?? search

/** Development: the records whose problem was said. Weak: a server builds its routes anew. */
const _said = new WeakSet<RouteRecord>()

const code: Omit<SearchCode, 'load'> = {
  read(records, query) {
    const parts = new Map<RouteRecord, Search>()
    let merged: Search | undefined
    for (const record of records) {
      const search = record.search!
      if (search._defineSearch.load) return {}
      const own = _readSearch(search, query)
      if (own === null) {
        if (process.env.NODE_ENV !== 'production' && !_said.has(record)) {
          _said.add(record)
          const problem = search._defineSearch.problem(record)
          if (problem !== null) console.warn(problem)
        }

        return null
      }
      parts.set(record, own)
      merged = merged ? { ...merged, ...own } : own
    }
    if (parts.size > 1) _parts.set(merged!, parts)

    return merged!
  },
  address(record, route) {
    const address = { path: route.path, params: route.params, search: ownOf(record, route.search!) }
    if (process.env.NODE_ENV !== 'production') {
      Object.defineProperty(address, 'query', {
        get() {
          throw new Error(
            `[Pyreon Router] "${record.path}" declares a \`search\`, so its loader reads \`search\`, not \`query\`. Add the key to the route's \`search\`.`,
          )
        },
      })
    }

    return address as AnyLoaderContext
  },
  // A search without an exact text is told apart by the whole query, which no text of a search looks like.
  text: (record, { search, query }) => _searchText(ownOf(record, search!)) ?? encodeQueryKeys(Object.keys(query), query),
  page(route, routes) {
    const page = unserved(route, routes)

    // A layout whose own `search` refuses the address is left out.
    return isRefused(page)
      ? servedBy(page, page.matched.filter((record) => !record.search || code.read([record], page.query)))
      : page
  },
  problem(record) {
    const keys = _requiredSearchKeys(record.search!)
    if (keys === null) return null
    const names = keys.filter(Boolean).map((key) => `"${key}"`).join(', ')

    return (
      `[Pyreon Router] "${record.path}" is not found at an address without ${names || 'parameters'}: its \`search\` refuses it. ` +
      `Give ${names || 'each key'} a default (z.string().default('')) or make it optional. ` +
      'If the page has no meaning without it, this is right: a visitor who leaves it out sees the not-found page.'
    )
  },
}

/** `schema` as a Standard Schema of the router's own. */
const standardOf = (validate: (raw: Record<string, string>) => unknown): RouteSearch['~standard'] => ({
  version: 1,
  vendor: 'pyreon',
  validate: validate as (value: unknown) => unknown,
})

/**
 * The `search` of a route in a table written by hand: `schema` is any
 * synchronous Standard Schema (Zod, Valibot, ArkType, `s` of
 * `@pyreon/validate`, …), or a function from the search of the address to the
 * typed search. Both get one string per key (a repeated key gives its first
 * value).
 *
 * The value brings the code that reads an address, so only an app that
 * declares a `search` bundles it. It is a Standard Schema itself: hand it to
 * `useUrlState`, or infer its type with `LoaderContext<typeof search>`.
 *
 * In `@pyreon/zero` a route file exports it: `export const search =
 * defineSearch(…)`.
 *
 * @example
 * const search = defineSearch(z.object({ page: z.coerce.number().int().min(1).default(1) }))
 * const loader = (ctx: LoaderContext<typeof search>) => listOrders(ctx.search.page)
 *
 * { path: '/orders', component: Orders, search, loader }
 */
export function defineSearch<S extends SearchSchema | SearchReader>(schema: S): RouteSearch<InferSearch<S>> {
  // One that is made already stays what it is: a lazy one is still to load.
  if (isMade(schema)) return schema as RouteSearch<InferSearch<S>>
  const own: SearchCode = { ...code, load: null }
  if (process.env.NODE_ENV !== 'production' && typeof schema !== 'function' && !(schema as Partial<SearchSchema> | undefined)?.['~standard']) {
    own.problem = (record) =>
      `[Pyreon Router] The \`search\` of "${record.path}" checks nothing, so its page is never found: \`defineSearch\` got ` +
      `${schema === undefined ? '`undefined`' : 'a value that is neither a schema nor a function'}. Look at the name in the import.`
  }

  return { '~standard': standardOf((raw) => _checkSearch(schema, raw)), _defineSearch: own } as RouteSearch<InferSearch<S>>
}

const refuse = (): { issues: object[] } => ({ issues: [{}] })

const isMade = (value: unknown): value is RouteSearch => (value as Partial<RouteSearch> | null | undefined)?._defineSearch !== undefined

/**
 * @internal What a route file exports as `search`. The name is a common one, so
 * only a value of {@link defineSearch} counts; anything else is `undefined`,
 * the route has no `search`, and development says so. With a plain schema, or a
 * function that is no signal, the page is not found at any address, and the
 * reason names `defineSearch`: a check that is written down and does not run
 * must not pass as none. `file` is for the texts, in development.
 */
export function _exportedSearch(exported: unknown, file?: string | false): RouteSearch | undefined {
  if (isMade(exported)) return exported
  const where = file ? `"${file}"` : 'A route file'
  const write = "write `export const search = defineSearch(…)`, with `defineSearch` from '@pyreon/router'"
  if (typeof exported === 'function' ? !('direct' in exported) : (exported as Partial<SearchSchema> | null | undefined)?.['~standard']) {
    const problem = (): string =>
      process.env.NODE_ENV !== 'production'
        ? `[Pyreon Router] ${where} exports a plain schema or function as \`search\`, so its page is never found: ${write}.`
        : '[Pyreon Router] `defineSearch` did not make this `search`.'

    return { '~standard': standardOf(refuse), _defineSearch: { ...code, load: null, problem } }
  }
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      `[Pyreon Router] ${where} exports a \`search\` that is not the search of the route, and it is ignored. ` +
        `To check the address with it, ${write}; else give it another name.`,
    )
  }

  return undefined
}

/** In place of {@link code} when a lazy `search` turns out to be none: the functions of the route get the plain `query`. */
const none: Pick<SearchCode, 'address' | 'text'> = {
  address: (_, { path, params, query }) => ({ path, params, query }) as AnyLoaderContext,
  text: (_, { query }) => encodeQueryKeys(Object.keys(query), query),
}

/**
 * A `search` that lives in a module loaded on demand: the route's own lazy
 * chunk (#5085). The router loads it in the ASYNC part of a navigation (before
 * middleware, guards and loaders run, before commit), in `preloadComponents`
 * (SSR, SSG, the hydrating client), when `RouterView` loads the route's lazy
 * component, and in `prefetchLoaderData`; from then on the search is read
 * synchronously. Matching itself is synchronous, so a route resolved BEFORE
 * that (`router.resolve(path)`, a `useRoute()` read in a component of another
 * route) has an empty `search`. A component of the route itself only renders
 * after its module is loaded. The promise may give the schema or what
 * {@link defineSearch} made of it. zero's file-system router does the same for
 * a lazy page that exports `search`.
 *
 * @example
 * { path: '/orders', component: lazy(() => import('./orders')),
 *   search: lazySearch(() => import('./orders').then((m) => m.search)) }
 */
export function lazySearch<S extends SearchSchema | SearchReader>(load: () => Promise<S>): RouteSearch<InferSearch<S>> {
  return lazily(load, defineSearch as (loaded: unknown) => RouteSearch) as RouteSearch<InferSearch<S>>
}

/** @internal The `search` a lazy route file exports, if it does (see {@link _exportedSearch}). */
export const _lazyExportedSearch = (load: () => Promise<{ search?: unknown }>, file?: string | false): RouteSearch =>
  lazily(
    () => load().then((module) => module.search),
    (exported) => _exportedSearch(exported, file),
  )

function lazily(load: () => Promise<unknown>, make: (loaded: unknown) => RouteSearch | undefined): RouteSearch {
  let pending: Promise<void> | null = null
  const set = (loaded: unknown): void => {
    const made = make(loaded)
    const later = made?._defineSearch.load
    if (later) {
      // The module gives a lazy one: that is still to load.
      search._defineSearch.load = () => later().then(() => set(made))

      return
    }
    search['~standard'] = made?.['~standard'] ?? standardOf(() => ({ value: {} }))
    Object.assign(search._defineSearch, made ? made._defineSearch : none, { load: null, set })
  }
  const first = (): Promise<void> =>
    (pending ??= load()
      .then((loaded) => {
        // Set in the meantime (HMR): the edited module's schema stays.
        if (search._defineSearch.load) set(loaded)

        return search._defineSearch.load?.()
      })
      .catch((err: unknown) => {
        // A failed chunk can be retried by the next navigation.
        pending = null
        throw err
      }))
  const search = {
    '~standard': standardOf(() => {
      if (process.env.NODE_ENV !== 'production') {
        console.error('[Pyreon Router] This lazy `search` is not loaded yet, so it refuses every address. Hand the schema itself to what is not a route.')
      }

      return refuse()
    }),
    _defineSearch: {
      ...code,
      load: first,
      set,
    } as SearchCode,
  }

  return search
}
