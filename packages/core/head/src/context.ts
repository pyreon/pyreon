import type { Context } from '@pyreon/core'
import { _HeadContext } from '@pyreon/core/internal'
import { untrack } from '@pyreon/reactivity'

/**
 * The attribute that marks a `<head>` tag as managed by `@pyreon/head`, valued
 * with the tag's dedupe key. The server serializer (`serialize.ts`) stamps it
 * and the client syncer (`dom.ts`) seeds from it, so a hydrating client adopts
 * the server's tags rather than appending a second copy of each. Kept here, a
 * module both import, so the client never imports the serializer.
 */
export const HEAD_ATTR = 'data-pyreon-head'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface HeadTag {
  /** HTML tag name */
  tag: 'title' | 'meta' | 'link' | 'script' | 'style' | 'base' | 'noscript'
  /**
   * Deduplication key. Tags with the same key replace each other;
   * innermost component (last added) wins.
   * Example: all components setting the page title use key "title".
   */
  key?: string
  /** HTML attributes for the tag */
  props?: Record<string, string>
  /** Text content — for <title>, <script>, <style>, <noscript> */
  children?: string
  /** @internal In development: the path of the route whose `meta.title` it is. */
  route?: string
}

// ─── Strict tag types ────────────────────────────────────────────────────────

/** What every tag in the head takes next to its own attributes. */
interface HeadTagAttributes {
  /** Element id, for a script or a test that looks the tag up */
  id?: string | undefined
}

/**
 * A tag as `useHead()` takes it: with or without `data-*` attributes next to its own (e.g. the
 * `data-domain` of an analytics script). A union, because a value typed by an interface of the app
 * never fits an index signature, not even one it has no attribute for.
 * @example const analytics: WithDataAttributes<ScriptTag> = { src: '/a.js', 'data-domain': 'example.com' }
 */
export type WithDataAttributes<Tag> = Tag | (Tag & { [attribute: `data-${string}`]: string })

/** Standard `<meta>` tag attributes. Catches typos like `{ naem: "description" }`. */
export interface MetaTag extends HeadTagAttributes {
  /** Standard meta name (e.g. "description", "viewport", "robots") */
  name?: string
  /** Open Graph / social property (e.g. "og:title", "twitter:card") */
  property?: string
  /** HTTP equivalent header (e.g. "refresh", "content-type") */
  'http-equiv'?: string
  /** Value associated with name, property, or http-equiv */
  content?: string
  /** Document character encoding (e.g. "utf-8") */
  charset?: string
  /** Schema.org itemprop */
  itemprop?: string
  /** Media condition for applicability (e.g. "(prefers-color-scheme: dark)") */
  media?: string
  /**
   * Deduplication key. Two entries of `meta` with the same `key`
   * replace each other (the later one in the tree wins); entries with
   * different keys are both kept. Used only for deduplication: never
   * written out as an attribute.
   */
  key?: string
}

/** Standard `<link>` tag attributes. */
export interface LinkTag extends HeadTagAttributes {
  /** Relationship to the current document (e.g. "stylesheet", "icon", "canonical") */
  rel?: string
  /** URL of the linked resource */
  href?: string
  /** Resource type hint for preloading (e.g. "style", "script", "font") */
  as?: string
  /** MIME type (e.g. "text/css", "image/png") */
  type?: string
  /** Media query for conditional loading */
  media?: string
  /** CORS mode */
  crossorigin?: string
  /** Subresource integrity hash */
  integrity?: string
  /** Icon sizes (e.g. "32x32", "any") */
  sizes?: string
  /** Language of the linked resource */
  hreflang?: string
  /** Title for the link (used for alternate stylesheets) */
  title?: string
  /** Fetch priority hint */
  fetchpriority?: 'high' | 'low' | 'auto'
  /** Referrer policy */
  referrerpolicy?: string
  /** Image source set for preloading responsive images */
  imagesrcset?: string
  /** Image sizes for preloading responsive images */
  imagesizes?: string
  /** Disable the resource (for stylesheets) */
  disabled?: string
  /** Color for mask-icon */
  color?: string
  /** Nonce for CSP. The link's own value: only scripts and styles get the request's nonce by themselves */
  nonce?: string | undefined
  /** Render-blocking behavior */
  blocking?: string | undefined
  /**
   * Deduplication key. Two entries of `link` with the same `key`
   * replace each other (the later one in the tree wins); entries with
   * different keys are both kept. Used only for deduplication: never
   * written out as an attribute.
   */
  key?: string
}

/** Standard `<script>` tag attributes. */
export interface ScriptTag extends HeadTagAttributes {
  /** External script URL */
  src?: string
  /** Script MIME type or module type (e.g. "module", "importmap") */
  type?: string
  /** Load asynchronously */
  async?: string
  /** Defer execution until document is parsed */
  defer?: string
  /** CORS mode */
  crossorigin?: string
  /** Subresource integrity hash */
  integrity?: string
  /** Exclude from module-supporting browsers */
  nomodule?: string
  /** Referrer policy */
  referrerpolicy?: string
  /** Fetch priority hint */
  fetchpriority?: string
  /** Nonce for CSP. Wins over the request's nonce */
  nonce?: string | undefined
  /** Render-blocking behavior */
  blocking?: string | undefined
  /** Inline script content */
  children?: string
  /**
   * Deduplication key. Two entries of `script` with the same `key`
   * replace each other (the later one in the tree wins); entries with
   * different keys are both kept. Used only for deduplication: never
   * written out as an attribute.
   */
  key?: string
}

/** Standard `<style>` tag attributes. */
export interface StyleTag extends HeadTagAttributes {
  /** Inline CSS content (required) */
  children: string
  /** Media query for conditional styles */
  media?: string
  /** Nonce for CSP */
  nonce?: string
  /** Title for alternate stylesheets */
  title?: string
  /** Render-blocking behavior */
  blocking?: string
  /**
   * Deduplication key. Two entries of `style` with the same `key`
   * replace each other (the later one in the tree wins); entries with
   * different keys are both kept. Used only for deduplication: never
   * written out as an attribute.
   */
  key?: string
}

/** A `<noscript>` entry. */
export interface NoscriptTag {
  /** Fallback HTML shown when scripts are disabled */
  children: string
  /**
   * Deduplication key. Two entries of `noscript` with the same `key`
   * replace each other (the later one in the tree wins); entries with
   * different keys are both kept. Used only for deduplication: never
   * written out as an attribute.
   */
  key?: string
}

/**
 * How eagerly the browser should act on a speculation rule.
 * Per the W3C Speculation Rules spec.
 */
export type SpeculationEagerness = 'immediate' | 'eager' | 'moderate' | 'conservative'

/**
 * A single speculation rule (one entry in a `prefetch` / `prerender` list).
 *
 * - `source: 'list'` + `urls` — prefetch/prerender these explicit URLs.
 * - `source: 'document'` + `where` — let the browser pick links from the
 *   current document that match the predicate (e.g. a CSS selector via
 *   `{ selector_matches: '.router-link' }`).
 */
export interface SpeculationRule {
  /** `'list'` (explicit `urls`) or `'document'` (predicate-driven). */
  source?: 'list' | 'document'
  /** Same-origin URLs to prefetch/prerender (for `source: 'list'`). */
  urls?: string[]
  /** Document predicate (for `source: 'document'`) — e.g. `{ selector_matches: 'a.next' }`. */
  where?: Record<string, unknown>
  /** When the browser should fetch — defaults to the browser's per-source default. */
  eagerness?: SpeculationEagerness
  /** Capability requirements, e.g. `['anonymous-client-ip-when-cross-origin']`. */
  requires?: string[]
  /** Referrer policy for the speculative request. */
  referrer_policy?: string
}

/**
 * Declarative Speculation Rules — emitted as a single
 * `<script type="speculationrules">` tag. Supported browsers prefetch or
 * fully prerender the next document(s) so navigation is instant. Inert in
 * non-supporting browsers (no polyfill needed). Opt-in: only emitted when
 * `useHead({ speculationRules })` is called.
 *
 * @see https://developer.mozilla.org/docs/Web/API/Speculation_Rules_API
 */
export interface SpeculationRules {
  /** Lightweight: fetch the response, no rendering. */
  prefetch?: SpeculationRule[]
  /** Heavy: fully render the next document in the background. */
  prerender?: SpeculationRule[]
}

/** Standard `<base>` tag attributes. */
export interface BaseTag {
  /** Base URL for relative URLs in the document */
  href?: string
  /** Default target for links and forms */
  target?: '_blank' | '_self' | '_parent' | '_top'
}

export interface UseHeadInput {
  title?: string
  /**
   * Title template — use `%s` as a placeholder for the page title.
   * Applied to the resolved title after deduplication.
   * @example useHead({ titleTemplate: "%s | My App" })
   */
  titleTemplate?: string | ((title: string) => string)
  meta?: WithDataAttributes<MetaTag>[]
  link?: WithDataAttributes<LinkTag>[]
  script?: WithDataAttributes<ScriptTag>[]
  style?: WithDataAttributes<StyleTag>[]
  noscript?: NoscriptTag[]
  /** Convenience: emits a <script type="application/ld+json"> tag with JSON.stringify'd content */
  jsonLd?: Record<string, unknown> | Record<string, unknown>[]
  /**
   * Convenience: emits a `<script type="speculationrules">` tag with the
   * JSON.stringify'd rules. Supported browsers prefetch/prerender the next
   * document(s) for near-instant navigation; inert elsewhere. Opt-in.
   * @example useHead({ speculationRules: { prerender: [{ source: 'list', urls: ['/about'], eagerness: 'moderate' }] } })
   */
  speculationRules?: SpeculationRules
  base?: BaseTag
  /** Attributes to set on the <html> element (e.g. { lang: "en", dir: "ltr" }) */
  htmlAttrs?: Record<string, string>
  /** Attributes to set on the <body> element (e.g. { class: "dark" }) */
  bodyAttrs?: Record<string, string>
}

// ─── Context ──────────────────────────────────────────────────────────────────

export interface HeadEntry {
  tags: HeadTag[]
  titleTemplate?: string | ((title: string) => string) | undefined
  htmlAttrs?: Record<string, string> | undefined
  bodyAttrs?: Record<string, string> | undefined
  /** @internal The part of the page that says it is hidden (a tab that is not selected): its title does not count. */
  isOut?: (() => boolean) | undefined
}

/** @internal The title that counts, and the template for it. */
type TitleNow = Pick<HeadEntry, 'titleTemplate'> & { title?: HeadTag }

export interface HeadContextValue {
  /** @internal Writes it to the document. Only there once a component in the browser has called `useHead()`. */
  sync?: (() => void) | undefined
  /** @internal The page is still being hydrated: the tags of the server stay as they are. A write that came meanwhile is kept here. */
  waits?: true | (() => void) | undefined
  /** @internal The title it asked for last, with its `titleTemplate`. */
  title?: string | undefined
  /** @internal Only the head of an island on a static page has it. */
  island?: string | undefined
  /**
   * `place` is @internal: entries with the same one stand together, where the first of them was added. A component whose body
   * runs again gives the same one each time, so what it says does not move behind what the page inside it says.
   */
  add(id: symbol, entry: HeadEntry, place?: object): void
  remove(id: symbol, place?: object): void
  /** @internal Every component that said something is gone. */
  empty?(): boolean
  /** @internal What counts now. An `entry` gets the last place first. */
  titleNow?(id?: symbol, entry?: HeadEntry): TitleNow
  /** @internal What calls a `titleTemplate` that is a function again when a signal it has read changes. */
  follows?: { dispose(): void } | undefined
  /** @internal Writes the title of a route, and nothing else. There together with `sync`. */
  retitle?: ((id: symbol, entry: HeadEntry) => void) | undefined
  /** Returns deduplicated tags — last-added entry wins per key */
  resolve(): HeadTag[]
  /** Returns the merged titleTemplate (last-added wins) */
  resolveTitleTemplate(): (string | ((title: string) => string)) | undefined
  /** Returns merged htmlAttrs (later entries override earlier) */
  resolveHtmlAttrs(): Record<string, string>
  /** Returns merged bodyAttrs (later entries override earlier) */
  resolveBodyAttrs(): Record<string, string>
}

/**
 * The value rule for `htmlAttrs` / `bodyAttrs`, shared by the server writer
 * (`applyDocumentAttrs`) and the client syncer (`syncDom`) — the element
 * renderer's rule: `null` / `undefined` / `false` mean "no attribute", `true`
 * is a bare attribute (`''`), anything else is `String()`-ed. The type says
 * `string`, but JS callers pass numbers and booleans, and a non-string used to
 * crash the server serializer.
 */
export function documentAttrValue(value: unknown): string | null {
  if (value === null || value === undefined || value === false) return null

  return value === true ? '' : String(value)
}

/**
 * The name rule for `htmlAttrs` / `bodyAttrs`, shared like
 * {@link documentAttrValue}: HTML attribute names are case-insensitive, so a
 * key is lower-cased once here. Without it a key spelled `Class` was merged as
 * tokens by the server but replaced wholesale by the client, and `Lang` and
 * `lang` from two `useHead` calls were two attributes instead of one.
 */
export function documentAttrName(name: string): string {
  return name.toLowerCase()
}

/** `Object.assign` with {@link documentAttrValue} / {@link documentAttrName}: a later `undefined` / `false` unsets. */
function assignDocumentAttrs(target: Record<string, string>, source: Record<string, unknown>): void {
  for (const key in source) {
    const k = documentAttrName(key)
    const v = documentAttrValue(source[key])
    if (v === null) delete target[k]
    else target[k] = v
  }
}

export function createHeadContext(): HeadContextValue {
  const places = new Map<object | symbol, Map<symbol, HeadEntry>>()

  // ── Cached resolve ───────────────────────────────────────────────────────
  let dirty = true
  let cachedTags: HeadTag[] = []
  let cachedHtmlAttrs: Record<string, string> = {}
  let cachedBodyAttrs: Record<string, string> = {}

  function rebuild(): void {
    if (!dirty) return
    dirty = false

    const keyed = new Map<string, HeadTag>()
    const unkeyed: HeadTag[] = []
    const htmlAttrs: Record<string, string> = {}
    const bodyAttrs: Record<string, string> = {}

    for (const entry of [...places.values()].flatMap((entries) => [...entries.values()])) {
      const isOut = entry.isOut?.()
      for (const tag of entry.tags) {
        if (isOut && tag.tag === 'title') continue
        if (tag.key) keyed.set(tag.key, tag)
        else unkeyed.push(tag)
      }
      if (entry.htmlAttrs) assignDocumentAttrs(htmlAttrs, entry.htmlAttrs)
      if (entry.bodyAttrs) assignDocumentAttrs(bodyAttrs, entry.bodyAttrs)
    }

    cachedTags = [...keyed.values(), ...unkeyed]
    cachedHtmlAttrs = htmlAttrs
    cachedBodyAttrs = bodyAttrs
  }

  function titleNow(id?: symbol, entry?: HeadEntry): TitleNow {
    if (id && entry) {
      places.delete(id)
      places.set(id, new Map([[id, entry]]))
      dirty = true
    }
    const last: TitleNow = {}
    for (const entries of places.values()) {
      for (const { tags, titleTemplate, isOut } of entries.values()) {
        // Asked where a view renders, which does not render again for the answer.
        if (isOut && untrack(isOut)) continue
        for (const tag of tags) if (tag.tag === 'title') last.title = tag
        if (titleTemplate !== undefined) last.titleTemplate = titleTemplate
      }
    }

    return last
  }

  return {
    add(id, entry, place) {
      const entries = places.get(place ?? id) ?? new Map<symbol, HeadEntry>()
      places.set(place ?? id, entries.set(id, entry))
      dirty = true
    },
    remove(id, place) {
      const entries = places.get(place ?? id)
      if (entries?.delete(id) && !entries.size) places.delete(place ?? id)
      dirty = true
    },
    empty: () => !places.size,
    titleNow,
    resolve() {
      rebuild()
      return cachedTags
    },
    resolveTitleTemplate: () => titleNow().titleTemplate,
    resolveHtmlAttrs() {
      rebuild()
      return cachedHtmlAttrs
    },
    resolveBodyAttrs() {
      rebuild()
      return cachedBodyAttrs
    },
  }
}

/** The head around a component. */
export const HeadContext = _HeadContext as Context<HeadContextValue | null>
