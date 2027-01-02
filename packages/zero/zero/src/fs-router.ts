import { invalidRevalidateError } from './revalidate-literal'
import {
  filePathToUrlPath,
  isApiRoute,
  readRevalidateExport,
  type RevalidateExport,
  ROUTE_EXTENSIONS,
  stripRouteExtension,
} from '@pyreon/compiler/fs-route-convention'
import { readFileSync } from 'node:fs'
import { parseSync } from 'oxc-parser'
import { dirname, join } from 'node:path'
import type { FileRoute, RenderMode, RouteFileExports } from './types'
import { jsStringLiteral } from './codegen-literal'
import type { AstNode } from './module-ast'
import { ROUTE_EXPORT_NAMES, type RouteExportName } from './route-exports'
import { ROUTE_GATE_TAG, routeGateId } from './route-gate'
import { matchRouteRule, matchRouteRules } from './route-modes'

// `filePathToUrlPath` + `ROUTE_EXTENSIONS` are the fs-route CONVENTION —
// single-sourced from `@pyreon/compiler/fs-route-convention` (a pure,
// dependency-free subpath; it does NOT pull the compiler barrel / TypeScript
// API) so this router and the project scanner (`@pyreon/compiler`
// `generateContext`) can never drift. The body over there is a
// byte-behavior-identical port of the function that lived here; this file's
// tests keep running against the re-export and
// `fs-route-convention-parity.test.ts` asserts IDENTITY. Do NOT reintroduce
// a local copy.
export { filePathToUrlPath }

/**
 * Return type of a route file's `getStaticPaths()` export. Each entry
 * supplies one set of concrete values for the route's dynamic segments;
 * the SSG plugin expands the route's URL pattern with these params and
 * renders one HTML file per entry.
 *
 * @example
 * ```tsx
 * // src/routes/posts/[id].tsx
 * import type { GetStaticPaths } from '@pyreon/zero/server'
 *
 * export const getStaticPaths: GetStaticPaths<{ id: string }> = async () => {
 *   const posts = await fetch('https://api.example.com/posts').then(r => r.json())
 *   return posts.map((p) => ({ params: { id: p.slug } }))
 * }
 *
 * export default function Post() { ... }
 * ```
 *
 * For catch-all routes (`/blog/[...slug].tsx`), pass the full path through
 * the catch-all param: `{ params: { slug: 'a/b' } }` → `/blog/a/b`.
 */
export type GetStaticPaths<
  TParams extends Record<string, string> = Record<string, string>,
> = () =>
  | Array<{ params: TParams }>
  | Promise<Array<{ params: TParams }>>

// ─── File-system route conventions ──────────────────────────────────────────
//
// src/routes/
//   _layout.tsx          → layout for all routes
//   index.tsx            → /
//   about.tsx            → /about
//   users/
//     _layout.tsx        → layout for /users/*
//     _loading.tsx       → loading fallback for /users/*
//     _error.tsx         → error boundary for /users/*
//     index.tsx          → /users
//     [id].tsx           → /users/:id
//     [id]/
//       settings.tsx     → /users/:id/settings
//   blog/
//     [...slug].tsx      → /blog/* (catch-all)
//
// Conventions:
//   [param]     → dynamic segment  → :param
//   [...param]  → catch-all        → :param*
//   _layout     → layout wrapper — must use <RouterView /> to render child routes
//                 (props.children is NOT passed — the router handles nesting)
//   _error      → error component
//   _loading    → loading component
//   _404        → not-found component (renders on 404)
//   _not-found  → alias for _404
//   (group)     → route group (directory ignored in URL)

/**
 * `export const prefetchLoader = true` → `prefetchLoader: true` on the route
 * record (the router's opt-in for a link prefetch to run this route's
 * `loader`). Inlined as a literal, never read from the module: a prefetch
 * reads it before a lazy page's module has loaded. A value that is not a
 * `true` / `false` literal fails the build: guessing would either run a
 * loader nobody opted in or silently drop an opt-in.
 */
function emitPrefetchLoader(exp: RouteFileExports, filePath: string, props: string[], indent: string): void {
  if (exp.prefetchLoader === undefined || exp.prefetchLoader === false) return
  if (exp.prefetchLoader === 'invalid') {
    throw new Error(
      `[Pyreon] "${filePath}": \`prefetchLoader\` must be the literal \`true\` or \`false\` (\`export const prefetchLoader = true\`): the route record is built without running the module.`,
    )
  }
  props.push(`${indent}prefetchLoader: true`)
}

/**
 * The `prefetchLoader` export's value, from its literal source text. It must be
 * a `true` / `false` literal: the route record is built without loading a lazy
 * page's module, and a prefetch reads the flag before that module exists.
 * Anything else is `'invalid'`, which the generator rejects.
 */
function prefetchLoaderExport(
  exported: boolean,
  literal: () => string | undefined,
): { prefetchLoader?: boolean | 'invalid' } {
  if (!exported) return {}
  const source = literal()
  if (source === 'true') return { prefetchLoader: true }
  if (source === 'false') return { prefetchLoader: false }

  return { prefetchLoader: 'invalid' }
}

type StaticExports = ReturnType<typeof parseSync>['module']['staticExports']

/** The specifiers of `export * from '…'` (not of `export type *` and `export * as name`). */
function starExportFields(staticExports: StaticExports): Pick<RouteFileExports, 'starExports'> {
  const starExports = staticExports
    .flatMap((stmt) => stmt.entries)
    .filter((entry) => !entry.isType && entry.importName.kind === 'AllButDefault')
    .flatMap((entry) => entry.moduleRequest?.value ?? [])

  return starExports.length > 0 ? { starExports } : {}
}

/** `{ uncheckedSearch }` for a route file whose check of the address does not run: the scan refuses it. */
function uncheckedSearchField(staticExports: StaticExports, source: string, filename: string, lang: ReturnType<typeof routeLang>): Pick<RouteFileExports, 'uncheckedSearch'> {
  const entries = staticExports.flatMap((stmt) => stmt.entries).filter((entry) => !entry.isType)
  if (entries.some((entry) => entry.exportName.name === 'validateSearch')) return { uncheckedSearch: 'validateSearch' }
  const local = entries.find((entry) => entry.exportName.name === 'search')?.localName.name

  return local && isFunctionOf(source, filename, lang, local) ? { uncheckedSearch: 'search' } : {}
}

/** Is `name` a function at the top level of the file: declared, or a constant with one as its value? */
function isFunctionOf(source: string, filename: string, lang: ReturnType<typeof routeLang>, name: string): boolean {
  const body = parseSync(filename, source, { sourceType: 'module', lang }).program.body as unknown as AstNode[]
  const isFunction = (node: AstNode | null | undefined): boolean =>
    node != null && (TS_WRAPPERS.has(node.type) ? isFunction(node.expression as AstNode) : /^(Arrow)?Function(Expression|Declaration)$/.test(node.type))
  const isNamed = (node: AstNode): boolean => (node.id as AstNode | null)?.name === name

  return body
    .map((stmt) => (stmt.type === 'ExportNamedDeclaration' && stmt.declaration ? (stmt.declaration as AstNode) : stmt))
    .some((node) =>
      node.type === 'VariableDeclaration'
        ? (node.declarations as AstNode[]).some((d) => isNamed(d) && isFunction(d.init as AstNode | null))
        : isFunction(node) && isNamed(node),
    )
}

/**
 * Detect which optional metadata exports a route file source declares.
 *
 * Parses the file with `oxc-parser` and reads the top-level `export`
 * statements off the AST. This replaced a hand-rolled character scanner
 * that treated every quote as a string opener: an apostrophe in JSX text
 * (`<p>Don't miss</p>`) or a quote inside a regex literal (`/'/g`)
 * desynchronised it and hid every export that followed — a route's
 * `loader`/`renderMode`/`middleware` silently stopped existing. JSX text,
 * regex literals and template literals are exactly the grammar a
 * character scanner cannot model without being a parser, so it is one.
 *
 * Recognizes every ESM named-export form:
 *   • `export const | let | var NAME = …` (incl. destructuring)
 *   • `export function NAME(…)` / `export async function NAME(…)`
 *   • `export class NAME`
 *   • `export { NAME }`, `export { local as NAME }`, `export { NAME } from '…'`
 *   • `export * as NAME from '…'`
 * `export * from '…'` names nothing: its specifier is recorded for
 * `warnStarExports`.
 *
 * Type-only exports (`export type`, `export { type X }`, `export declare`)
 * are ignored — they have no runtime value.
 *
 * `filename` only selects the parser dialect (`.ts` keeps `<T>x` casts
 * legal; everything else parses as TSX/JSX). Defaults to TSX.
 */
export function detectRouteExports(source: string, filename = 'route.tsx'): RouteFileExports {
  const found = new Set<RouteExportName>()
  // The statement text that declares each found export — re-parsed on
  // its own below when a literal initializer is wanted.
  const declaringStatement = new Map<RouteExportName, string>()
  const lang = routeLang(filename)

  let staticExports: StaticExports
  try {
    // Read the parser's ESM MODULE RECORD rather than the AST: the record
    // is a flat list of export entries (type-only ones flagged `isType`),
    // and skipping the full AST deserialisation halves the per-file cost.
    staticExports = parseSync(filename, source, { sourceType: 'module', lang }).module
      .staticExports
  } catch {
    // A file the parser cannot even start on is a file Vite will reject
    // with a real diagnostic. Report no exports rather than guessing.
    return { ...EMPTY_EXPORTS, readsRequestAuth: READS_REQUEST_AUTH_RE.test(source) }
  }

  let hasDefault = false
  let hasLayoutExport = false
  for (const stmt of staticExports) {
    for (const entry of stmt.entries) {
      if (entry.isType) continue
      if (entry.exportName.kind === 'Default' || entry.exportName.name === 'default') {
        hasDefault = true
        continue
      }
      if (entry.exportName.kind !== 'Name') continue
      if (entry.exportName.name === 'layout') hasLayoutExport = true
      const name = entry.exportName.name
      if (name === null || !(ROUTE_EXPORT_NAMES as readonly string[]).includes(name)) continue
      found.add(name as RouteExportName)
      // Only a LOCAL declaration (`export const NAME = …`) carries an
      // initializer; `export { NAME }` / re-exports do not.
      if (entry.moduleRequest === null && entry.localName.name === name) {
        declaringStatement.set(name as RouteExportName, source.slice(stmt.start, stmt.end))
      }
    }
  }

  // Capture literal `meta`, `renderMode` and `revalidate` initializers so
  // the route generator can inline them without importing the route module. Only a PURE literal
  // qualifies — anything referencing a free identifier would be a
  // ReferenceError once inlined into the generated routes module, so the
  // generator falls back to a static import instead. TypeScript-only
  // wrappers (`as const`, `satisfies T`, `!`) are removed, at any depth:
  // the generated module is plain JavaScript.
  const literalOf = (name: RouteExportName): string | undefined => {
    const stmt = declaringStatement.get(name)
    return stmt === undefined ? undefined : constInitializerLiteral(stmt, name, lang)
  }
  const metaLiteral = literalOf('meta')
  const renderModeLiteral = literalOf('renderMode')
  // `hydrate` is always inlined (and must be a literal: assertHydrateExports).
  const hydrateLiteral = literalOf('hydrate')
  // `revalidate`: read by the ONE reader shared with the lint rule
  // (`readRevalidateExport`, `@pyreon/compiler`), on the full program so the
  // export-list form (`const revalidate = 60; export { revalidate }`) is
  // known too.
  const revalidateField = found.has('revalidate') ? { revalidate: readRouteRevalidate(source, filename, lang) } : {}
  // A `loader` whose initializer is a pure literal (object / string / number
  // / array) is not callable — the router would throw `loader is not a
  // function` per request. Recorded so the scan can fail naming the file.
  const loaderIsLiteral = found.has('loader') && literalOf('loader') !== undefined
  const gcTimeLiteral = literalOf('gcTime')

  return {
    hasDefault,
    hasLayoutExport,
    ...starExportFields(staticExports),
    ...uncheckedSearchField(staticExports, source, filename, lang),
    ...(loaderIsLiteral ? { loaderIsLiteral: true } : {}),
    ...(gcTimeLiteral !== undefined ? { gcTimeLiteral } : {}),
    ...prefetchLoaderExport(found.has('prefetchLoader'), () => literalOf('prefetchLoader')),
    hasLoader: found.has('loader'),
    hasGuard: found.has('guard'),
    hasMeta: found.has('meta'),
    hasRenderMode: found.has('renderMode'),
    hasHydrate: found.has('hydrate'),
    hasError: found.has('error'),
    hasMiddleware: found.has('middleware'),
    hasAction: found.has('action'),
    hasLoaderKey: found.has('loaderKey'),
    hasGcTime: found.has('gcTime'),
    hasGetStaticPaths: found.has('getStaticPaths'),
    hasRevalidate: found.has('revalidate'),
    hasOg: found.has('og'),
    hasSearch: found.has('search'),
    readsRequestAuth: READS_REQUEST_AUTH_RE.test(source),
    ...(metaLiteral !== undefined ? { metaLiteral } : {}),
    ...(renderModeLiteral !== undefined ? { renderModeLiteral } : {}),
    hydrateLiteral,
    ...revalidateField,
  }
}

/** The route module's `revalidate` export, read from its full program (see `readRevalidateExport`). */
function readRouteRevalidate(source: string, filename: string, lang: 'ts' | 'tsx' | 'jsx'): RevalidateExport {
  try {
    const program = parseSync(filename, source, { sourceType: 'module', lang }).program as unknown as Parameters<typeof readRevalidateExport>[0]

    return readRevalidateExport(program) ?? { status: 'not-literal' }
  } catch {
    return { status: 'not-literal' }
  }
}

/**
 * Auth-state reads that make ISR caching per-user-unsafe. Matches the two
 * auth-bearing header reads (`headers.get('cookie')` / `('authorization')`,
 * any casing — header names are case-insensitive) — the same pair the ISR
 * runtime's `Vary: Cookie | Authorization` refusal keys on. Deliberately
 * NOT any-header-read: `headers.get('accept-language')` etc. would flood
 * the warn with benign reads.
 */
const READS_REQUEST_AUTH_RE = /headers\s*\.\s*get\s*\(\s*['"`](?:cookie|authorization)['"`]\s*\)/i

/** The parser's dialect for a route file: JSX is fine in a `.js` one. */
export function routeLang(filename: string): 'ts' | 'tsx' | 'jsx' {
  if (/\.[mc]?ts$/.test(filename)) return 'ts'
  if (/\.[mc]?jsx?$/.test(filename)) return 'jsx'
  return 'tsx'
}

/**
 * The pure-literal initializer of `export const NAME = …` in `statement`
 * (a single top-level export statement, parsed on its own), or
 * `undefined` for any other shape — `let`/`var`, a function, a
 * destructuring binding, or a non-literal initializer.
 */
function constInitializerLiteral(
  statement: string,
  name: string,
  lang: 'ts' | 'tsx' | 'jsx',
): string | undefined {
  let stmt: AstNode | undefined
  try {
    stmt = parseSync(`stmt.${lang}`, statement, { sourceType: 'module', lang }).program
      .body[0] as unknown as AstNode | undefined
  } catch {
    return undefined
  }
  const decl = stmt?.declaration as AstNode | null | undefined
  if (!decl || decl.type !== 'VariableDeclaration' || decl.kind !== 'const') return undefined
  for (const d of decl.declarations as AstNode[]) {
    const id = d.id as AstNode
    if (id.type === 'Identifier' && id.name === name && d.init) {
      return pureLiteralSource(d.init as AstNode, statement)
    }
  }

  return undefined
}

const TS_WRAPPERS = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'ParenthesizedExpression',
])

/**
 * The JavaScript source of `node` when it is a PURE literal — string,
 * number, boolean, `null`, `undefined`, a negative number, an expression-
 * free template literal, or an object/array composed only of those (plain
 * keys, no spreads, shorthands, methods or computed keys). Returns
 * `undefined` otherwise.
 *
 * TypeScript wrappers are removed wherever they appear, by splicing each
 * wrapper's range with its inner expression's source — so the result is
 * the author's own formatting minus the type syntax.
 */
function pureLiteralSource(node: AstNode, source: string): string | undefined {
  if (TS_WRAPPERS.has(node.type)) return pureLiteralSource(node.expression as AstNode, source)
  const text = (): string => source.slice(node.start, node.end)
  switch (node.type) {
    case 'Literal': {
      const v = node.value
      if (node.regex || node.bigint) return undefined
      return v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
        ? text()
        : undefined
    }
    case 'TemplateLiteral':
      return (node.expressions as AstNode[]).length === 0 ? text() : undefined
    case 'Identifier':
      return node.name === 'undefined' ? 'undefined' : undefined
    case 'UnaryExpression': {
      const arg = node.argument as AstNode
      return node.operator === '-' && arg.type === 'Literal' && typeof arg.value === 'number'
        ? text()
        : undefined
    }
    case 'ArrayExpression': {
      const parts: Array<[AstNode, string]> = []
      for (const el of node.elements as Array<AstNode | null>) {
        if (el === null) continue // hole — valid JS as written
        if (el.type === 'SpreadElement') return undefined
        const inner = pureLiteralSource(el, source)
        if (inner === undefined) return undefined
        parts.push([el, inner])
      }

      return splice(node, parts, source)
    }
    case 'ObjectExpression': {
      const parts: Array<[AstNode, string]> = []
      for (const prop of node.properties as AstNode[]) {
        if (prop.type !== 'Property') return undefined // spread
        if (prop.computed || prop.method || prop.shorthand || prop.kind !== 'init') {
          return undefined
        }
        const key = prop.key as AstNode
        if (key.type !== 'Identifier' && key.type !== 'Literal') return undefined
        const value = prop.value as AstNode
        const inner = pureLiteralSource(value, source)
        if (inner === undefined) return undefined
        parts.push([value, inner])
      }

      return splice(node, parts, source)
    }
    default:
      return undefined
  }
}

/** `node`'s source with each child range replaced by its rewritten text. */
function splice(node: AstNode, parts: Array<[AstNode, string]>, source: string): string {
  let out = ''
  let pos = node.start
  for (const [child, text] of parts) {
    out += source.slice(pos, child.start) + text
    pos = child.end
  }

  return out + source.slice(pos, node.end)
}

/** All-false exports record. Used when source detection fails. */
const _warnedNonLiteralMode = new Set<string>()

const EMPTY_EXPORTS: RouteFileExports = {
  hasLoader: false,
  hasGuard: false,
  hasMeta: false,
  hasRenderMode: false,
  hasError: false,
  hasMiddleware: false,
  hasLoaderKey: false,
  hasGcTime: false,
  hasGetStaticPaths: false,
  hasRevalidate: false,
  readsRequestAuth: false,
}

/**
 * True if a route file declares ANY metadata export.
 * Used by the code generator to decide whether to emit a static
 * `import * as mod` (for metadata access) instead of lazy().
 */
export function hasAnyMetaExport(exports: RouteFileExports): boolean {
  return (
    exports.hasLoader ||
    exports.hasGuard ||
    exports.hasMeta ||
    exports.hasRenderMode ||
    exports.hasError ||
    exports.hasMiddleware ||
    exports.hasLoaderKey ||
    exports.hasGcTime ||
    exports.hasGetStaticPaths
  )
}

/**
 * Parse a set of file paths (relative to routes dir) into FileRoute objects.
 *
 * @param files Array of file paths like ["index.tsx", "users/[id].tsx"]
 * @param defaultMode Default rendering mode from config
 * @param exportsMap Optional map of filePath → detected exports. When
 *   provided, the resulting FileRoute objects carry export info that the
 *   code generator uses to optimize imports (skip metadata namespace
 *   imports for routes that only export `default`).
 */
/**
 * Normalize a filesystem path to forward slashes. Windows `path.relative` /
 * `path.join` produce `\`, which breaks the route TREE (dirPath keys never
 * match `/`-split segments, so nested routes lose their layout) and the
 * generated `import "C:\app\src\routes\a.tsx"` strings (`\a` etc. are
 * JS escapes). Every path is normalized at the scan boundary; Windows and
 * Vite both accept `C:/…`.
 * @internal
 */
export function toPosixPath(p: string): string {
  return p.includes('\\') ? p.replace(/\\/g, '/') : p
}


export function parseFileRoutes(
  files: string[],
  defaultMode: RenderMode = 'ssr',
  exportsMap?: Map<string, RouteFileExports>,
): FileRoute[] {
  return files
    .filter((f) => ROUTE_EXTENSIONS.some((ext) => f.endsWith(ext)))
    .map((rawPath) => {
      const filePath = toPosixPath(rawPath)
      const route = parseFilePath(filePath, defaultMode)
      const exp = exportsMap?.get(filePath) ?? exportsMap?.get(rawPath)

      return exp ? { ...route, exports: exp } : route
    })
    .sort(sortRoutes)
}

/**
 * Is this route file a page? Special files (`_layout`, `_error`, …) and API
 * routes are not. Use it for every list of pages (prerendering, sitemap,
 * llms.txt). Not for middleware: a layout's guards the API routes below it too.
 */
export function isPageRoute(route: FileRoute): boolean {
  return !route.isLayout && !route.isError && !route.isLoading && !route.isNotFound && !isApiRoute(route.filePath)
}

function parseFilePath(filePath: string, defaultMode: RenderMode): FileRoute {
  // Remove extension (shared convention helper — `.tsx` > `.jsx` > `.ts` > `.js`)
  const route = stripRouteExtension(filePath)

  const fileName = getFileName(route)
  const isLayout = fileName === '_layout'
  const isError = fileName === '_error'
  const isLoading = fileName === '_loading'
  const isNotFound = fileName === '_404' || fileName === '_not-found'
  const isCatchAll = route.includes('[...')

  // Directory path — KEEP route-group segments. Groups are URL-invisible
  // (filePathToUrlPath strips them) but they are REAL tree boundaries: a
  // `(app)/_layout.tsx` wraps exactly the group's children. The previous
  // group-stripping here collapsed `(app)/` onto the parent directory, so
  // `(app)/_layout.tsx` landed on the SAME tree node as the root
  // `_layout.tsx` — and `placeRoute`'s `node.layout = route` (last-wins)
  // silently clobbered one of them (same class for `_error` / `_loading` /
  // `_404` in groups, and sibling groups clobbered each other). The group
  // layout rendered NOTHING with no error — RouterView → RouterView → page.
  const parts = route.split('/')
  parts.pop() // remove filename
  const dirPath = parts.join('/')

  // Convert file path to URL pattern
  const urlPath = filePathToUrlPath(route)
  const depth = urlPath === '/' ? 0 : urlPath.split('/').filter(Boolean).length

  return {
    filePath,
    urlPath,
    dirPath,
    depth,
    isLayout,
    isError,
    isLoading,
    isNotFound,
    isCatchAll,
    renderMode: defaultMode,
  }
}

// `filePathToUrlPath` lives in `@pyreon/compiler/fs-route-convention` (see the
// import + re-export at the top of this file).

/** Sort routes: static before dynamic, catch-all last. */
function sortRoutes(a: FileRoute, b: FileRoute): number {
  // Catch-all routes go last
  if (a.isCatchAll !== b.isCatchAll) return a.isCatchAll ? 1 : -1
  // Layouts go first within same depth
  if (a.isLayout !== b.isLayout) return a.isLayout ? -1 : 1
  // Static segments before dynamic
  const aDynamic = a.urlPath.includes(':')
  const bDynamic = b.urlPath.includes(':')
  if (aDynamic !== bDynamic) return aDynamic ? 1 : -1
  // Alphabetical
  return a.urlPath.localeCompare(b.urlPath)
}

function getFileName(filePath: string): string {
  const parts = filePath.split('/')
  return parts[parts.length - 1] ?? ''
}

// ─── Route generation (for Vite plugin) ─────────────────────────────────────

/** Internal tree node for building nested route structures. */
interface RouteNode {
  /** Page routes at this directory level. */
  pages: FileRoute[]
  /** Layout file for this directory (if any). */
  layout?: FileRoute
  /** Error boundary file (if any). */
  error?: FileRoute
  /** Loading fallback file (if any). */
  loading?: FileRoute
  /** Not-found (404) file (if any). */
  notFound?: FileRoute
  /** Child directories. */
  children: Map<string, RouteNode>
}

/**
 * Group flat file routes into a directory tree.
 */
function getOrCreateChild(node: RouteNode, segment: string): RouteNode {
  let child = node.children.get(segment)
  if (!child) {
    child = { pages: [], children: new Map() }
    node.children.set(segment, child)
  }

  return child
}

function resolveNode(root: RouteNode, dirPath: string): RouteNode {
  let node = root
  if (dirPath) {
    for (const segment of dirPath.split('/')) {
      node = getOrCreateChild(node, segment)
    }
  }

  return node
}

/** The directory of a route's file. (`dirPath` also has the locale an expanded route is for.) */
const directoryOf = ({ filePath }: FileRoute): string => filePath.slice(0, filePath.lastIndexOf('/') + 1)

function placeRoute(node: RouteNode, route: FileRoute) {
  // Loud-clobber guard: each special slot is single-occupancy per tree node.
  // A second file landing in the SAME slot means two files are competing for
  // one position (the historical group-layout bug was exactly this — group
  // stripping in dirPath sent `(app)/_layout` onto the root node, silently
  // replacing the root `_layout`). Two such files in one directory stop the
  // build before this (`repeatedSpecialFiles`), so any overwrite here is a
  // route-expansion bug — surface it instead of letting one layout vanish
  // without a trace.
  const warnClobber = (slot: string, prev: FileRoute) => {
    if (process.env.NODE_ENV !== 'production') {
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon] fs-router: two ${slot} files resolved to the same route-tree node — ` +
          `"${route.filePath}" is replacing "${prev.filePath}". ` +
          'One of them will not render. This indicates a route-expansion bug (please report it).',
      )
    }
  }
  if (route.isLayout) {
    if (node.layout) warnClobber('_layout', node.layout)
    node.layout = route
  } else if (route.isError) {
    if (node.error) warnClobber('_error', node.error)
    node.error = route
  } else if (route.isLoading) {
    if (node.loading) warnClobber('_loading', node.loading)
    node.loading = route
  } else if (route.isNotFound) {
    if (node.notFound) warnClobber('_404', node.notFound)
    node.notFound = route
  } else node.pages.push(route)
}

function buildRouteTree(routes: readonly FileRoute[]): RouteNode {
  const root: RouteNode = { pages: [], children: new Map() }
  for (const route of routes) {
    placeRoute(resolveNode(root, route.dirPath), route)
  }

  return root
}

/** The files with a record in the generated routes module, in the order in which the router reads them. */
export function filesOfRecords(routes: readonly FileRoute[]): FileRoute[] {
  const filesIn = ({ layout, pages, children }: RouteNode): FileRoute[] => [...pages, ...[...children.values()].flatMap(filesIn), ...(layout ? [layout] : [])]

  return filesIn(buildRouteTree(routes))
}

/**
 * Generate a virtual module that exports a nested route tree.
 * Wires up layouts as parent routes with children, loaders, guards,
 * error/loading components, middleware, and meta from route module exports.
 */
export interface GenerateRouteModuleOptions {
  /**
   * When true, skip lazy() for route components and use static imports.
   * Use for SSG/prerender mode where all routes are rendered at build time
   * and code splitting provides no benefit at request time.
   */
  staticImports?: boolean
  /**
   * The records of the server: with `serverLoader: mod.serverLoader` (a real
   * function import of the `.server.ts` sibling), `getStaticPaths`, `og` and
   * the ids of the route gates. TRUE for the server's module graph only; the
   * browser's records get the serializable `hasServerLoader: true` marker and
   * never import the sibling module.
   */
  serverLoaders?: boolean
  /**
   * A server answers this app (`hasServer`): the browser's records say which
   * route files have `middleware` (`hasServerMiddleware`), so a click asks it.
   * Default false: without a server nobody would answer.
   */
  asksServer?: boolean
  /**
   * Tag each lazy route with `hmrId: "<absolute path of the route file>"`.
   * Default true. The id has two readers: the dev HMR coordinator in the
   * browser, and the server's modulepreload lookup (which maps a matched
   * route back to its source module). A production CLIENT build has neither,
   * and there the id is a plain string that ships: pass false so the browser
   * bundle does not carry the build machine's directory layout.
   */
  hmrIds?: boolean
}

export function generateRouteModule(
  files: string[],
  routesDir: string,
  options?: GenerateRouteModuleOptions,
): string {
  routesDir = toPosixPath(routesDir)
  // Synchronously read each route file's source and detect its optional
  // metadata exports. This produces the optimal shape every time:
  //   • `lazy(() => import(...))` for routes with no metadata
  //   • Direct `mod.loader`/`.guard`/`.meta` for routes with metadata
  //   • Zero `IMPORT_IS_UNDEFINED` and zero `INEFFECTIVE_DYNAMIC_IMPORT` warnings
  //
  // If a file can't be read (e.g. caller passing synthetic paths), the
  // FileRoute gets EMPTY_EXPORTS — the generator emits the same lazy()
  // shape used for routes that genuinely have no metadata. Callers that
  // need metadata wiring with synthetic paths should use
  // `generateRouteModuleFromRoutes()` directly with explicit exports.
  const exportsMap = new Map<string, RouteFileExports>()
  for (const filePath of files) {
    if (!ROUTE_EXTENSIONS.some((ext) => filePath.endsWith(ext))) continue
    try {
      const source = readFileSync(join(routesDir, filePath), 'utf-8')
      exportsMap.set(filePath, detectRouteExports(source, filePath))
    } catch {
      exportsMap.set(filePath, EMPTY_EXPORTS)
    }
  }

  return generateRouteModuleFromRoutes(
    parseFileRoutes(files, undefined, exportsMap),
    routesDir,
    options,
  )
}

/**
 * Lower-level entry point that accepts pre-parsed FileRoute[] (so callers
 * can attach `.exports` info from source detection). Use this when you've
 * already read the files and want optimal output.
 */
export function generateRouteModuleFromRoutes(
  routes: FileRoute[],
  routesDir: string,
  options?: GenerateRouteModuleOptions,
): string {
  routesDir = toPosixPath(routesDir)
  routes = routes.map((r) =>
    r.filePath.includes('\\') || r.dirPath.includes('\\')
      ? { ...r, filePath: toPosixPath(r.filePath), dirPath: toPosixPath(r.dirPath) }
      : r,
  )
  refuseRouteFiles(repeatedSpecialFiles(routes))
  const tree = buildRouteTree(routes)
  const imports: string[] = []
  let importCounter = 0
  // Set when a record carries the route-gate tag: `clean()` below copies with
  // `for…in`, which skips symbol keys, so it must copy the tag.
  let gateTagged = false
  const gateTag = (filePath: string): string => {
    gateTagged = true

    return `[Symbol.for(${JSON.stringify(ROUTE_GATE_TAG)})]: ${JSON.stringify(routeGateId(filePath))}`
  }
  /** The browser's record of a route file with `middleware`. `client`: also the client that asks. */
  const markMiddleware = (props: string[], indent: string, client: boolean): void => {
    if (emitServerLoaders || options?.asksServer !== true) return
    needsServerData = true
    props.push(`${indent}hasServerMiddleware: true`)
    if (client) props.push(`${indent}serverData: __serverData`)
  }
  const useStaticOnly = options?.staticImports ?? false
  // Phase 5 — server loaders. SSR builds import the `.server.ts` sibling
  // and put the FUNCTION on the record; client builds emit only the
  // serializable `hasServerLoader: true` marker, so the sibling module is
  // structurally unreachable from the client bundle (the exclusion
  // guarantee is the import graph itself, not a strip transform).
  const emitServerLoaders = options?.serverLoaders ?? false
  const emitHmrIds = options?.hmrIds ?? true

  // A route module's top-level code is startup code even when the first
  // request that reaches the route is what loads it (a guard or loader runs
  // BEFORE the lazy component, and on Node a module first imported during a
  // request evaluates in that request's async context). So in the SERVER
  // graph every dynamic import of a route module loads outside the request
  // (`__PYREON_LOAD_OUTSIDE_REQUEST__`, published by @pyreon/runtime-server),
  // while the guard / loader CALL stays in it. The import stays a literal
  // `import("…")`, so chunking is unchanged; the client graph emits the plain
  // import (no bytes).
  let needsLoadOutside = false
  const dynImport = (fullPath: string): string => {
    if (!emitServerLoaders) return `import(${jsStringLiteral(fullPath)})`
    needsLoadOutside = true

    return `__pyreonLoadOutside(() => import(${jsStringLiteral(fullPath)}))`
  }

  // Track whether we need lazy() at all (omitted in static-only mode and
  // when there are no routes that use it).
  let needsLazyImport = false
  // Set when a lazy page, or a module imported statically, exports `search`.
  let needsLazySearch = false
  let needsSearch = false
  /** The file for the texts of development; a production build folds it away. */
  const inText = (file: string): string => `process.env.NODE_ENV !== "production" && ${jsStringLiteral(file)}`
  /** Many things are called `search`: the router takes only what `defineSearch` made. */
  const exportedSearch = (ref: string, file: string): string => {
    needsSearch = true

    return `__exportedSearch(${ref}, ${inText(file)})`
  }
  // Set when a client record fetches server-loader data (`serverData()`).
  let needsServerData = false
  // Set when a lazy page exports its own `error` page (`_errorPage`).
  let needsErrorPage = false

  function nextImport(filePath: string, exportName = 'default'): string {
    const name = `_${importCounter++}`
    const fullPath = `${routesDir}/${filePath}`
    if (exportName === 'default') {
      imports.push(`import ${name} from ${jsStringLiteral(fullPath)}`)
    } else {
      imports.push(`import { ${exportName} as ${name} } from ${jsStringLiteral(fullPath)}`)
    }

    return name
  }

  function nextModuleImport(filePath: string): string {
    const name = `_m${importCounter++}`
    const fullPath = `${routesDir}/${filePath}`
    imports.push(`import * as ${name} from ${jsStringLiteral(fullPath)}`)

    return name
  }

  function nextLazy(
    filePath: string,
    loadingName?: string,
    errorName?: string,
    loaderExpr?: string,
  ): string {
    const name = `_${importCounter++}`
    const fullPath = `${routesDir}/${filePath}`
    needsLazyImport = true
    const opts: string[] = []
    if (loadingName) opts.push(`loading: ${loadingName}`)
    if (errorName) opts.push(`error: ${errorName}`)
    // `hmrId` lets `@pyreon/router`'s dev HMR coordinator map a
    // hot-updated module back to its route record(s) for an in-place
    // component swap (no page reload, signals preserved), and lets the
    // server map a matched route to its source module for modulepreload.
    // It is an ABSOLUTE path in a plain string, which no bundler rewrites,
    // so a production client build omits it (`hmrIds: false`).
    if (emitHmrIds) opts.push(`hmrId: ${jsStringLiteral(fullPath)}`)
    const optsStr = opts.length > 0 ? `, { ${opts.join(', ')} }` : ''
    // jsStringLiteral for safe-embed — matches the `hmrId` line above.
    imports.push(
      `const ${name} = lazy(${loaderExpr ?? `() => ${dynImport(fullPath)}`}${optsStr})`,
    )

    return name
  }

  /**
   * Emit a `meta: { ... }` prop using the literal initializers captured
   * from the route file source. Either or both of `metaLiteral` and
   * `renderModeLiteral` may be present; the result is always a single
   * inline object literal.
   */
  function emitInlineMeta(exp: RouteFileExports, props: string[], indent: string): void {
    if (!exp.hasMeta && !exp.hasRenderMode) return
    const parts: string[] = []
    if (exp.hasMeta && exp.metaLiteral !== undefined) {
      parts.push(`...(${exp.metaLiteral})`)
    }
    if (exp.hasRenderMode && exp.renderModeLiteral !== undefined) {
      parts.push(`renderMode: ${exp.renderModeLiteral}`)
    }
    if (parts.length > 0) {
      props.push(`${indent}  meta: { ${parts.join(', ')} }`)
    }
  }

  /**
   * A COMPUTED `renderMode` (`renderMode: isProd ? 'ssg' : 'ssr'`, a const
   * reference, a function call) still resolves at runtime via the namespace-
   * import fallback — but it can't be inlined (the whole route module joins
   * the eager graph, defeating per-route code splitting) and the FILE-LEVEL
   * mode surfaces (build mode table, dev banner, SSG completeness warning)
   * can't see it. Historically this fallback was completely silent.
   */
  function warnNonLiteralRenderMode(filePath: string, exp: RouteFileExports): void {
    if (!exp.hasRenderMode || exp.renderModeLiteral !== undefined) return
    if (_warnedNonLiteralMode.has(filePath)) return
    _warnedNonLiteralMode.add(filePath)
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] Route "${filePath}" exports a COMPUTED renderMode. It still works at runtime, `
        + `but it cannot be inlined (larger route chunk) and build-time mode surfaces (mode table, `
        + `dev banner, SSG completeness checks) cannot see it. Keep it a plain string literal: `
        + `export const renderMode = 'ssg'`,
    )
  }

  /**
   * `export const hydrate` (#4371) lands on the record as `meta.hydrate`, always
   * as an inlined literal (assertHydrateExports rejects anything else), so it
   * never costs a route its code splitting. Merged into a `meta` prop another
   * export already produced, or added as its own.
   */
  function addHydrateMeta(exp: RouteFileExports, props: string[], prefix: string): void {
    if (exp.hydrateLiteral === undefined) return
    const part = `hydrate: ${exp.hydrateLiteral}`
    const at = props.findIndex((p) => p.startsWith(`${prefix}meta: { `))
    if (at === -1) props.push(`${prefix}meta: { ${part} }`)
    else props[at] = (props[at] as string).replace(/ \}$/, `, ${part} }`)
  }

  /**
   * `export const revalidate = N | false` as `meta.revalidate`, so the
   * runtime ISR cache uses the route's own window instead of only the app's
   * `isr.revalidate`: `N` seconds (`0` = never cached), `false` = cached
   * until explicitly revalidated. Same merge as `addHydrateMeta`. Anything
   * else (a computed value, a string, a negative number) is a `[Pyreon]`
   * build error naming the route.
   */
  function addRevalidateMeta(exp: RouteFileExports, props: string[], prefix: string, filePath: string): void {
    if (!exp.hasRevalidate) return
    const result = exp.revalidate ?? { status: 'not-literal' as const }
    if (result.status !== 'value') throw invalidRevalidateError(filePath, result)
    const part = `revalidate: ${String(result.value)}`
    const at = props.findIndex((p) => p.startsWith(`${prefix}meta: { `))
    if (at === -1) props.push(`${prefix}meta: { ${part} }`)
    else props[at] = (props[at] as string).replace(/ \}$/, `, ${part} }`)
  }

  function generatePageRoute(
    page: FileRoute,
    indent: string,
    loadingName: string | undefined,
    errorName: string | undefined,
    notFoundProps: readonly string[],
  ): string {
    const exp = page.exports ?? EMPTY_EXPORTS
    const props: string[] = [`${indent}  path: ${JSON.stringify(page.urlPath)}`]
    const hasMeta = hasAnyMetaExport(exp)
    // The build enumerates the paths from the server's records; the browser's
    // copy of the file has no such export.
    const hasStaticPaths = exp.hasGetStaticPaths && emitServerLoaders
    warnNonLiteralRenderMode(page.filePath, exp)
    // The route module's namespace when this record imports it STATICALLY
    // anyway (static mode, or the non-literal-meta fallback).
    let eagerMod: string | undefined

    if (useStaticOnly) {
      // SSG / static mode: bundle everything synchronously, no lazy().
      if (hasMeta) {
        // Single namespace import covers component AND metadata.
        const mod = nextModuleImport(page.filePath)
        eagerMod = mod
        props.push(`${indent}  component: ${mod}.default`)
        if (exp.hasLoader) props.push(`${indent}  loader: ${mod}.loader`)
        emitPrefetchLoader(exp, page.filePath, props, `${indent}  `)
        if (exp.hasGuard) props.push(`${indent}  beforeEnter: ${mod}.guard`)
        if (exp.hasLoaderKey) props.push(`${indent}  loaderKey: ${mod}.loaderKey`)
        if (exp.hasGcTime) props.push(`${indent}  gcTime: ${mod}.gcTime`)
        if (hasStaticPaths) props.push(`${indent}  getStaticPaths: ${mod}.getStaticPaths`)
        if (exp.hasMeta || exp.hasRenderMode) {
          const metaParts: string[] = []
          if (exp.hasMeta) metaParts.push(`...${mod}.meta`)
          if (exp.hasRenderMode) metaParts.push(`renderMode: ${mod}.renderMode`)
          props.push(`${indent}  meta: { ${metaParts.join(', ')} }`)
        }
        // A page's OWN `error` export applies with or without a directory
        // `_error.tsx`; the directory one is only the fallback.
        if (errorName || exp.hasError) {
          const errorRef = exp.hasError
            ? errorName ? `${mod}.error || ${errorName}` : `${mod}.error`
            : errorName
          props.push(`${indent}  errorComponent: ${errorRef}`)
        }
      } else {
        // No metadata — single static default import.
        const comp = nextImport(page.filePath, 'default')
        props.push(`${indent}  component: ${comp}`)
        if (errorName) props.push(`${indent}  errorComponent: ${errorName}`)
      }
    } else {
      // SSR/SPA mode: prefer lazy() for code splitting wherever possible.
      //
      // Three cases, in order of preference:
      //   1. metaLiteral / renderModeLiteral are extracted AND there's
      //      no loader/guard/error/middleware → fully lazy. Component
      //      is `lazy()`'d, metadata is inlined as a literal in the
      //      generated module. The route file's entire dependency
      //      graph chunks separately.
      //   2. metaLiteral / renderModeLiteral are extracted but a
      //      function-shaped export (loader/guard/error/middleware)
      //      is also present → mixed: component still lazy, metadata
      //      inlined, function exports come from a static `import * as`.
      //      The static import shares the chunk with the lazy chunk
      //      via Rolldown's deduplication.
      //   3. No literal extraction succeeded → fall back to the previous
      //      pessimistic shape: single namespace import covering both
      //      component and metadata.
      const inlineableMeta =
        (!exp.hasMeta || exp.metaLiteral !== undefined) &&
        (!exp.hasRenderMode || exp.renderModeLiteral !== undefined)
      // getStaticPaths is a build-time export consumed by the SSG plugin's
      // path-resolution phase. Like loader/guard/error, it can't be inlined
      // as a literal — we need the actual function reference. Force the
      // generator into the mixed branch (case 2) when present so a namespace
      // import is emitted and `mod.getStaticPaths` lands on the route record.
      const needsFunctionExports =
        exp.hasLoader || exp.hasGuard || exp.hasError || hasStaticPaths

      if (hasMeta && inlineableMeta && !needsFunctionExports) {
        // Optimal path — component lazy, metadata inlined.
        const comp = nextLazy(page.filePath, loadingName, errorName)
        props.push(`${indent}  component: ${comp}`)
        emitInlineMeta(exp, props, indent)
        if (errorName) props.push(`${indent}  errorComponent: ${errorName}`)
      } else if (hasMeta && inlineableMeta) {
        // Mixed — metadata is inlinable but the route also exports
        // function-shaped values (loader/guard/error). Wrap them as
        // lazy thunks so the route file's full dependency tree stays
        // out of the main bundle: each thunk calls the same dynamic
        // import as the lazy() component, and Rolldown deduplicates
        // them into one chunk. Inlining the literal metadata is what
        // makes this safe — without it, the meta access would force
        // a static import that would collide with the dynamic one.
        const fullPath = `${routesDir}/${page.filePath}`
        // `loaderKey` is read SYNCHRONOUSLY by the router's cache check, so it
        // cannot be a dynamic import — and a static `import * as` next to the
        // lazy component pulls the whole route into the main chunk (lost code
        // splitting + INEFFECTIVE_DYNAMIC_IMPORT). Instead every dynamic
        // import of this route goes through ONE loader that records the
        // module in a cell; `loaderKey` delegates to the cell once loaded.
        // Before the first load (a first client-side navigation — SSR and
        // `startClient` preload the component first) it returns a key that
        // never matches, so that one load is simply not cached. It can never
        // serve data under a wrong key.
        let modLoader: string | undefined
        let modCell: string | undefined
        if (exp.hasLoaderKey) {
          const n = importCounter++
          modCell = `_mc${n}`
          modLoader = `_ml${n}`
          imports.push(`let ${modCell}, ${modCell}_pending = 0`)
          imports.push(
            `const ${modLoader} = () => ${dynImport(fullPath)}.then((m) => (${modCell} = m))`,
          )
        }
        const dyn = modLoader ? `${modLoader}()` : dynImport(fullPath)
        const comp = nextLazy(page.filePath, loadingName, errorName, modLoader)
        props.push(`${indent}  component: ${comp}`)
        if (exp.hasLoader) {
          props.push(
            `${indent}  loader: (ctx) => ${dyn}.then((m) => m.loader(ctx))`,
          )
        }
        emitPrefetchLoader(exp, page.filePath, props, `${indent}  `)
        if (exp.hasGuard) {
          props.push(
            `${indent}  beforeEnter: (to, from) => ${dyn}.then((m) => m.guard(to, from))`,
          )
        }
        if (modCell) {
          props.push(
            `${indent}  loaderKey: (ctx) => ${modCell} ? ${modCell}.loaderKey(ctx) : "\\0pyreon:loader-key-pending:" + (++${modCell}_pending)`,
          )
        }
        if (exp.hasGcTime) {
          if (exp.gcTimeLiteral !== undefined) {
            props.push(`${indent}  gcTime: ${exp.gcTimeLiteral}`)
          } else {
            const mod = nextModuleImport(page.filePath)
            props.push(`${indent}  gcTime: ${mod}.gcTime`)
          }
        }
        if (hasStaticPaths) {
          // getStaticPaths runs at SSG build time and is AWAITED there, so a
          // thunk over the same dynamic import as the lazy component works.
          // A static namespace import here (the previous shape) pulled the
          // whole route module into the main chunk — the route lost code
          // splitting and every fresh build printed INEFFECTIVE_DYNAMIC_IMPORT.
          props.push(
            `${indent}  getStaticPaths: (...args) => ${dynImport(fullPath)}.then((m) => m.getStaticPaths(...args))`,
          )
        }
        emitInlineMeta(exp, props, indent)
        if (errorName || exp.hasError) {
          // The page's own `error` export is code-split with the page: an
          // error-page COMPONENT whose chunk loads when it is first shown (a
          // server render waits for it). A router `lazy()` descriptor is a
          // route-component shape only; as an `errorComponent` it rendered as
          // an element whose tag was the descriptor.
          const errorRef = exp.hasError ? `__errorPage(() => ${dynImport(fullPath)})` : errorName
          if (exp.hasError) needsErrorPage = true
          props.push(`${indent}  errorComponent: ${errorRef}`)
        }
      } else if (hasMeta) {
        // Fallback — metadata couldn't be extracted as a literal (e.g.
        // computed values, references to other declarations). Fall
        // back to the pessimistic single-namespace-import shape.
        const mod = nextModuleImport(page.filePath)
        eagerMod = mod
        props.push(`${indent}  component: ${mod}.default`)
        if (exp.hasLoader) props.push(`${indent}  loader: ${mod}.loader`)
        emitPrefetchLoader(exp, page.filePath, props, `${indent}  `)
        if (exp.hasGuard) props.push(`${indent}  beforeEnter: ${mod}.guard`)
        if (exp.hasLoaderKey) props.push(`${indent}  loaderKey: ${mod}.loaderKey`)
        if (exp.hasGcTime) props.push(`${indent}  gcTime: ${mod}.gcTime`)
        if (hasStaticPaths) props.push(`${indent}  getStaticPaths: ${mod}.getStaticPaths`)
        if (exp.hasMeta || exp.hasRenderMode) {
          const metaParts: string[] = []
          if (exp.hasMeta) metaParts.push(`...${mod}.meta`)
          if (exp.hasRenderMode) metaParts.push(`renderMode: ${mod}.renderMode`)
          props.push(`${indent}  meta: { ${metaParts.join(', ')} }`)
        }
        // A page's OWN `error` export applies with or without a directory
        // `_error.tsx`; the directory one is only the fallback.
        if (errorName || exp.hasError) {
          const errorRef = exp.hasError
            ? errorName ? `${mod}.error || ${errorName}` : `${mod}.error`
            : errorName
          props.push(`${indent}  errorComponent: ${errorRef}`)
        }
      } else {
        // No metadata at all — pure lazy() for code splitting.
        const comp = nextLazy(page.filePath, loadingName, errorName)
        props.push(`${indent}  component: ${comp}`)
        if (errorName) props.push(`${indent}  errorComponent: ${errorName}`)
      }
    }

    addHydrateMeta(exp, props, `${indent}  `)
    addRevalidateMeta(exp, props, `${indent}  `, page.filePath)

    // `search` (#5085): from the namespace this record already imports
    // eagerly; else a LAZY resolver over the page's own dynamic import, which
    // the router loads in the async part of a navigation (and in
    // `preloadComponents` / `RouterView` / prefetch) before anything reads the
    // validated search. The page keeps its own chunk and the entry gains only
    // the resolver.
    if (exp.hasSearch) {
      if (eagerMod) props.push(`${indent}  search: ${exportedSearch(`${eagerMod}.search`, page.filePath)}`)
      else if (useStaticOnly) props.push(`${indent}  search: ${exportedSearch(nextImport(page.filePath, 'search'), page.filePath)}`)
      else {
        needsLazySearch = true
        props.push(`${indent}  search: __lazySearch(() => ${dynImport(`${routesDir}/${page.filePath}`)}, ${inText(page.filePath)})`)
      }
    }

    props.push(...notFoundProps.map((prop) => `${indent}  ${prop}`))

    // Route OG images — `export const og` is referenced ONLY from the
    // server module graph (SSG sub-build + SSR bundle), as a lazy getter so
    // it never pulls the route module eagerly and never reaches the client.
    if (exp.hasOg && emitServerLoaders) {
      props.push(`${indent}  og: () => ${dynImport(`${routesDir}/${page.filePath}`)}.then((m) => m.og)`)
    }

    // Phase 5 — server loaders (uniform across every emission branch).
    if (exp.serverLoaderFile) {
      props.push(`${indent}  hasServerLoader: true`)
      if (emitServerLoaders) {
        const sMod = nextModuleImport(exp.serverLoaderFile)
        props.push(`${indent}  serverLoader: ${sMod}.serverLoader`)
      } else {
        // The client fetches it from the data endpoint through
        // `serverData()`, a separate value: an app without server loaders
        // never imports it (#5084).
        needsServerData = true
        props.push(`${indent}  serverData: __serverData`)
      }
    }
    if (exp.hasMiddleware) markMiddleware(props, `${indent}  `, !exp.serverLoaderFile)

    // The page's route-middleware entries (`generateMiddlewareModule`) are
    // decided by the record the router resolves, as a layout's are. Read only
    // by the server's request gate, so the client's module does not carry it.
    if ((exp.hasMiddleware || exp.hasAction) && emitServerLoaders) props.push(`${indent}  ${gateTag(page.filePath)}`)

    return `${indent}{\n${props.join(',\n')}\n${indent}}`
  }

  function wrapWithLayout(
    node: RouteNode,
    children: string[],
    indent: string,
    errorName: string | undefined,
    notFoundProps: readonly string[],
  ): string {
    const layout = node.layout as FileRoute
    const exp = layout.exports ?? EMPTY_EXPORTS
    const hasMeta = hasAnyMetaExport(exp)

    // Decide between two import shapes:
    //   • Layout HAS metadata exports → single `import * as mod` for both
    //     the layout component (mod.layout) AND metadata. One import.
    //   • Layout has NO metadata → just `import { layout as _N }`. One import.
    let layoutComp: string
    let layoutMod: string | undefined

    if (hasMeta) {
      // Single namespace import covers both component and metadata.
      layoutMod = nextModuleImport(layout.filePath)
      layoutComp = `${layoutMod}.layout`
    } else {
      // No metadata — named `layout` import is enough.
      layoutComp = nextImport(layout.filePath, 'layout')
    }

    const props: string[] = [
      `${indent}path: ${JSON.stringify(layout.urlPath)}`,
      `${indent}component: ${layoutComp}`,
    ]
    if (exp.hasMiddleware) {
      props.push(`${indent}${gateTag(layout.filePath)}`)
      markMiddleware(props, indent, true)
    }

    emitPrefetchLoader(exp, layout.filePath, props, indent)
    if (layoutMod !== undefined) {
      if (exp.hasLoader) props.push(`${indent}loader: ${layoutMod}.loader`)
      if (exp.hasGuard) props.push(`${indent}beforeEnter: ${layoutMod}.guard`)
      if (exp.hasLoaderKey) props.push(`${indent}loaderKey: ${layoutMod}.loaderKey`)
      if (exp.hasGcTime) props.push(`${indent}gcTime: ${layoutMod}.gcTime`)
      if (exp.hasMeta || exp.hasRenderMode) {
        const metaParts: string[] = []
        if (exp.hasMeta) metaParts.push(`...${layoutMod}.meta`)
        if (exp.hasRenderMode) metaParts.push(`renderMode: ${layoutMod}.renderMode`)
        props.push(`${indent}meta: { ${metaParts.join(', ')} }`)
      }
    }

    addHydrateMeta(exp, props, indent)
    addRevalidateMeta(exp, props, indent, layout.filePath)

    // A layout module is imported statically, so its `search` is not a lazy one.
    if (exp.hasSearch) {
      props.push(`${indent}search: ${exportedSearch(layoutMod ? `${layoutMod}.search` : nextImport(layout.filePath, 'search'), layout.filePath)}`)
    }

    if (errorName) {
      props.push(`${indent}errorComponent: ${errorName}`)
    }
    props.push(...notFoundProps.map((prop) => `${indent}${prop}`))
    // Its own address is a page only when a child has it (`index.tsx`).
    props.push(`${indent}layout: true`)
    // Also without any: that is how a layout differs from a page.
    props.push(children.length > 0 ? `${indent}children: [\n${children.join(',\n')}\n${indent}]` : `${indent}children: []`)

    return `${indent}{\n${props.map((p) => `  ${p}`).join(',\n')}\n${indent}}`
  }

  /**
   * The not-found page of a directory, with the `meta` and `hydrate` of its file. Its layout carries it, or each page
   * of a directory without one. The router shows that second kind outside every layout, so it states the `hydrate`
   * that the file has from a layout above.
   */
  function notFoundPropsOf(node: RouteNode, hydrateAbove: string | undefined): string[] {
    if (!node.notFound) return []
    const { filePath, exports: exp = EMPTY_EXPORTS } = node.notFound
    const hydrate = exp.hydrateLiteral ?? (node.layout ? undefined : hydrateAbove)
    const meta = [...(exp.hasMeta ? [`...${nextImport(filePath, 'meta')}`] : []), ...(hydrate ? [`hydrate: ${hydrate}`] : [])]

    return [`notFoundComponent: ${nextImport(filePath)}`, ...(meta.length > 0 ? [`notFoundMeta: { ${meta.join(', ')} }`] : [])]
  }

  /**
   * Generate route definitions for a tree node. `hydrateAbove`: the `hydrate` of the nearest layout above it.
   */
  function generateNode(node: RouteNode, depth: number, hydrateAbove?: string): string[] {
    const indent = '  '.repeat(depth + 1)

    const errorName = node.error ? nextImport(node.error.filePath) : undefined
    const loadingName = node.loading ? nextImport(node.loading.filePath) : undefined
    const notFoundProps = notFoundPropsOf(node, hydrateAbove)

    const childRouteDefs: string[] = []
    for (const [, childNode] of node.children) {
      childRouteDefs.push(...generateNode(childNode, depth + 1, node.layout?.exports?.hydrateLiteral ?? hydrateAbove))
    }

    const pageRouteDefs = node.pages.map((page) =>
      generatePageRoute(page, indent, loadingName, errorName, notFoundProps),
    )

    const allChildren = [...pageRouteDefs, ...childRouteDefs]

    if (node.layout) {
      return [wrapWithLayout(node, allChildren, indent, errorName, notFoundProps)]
    }

    return allChildren
  }

  const routeDefs = generateNode(tree, 0)

  const lines: string[] = []
  const routerImports = [
    ...(needsLazyImport ? ['lazy'] : []),
    ...(needsServerData ? ['serverData'] : []),
  ]
  if (routerImports.length > 0) lines.push(`import { ${routerImports.join(', ')} } from "@pyreon/router"`, '')
  const searchImports = [
    ...(needsSearch ? ['_exportedSearch as __exportedSearch'] : []),
    ...(needsLazySearch ? ['_lazyExportedSearch as __lazySearch'] : []),
  ]
  if (searchImports.length > 0) lines.push(`import { ${searchImports.join(', ')} } from "@pyreon/router/internal"`, '')
  if (needsErrorPage) lines.push('import { _errorPage as __errorPage } from "@pyreon/zero/internal"', '')
  if (needsServerData) lines.push('const __serverData = serverData()', '')
  lines.push(...imports, '')
  if (needsLoadOutside) {
    lines.push(
      `function __pyreonLoadOutside(load) {`,
      `  const out = globalThis.__PYREON_LOAD_OUTSIDE_REQUEST__`,
      `  return typeof out === "function" ? out(load) : load()`,
      `}`,
      '',
    )
  }

  lines.push(
    // Filter out undefined properties at runtime
    `function clean(routes) {`,
    `  return routes.map(r => {`,
    `    const c = {}`,
    `    for (const k in r) if (r[k] !== undefined) c[k] = r[k]`,
    ...(gateTagged
      ? [`    const g = r[Symbol.for(${JSON.stringify(ROUTE_GATE_TAG)})]`, `    if (g !== undefined) c[Symbol.for(${JSON.stringify(ROUTE_GATE_TAG)})] = g`]
      : []),
    `    if (c.children) c.children = clean(c.children)`,
    `    return c`,
    `  })`,
    `}`,
    '',
    `export const routes = clean([`,
    routeDefs.join(',\n'),
    `])`,
  )

  return lines.join('\n')
}

/**
 * Generate a virtual module that maps URL patterns to their middleware exports.
 * Used by the server entry to dispatch per-route middleware.
 *
 * Detects whether each route file actually exports `middleware` (via
 * `detectRouteExports` source scanning) and only emits an import for files
 * that do. The `lazy()` import path tolerates missing exports, but the SSG
 * static-import path fails Rolldown's missing-export check at build time —
 * skipping no-middleware files keeps both paths working.
 */
export function generateMiddlewareModule(
  files: string[],
  routesDir: string,
  actionModules?: ReadonlyMap<string, string>,
): string {
  routesDir = toPosixPath(routesDir)
  const routes = parseFileRoutes(files)
  const imports: string[] = []
  const layoutEntries: string[] = []
  const pageEntries: string[] = []
  let counter = 0

  const readExports = (filePath: string): RouteFileExports => {
    try {
      return detectRouteExports(readFileSync(`${routesDir}/${filePath}`, 'utf-8'), filePath)
    } catch {
      // File can't be read — skip; the SSR runtime falls back gracefully.
      return EMPTY_EXPORTS
    }
  }
  const readsMiddleware = (filePath: string): boolean => readExports(filePath).hasMiddleware

  const pages = routes.filter((r) => !r.isLayout && !r.isError && !r.isLoading && !r.isNotFound)

  // A `_layout.tsx` middleware guards its whole subtree. It used to be
  // skipped outright — and silently — while a layout is exactly where a
  // subtree auth gate belongs. Scope is by DIRECTORY, not URL: a group layout
  // (`(app)/_layout.tsx`) has URL path `/`, and a `/`-prefix pattern would
  // wrongly apply it to every route outside the group. So each layout gets
  // ONE entry carrying the URL patterns of the pages inside its directory —
  // one entry, so it runs once per request even when two of those patterns
  // match (`/users/new` and `/users/:id`). Shallow layouts are emitted first,
  // so an outer gate runs before an inner one, and both before the page's.
  const layouts = routes
    .filter((r) => r.isLayout)
    .sort((a, b) => a.dirPath.split('/').filter(Boolean).length - b.dirPath.split('/').filter(Boolean).length)
  for (const layout of layouts) {
    if (!readsMiddleware(layout.filePath)) continue
    const dir = layout.dirPath
    const covered = pages
      .filter((p) => dir === '' || p.dirPath === dir || p.dirPath.startsWith(`${dir}/`))
      .map((p) => p.urlPath)
    // No page under it: the entry still gates the directory's not-found
    // chain (by `gate`), with no page pattern to match.
    const name = `_mw${counter++}`
    imports.push(`import { middleware as ${name} } from ${jsStringLiteral(`${routesDir}/${layout.filePath}`)}`)
    layoutEntries.push(
      `  { pattern: ${JSON.stringify(covered[0] ?? layout.urlPath)}, patterns: ${JSON.stringify(covered)}, gate: ${JSON.stringify(routeGateId(layout.filePath))}, middleware: ${name} }`,
    )
  }

  for (const route of pages) {
    const exp = readExports(route.filePath)
    const fullPath = `${routesDir}/${route.filePath}`
    const gate = `gate: ${JSON.stringify(routeGateId(route.filePath))}`
    if (exp.hasMiddleware) {
      const name = `_mw${counter++}`
      imports.push(`import { middleware as ${name} } from ${jsStringLiteral(fullPath)}`)
      pageEntries.push(`  { pattern: ${JSON.stringify(route.urlPath)}, ${gate}, middleware: ${name} }`)
    }
    // A route-level `action` export handles POSTs to the page — a plain
    // `<form method="post">` works with no JavaScript and no `<Form>`. The
    // marker only POINTS at the action (via ctx.locals); zero's form-action
    // middleware runs it later, after every other middleware — including
    // this page's own — so a route auth gate also gates its action.
    if (exp.hasAction) {
      const name = `_act${counter++}`
      imports.push(`import { action as ${name} } from ${jsStringLiteral(fullPath)}`)
      pageEntries.push(
        `  { pattern: ${JSON.stringify(route.urlPath)}, ${gate}, action: true, middleware: (ctx) => { if (ctx.req.method === "POST") ctx.locals["zero:routeAction"] = ${name} } }`,
      )
    }
  }

  // Server actions are gated as the page that DECLARES them (its layouts'
  // and its own middleware), whichever URL they are posted to. Map each
  // action id defined in a page file (or its `.server.*` sibling) to that
  // page's URL pattern; an id missing from the map has no determinable
  // route and the request gate refuses it.
  const actionRoutes: string[] = []
  if (actionModules && actionModules.size > 0) {
    const stem = (f: string): string => f.replace(/\.[mc]?[jt]sx?$/, '')
    const pageByStem = new Map(pages.map((p) => [stem(p.filePath), p.urlPath]))
    const prefix = routesDir.endsWith('/') ? routesDir : `${routesDir}/`
    for (const [id, file] of [...actionModules].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const posix = toPosixPath(file)
      if (!posix.startsWith(prefix)) continue
      const rel = stem(posix.slice(prefix.length)).replace(/\.server$/, '')
      const urlPath = pageByStem.get(rel)
      if (urlPath !== undefined) actionRoutes.push(`  ${jsStringLiteral(id)}: ${JSON.stringify(urlPath)}`)
    }
  }
  if (actionRoutes.length > 0) {
    imports.push(`import { _registerActionRoutes } from "@pyreon/zero/internal"`)
  }

  return [
    ...imports,
    '',
    ...(actionRoutes.length > 0 ? [`_registerActionRoutes({\n${actionRoutes.join(',\n')}\n})`, ''] : []),
    `export const routeMiddleware = [`,
    [...layoutEntries, ...pageEntries].join(',\n'),
    `].filter(e => e.middleware)`,
  ].join('\n')
}

interface RouteScan {
  files: string[]
  /** `.server.*` siblings (posix, relative) — never routes themselves. */
  serverFiles: Set<string>
}

// Route-scan memoization. One build calls the scan 5–7 times (routes /
// middleware / api virtual modules, SSG path resolution, sitemap, typed
// routes, …) over a tree that does not change during the build. Keyed by the
// routes dir; BOUNDED (leak class C) because a long-lived process (tests, a
// programmatic build loop) can scan many dirs. Eviction/invalidation:
// `invalidateRouteScanCache()` — called by the zero plugin at the start of
// every outer build and on every dev watcher event under the routes dir.
const SCAN_CACHE_MAX = 16
const _walkCache = new Map<string, Promise<RouteScan>>()
const _exportsCache = new Map<string, Promise<FileRoute[]>>()

function remember<T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit) return hit
  const p = make()
  // A failed scan must not be served forever.
  p.catch(() => {
    if (cache.get(key) === p) cache.delete(key)
  })
  cache.set(key, p)
  if (cache.size > SCAN_CACHE_MAX) cache.delete(cache.keys().next().value as string)

  return p
}

/**
 * Drop memoized route scans — for one routes dir, or all of them.
 * @internal
 */
export function invalidateRouteScanCache(routesDir?: string): void {
  if (routesDir === undefined) {
    _walkCache.clear()
    _exportsCache.clear()
    return
  }
  const dir = toPosixPath(routesDir)
  _walkCache.delete(dir)
  for (const key of [..._exportsCache.keys()]) {
    if (key.startsWith(`${dir}\0`)) _exportsCache.delete(key)
  }
}

function scanRoutesDirCached(routesDir: string): Promise<RouteScan> {
  return remember(_walkCache, toPosixPath(routesDir), () => walkRoutesDir(routesDir))
}

/**
 * Scan a directory for route files.
 * Returns paths relative to the routes directory (posix separators).
 * Memoized per build — see `invalidateRouteScanCache`.
 */
export async function scanRouteFiles(routesDir: string): Promise<string[]> {
  return [...(await scanRoutesDirCached(routesDir)).files]
}

/**
 * Is a file in the routes folder a route? A `.server.{ts,tsx,js,jsx}` sibling
 * is not: it is a server-only data module (`serverLoader`), and the browser's
 * routes module never imports it.
 */
export function isRouteFile(file: string): boolean {
  return ROUTE_EXTENSIONS.some((ext) => file.endsWith(ext)) && !/\.server\.[jt]sx?$/.test(file)
}

async function walkRoutesDir(routesDir: string): Promise<RouteScan> {
  const { readdir } = await import('node:fs/promises')
  const { relative } = await import('node:path')

  const files: string[] = []
  const serverFiles = new Set<string>()

  async function walk(dir: string) {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath)
      } else if (isRouteFile(entry.name)) {
        files.push(toPosixPath(relative(routesDir, fullPath)))
      } else if (/\.server\.[jt]sx?$/.test(entry.name)) {
        // Collected by the SAME walk so the server-loader sibling probe needs
        // no per-route `existsSync` round trips.
        serverFiles.add(toPosixPath(relative(routesDir, fullPath)))
      }
    }
  }

  await walk(routesDir)

  return { files, serverFiles }
}

/**
 * Scan route files AND read each one to detect optional metadata exports
 * (loader, guard, meta, renderMode, error, middleware).
 *
 * Returns FileRoute[] with `.exports` populated, ready to feed into
 * `generateRouteModuleFromRoutes()` for optimal output:
 *   • lazy() for components without metadata (best code splitting)
 *   • Direct property access for components with metadata (no _pick)
 *   • No spurious IMPORT_IS_UNDEFINED warnings
 */

// ─── mode: 'auto' — inference (EXPERIMENTAL) ─────────────────────────────────

/**
 * Infer a page route's render mode from its own exports and those of every
 * `_layout` above it — the conservative "static unless the code says
 * otherwise" model. First match wins:
 *
 *   revalidate (page)          → 'isr'  (the route asked for staleness control;
 *                                        middleware runs in front of the cache)
 *   guard / middleware (chain) → 'ssr'  (runs per request; a prerendered file is
 *                                        served without it, so an enumerator does
 *                                        not make such a page static)
 *   getStaticPaths (page)      → 'ssg'  (an enumerator is a static-intent signal,
 *                                        even alongside a loader — SSG runs
 *                                        loaders at build)
 *   loader (chain) /
 *   serverLoader (page)        → 'ssr'  (a loader COULD be build-safe, but
 *                                        inference can't prove it — declare
 *                                        `renderMode = 'ssg'` to opt in; a
 *                                        layout has no server loader)
 *   otherwise                  → 'ssg'
 *
 * A layout renders with every page under it and its middleware runs for each
 * of them, so its exports count exactly like the page's own.
 *
 * Explicit declarations (file export or routeRules) always win — inference
 * only fills the undeclared gaps.
 */
export function inferRouteMode(
  page: RouteFileExports,
  layouts: readonly RouteFileExports[] = [],
): RenderMode {
  if (page.hasRevalidate) return 'isr'
  const chain = [page, ...layouts]
  if (chain.some((exp) => exp.hasGuard || exp.hasMiddleware)) return 'ssr'
  if (page.hasGetStaticPaths) return 'ssg'
  if (page.serverLoaderFile !== undefined || chain.some((exp) => exp.hasLoader)) return 'ssr'

  return 'ssg'
}

/**
 * The `_layout` routes above a route, nearest first. Scope is the DIRECTORY,
 * as in the route tree and `generateMiddlewareModule`: a route group's layout
 * (`(app)/_layout.tsx`) covers its own directory only. Two layout files in one
 * directory (`_layout.ts` and `_layout.tsx`) both count: they stop the build,
 * but `mode: 'auto'` and the dev banner ask before that.
 */
export function createLayoutChain(routes: readonly FileRoute[]): (route: FileRoute) => FileRoute[] {
  const layouts = new Map<string, FileRoute[]>()
  for (const r of routes) if (r.isLayout) layouts.set(r.dirPath, [r, ...(layouts.get(r.dirPath) ?? [])])

  return ({ dirPath }) => {
    const chain: FileRoute[] = []
    let dir = dirPath
    for (;;) {
      chain.push(...(layouts.get(dir) ?? []))
      if (dir === '') return chain
      dir = dir.slice(0, Math.max(dir.lastIndexOf('/'), 0))
    }
  }
}

/**
 * Where a page route's file-level render mode comes from:
 * - `file` / `layout`: a literal `renderMode` on the page / nearest ancestor `_layout`;
 * - `computed`: the page or nearest declaring layout exports a NON-literal
 *   `renderMode` — only the runtime knows its value (`mode` is undefined);
 * - `rule`: a `routeRules` glob;
 * - `inferred`: `mode: 'auto'` inference from the exports of the page and its layouts;
 * - `app`: nothing declared, the app mode applies.
 */
export type FileRouteModeSource = 'file' | 'layout' | 'computed' | 'rule' | 'inferred' | 'app'

/** What {@link createFileRouteModeResolver} answers for one page. */
export interface ResolvedFileRouteMode {
  /** The effective mode; `undefined` when it is `computed`. */
  mode: RenderMode | undefined
  source: FileRouteModeSource
  /** The mode the page gets when nothing declares one (inference or app mode). */
  undeclared: RenderMode
}

type DeclaredMode = RenderMode | 'computed'

function declaredModeOf(r: FileRoute): DeclaredMode | undefined {
  const exp = r.exports
  if (!exp?.hasRenderMode) return undefined
  const lit = exp.renderModeLiteral?.replace(/['"]/g, '')

  return lit === 'ssr' || lit === 'ssg' || lit === 'spa' || lit === 'isr' ? lit : 'computed'
}

/**
 * THE file-level render-mode resolver. Every build-time question of the form
 * "what mode does this page get" — the mode table, `mode: 'auto'` inference,
 * whether the hybrid prerender pass has anything to do, which dynamic routes
 * deserve the missing-getStaticPaths warning — goes through this one function,
 * so they cannot disagree. Precedence matches the runtime resolver
 * (`route-modes.ts:resolveRenderModeForPath`): page declaration > nearest
 * ancestor layout declaration > `routeRules` > inference (`'auto'` only) >
 * app mode.
 */
export function createFileRouteModeResolver(
  routes: readonly FileRoute[],
  appMode: RenderMode | 'auto',
  rules?: import('./route-modes').RouteRules,
): (route: FileRoute) => ResolvedFileRouteMode {
  const layoutsAbove = createLayoutChain(routes)

  return (r) => {
    const layouts = layoutsAbove(r)
    const undeclared =
      appMode === 'auto'
        ? inferRouteMode(
            r.exports ?? EMPTY_EXPORTS,
            layouts.map((layout) => layout.exports ?? EMPTY_EXPORTS),
          )
        : appMode
    const own = declaredModeOf(r)
    if (own === 'computed') return { mode: undefined, source: 'computed', undeclared }
    if (own) return { mode: own, source: 'file', undeclared }
    // The nearest layout that declares a mode covers everything under it.
    const layout = layouts.map(declaredModeOf).find((mode) => mode !== undefined)
    if (layout === 'computed') return { mode: undefined, source: 'computed', undeclared }
    if (layout) return { mode: layout, source: 'layout', undeclared }
    const rule = matchRouteRules(rules, r.urlPath)
    if (rule) return { mode: rule, source: 'rule', undeclared }

    return { mode: undeclared, source: appMode === 'auto' ? 'inferred' : 'app', undeclared }
  }
}

/**
 * Inference-as-declaration: rewrite PAGE routes whose mode is INFERRED so it
 * becomes a literal `renderModeLiteral` — the generator then inlines it
 * exactly like a hand-written `export const renderMode`, and the runtime
 * dispatch / build filtering / mode errors need ZERO auto-awareness.
 *
 * Only routes nothing else declared are stamped: a page under a declaring
 * `_layout`, or one a `routeRules` glob matches, keeps no literal so the
 * runtime cascade resolves it exactly as the mode table does. (Stamping it
 * would turn the inference into a page-level declaration that outranks the
 * layout and the rule.)
 */
export function applyModeInference(
  routes: FileRoute[],
  rules?: import('./route-modes').RouteRules,
): FileRoute[] {
  const resolve = createFileRouteModeResolver(routes, 'auto', rules)
  return routes.map((r) => {
    if (r.isLayout || r.isError || r.isLoading || r.isNotFound) return r
    const exp = r.exports
    const { mode: inferred, source } = resolve(r)
    if (source !== 'inferred' || inferred === undefined) return r

    return {
      ...r,
      exports: {
        ...(exp ?? ({} as RouteFileExports)),
        hasRenderMode: true,
        renderModeLiteral: JSON.stringify(inferred),
      },
    }
  })
}

/** One route flagged by {@link detectIsrAuthRisk}. */
export interface IsrAuthRiskEntry {
  filePath: string
  urlPath: string
}

/**
 * Build-time ISR safety check: find routes whose EFFECTIVE mode is `'isr'`
 * and whose source reads request cookie/authorization state (see
 * `RouteFileExports.readsRequestAuth`). At runtime such a page is not
 * shared: a render that read the visitor is never stored under any key, and
 * a credentialed request is not cached under the default key (or the
 * `'path-only'` shorthand) — but that surfaces per-request in production
 * logs, or not at all; this is the build-time signal that names the file
 * while the author is still editing it.
 *
 * Effective-mode resolution mirrors the runtime cascade at the file level:
 * own literal > nearest ancestor layout literal (deepest wins; group dirs
 * are real tree boundaries) > routeRules glob > app mode. Non-literal
 * (computed) renderMode exports are invisible here — they already get their
 * own build warning.
 *
 * Pure — the caller decides suppression (a custom `isr.cacheKey` FUNCTION
 * skips the runtime's credential refusal; a loader read is still never
 * cached, but this file-level scan cannot tell it from a middleware read)
 * and emission.
 */
export function detectIsrAuthRisk(
  routes: FileRoute[],
  appMode: RenderMode,
  rules?: import('./route-modes').RouteRules,
): IsrAuthRiskEntry[] {
  // Same resolver as the mode table, so "is this route isr" has one answer.
  // A computed renderMode is runtime-only (and warned about separately).
  const resolve = createFileRouteModeResolver(routes, appMode, rules)
  const offenders: IsrAuthRiskEntry[] = []
  for (const r of routes) {
    if (r.isLayout || r.isError || r.isLoading || r.isNotFound) continue
    const exp = r.exports
    if (!exp?.readsRequestAuth) continue
    if (!(exp.hasLoader || exp.hasMiddleware || exp.hasGuard)) continue
    const effective = resolve(r).mode
    if (effective === 'isr') offenders.push({ filePath: r.filePath, urlPath: r.urlPath })
  }

  return offenders
}

// Module-level dedup so the client + SSR module-graph loads (and dev
// re-scans) warn once per file per process.
const _warnedIsrAuth = new Set<string>()

/** Emit the {@link detectIsrAuthRisk} warning (once per file per process). */
export function warnIsrAuthRisk(offenders: IsrAuthRiskEntry[]): void {
  for (const o of offenders) {
    if (_warnedIsrAuth.has(o.filePath)) continue
    _warnedIsrAuth.add(o.filePath)
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] ISR route "${o.filePath}" reads request cookie/authorization state `
        + `(headers.get('cookie'|'authorization')) but zero({ isr }) has no custom cacheKey `
        + `FUNCTION — the default cache key (and 'path-only') is shared across users, so one `
        + `user's HTML would be cached and replayed to everyone. The runtime refuses to cache `
        + `such responses, making the route effectively uncached SSR. A read in a LOADER makes `
        + `the page per-visitor, never cached under any cacheKey: gate in route middleware `
        + `(it runs in front of the cache) and keep the loader to params/query, or declare `
        + `export const renderMode = 'ssr'. A read in middleware: requests that carry `
        + `credentials are not cached under the default key; if the page itself is the same `
        + `for every visitor, a cacheKey FUNCTION lifts that refusal. A page behind a guard is `
        + `never cached, under any cacheKey.`,
    )
  }
}

/**
 * The URL patterns of `'isr'` pages with a `guard`, in the page's own file or
 * in a layout above it: each is rendered for every request (`pageWindow` in
 * `route-revalidate.ts`). A page whose `revalidate` is 0, its own or the app's
 * (`appRevalidate`), asks for just that and is not listed. The locale variants
 * of a page are one page, named by the shortest pattern.
 */
export function detectGuardedIsr(
  routes: FileRoute[],
  appMode: RenderMode,
  rules?: import('./route-modes').RouteRules,
  appRevalidate?: number | false,
): string[] {
  const resolve = createFileRouteModeResolver(routes, appMode, rules)
  const layouts = new Map(routes.filter((r) => r.isLayout).map((r) => [r.dirPath, r.exports]))
  const guarded = new Map<string, string>()
  for (const r of routes) {
    if (r.isLayout || r.isError || r.isLoading || r.isNotFound) continue
    const chain = [r.exports]
    for (let dir = r.dirPath; ; dir = dir.slice(0, Math.max(dir.lastIndexOf('/'), 0))) {
      chain.push(layouts.get(dir))
      if (dir === '') break
    }
    // The deepest declaration is the one that applies, as at runtime.
    const declared = chain.find((exp) => exp?.revalidate !== undefined)?.revalidate
    const seconds = declared?.status === 'value' ? declared.value : appRevalidate
    if (seconds === 0 || !chain.some((exp) => exp?.hasGuard)) continue
    if (resolve(r).mode !== 'isr') continue
    const named = guarded.get(r.filePath)
    if (named === undefined || r.urlPath.length < named.length) guarded.set(r.filePath, r.urlPath)
  }

  return [...guarded.values()]
}

/** The patterns of the last call: the ones named already. */
let _warnedGuarded: string[] = []

/** Name the {@link detectGuardedIsr} routes in one line: those that the call before did not have. */
export function warnGuardedIsr(patterns: string[]): void {
  const fresh = patterns.filter((pattern) => !_warnedGuarded.includes(pattern))
  _warnedGuarded = patterns
  if (fresh.length === 0) return
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] These "isr" routes have a guard and are rendered for every request: ${fresh.join(', ')}. `
      + `To keep one cached, check access in its page or layout middleware, which runs in front of the cache.`,
  )
}

/**
 * The app-level pipeline a `mode: 'auto'` project needs: 'ssr' when ANY page
 * (declared or inferred) requires a server, else pure-static 'ssg'.
 */
export function resolveAutoAppMode(
  routes: FileRoute[],
  rules?: import('./route-modes').RouteRules,
): 'ssr' | 'ssg' {
  const serverModes = new Set(['ssr', 'isr'])
  if (rules && Object.values(rules).some((v) => v.renderMode && serverModes.has(v.renderMode))) {
    return 'ssr'
  }
  const resolve = createFileRouteModeResolver(routes, 'auto', rules)
  for (const r of routes) {
    if (r.isLayout || r.isError || r.isLoading || r.isNotFound) continue
    const { mode, source } = resolve(r)
    // A computed renderMode can't be proven static; a server keeps every
    // declared mode honorable.
    if (source === 'computed') return 'ssr'
    if (mode !== undefined && serverModes.has(mode)) return 'ssr'
  }

  return 'ssg'
}

type SyncRouteFs = Pick<
  typeof import('node:fs'),
  'existsSync' | 'readdirSync' | 'readFileSync' | 'statSync'
>

const SERVER_LOADER_FILE = /\.server\.[jt]sx?$/

/** The `.server.*` sibling of a route file (its server loader), if there is one. */
function serverLoaderSibling(filePath: string, serverFiles: ReadonlySet<string>): string | undefined {
  const base = filePath.replace(/\.[jt]sx?$/, '')

  return ['.server.ts', '.server.tsx', '.server.js', '.server.jsx']
    .map((ext) => `${base}${ext}`)
    .find((candidate) => serverFiles.has(candidate))
}

/**
 * Every route-extension file under `routesDir` (relative paths, `.server.*`
 * siblings included), or `null` when the directory is missing or unreadable.
 */
function walkRouteFilesSync(routesDir: string, fs: SyncRouteFs): string[] | null {
  if (!fs.existsSync(routesDir)) return null
  const files: string[] = []
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir)) {
      const full = `${dir}/${entry}`
      try {
        if (fs.statSync(full).isDirectory()) walk(full)
        else if (ROUTE_EXTENSIONS.some((ext) => entry.endsWith(ext))) {
          files.push(toPosixPath(full.slice(routesDir.length + 1)))
        }
      } catch {
        /* unreadable entry */
      }
    }
  }
  try {
    walk(routesDir)
  } catch {
    return null
  }

  return files
}

/**
 * Does `needs` hold for a file in the routes directory? What is asked decides
 * whether a production build leaves a part of the router out, so every doubt
 * answers `true`: a missing or unreadable directory, and any file that cannot
 * be read. A wrong `true` costs bytes; a wrong `false` would break a page.
 * Synchronous for the same reason as `resolveAutoModeSync` — the plugin's
 * `config()` hook is.
 */
function someRouteFileSync(
  routesDir: string,
  fs: SyncRouteFs,
  needs: (file: string, exports: () => RouteFileExports) => boolean,
): boolean {
  const files = walkRouteFilesSync(routesDir, fs)
  if (!files) return true
  try {
    return files.some((f) => needs(f, () => detectRouteExports(fs.readFileSync(`${routesDir}/${f}`, 'utf-8'))))
  } catch {
    return true
  }
}

/**
 * Does any file route declare loader data — a `loader` export or a
 * `.server.ts` server-loader sibling — or, with a server (`asksServer`),
 * `middleware`, which a click asks for through the same engine? Drives the
 * production build's `globalThis.__PYREON_ROUTER_LOADERS__` define, where
 * `false` compiles the router's loader engine out.
 */
export function routesDeclareLoadersSync(routesDir: string, fs: SyncRouteFs, asksServer = false): boolean {
  return someRouteFileSync(routesDir, fs, (file, exports) => {
    if (SERVER_LOADER_FILE.test(file)) return true
    const { hasLoader, hasMiddleware } = exports()

    return hasLoader || (asksServer && hasMiddleware)
  })
}

/**
 * Does any file route have a title in its `meta`? Drives the production
 * build's `globalThis.__PYREON_ROUTER_TITLES__` define, where `false` leaves
 * out what hands the title of a route to the head. A `meta` that is not a
 * plain literal can have one, and so can a literal with an escape in it.
 */
export function routesDeclareTitlesSync(routesDir: string, fs: SyncRouteFs): boolean {
  return someRouteFileSync(routesDir, fs, (file, exports) => {
    if (SERVER_LOADER_FILE.test(file)) return false
    const { hasMeta, metaLiteral = 'title' } = exports()

    return hasMeta && /title|\\/.test(metaLiteral)
  })
}

/**
 * What the pages of the app need, plus the files of its API routes
 * (`auto-mode.ts` decides with both). Synchronous, because Vite's `apply` is:
 * same walk shape as scanRouteFiles. Missing dir → 'ssg'.
 */
export function resolveAutoModeSync(
  routesDir: string,
  rules: import('./route-modes').RouteRules | undefined,
  // fs is INJECTED (not imported) — this module is reachable from the
  // client-safe entry, so it must not carry a static node:fs import, and
  // the built lib is ESM so `require` doesn't exist. The caller
  // (zeroPlugin — server-only) passes the real node:fs.
  fs: Pick<typeof import('node:fs'), 'existsSync' | 'readdirSync' | 'readFileSync' | 'statSync'>,
): { mode: 'ssr' | 'ssg'; pages: number; apiRoutes: string[] } {
  const all = walkRouteFilesSync(routesDir, fs)
  if (!all) return { mode: 'ssg', pages: 0, apiRoutes: [] }
  const serverFiles = new Set(all.filter((f) => SERVER_LOADER_FILE.test(f)))
  const routes = parseFileRoutes(all.filter((f) => !serverFiles.has(f)))
  const withExports = routes.map((r) => {
    try {
      const detected = detectRouteExports(fs.readFileSync(`${routesDir}/${r.filePath}`, 'utf-8'), r.filePath)
      const serverLoaderFile = serverLoaderSibling(r.filePath, serverFiles)

      return { ...r, exports: serverLoaderFile ? { ...detected, serverLoaderFile } : detected }
    } catch {
      return r
    }
  })
  const pages = withExports.filter(isPageRoute).length

  return { mode: resolveAutoAppMode(withExports, rules), pages, apiRoutes: all.filter((f) => isApiRoute(f)).sort() }
}

/** One page route with its file-level effective render mode. */
export interface FileRouteModeEntry {
  /** URL pattern (`/posts/:id`). */
  pattern: string
  /** Effective mode: leaf > nearest ancestor layout > routeRules > inference ('auto') > app mode. */
  mode: RenderMode
  /** True when the route, an ancestor layout or a routeRules glob DECLARED the mode. */
  declared: boolean
  /** Where the mode came from (see {@link FileRouteModeSource}). */
  source: FileRouteModeSource
  /** Source file, relative to the routes dir. */
  filePath: string
}

/**
 * File-level twin of `collectRouteModes` (route-modes.ts): classify every
 * PAGE route's effective render mode straight from the routes directory —
 * no route-module build needed, so the dev banner and both build plugins
 * can print the SAME per-route mode table. Resolution goes through
 * {@link createFileRouteModeResolver}; parity with the runtime resolver is
 * locked by fs-router tests.
 */
export async function collectFileRouteModes(
  routesDir: string,
  appMode: RenderMode | 'auto' = 'ssr',
  rules?: import('./route-modes').RouteRules,
): Promise<FileRouteModeEntry[]> {
  // matchRouteRules comes from the module-level static import — route-modes
  // is a value dep of this module now (detectIsrAuthRisk uses it too).
  const scanMode: RenderMode = appMode === 'auto' ? 'ssg' : appMode
  const routes = await scanRouteFilesWithExports(routesDir, scanMode)
  const resolve = createFileRouteModeResolver(routes, appMode, rules)

  const out: FileRouteModeEntry[] = []
  for (const r of routes) {
    if (!isPageRoute(r)) continue
    if (!r.urlPath) continue
    const { mode, source, undeclared } = resolve(r)
    out.push({
      pattern: r.urlPath,
      // A computed declaration's value is runtime-only; show the mode the
      // route would otherwise get (the build already warns about it).
      mode: mode ?? undeclared,
      declared: source !== 'app' && source !== 'inferred',
      source,
      filePath: r.filePath,
    })
  }

  return out
}

export async function scanRouteFilesWithExports(
  routesDir: string,
  defaultMode: RenderMode = 'ssr',
): Promise<FileRoute[]> {
  const routes = await remember(_exportsCache, `${toPosixPath(routesDir)}\0${defaultMode}`, () =>
    scanRouteFilesWithExportsUncached(routesDir, defaultMode),
  )
  // Callers may decorate the records; hand each a private shallow copy.
  return routes.map((r) => ({ ...r }))
}

async function scanRouteFilesWithExportsUncached(
  routesDir: string,
  defaultMode: RenderMode,
): Promise<FileRoute[]> {
  const { readFile } = await import('node:fs/promises')

  // Api routes (`api/**/*.ts`) live in the same routes tree but are served by
  // a separate virtual module (`virtual:zero/api-routes`). Page-route
  // generation MUST skip them — they export named HTTP method handlers
  // (`GET`/`POST`/...), not a default page component, so the SSG `staticImports`
  // mode would emit `import _N from "api/posts.ts"` and fail Rolldown's
  // missing-export check at build time. The bug only surfaced under SSG
  // because the regular lazy()-mode `import()` doesn't fail on missing
  // default exports.
  const scan = await scanRoutesDirCached(routesDir)
  const files = scan.files.filter((f) => !isApiRoute(f))
  const exportsMap = new Map<string, RouteFileExports>()

  await Promise.all(
    files.map(async (filePath) => {
      try {
        const source = await readFile(join(routesDir, filePath), 'utf-8')
        const detected = detectRouteExports(source, filePath)
        await warnStarExports(routesDir, filePath, detected)
        // Phase 5 — `.server.ts` sibling = server loader module. Detected
        // here (the scan already touches the fs) so the generator can emit
        // the dual shape: `serverLoader: mod.serverLoader` in the SSR
        // build, `hasServerLoader: true` (a serializable marker) in the
        // client build. A route may not have BOTH a `loader` export and a
        // server-loader sibling — one record carries ONE loader value and
        // silently preferring either would be a trap; fail the build with
        // the fix spelled out.
        // Probe every server-module extension so a `.server.tsx`/`.jsx`
        // sibling is picked up too (it's also excluded from routes above).
        // NOTE: this runs for PAGE routes only — `_layout.server.ts`
        // siblings are NOT picked up (layouts can't carry server loaders;
        // put per-request layout data in a page serverLoader or middleware
        // locals). Documented limitation, not an oversight.
        const serverLoaderFile = serverLoaderSibling(filePath, scan.serverFiles)
        if (serverLoaderFile && detected.hasLoader) {
          throw new Error(
            `[Pyreon] Route "${filePath}" exports a \`loader\` AND has a server-loader sibling ("${serverLoaderFile}"). ` +
              `A route carries ONE loader value — move the public fetching into the serverLoader (it can do everything a loader can, plus server-only access) and delete the route's \`loader\` export.`,
          )
        }
        exportsMap.set(
          filePath,
          serverLoaderFile ? { ...detected, serverLoaderFile } : detected,
        )
      } catch (err) {
        // Distinguish the deliberate both-loaders build error (rethrow —
        // it names the fix) from unreadable files (treated as no metadata).
        if (err instanceof Error && err.message.startsWith('[Pyreon]')) throw err
        exportsMap.set(filePath, EMPTY_EXPORTS)
      }
    }),
  )

  return parseFileRoutes(files, defaultMode, exportsMap)
}

/** The warning last printed for a file, so a rescan in dev stays quiet until it changes. */
const _starExportWarnings = new Map<string, string>()

/** The route exports a file declares by name. */
const declaredRouteExports = (exp: RouteFileExports): RouteExportName[] =>
  ROUTE_EXPORT_NAMES.filter((name) => exp[`has${name.charAt(0).toUpperCase()}${name.slice(1)}` as keyof RouteFileExports] === true)

/** The files a relative specifier can mean, in the order Vite tries them (`./auth.js` can be `auth.ts`). */
function starTargets(fromFile: string, specifier: string): string[] {
  const target = join(dirname(fromFile), specifier)
  const extensions = ['.ts', '.tsx', '.js', '.jsx']
  const stem = target.replace(/\.jsx?$/, '')

  return [target, ...extensions.map((ext) => stem + ext), ...extensions.map((ext) => join(target, `index${ext}`))]
}

/** The first of these files that can be read. */
async function readFirst(files: readonly string[]): Promise<{ file: string; source: string } | undefined> {
  const { readFile } = await import('node:fs/promises')
  for (const file of files) {
    const source = await readFile(file, 'utf-8').catch(() => undefined)
    if (source !== undefined) return { file, source }
  }

  return undefined
}

/** The route exports of the module behind `export * from '…'`; `undefined` when this scan cannot tell. */
async function routeExportsBehind(
  fromFile: string,
  specifier: string,
  seen: Set<string> = new Set(),
): Promise<RouteExportName[] | undefined> {
  if (!/^\.{1,2}(?:\/|$)/.test(specifier)) return undefined
  const target = await readFirst(starTargets(fromFile, specifier))
  if (!target) return undefined
  if (seen.has(target.file)) return []
  seen.add(target.file)
  const exp = detectRouteExports(target.source, target.file)
  const nested = await Promise.all((exp.starExports ?? []).map((next) => routeExportsBehind(target.file, next, seen)))
  const names = [...new Set([...declaredRouteExports(exp), ...nested.flatMap((behind) => behind ?? [])])]

  return names.length > 0 || !nested.includes(undefined) ? names : undefined
}

/** What to say about one `export * from '…'` of a route file; `undefined` when it hides nothing. */
async function describeStarExport(file: string, specifier: string, own: RouteFileExports): Promise<string | undefined> {
  const behind = await routeExportsBehind(file, specifier)
  if (behind === undefined) {
    return `If '${specifier}' exports a middleware, guard, loader or another route export, it has no effect here. Then name it, for example: export { middleware } from '${specifier}'`
  }
  const declared = declaredRouteExports(own)
  const names = behind.filter((name) => !declared.includes(name))
  if (names.length === 0) return undefined
  const [verb, them] = names.length === 1 ? ['has', 'it'] : ['have', 'them']

  return `${names.map((name) => `\`${name}\``).join(', ')} from '${specifier}' ${verb} no effect. Name ${them}: export { ${names.join(', ')} } from '${specifier}'`
}

/**
 * Warn about route exports a file has only through `export * from '…'`: the
 * scan reads names, so such a `middleware` or `guard` has no effect in any
 * mode. A module without route exports is fine; one this scan cannot find (an
 * alias, a package) is named with the exports it may have.
 */
async function warnStarExports(routesDir: string, filePath: string, own: RouteFileExports): Promise<void> {
  const file = join(routesDir, filePath)
  const found = await Promise.all((own.starExports ?? []).map((specifier) => describeStarExport(file, specifier, own)))
  const lines = found.filter((line) => line !== undefined).map((line) => `\n    • ${line}`)
  if (lines.length === 0) {
    _starExportWarnings.delete(file)
    return
  }
  const text = `[Pyreon] Route file "${filePath}": zero reads route exports by name and does not follow \`export *\`:${lines.join('')}`
  if (_starExportWarnings.get(file) === text) return
  _starExportWarnings.set(file, text)
  // oxlint-disable-next-line no-console
  console.warn(text)
}

const _warnedNoDefault = new Set<string>()

/** The special file a route file is, by the name of what a directory has once (`_not-found` is another name of `_404`). */
function specialFileOf(r: FileRoute): string | undefined {
  if (r.isLayout) return '_layout'
  if (r.isError) return '_error'
  if (r.isLoading) return '_loading'

  return r.isNotFound ? '_404' : undefined
}

/**
 * A second `_layout` (or `_error`, `_loading`, `_404`) of a directory, whatever
 * its extension: only one could be used. The route tree of 0.59.1 used the last
 * one listed, and ran the `middleware` of every layout file.
 */
function repeatedSpecialFiles(routes: readonly FileRoute[]): string[] {
  const slots = new Map<string, { name: string; files: Map<string, FileRoute> }>()
  for (const r of routes) {
    const name = specialFileOf(r)
    if (!name) continue
    const key = directoryOf(r) + name
    const slot = slots.get(key) ?? { name, files: new Map<string, FileRoute>() }
    slots.set(key, slot)
    // The copies of a route for each locale are one file.
    slot.files.set(r.filePath, r)
  }

  return [...slots.values()].filter(({ files }) => files.size > 1).map(({ name, files }) => {
    const list = (some: FileRoute[]) => some.map(({ filePath }) => `"${filePath}"`).join(' and ')
    const all = [...files.values()]
    const others = all.slice(0, -1)
    const gates = others.filter((r) => r.isLayout && r.exports?.hasMiddleware)
    const alias = name === '_404' ? ' (`_not-found` is another name for it)' : ''
    const move = gates.length > 0 ? `, move the \`middleware\` of ${list(gates)} into it,` : ''

    return `${list(all)}: a directory has one ${name} file${alias}, whatever the extension. `
      + `0.59.1 used ${list(all.slice(-1))} on this machine. Keep it${move} and delete ${list(others)}.`
  })
}

function refuseRouteFiles(problems: readonly string[]): void {
  if (problems.length === 0) return
  throw new Error(`[Pyreon] Invalid route file(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`)
}

/**
 * Fail the build (or dev module load) naming the FILE when a route cannot
 * work at runtime. Without this a page with no default export lazy-loads
 * `undefined` and the app sits on its loading state forever with a 200, and
 * a literal `loader` throws `loader is not a function` on every request.
 * Its exports are only checked when the source was parsed (`hasDefault` defined).
 * @internal
 */
export function assertRouteFileShapes(routes: readonly FileRoute[]): void {
  const problems = repeatedSpecialFiles(routes)
  for (const r of routes) {
    const exp = r.exports
    if (!exp || exp.hasDefault === undefined) continue
    if (r.isLayout) {
      if (!exp.hasLayoutExport) {
        problems.push(
          `"${r.filePath}": a _layout file must \`export function layout()\` (render <RouterView /> inside it)` +
            (exp.hasDefault ? ' — a default export is not used for layouts.' : '.'),
        )
      }
    } else if (!exp.hasDefault) {
      // A WARNING, not an error: apps colocate helper modules under
      // src/routes (examples/app-showcase does), and those are not pages.
      if (!_warnedNoDefault.has(r.filePath)) {
        _warnedNoDefault.add(r.filePath)
        console.warn(
          `[Pyreon] Route file "${r.filePath}" has no default export, so ${r.urlPath} renders nothing. ` +
            'Add `export default function Page() { … }`, or move a helper module out of src/routes ' +
            '(an API handler belongs in src/routes/api/*.ts).',
        )
      }
    }
    if (exp.uncheckedSearch) {
      // The page would run on an unchecked address.
      problems.push(
        `"${r.filePath}": ` +
          (exp.uncheckedSearch === 'search'
            ? 'the export `search` is a function, and only `defineSearch` of @pyreon/router makes a check of it. Write `export const search = defineSearch(…)`, or give it another name.'
            : 'the export `validateSearch` is `export const search = defineSearch(…)` now. Write it, or run `pyreon upgrade`.'),
      )
    }
    if (exp.loaderIsLiteral) {
      problems.push(
        `"${r.filePath}": \`loader\` is a value, not a function — write \`export async function loader(ctx) { return … }\`.`,
      )
    }
  }
  refuseRouteFiles(problems)
}

type HydrateValue = 'islands' | 'app'

const isHydrateValue = (v: unknown): v is HydrateValue => v === 'islands' || v === 'app'

function hydrateValueOf(r: FileRoute): HydrateValue | 'invalid' | undefined {
  const exp = r.exports
  if (!exp?.hasHydrate) return undefined
  const lit = exp.hydrateLiteral?.replace(/^['"`]|['"`]$/g, '')

  return isHydrateValue(lit) ? lit : 'invalid'
}

/** Where a page's effective `hydrate` comes from: its own export, a `_layout`, or a `routeRules` glob. */
type HydrateSource = { value: HydrateValue; via: 'file' | 'layout' | 'rule'; glob?: string }

/**
 * The effective `hydrate` of every page, with the precedence `renderMode`
 * has (`createFileRouteModeResolver`): the page's own export > the nearest
 * `_layout`'s > the most specific `routeRules` glob > default (`'app'`,
 * reported as undefined). Invalid declarations are skipped here; the
 * assertion reports them.
 */
function createHydrateResolver(
  routes: readonly FileRoute[],
  rules: import('./route-modes').RouteRules | undefined,
): (r: FileRoute) => HydrateSource | undefined {
  const layoutHydrate = new Map<string, HydrateValue>()
  for (const r of routes) {
    const value = hydrateValueOf(r)
    if (r.isLayout && isHydrateValue(value)) layoutHydrate.set(r.dirPath, value)
  }
  const nearestLayout = (dirPath: string): HydrateValue | undefined => {
    let dir = dirPath
    for (;;) {
      const v = layoutHydrate.get(dir)
      if (v) return v
      if (dir === '') return undefined
      const i = dir.lastIndexOf('/')
      dir = i === -1 ? '' : dir.slice(0, i)
    }
  }

  return (r) => {
    const own = hydrateValueOf(r)
    if (isHydrateValue(own)) return { value: own, via: 'file' }
    const layout = nearestLayout(r.dirPath)
    if (layout) return { value: layout, via: 'layout' }
    const rule = matchRouteRule(rules, r.urlPath, 'hydrate')
    if (rule && isHydrateValue(rule.value)) return { value: rule.value, via: 'rule', glob: rule.glob }

    return undefined
  }
}

/** A non-literal or unknown `hydrate` export, and an unknown rule value: one message each. */
function invalidHydrateDeclarations(
  routes: readonly FileRoute[],
  rules: import('./route-modes').RouteRules | undefined,
): string[] {
  const problems: string[] = []
  for (const r of routes) {
    if (hydrateValueOf(r) !== 'invalid') continue
    problems.push(
      r.exports?.hydrateLiteral === undefined
        ? `"${r.filePath}": \`hydrate\` must be a string literal (\`export const hydrate = 'islands'\`): the build reads it without running the module.`
        : `"${r.filePath}": \`hydrate = ${r.exports.hydrateLiteral}\` is not a hydration mode. Use 'islands' or 'app'.`,
    )
  }
  for (const [glob, rule] of Object.entries(rules ?? {})) {
    const value = (rule as { hydrate?: unknown } | undefined)?.hydrate
    if (value === undefined || isHydrateValue(value)) continue
    problems.push(
      `routeRules[${JSON.stringify(glob)}].hydrate = ${JSON.stringify(value) ?? String(value)} is not a hydration mode. Use 'islands' or 'app'.`,
    )
  }

  return problems
}

/** `''` for the page's own export, else where the page inherited `hydrate` from. */
function hydrateSourceLabel(source: HydrateSource): string {
  if (source.via === 'file') return ''
  if (source.via === 'layout') return ', from its _layout'

  return `, from routeRules[${JSON.stringify(source.glob)}]`
}

/**
 * `export const hydrate = 'islands' | 'app'` and `routeRules: { '/x/**': {
 * hydrate } }` (#4371) — the checks the build needs before it can honour the
 * declaration, run wherever the routes module is generated (dev and every
 * build):
 *
 *   - the value is `'islands'` or `'app'`, and an export is a string literal:
 *     the server, the SSG and the client read it from the route record
 *     without running the route module, so a computed value would silently
 *     do nothing;
 *   - an islands-only page is not rendered `spa`: an SPA page has no server
 *     HTML to keep, so "static HTML plus its islands" cannot exist there.
 *
 * The cascade matches the runtime's merged `route.meta` (the page's own
 * declaration, else its nearest `_layout`'s, else the rule `applyHydrateRules`
 * stamps); the render mode comes from the one file-level resolver
 * (`createFileRouteModeResolver`), so routeRules and `mode: 'auto'` are
 * covered. Throws one `[Pyreon]` error listing every file and rule.
 */
export function assertHydrateExports(
  routes: readonly FileRoute[],
  appMode: RenderMode | 'auto',
  rules?: import('./route-modes').RouteRules,
): void {
  const problems = invalidHydrateDeclarations(routes, rules)
  const resolveHydrate = createHydrateResolver(routes, rules)
  const resolveMode = createFileRouteModeResolver(routes, appMode, rules)
  const isIslandsOnly = islandsOnlyPages(routes, rules)
  for (const r of routes) {
    if (r.isLayout || r.isError || r.isLoading || !isIslandsOnly(r)) continue
    // A not-found page is shown at addresses without a route, in the mode of the app.
    if ((r.isNotFound ? appMode : resolveMode(r).mode) !== 'spa') continue
    const from = hydrateSourceLabel(resolveHydrate(r)!)
    const where = r.isNotFound ? 'the not-found page' : r.urlPath
    const fix = `Write \`export const hydrate = 'app'\` in the page${r.isNotFound ? '' : ", or give it a server render mode (`export const renderMode = 'ssg'`)"}.`
    problems.push(
      `"${r.filePath}" (${where}) is islands-only (\`hydrate = 'islands'\`${from}) but renders as 'spa', which has no server HTML to keep. ${fix}`,
    )
  }
  if (problems.length > 0) {
    throw new Error(`[Pyreon] Invalid \`hydrate\` declaration(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`)
  }
}

/**
 * True when every page of the app is islands-only (#4371): every page route
 * resolves `hydrate` to `'islands'` (its own export, a `_layout`, or a
 * `routeRules` glob), and so does every not-found page (its own export or a
 * `_layout`: rules are matched by URL and never reach the not-found fallback).
 * The browser then never starts the app on any page, so the client build
 * needs no route code at all (see `loadRoutesModule` in vite-plugin.ts).
 * False for an app with no pages.
 */
export function everyPageIslandsOnly(
  routes: readonly FileRoute[],
  rules: import('./route-modes').RouteRules | undefined,
): boolean {
  const pages = routes.filter((r) => !r.isLayout && !r.isError && !r.isLoading)

  return pages.some((r) => !r.isNotFound) && pages.every(islandsOnlyPages(routes, rules))
}

/** Which pages are islands-only. Rules are matched by URL, so none reaches a not-found page. */
export function islandsOnlyPages(
  routes: readonly FileRoute[],
  rules: import('./route-modes').RouteRules | undefined,
): (page: FileRoute) => boolean {
  const resolveHydrate = createHydrateResolver(routes, rules)

  return (page) => {
    const effective = resolveHydrate(page)

    return effective?.value === 'islands' && !(page.isNotFound && effective.via === 'rule')
  }
}

/**
 * `routeRules` `hydrate` (#4371), applied by declaration: a page that neither
 * declares `hydrate` itself nor inherits one from a `_layout`, and that a rule
 * with `hydrate` matches, gets the rule's value as if the page exported it.
 * The generator then inlines it as `meta.hydrate`, so the server, the SSG,
 * dev SSR and the client's navigation guard all read one value from the
 * route record and nothing at runtime needs to know about rules. A page or
 * layout export always wins (the precedence `renderMode` has). Run after
 * `assertHydrateExports`, whose messages name the rule.
 */
export function applyHydrateRules(
  routes: FileRoute[],
  rules: import('./route-modes').RouteRules | undefined,
): FileRoute[] {
  if (!rules || !Object.values(rules).some((r) => r?.hydrate !== undefined)) return routes
  const resolveHydrate = createHydrateResolver(routes, rules)

  return routes.map((r) => {
    if (r.isLayout || r.isError || r.isLoading || r.isNotFound) return r
    const effective = resolveHydrate(r)
    if (effective?.via !== 'rule') return r

    return {
      ...r,
      exports: {
        ...(r.exports ?? EMPTY_EXPORTS),
        hasHydrate: true,
        hydrateLiteral: JSON.stringify(effective.value),
      },
    }
  })
}

/**
 * Read the PURE-literal initializers of arbitrary `export const NAME = …`
 * declarations in a route file — the same parser + literal rules
 * `detectRouteExports` uses for `meta` / `renderMode` / `revalidate`, but
 * for deploy-time metadata (`runtime`, `schedule`) that never reaches the
 * generated routes module.
 *
 * Each result distinguishes three states, because a build that silently
 * ignores a declaration it could not read is the bug class the deploy
 * manifest exists to prevent:
 *   - absent from the map        → the file does not export NAME at all
 *   - `{ literal: '"edge"' }`    → exported, pure literal (JS source text)
 *   - `{ literal: undefined }`   → exported, but NOT a pure `const` literal
 *
 * @internal
 */
export function readLiteralExports(
  source: string,
  filename: string,
  names: readonly string[],
): Map<string, { literal: string | undefined }> {
  const lang = routeLang(filename)
  const out = new Map<string, { literal: string | undefined }>()
  let staticExports: StaticExports
  try {
    staticExports = parseSync(filename, source, { sourceType: 'module', lang }).module.staticExports
  } catch {
    return out
  }
  for (const stmt of staticExports) {
    for (const entry of stmt.entries) {
      if (entry.isType || entry.exportName.kind !== 'Name') continue
      const name = entry.exportName.name
      if (name === null || !names.includes(name)) continue
      const local = entry.moduleRequest === null && entry.localName.name === name
      out.set(name, {
        literal: local
          ? constInitializerLiteral(source.slice(stmt.start, stmt.end), name, lang)
          : undefined,
      })
    }
  }

  return out
}
