import { signal, computed } from '@pyreon/reactivity'
import { _lastingWith } from '@pyreon/reactivity/internal'
import { nativeCompat, onMount, onUnmount } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { Link } from '@pyreon/router'
import MiniSearch, { type SearchResult } from 'minisearch'

// ─── Runtime search ────────────────────────────────────────────────────────
//
// Client-side <Search> component with Cmd+K shortcut, debounced query,
// SPA navigation on result click. Lazy-loads the search index on first
// open so the initial route bundle stays small.

/**
 * Catalog file emitted by `buildSearchIndex` at the dist root.
 *
 * @internal exported for testing
 */
export interface SearchCatalog {
  collections: Array<{ name: string; url: string }>
}

// Shared with the build-time `search/index-builder.ts` — MiniSearch's
// `loadJSON` requires runtime options to MATCH the indexed-time ones
// on `fields` / `storeFields` / `searchOptions` so document refs and
// scoring stay consistent. Pre-fix (PR-A audit L12) these existed twice
// inline; structurally locked here.
import { MINISEARCH_OPTIONS as MS_OPTIONS } from '../_shared/minisearch-options'
import type { SearchAnchor } from './index-builder'

/**
 * Deep-link a result to the heading whose text best matches the query.
 *
 * The page is the searchable unit, but each result carries its heading
 * `anchors` (lowercased text + slug, stored at build time). We pick the
 * anchor containing the most of the query's MATCHED terms (`result.terms`,
 * already lowercased + prefix/fuzzy-expanded by MiniSearch) and append its
 * `#slug` — so a hit jumps to the exact section. When no heading contains a
 * matched term (e.g. the match was in the body or page title), we fall back
 * to the page URL (top). Pure + exported for unit testing.
 *
 * @internal exported for testing
 */
export function resultDeepLink(
  url: string,
  anchors: readonly SearchAnchor[] | undefined,
  matchedTerms: readonly string[],
): string {
  if (!anchors || anchors.length === 0 || matchedTerms.length === 0) return url
  let best: SearchAnchor | undefined
  let bestScore = 0
  for (const a of anchors) {
    let score = 0
    for (const term of matchedTerms) if (a.t.includes(term)) score++
    if (score > bestScore) {
      bestScore = score
      best = a
    }
  }
  return best ? `${url}#${best.s}` : url
}

/** One search index: where it comes from, how many mounted search UIs use it, and its load. */
interface CachedIndex {
  catalogUrl: string
  /** The caller's own fetch, `undefined` for the global one. Two fetches can answer one URL differently. */
  fetchFn: typeof fetch | undefined
  users: number
  /** Running or done. `null` before the first load and after a failed one, so the next call loads again. */
  load: Promise<MiniSearch> | null
}

/**
 * The only cache of search indexes: `useSearch` keeps no copy of its own. An
 * index (about 200 KB on a docs site) stays while a mounted search UI uses it.
 * One that no mounted UI uses (a direct `loadSearchIndex()` call) stays until
 * another index is asked for or a search UI unmounts, so the list cannot grow.
 *
 * A load belongs to its entry, never to "the current index": one that settles
 * after its entry left the list changes nothing here.
 */
let _indexes: CachedIndex[] = []

const inUse = (index: CachedIndex): boolean => index.users > 0

function cachedIndex(
  catalogUrl: string | undefined,
  fetchFn: typeof fetch | undefined,
): CachedIndex {
  const url = catalogUrl ?? defaultCatalogUrl()
  const known = _indexes.find((i) => i.catalogUrl === url && i.fetchFn === fetchFn)
  if (known) return known

  const added: CachedIndex = { catalogUrl: url, fetchFn, users: 0, load: null }
  _indexes = [..._indexes.filter(inUse), added]

  return added
}

/**
 * Drop every cached search index. Test-only.
 *
 * @internal exported for testing
 */
export function _resetSearchForTesting(): void {
  _indexes = []
}

/**
 * How many indexes are cached or loading. Test-only.
 *
 * @internal exported for testing
 */
export function _cachedIndexCountForTesting(): number {
  return _indexes.filter((i) => i.load !== null).length
}

/**
 * Keep the index of `catalogUrl` cached for a mounted search UI. Returns a
 * release callback the caller MUST invoke on unmount.
 *
 * @internal exported for testing
 */
export function acquireSearchInstance(
  catalogUrl?: string,
  fetchFn?: typeof fetch,
): () => void {
  const index = cachedIndex(catalogUrl, fetchFn)
  index.users++
  let released = false

  return () => {
    if (released) return
    released = true
    index.users--
    _indexes = _indexes.filter(inUse)
  }
}

/**
 * Default catalog URL — prefixed with Vite's resolved `base` via
 * `import.meta.env.BASE_URL` (the standard Vite client global) so
 * subpath deploys (GitHub Pages preview, app-mounted-under-subdir)
 * fetch from the right path. Falls back to `/search-index.json` for
 * root deploys or environments where `import.meta.env` is undefined
 * (raw Node, some test runners).
 *
 * `BASE_URL` always has a trailing slash per Vite spec; we trim it so
 * the join produces exactly one slash.
 */
interface ViteEnvMeta {
  readonly env?: { readonly BASE_URL?: string }
}
function defaultCatalogUrl(): string {
  const base = (import.meta as ViteEnvMeta).env?.BASE_URL
  if (!base || base === '/' || base.length === 0) return '/search-index.json'
  const trimmed = base.endsWith('/') ? base.slice(0, -1) : base
  return `${trimmed}/search-index.json`
}

/**
 * Parse a response as JSON, or explain what actually arrived.
 *
 * The only failure worth distinguishing is an HTML body: on every SPA
 * host a missing file comes back as the fallback page with a 200, so the
 * raw parse error blames a DOCTYPE for a file that was never written.
 */
async function readJsonOrExplain(
  res: Response,
  url: string,
  what: string,
): Promise<unknown> {
  // Clone BEFORE parsing: a body can only be read once, so reading the
  // text after `json()` has consumed it throws and the diagnosis is
  // lost. `clone` is absent on hand-built test doubles, which is fine —
  // they degrade to the generic message rather than crashing.
  const probe = typeof res.clone === 'function' ? res.clone() : null
  try {
    return await res.json()
  } catch {
    let body = ''
    if (probe) {
      try {
        body = await probe.text()
      } catch {
        /* nothing more to learn */
      }
    }
    throw new Error(
      /^\s*(<!doctype|<html)/i.test(body)
        ? `[@pyreon/zero-content] ${url} returned HTML, not the ${what}. `
          + 'The file was not found and the host served its SPA fallback. '
          + 'Check that the build wrote it (it is emitted only when at least '
          + 'one collection produced entries) and that `base` matches the '
          + 'deploy path.'
        : `[@pyreon/zero-content] ${url} did not contain valid JSON for the ${what}.`,
    )
  }
}

async function fetchSearchIndex(
  catalogUrl: string,
  fetchFn: typeof fetch,
): Promise<MiniSearch> {
  const catalogRes = await fetchFn(catalogUrl)
  if (!catalogRes.ok) {
    throw new Error(
      `[@pyreon/zero-content] Failed to load search catalog from ${catalogUrl}: ${catalogRes.status}`,
    )
  }
  // A static host answers a MISSING file with its SPA fallback — 200,
  // and `index.html` as the body — so `res.ok` is true and `.json()`
  // then throws `Unexpected token '<', "<!DOCTYPE "...`. That message
  // names a DOCTYPE rather than the search index, which sends whoever
  // reads it to the wrong place entirely.
  //
  // It is reachable in production: `buildSearchIndex` writes the
  // catalog only when at least one collection produced entries, so a
  // site whose content has not landed yet, a partial deploy, or a
  // `base` that does not match the deploy path all arrive here.
  const catalog = (await readJsonOrExplain(
    catalogRes,
    catalogUrl,
    'search catalog',
  )) as SearchCatalog
  const ms = new MiniSearch(MS_OPTIONS)
  for (const entry of catalog.collections) {
    const indexRes = await fetchFn(entry.url)
    if (!indexRes.ok) {
      throw new Error(
        `[@pyreon/zero-content] Failed to load search index ${entry.url}: ${indexRes.status}`,
      )
    }
    const json = (await readJsonOrExplain(
      indexRes,
      entry.url,
      'search index chunk',
    )) as { docs?: unknown[] }
    // Each chunk is `{ docs: SearchDoc[] }` — simpler to round-trip
    // than minisearch's internal format AND easier to merge.
    if (Array.isArray(json.docs)) ms.addAll(json.docs)
  }

  return ms
}

/**
 * Load the search index lazily. Fetches the catalog, then each
 * per-collection chunk, and merges them into one MiniSearch. The
 * default `catalogUrl` is `/search-index.json`, prefixed with the
 * configured `base` for subpath deploys.
 *
 * Calls for the same `catalogUrl` and `fetch` share one load and its
 * result. A failed load rejects for the calls that share it and is not
 * kept: the next call loads again.
 */
export async function loadSearchIndex(
  catalogUrl?: string,
  options: { fetch?: typeof fetch | undefined } = {},
): Promise<MiniSearch> {
  const index = cachedIndex(catalogUrl, options.fetch)
  if (index.load) return index.load

  const load = fetchSearchIndex(index.catalogUrl, options.fetch ?? globalThis.fetch)
  index.load = load
  load.catch(() => {
    index.load = null
  })

  return load
}

/**
 * Search lifecycle state, used to drive the empty state without a flicker:
 * - `idle` — query is empty or below `minQueryLength` (show nothing / a hint)
 * - `searching` — a query fired and results are being computed (in-flight)
 * - `ready` — a search COMPLETED for the current query; if `results` is then
 *   empty, that's a genuine "no matches" (safe to show the empty state)
 * - `error` — the index could not be loaded for the current query. The next
 *   search, or the next opening, loads it again
 *
 * The distinction matters: during the debounce + index-load window, results
 * are momentarily empty for a query that WILL match — gating the empty state
 * on `ready` (not just `results.length === 0`) prevents a "No results" flash.
 */
export type SearchStatus = 'idle' | 'searching' | 'ready' | 'error'

export interface UseSearchResult {
  /** Open state of the search overlay. */
  open: ReturnType<typeof signal<boolean>>
  /** Current query string. */
  query: ReturnType<typeof signal<string>>
  /** Search results — auto-updates with debounced query. */
  results: ReturnType<typeof computed<SearchResult[]>>
  /** Lifecycle state — see {@link SearchStatus}. Drives the empty state. */
  status: ReturnType<typeof signal<SearchStatus>>
  /** Toggle the overlay open/closed. */
  toggle: () => void
  /** Close the overlay. */
  close: () => void
}

export interface UseSearchOptions {
  catalogUrl?: string
  /** Debounce interval in ms. Default 150. */
  debounceMs?: number
  /** Max number of results to show. Default 8. */
  maxResults?: number
  /**
   * Minimum query length before the search fires. Default 2 — single
   * letters hit too broad a result set on docs-sized corpora. Set to
   * `1` for shorter sites or `3` for blogs that lean on exact-word
   * matches.
   *
   * PR-D audit M22 — pre-fix the runtime fired on every keystroke
   * including 1-char queries.
   */
  minQueryLength?: number
  /** Override the fetch impl (testing). */
  fetch?: typeof fetch
}

/**
 * useSearch hook — the headless search state. Use this directly when
 * building a custom search UI; `<Search />` wraps this with default
 * styling + keyboard shortcuts.
 */
export function useSearch(
  options: UseSearchOptions = {},
): UseSearchResult {
  // Another index is another search.
  return _lastingWith([useSearch, options.catalogUrl], options, makeSearch)
}

function makeSearch(options: UseSearchOptions): UseSearchResult {
  const open = signal(false)
  const query = signal('')
  const _results = signal<SearchResult[]>([])
  const status = signal<SearchStatus>('idle')

  const { catalogUrl, fetch: fetchFn } = options

  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  // The query of the latest run, and its number. A load that settles writes
  // only while its run is the latest one.
  let searched = ''
  let latestRun = 0

  const isTooShort = (q: string): boolean => q.length < Math.max(1, options.minQueryLength ?? 2)

  const search = (): void => {
    const q = query.peek().trim()
    if (q === searched && status.peek() !== 'error') return
    searched = q
    const run = ++latestRun

    if (isTooShort(q)) {
      _results.set([])
      status.set('idle')
      return
    }

    status.set('searching')
    loadSearchIndex(catalogUrl, { fetch: fetchFn }).then(
      (ms) => {
        if (run !== latestRun) return
        _results.set(ms.search(q).slice(0, options.maxResults ?? 8))
        // Mark the search complete LAST — an empty `results` now means a
        // genuine no-match, so the empty state can show without flickering
        // during the in-flight window.
        status.set('ready')
      },
      (error: unknown) => {
        if (run !== latestRun) return
        console.error('[@pyreon/zero-content] Search index load failed:', error)
        status.set('error')
      },
    )
  }

  onMount(() => {
    const releaseIndex = acquireSearchInstance(catalogUrl, fetchFn)

    const unsubQuery = query.subscribe(() => {
      if (debounceTimer !== null) clearTimeout(debounceTimer)
      // A cleared field drops the results and the running search at once.
      if (isTooShort(query.peek().trim())) search()
      else debounceTimer = setTimeout(search, options.debounceMs ?? 150)
    })

    const unsubOpen = open.subscribe(() => {
      if (!open.peek()) return
      if (status.peek() === 'error') {
        // The query that failed is still in the field.
        search()
        return
      }
      // Load before the first query. Nobody searched yet, so a failure is not
      // shown: the first search loads again and reports its own outcome.
      loadSearchIndex(catalogUrl, { fetch: fetchFn }).catch(() => undefined)
    })

    return () => {
      unsubQuery()
      unsubOpen()
      if (debounceTimer !== null) clearTimeout(debounceTimer)
      latestRun++
      releaseIndex()
    }
  })

  // PR-D audit H9 — `_results` + `results` were duplicated computeds
  // (the inner `signal<SearchResult[]>` AND an outer `computed(() =>
  // _results())` that just unwrapped it). Collapsed to ONE — the
  // public `results` is now the `computed` directly so consumers
  // subscribe to the same tracking primitive.
  const results = computed(() => _results())

  const toggle = () => open.set(!open())
  const close = () => open.set(false)

  return { open, query, results, status, toggle, close }
}

/**
 * <Search /> component — the default keyboard-shortcut + overlay
 * presentation. Wraps `useSearch` with Cmd+K binding, focus
 * management, and minimal styling hooks (the styling itself is up to
 * the consumer's CSS).
 */
export interface SearchProps {
  /** Override the index catalog URL. Default `/search-index.json`. */
  catalogUrl?: string
  /** Override the keyboard shortcut. Default `mod+k` (Cmd/Ctrl+K). */
  shortcut?: 'mod+k' | 'mod+/' | 'none'
  /** Debounce interval in ms. Default 150. */
  debounceMs?: number
  /** Max number of results to show. Default 8. */
  maxResults?: number
  /** Minimum query length before search fires. Default 2. */
  minQueryLength?: number
  /**
   * Message shown when a search completes with no matches. Receives the
   * trimmed query so callers can customise (e.g. for i18n). Default:
   * `No results for "<query>"`.
   */
  noResultsText?: (query: string) => string
  /**
   * Message shown when the search index could not be loaded. Receives the
   * trimmed query. Default: `Search could not load. Please try again.`
   */
  errorText?: (query: string) => string
}

/** The message under the results: no matches, or no index. `null` when there is nothing to say. */
function searchMessage(props: SearchProps, state: UseSearchResult): string | null {
  const status = state.status()
  if (status === 'error') {
    return props.errorText
      ? props.errorText(state.query().trim())
      : 'Search could not load. Please try again.'
  }

  if (status !== 'ready' || state.results().length > 0) return null
  const q = state.query().trim()

  return props.noResultsText ? props.noResultsText(q) : `No results for "${q}"`
}

export const Search = /* @__PURE__ */ nativeCompat(function Search(props: SearchProps): VNodeChild {
  const opts: UseSearchOptions = {
    debounceMs: props.debounceMs ?? 150,
    maxResults: props.maxResults ?? 8,
    minQueryLength: props.minQueryLength ?? 2,
  }
  if (props.catalogUrl !== undefined) opts.catalogUrl = props.catalogUrl
  const state = useSearch(opts)

  // PR-D audit M21 — focus management: capture the previously-focused
  // element on open, focus the input on open, restore the previous
  // focus on close. Keeps keyboard users from getting dumped to
  // `<body>` after a Cmd+K → Escape sequence.
  let lastFocused: HTMLElement | null = null
  let inputEl: HTMLInputElement | null = null

  // Keyboard shortcut wiring.
  const shortcut = props.shortcut ?? 'mod+k'
  onMount(() => {
    if (shortcut === 'none') return undefined
    const handler = (e: KeyboardEvent) => {
      const isMod = navigator.userAgent.includes('Mac') ? e.metaKey : e.ctrlKey
      const wantKey = shortcut === 'mod+k' ? 'k' : '/'
      if (isMod && e.key === wantKey) {
        e.preventDefault()
        if (!state.open()) {
          // About to open — capture focus first.
          lastFocused = (document.activeElement as HTMLElement) ?? null
        } else {
          // About to close — restore previous focus next tick.
          queueMicrotask(() => lastFocused?.focus?.())
        }
        state.toggle()
      }
      if (e.key === 'Escape' && state.open()) {
        state.close()
        queueMicrotask(() => lastFocused?.focus?.())
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })

  // Focus the input on open.
  //
  // `preventScroll: true` is load-bearing: the `<search>` element is
  // typically mounted near the END of the document tree (e.g. at the
  // bottom of the app shell) so its dialog renders in document flow
  // at that position even though the `.pyreon-search__backdrop`
  // parent is `position: fixed`. The browser's default focus
  // behaviour scrolls the focused input into view — which on a tall
  // scrollable page scrolls the document to the bottom (where the
  // dialog's source position lives) while the visible fixed backdrop
  // stays anchored. Result: click search → page yanks down by several
  // thousand pixels even though search opens correctly.
  onMount(() => {
    const unsub = state.open.subscribe(() => {
      if (state.open() && inputEl) {
        queueMicrotask(() => inputEl?.focus({ preventScroll: true }))
      }
    })
    return () => unsub()
  })

  onUnmount(() => state.close())

  const closeAndRestoreFocus = () => {
    state.close()
    queueMicrotask(() => lastFocused?.focus?.())
  }

  return (
    <search
      class={() =>
        state.open() ? 'pyreon-search pyreon-search--open' : 'pyreon-search'
      }
    >
      {/* Reactive child returns EITHER a VNode (open) OR null (closed) —
          using `&& VNode` returns `false` on the closed branch, which
          some runtime paths stringify as `[object Object]` in the open
          branch (the falsy short-circuit + reactive-child path
          doesn't always normalize the VNode return correctly). Ternary
          → null is the canonical form. */}
      {() => state.open() ? (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- The backdrop is pointer-only dismissal chrome; Escape and the dialog's Close button provide keyboard dismissal without adding a misleading focus stop/role around the dialog.
        <div
          class="pyreon-search__backdrop"
          onClick={(e: MouseEvent) => {
            // Only the uncovered backdrop dismisses. Clicks in the dialog
            // bubble through this element too and must keep search open.
            if (e.target === e.currentTarget) closeAndRestoreFocus()
          }}
        >
          <dialog
            class="pyreon-search__panel"
            aria-modal="true"
            aria-label="Search"
            open
          >
            <input
              ref={(el: HTMLInputElement | null) => {
                inputEl = el
              }}
              type="search"
              class="pyreon-search__input"
              placeholder="Search…"
              aria-label="Search query"
              value={() => state.query()}
              onInput={(e: Event) =>
                state.query.set((e.target as HTMLInputElement).value)
              }
            />
            <button
              type="button"
              class="pyreon-search__close"
              aria-label="Close search"
              onClick={closeAndRestoreFocus}
            >
              Close
            </button>
            <ul class="pyreon-search__results">
              {/* Results list — kept byte-identical to the known-working
                  concise accessor `{() => results.map(...)}`. An empty array
                  renders nothing; the empty-state message is the SEPARATE
                  sibling below (a block-body accessor here, or putting the
                  message inside the <ul>, broke results rendering in the
                  production build — a compiler JSX-child quirk). */}
              {() =>
                state.results().map((r) => (
                  <li class="pyreon-search__result">
                    {/* PR-D audit M20 — was a raw `<a href>` which
                        triggered a full page reload on every click.
                        `Link` does SPA navigation, and we
                        close the overlay BEFORE the navigation push
                        so the surrounding `<dialog>` doesn't flicker
                        across the route change. */}
                    <Link
                      to={resultDeepLink(
                        String(r.url ?? '#'),
                        r.anchors as SearchAnchor[] | undefined,
                        (r.terms ?? []) as string[],
                      )}
                      onClick={() => state.close()}
                    >
                      <span class="pyreon-search__title">
                        {String(r.title ?? r.id)}
                      </span>
                      {r.description && (
                        <span class="pyreon-search__desc">
                          {String(r.description)}
                        </span>
                      )}
                    </Link>
                  </li>
                ))
              }
            </ul>
            {/* Empty and error state — a semantic <output> (implicit
                role="status", so screen readers announce it). Shown ONLY
                after a search actually completes with no matches
                (`status === 'ready'`) or without an index
                (`status === 'error'`), so it never flashes during the
                debounce / index-load window for a query that WILL match.
                `idle` (empty / too-short query) and `searching` (in-flight)
                render nothing. */}
            {() => {
              const text = searchMessage(props, state)
              if (text === null) return null

              return <output class="pyreon-search__empty">{text}</output>
            }}
          </dialog>
        </div>
      ) : null}
    </search>
  )
})
