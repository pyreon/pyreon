/**
 * Per-route `<link rel="modulepreload">` for SSG — islands-safe.
 *
 * Vite already emits modulepreload for the single ENTRY's static import graph
 * in the built `index.html`, and the SSG pipeline preserves those links. What's
 * missing is the per-route delta: a route's own component chunk (lazy-imported,
 * so discovered LATE in the network waterfall) and that chunk's STATIC import
 * closure. Pre-declaring them in the route's `<head>` lets the browser fetch
 * the whole route graph in parallel from t=0 instead of one chunk at a time.
 *
 * **The critical correctness rule: STATIC imports only, NEVER `dynamicImports`.**
 * A route's `dynamicImports` are exactly the chunks the author DEFERRED on
 * purpose — islands (`hydrate: 'never' | 'visible' | …`), `lazy()` components,
 * heavy-module-in-handler. Modulepreloading those pulls deferred code onto the
 * first-paint critical path and defeats the islands model (a net perf
 * regression). Following only the manifest `imports` field structurally
 * excludes them.
 *
 * Every step degrades gracefully: a missing manifest, an unresolved route
 * module, or a malformed entry just yields no preload for that path — a
 * `modulepreload` is a non-load-bearing hint, so the page always still works.
 */

import { type FileAddress, type ViteManifest, computeClientStartKeys, entryKeyOf, resolveManifestKey, staticFiles } from './client-files'

/** Extract the set of `href`s already declared as modulepreload in the template. */
export function parseExistingModulePreloads(templateHtml: string): Set<string> {
  const set = new Set<string>()
  const linkRe = /<link\b[^>]*\brel=["']modulepreload["'][^>]*>/gi
  const matches = templateHtml.match(linkRe)
  if (!matches) return set
  for (const tag of matches) {
    const href = tag.match(/\bhref=["']([^"']+)["']/i)
    if (href?.[1]) set.add(href[1])
  }

  return set
}

/**
 * Compute the per-route modulepreload hrefs for a rendered path: the static
 * chunk closure of every matched route module, as addresses, minus the hrefs
 * the template's entry graph already preloads (the browser would dedup, but
 * not re-emitting keeps the head lean). Deterministically sorted.
 */
export function computeRoutePreloadHrefs(args: {
  manifest: ViteManifest
  routeModules: readonly string[]
  root: string
  address: FileAddress
  alreadyPreloaded: ReadonlySet<string>
  relativeFn: (from: string, to: string) => string
}): string[] {
  const { manifest, routeModules, root, address, alreadyPreloaded, relativeFn } = args
  const keys: string[] = []
  for (const mod of routeModules) {
    const key = resolveManifestKey(manifest, mod, root, relativeFn)
    if (key) keys.push(key)
  }

  return computeKeysPreloadHrefs(manifest, keys, address, alreadyPreloaded)
}

/**
 * The set of hrefs the ENTRY chunk's static graph already loads. Per-route
 * preloads subtract this so they emit only the route's *delta* — not the entry
 * + shared chunks the template's `<script type=module>` + Vite's own
 * modulepreloads already cover. (Real manifests list `index.html` — the entry
 * key — inside each route's `imports`, so without this subtraction every route
 * would re-declare the whole entry graph.)
 */
export function computeEntryHrefs(manifest: ViteManifest, address: FileAddress): Set<string> {
  const entryKey = entryKeyOf(manifest)

  return new Set(entryKey === undefined ? [] : staticFiles(manifest, [entryKey]).js.map(address))
}

/** The addresses of the static closure of `keys`, minus `alreadyPreloaded`. Sorted. */
export function computeKeysPreloadHrefs(
  manifest: ViteManifest,
  keys: readonly string[],
  address: FileAddress,
  alreadyPreloaded: ReadonlySet<string>,
): string[] {
  return staticFiles(manifest, keys)
    .js.map(address)
    .filter((href) => !alreadyPreloaded.has(href))
    .sort()
}

/** Render `<link rel="modulepreload" … crossorigin>` tags for the hrefs. */
export function renderModulePreloadLinks(hrefs: readonly string[]): string {
  return hrefs
    .map((href) => `<link rel="modulepreload" href="${href}" crossorigin>`)
    .join('\n')
}

/**
 * The client-start preload sets for server-rendered pages (#4371): the hrefs
 * an SSG page of each kind adds (see `computeClientStartKeys`), computed once
 * per build from the client manifest and the built template, so a page the
 * server renders per request preloads exactly what the same page prerendered
 * would. Empty sets when the entry is not lazy (`startClient`'s app is in the
 * entry's static graph, which the template already preloads).
 */
export function computeClientStartPreload(
  manifest: ViteManifest,
  templateHtml: string,
  address: FileAddress,
): { app: string[]; islands: string[] } {
  const already = new Set([...computeEntryHrefs(manifest, address), ...parseExistingModulePreloads(templateHtml)])
  const keys = computeClientStartKeys(manifest)

  return {
    app: computeKeysPreloadHrefs(manifest, keys.app, address, already),
    islands: computeKeysPreloadHrefs(manifest, keys.islands, address, already),
  }
}
