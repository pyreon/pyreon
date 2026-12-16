import { isPreview } from '@pyreon/zero/preview'
import { isPublished } from './publish'
import type {
  CollectionEntry,
  CollectionSchemas,
  ContentModule,
  Heading,
} from './types'

// ─── Runtime queries — getCollection / getEntry / getEntries ───────────────
//
// These run in user code (server-side SSG render OR client-side data
// loaders) and read from the Vite-plugin-generated virtual module
// `virtual:zero-content/collections`. That module exposes a glob map of
// every entry per collection plus the collection metadata.
//
// Why a virtual module: Vite resolves `import.meta.glob` at build time
// into a static dependency graph. The plugin doesn't need to KNOW the
// files in advance — `import.meta.glob` does the discovery at consumer
// build time. The virtual module is the runtime bridge that tells the
// query API which collections exist and how to load each entry.

/**
 * Per-collection runtime metadata. The plugin emits one of these per
 * `defineCollection({...})` call in `content.config.ts`. The `loaders`
 * map is the result of an `import.meta.glob` walk over the collection's
 * file path; each loader returns the compiled `ContentModule`.
 */
export interface CollectionRuntime<TData = Record<string, unknown>> {
  /** Collection name (the key in `defineConfig({ collections: {...} })`). */
  name: string
  /** `'pages'` or `'data'`. */
  type: 'pages' | 'data'
  /** Loader map: slug → async loader. Populated from `import.meta.glob`. */
  loaders: Record<string, () => Promise<ContentModule<TData>>>
  /**
   * The collection's metadata module (frontmatter, headings, word count and
   * excerpt of every entry, no bodies). Emitted by the plugin; listings read
   * it so they never load an entry's page chunk.
   */
  meta?: () => Promise<{ entries: CollectionMetaEntry[] }>
  /** The collection's `publishDate` frontmatter field, when declared. */
  publishDate?: string
  /**
   * Set by a production build of an `unpublished: 'omit'` collection: the
   * instant (epoch ms) the build decided which entries are published.
   * `getCollection` judges scheduled entries against it, so a page agrees
   * with the bundle it shipped in rather than with the visitor's clock.
   */
  publishCutoff?: number
}

/**
 * Registry shape served by `virtual:zero-content/collections`. Keys are
 * collection names; values are the runtime metadata.
 */
export type CollectionRegistry = Record<string, CollectionRuntime<unknown>>

let _registry: CollectionRegistry | null = null

/**
 * Wire the runtime to the plugin-emitted virtual module. Called once at
 * app boot from the user's entry file — or, more commonly, by the
 * virtual module itself which auto-calls `_setRegistry` during its top
 * level.
 *
 * @internal exported for the virtual module
 */
export function _setRegistry(registry: CollectionRegistry): void {
  _registry = registry
}

/**
 * `record[key]` for an OWN key only. Collection names and slugs are any
 * string, so `constructor`, `toString` or `__proto__` must not reach
 * `Object.prototype`: an undeclared one is simply absent.
 */
function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined
}

/**
 * Get the active registry — throws if the virtual module hasn't been
 * imported yet. The error names the missing setup step so the failure
 * is self-explanatory.
 *
 * @internal exported for testing
 */
export function _getRegistry(): CollectionRegistry {
  if (_registry === null) {
    throw new Error(
      '[@pyreon/zero-content] No content collection registry available. Did you import "virtual:zero-content/collections" at app boot, or is the plugin not registered?',
    )
  }
  return _registry
}

/**
 * One entry of a collection's METADATA module — everything a listing needs,
 * without the body. The plugin emits one such module per collection
 * (`virtual:zero-content/meta/<name>`), so `getCollection` loads one small
 * chunk instead of every entry's compiled page.
 */
export interface CollectionMetaEntry {
  slug: string
  frontmatter: Record<string, unknown>
  headings: Heading[]
  wordCount: number
  excerpt: string
}

/**
 * Every entry of a collection. From its metadata module when the registry
 * has one (the plugin always emits it), so no entry body is loaded until
 * `render()` is called; otherwise (a hand-built registry) from the full
 * loaders.
 */
async function loadEntries(collection: CollectionRuntime<unknown>): Promise<CollectionEntry[]> {
  if (collection.meta) {
    const { entries } = await collection.meta()
    return entries
      .filter((meta) => own(collection.loaders, meta.slug) !== undefined)
      .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
      .map((meta) => ({
        slug: meta.slug,
        data: meta.frontmatter,
        // The body is a separate chunk, loaded on demand.
        render: async () => (await collection.loaders[meta.slug]!()).default,
        headings: meta.headings,
        wordCount: meta.wordCount,
        excerpt: meta.excerpt,
      }))
  }
  const slugs = Object.keys(collection.loaders).sort()
  return Promise.all(
    slugs.map(async (slug): Promise<CollectionEntry> => {
      const mod = await collection.loaders[slug]!()
      return {
        slug,
        data: mod.frontmatter as Record<string, unknown>,
        render: async () => mod.default,
        headings: mod.headings ?? [],
        wordCount: mod.wordCount ?? 0,
        excerpt: mod.excerpt ?? '',
      }
    }),
  )
}

/**
 * Returns every entry in the named collection. The frontmatter (`data`)
 * is typed from the collection's zod schema via the augmented
 * `CollectionSchemas` interface (generated to `.pyreon/content-types.d.ts`).
 *
 * Each entry exposes a `render()` loader — call it to get the compiled
 * page component. The renderer is async because content modules are
 * lazy-loaded by default (Vite splits them into per-route chunks).
 */
/**
 * PR-J audit M13 — options accepted by `getCollection`.
 *
 *   - `includeDrafts`: when `false` (default in PRODUCTION builds),
 *     unpublished entries are skipped: `draft: true`, and — when the
 *     collection declares `publishDate` — entries dated in the future.
 *     In dev mode the default flips to `true` so authors can preview
 *     them. Pass an explicit boolean to override.
 *
 *   - `filter`: optional predicate run against each entry's data —
 *     return `false` to drop it. Useful for tag-based listings,
 *     date-range filters, etc.
 */
export interface GetCollectionOptions<TData = Record<string, unknown>> {
  includeDrafts?: boolean
  /**
   * The SSR request. When it is in verified preview mode (`previewMiddleware`
   * from `@pyreon/zero/preview`), drafts are included even in production. An
   * explicit `includeDrafts` still wins.
   *
   * In a loader, pass the loader's context itself as the options
   * (`getCollection('blog', ctx)`): preview is then checked without reading
   * `ctx.request`, so the page stays ISR-cached for everyone else. Passing
   * `{ request }` works too, but reading `request` makes the page per-visitor.
   */
  request?: Request | undefined
  filter?: (entry: CollectionEntry<TData>) => boolean
}

export async function getCollection<K extends keyof CollectionSchemas & string>(
  name: K,
  options?: GetCollectionOptions<CollectionSchemas[K]>,
): Promise<CollectionEntry<CollectionSchemas[K]>[]>
export async function getCollection(
  name: string,
  options?: GetCollectionOptions,
): Promise<CollectionEntry<Record<string, unknown>>[]>
export async function getCollection(
  name: string,
  options?: GetCollectionOptions,
): Promise<CollectionEntry[]> {
  const collection = own(_getRegistry(), name)
  if (!collection) {
    const available = Object.keys(_getRegistry()).sort().join(', ') || '(none)'
    throw new Error(
      `[@pyreon/zero-content] Collection "${name}" is not defined. Available collections: ${available}.`,
    )
  }
  const entries = await loadEntries(collection)
  // PR-J audit M13 — draft filtering. The default is environment-aware:
  // production builds skip drafts (so a `draft: true` page can be
  // staged in source without leaking to a public deploy); dev mode
  // shows them so authors preview their work-in-progress freely.
  const includeDrafts =
    options?.includeDrafts
    // The options object itself, never `options.request`: a loader context
    // passed as the options is asked without reading its request (#5132).
    ?? (isPreview(options) ? true : undefined)
    ?? (typeof process !== 'undefined'
      ? process.env['NODE_ENV'] !== 'production'
      : true)
  let result = entries
  if (!includeDrafts) {
    const now = collection.publishCutoff ?? Date.now()
    result = result.filter((e) => isPublished(e.data, collection.publishDate, now))
  }
  if (options?.filter) {
    result = result.filter(options.filter)
  }
  return result
}

/**
 * Whether one entry of `name` is public right now, judged exactly as
 * `getCollection` judges it in production: not a draft, and — when the
 * collection declares `publishDate` — dated at or before the build's
 * publish cutoff (or the current time when the build recorded none).
 * Unknown collections answer `false`.
 *
 * Use it where an entry is reached by slug (`getEntry`) rather than
 * through `getCollection`, e.g. a post page that must not render an
 * unpublished entry an `unpublished: 'runtime'` build still bundles.
 */
export function isEntryPublished(name: string, data: Record<string, unknown>): boolean {
  const collection = own(_getRegistry(), name)
  if (!collection) return false
  return isPublished(data, collection.publishDate, collection.publishCutoff ?? Date.now())
}

/**
 * Returns one entry from a collection by slug, or `undefined` if not
 * present. Slug match is exact — case-sensitive, no trailing-slash
 * normalisation.
 */
export async function getEntry<K extends keyof CollectionSchemas & string>(
  name: K,
  slug: string,
): Promise<CollectionEntry<CollectionSchemas[K]> | undefined>
export async function getEntry(
  name: string,
  slug: string,
): Promise<CollectionEntry<Record<string, unknown>> | undefined>
export async function getEntry(
  name: string,
  slug: string,
): Promise<CollectionEntry | undefined> {
  const collection = own(_getRegistry(), name)
  if (!collection) return undefined
  const loader = own(collection.loaders, slug)
  if (!loader) return undefined
  const mod = await loader()
  return {
    slug,
    data: mod.frontmatter as Record<string, unknown>,
    render: async () => mod.default,
    headings: mod.headings ?? [],
    wordCount: mod.wordCount ?? 0,
    excerpt: mod.excerpt ?? '',
  }
}

/**
 * Returns multiple entries by slug. Missing slugs are silently
 * filtered. Useful for related-content widgets ("see also...").
 */
export async function getEntries<K extends keyof CollectionSchemas & string>(
  name: K,
  slugs: string[],
): Promise<CollectionEntry<CollectionSchemas[K]>[]>
export async function getEntries(
  name: string,
  slugs: string[],
): Promise<CollectionEntry<Record<string, unknown>>[]>
export async function getEntries(
  name: string,
  slugs: string[],
): Promise<CollectionEntry[]> {
  const collection = own(_getRegistry(), name)
  if (!collection) return []
  const entries = await Promise.all(
    slugs.map(async (slug): Promise<CollectionEntry | null> => {
      const loader = own(collection.loaders, slug)
      if (!loader) return null
      const mod = await loader()
      return {
        slug,
        data: mod.frontmatter as Record<string, unknown>,
        render: async () => mod.default,
        headings: mod.headings ?? [],
        wordCount: mod.wordCount ?? 0,
        excerpt: mod.excerpt ?? '',
      }
    }),
  )
  return entries.filter((entry): entry is CollectionEntry => entry !== null)
}

/**
 * Returns the runtime metadata of every registered collection. Useful
 * for build-time tooling (sitemap generation, listing all collections,
 * etc.).
 *
 * @internal exported for testing + tooling
 */
export function _listCollections(): string[] {
  return Object.keys(_getRegistry()).sort()
}

/**
 * Reset the registry for tests. Production code never calls this; the
 * registry is intentionally per-process and lives for the build.
 *
 * @internal exported for testing
 */
export function _resetRegistryForTesting(): void {
  _registry = null
}

/**
 * Re-exports the public types for ergonomic consumer use. Apps import
 * these alongside `getCollection` etc.
 */
export type { CollectionEntry, ContentModule, Heading }
