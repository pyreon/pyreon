/**
 * @pyreon/zero fs-route convention — THE single source of truth.
 *
 * The pure path→URL functions of zero's file-based router, extracted so every
 * consumer imports ONE implementation (the `scripts/test-paths.ts` precedent):
 *
 *  - `@pyreon/zero` `fs-router.ts` / `api-routes.ts` re-export these — the
 *    LOAD-BEARING consumer (route enumeration for SSG/SSR/dev, api-route
 *    registration). The bodies here are byte-behavior-identical ports of
 *    zero's original functions (zero was the source of truth; its full
 *    fs-router test suite runs against these re-exports unchanged).
 *  - `@pyreon/compiler` `project-scanner.ts` (`generateContext`) — previously
 *    carried comment-synced COPIES that had already diverged at birth
 *    (`isApiRouteFile` accepted `/api/` at any depth; zero's `isApiRoute`
 *    requires the top-level `api/` prefix — a nested `posts/api/x.ts` was
 *    reported as an API route zero never serves).
 *
 * Identity parity tests in zero's suite (`fs-route-convention-parity.test.ts`)
 * assert the re-exports ARE these functions, so a local copy can never be
 * silently reintroduced on either side.
 *
 * This module is deliberately dependency-free (no `node:*`, no `typescript`)
 * and lives on its own subpath (`@pyreon/compiler/fs-route-convention`) so
 * zero's server/plugin code can import it without cold-loading the whole
 * compiler (the main barrel pulls the TypeScript compiler API).
 */

/** Route-file extensions, in zero's fs-router precedence order. */
export const ROUTE_EXTENSIONS: readonly string[] = ['.tsx', '.jsx', '.ts', '.js']

/**
 * Special (non-navigable) route-file names. They configure the route tree
 * (`_layout` wraps children; `_error` / `_loading` / `_404` / `_not-found`
 * are fallbacks) but are not themselves URL routes — `filePathToUrlPath`
 * skips these segments (so a bare `_layout` maps to `/`).
 */
export const SPECIAL_ROUTE_FILES: ReadonlySet<string> = new Set([
  '_layout',
  '_error',
  '_loading',
  '_404',
  '_not-found',
])

/** Strip the first matching route extension (`.tsx` > `.jsx` > `.ts` > `.js`). */
export function stripRouteExtension(filePath: string): string {
  for (const ext of ROUTE_EXTENSIONS) {
    if (filePath.endsWith(ext)) return filePath.slice(0, -ext.length)
  }

  return filePath
}

/**
 * Detect whether a route file is an API route.
 * API routes are `.ts` or `.js` files inside the TOP-LEVEL `api/` directory
 * of the routes dir (`filePath` is relative to the routes dir). A nested
 * `posts/api/x.ts` is NOT an API route — zero registers it as a page route.
 * `.tsx` / `.jsx` files under `api/` are page routes too (they still SSR).
 */
export function isApiRoute(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/')
  return (
    normalized.startsWith('api/') &&
    (normalized.endsWith('.ts') || normalized.endsWith('.js')) &&
    !normalized.endsWith('.tsx') &&
    !normalized.endsWith('.jsx')
  )
}

/**
 * Convert an API route file path to a URL pattern.
 *
 * Examples:
 *   "api/posts.ts"        → "/api/posts"
 *   "api/posts/index.ts"  → "/api/posts"
 *   "api/posts/[id].ts"   → "/api/posts/:id"
 *   "api/[...path].ts"    → "/api/:path*"
 */
export function apiFilePathToPattern(filePath: string): string {
  let route = filePath
  // Remove extension (api routes are `.ts`/`.js` only — see isApiRoute)
  for (const ext of ['.ts', '.js']) {
    if (route.endsWith(ext)) {
      route = route.slice(0, -ext.length)
      break
    }
  }

  const segments = route.split('/')
  const urlSegments: string[] = []

  for (const seg of segments) {
    if (seg === 'index') continue

    // Catch-all: [...param]
    const catchAll = seg.match(/^\[\.\.\.(\w[\w-]*)\]$/)
    if (catchAll) {
      urlSegments.push(`:${catchAll[1]}*`)
      continue
    }

    // Dynamic: [param]
    const dynamic = seg.match(/^\[(\w[\w-]*)\]$/)
    if (dynamic) {
      urlSegments.push(`:${dynamic[1]}`)
      continue
    }

    urlSegments.push(seg)
  }

  return `/${urlSegments.join('/')}`
}

/**
 * Convert a page-route file path (WITHOUT extension) to a URL path pattern.
 *
 * Examples:
 *   "index"            → "/"
 *   "about"            → "/about"
 *   "users/index"      → "/users"
 *   "users/[id]"       → "/users/:id"
 *   "blog/[...slug]"   → "/blog/:slug*"
 *   "(auth)/login"     → "/login"         (group stripped — URL-invisible)
 *   "_layout"          → "/"              (layout marker)
 */
export function filePathToUrlPath(filePath: string): string {
  const segments = filePath.split('/')
  const urlSegments: string[] = []

  for (const seg of segments) {
    // Skip route groups "(name)" — URL-invisible (but they REMAIN tree
    // boundaries in zero's fs-router: see parseFilePath's dirPath handling)
    if (seg.startsWith('(') && seg.endsWith(')')) continue

    // Skip special files (_layout / _error / _loading / _404 / _not-found)
    if (SPECIAL_ROUTE_FILES.has(seg)) continue

    // "index" maps to the parent path
    if (seg === 'index') continue

    // Catch-all: [...param] → :param*
    const catchAll = seg.match(/^\[\.\.\.(\w[\w-]*)\]$/)
    if (catchAll) {
      urlSegments.push(`:${catchAll[1]}*`)
      continue
    }

    // Dynamic: [param] → :param
    const dynamic = seg.match(/^\[(\w[\w-]*)\]$/)
    if (dynamic) {
      urlSegments.push(`:${dynamic[1]}`)
      continue
    }

    urlSegments.push(seg)
  }

  // Empty segment list (root `index`, bare specials) already yields "/" —
  // the template literal is never falsy (zero's original carried a dead
  // `path || '/'` fallback; dropped here so V8 branch coverage stays real).
  return `/${urlSegments.join('/')}`
}

// ─── `export const revalidate` ──────────────────────────────────────────────

/** An ESTree node as `oxc-parser` produces it (only the fields read below). */
interface EsNode {
  type: string
  [key: string]: unknown
}

/** What a route file's `revalidate` export is, read without running the module. */
export type RevalidateExport =
  /** A valid value: seconds >= 0 (`0` = never cached) or `false` (cached until explicitly revalidated). */
  | { status: 'value'; value: number | false }
  /** `export let` / `export var`: reassignable, so not statically known. */
  | { status: 'not-const'; kind: string }
  /** A re-export from another module (`export { revalidate } from './x'`). */
  | { status: 're-export' }
  /** A const whose initializer is not a number literal or `false` (a reference, math, a call, a string, `true`, a negative number). */
  | { status: 'not-literal' }
  /** A number literal that is not a finite number >= 0. */
  | { status: 'out-of-range'; value: number }

const TS_EXPRESSION_WRAPPERS = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'ParenthesizedExpression',
])

/**
 * The value of a `revalidate` initializer node: the number a numeric literal
 * DENOTES (`86_400`, `0x3c`, `60.`, `1e3` are all valid) or `false`, with
 * TypeScript wrappers (`as const`, `satisfies`, `!`, `<T>`) and parentheses
 * removed. Anything else is not statically known.
 */
function revalidateInitValue(node: EsNode): RevalidateExport {
  if (TS_EXPRESSION_WRAPPERS.has(node.type)) return revalidateInitValue(node.expression as EsNode)
  if (node.type === 'Literal' && node.value === false) return { status: 'value', value: false }
  if (node.type === 'Literal' && typeof node.value === 'number' && node.bigint == null) {
    const value = node.value

    return Number.isFinite(value) && value >= 0 ? { status: 'value', value } : { status: 'out-of-range', value }
  }

  return { status: 'not-literal' }
}

/** The top-level `const NAME = …` initializer of `program`, if `NAME` is declared that way. */
function topLevelDeclaration(program: EsNode, name: string): { kind: string; init: EsNode | null } | undefined {
  for (const stmt of program.body as EsNode[]) {
    const decl = (stmt.type === 'ExportNamedDeclaration' ? stmt.declaration : stmt) as EsNode | null
    if (!decl || decl.type !== 'VariableDeclaration') continue
    for (const d of decl.declarations as EsNode[]) {
      const id = d.id as EsNode
      if (id.type === 'Identifier' && id.name === name) return { kind: decl.kind as string, init: (d.init as EsNode | null) ?? null }
    }
  }

  return undefined
}

/**
 * Read a route module's `revalidate` export from its parsed program
 * (`oxc-parser`), without running it. THE one reader: `@pyreon/zero`'s route
 * inliner and build manifest, and `@pyreon/lint`'s
 * `pyreon/revalidate-not-pure-literal`, all call it, so they cannot disagree.
 *
 * Supports `export const revalidate = <literal>` and a top-level
 * `const x = <literal>` exported as `revalidate` (`export { revalidate }`,
 * `export { x as revalidate }`). `undefined` when the module exports no
 * `revalidate`.
 */
export function readRevalidateExport(program: EsNode): RevalidateExport | undefined {
  for (const stmt of program.body as EsNode[]) {
    if (stmt.type !== 'ExportNamedDeclaration' || stmt.exportKind === 'type') continue
    const decl = stmt.declaration as EsNode | null
    if (decl?.type === 'VariableDeclaration') {
      for (const d of decl.declarations as EsNode[]) {
        const id = d.id as EsNode
        if (id.type !== 'Identifier' || id.name !== 'revalidate') continue
        if (decl.kind !== 'const') return { status: 'not-const', kind: decl.kind as string }

        return d.init ? revalidateInitValue(d.init as EsNode) : { status: 'not-literal' }
      }
      continue
    }
    const listed = exportListRevalidate(program, stmt)
    if (listed !== undefined) return listed
  }

  return undefined
}

/** `revalidate` exported through an export list of `stmt` (`export { revalidate }`, `export { x as revalidate }`), resolved to its declaration. */
function exportListRevalidate(program: EsNode, stmt: EsNode): RevalidateExport | undefined {
  for (const spec of (stmt.specifiers as EsNode[] | undefined) ?? []) {
    if (spec.exportKind === 'type') continue
    const exported = spec.exported as EsNode
    if ((exported.name ?? exported.value) !== 'revalidate') continue
    if (stmt.source) return { status: 're-export' }
    const local = spec.local as EsNode
    const found = topLevelDeclaration(program, (local.name ?? local.value) as string)
    if (found === undefined) return { status: 'not-literal' }
    if (found.kind !== 'const') return { status: 'not-const', kind: found.kind }

    return found.init ? revalidateInitValue(found.init) : { status: 'not-literal' }
  }

  return undefined
}

/** What to write instead, for a `revalidate` export that is not a valid value (shared wording for the build error and the lint rule). */
export function revalidateExportProblem(result: Exclude<RevalidateExport, { status: 'value' }>): string {
  const want = 'a number literal of seconds >= 0 (`0` = never cached) or `false` (cached until explicitly revalidated), e.g. `export const revalidate = 60`'
  switch (result.status) {
    case 'not-const':
      return `\`revalidate\` is declared with \`${result.kind}\`: declare it \`const\` (\`export const revalidate = 60\`), so its value is known without running the module.`
    case 're-export':
      return `\`revalidate\` is re-exported from another module: declare it in the route file itself as ${want}.`
    case 'out-of-range':
      return `\`revalidate\` is ${result.value}: it must be ${want}.`
    case 'not-literal':
      return `\`revalidate\` is not a literal (a reference, an expression, a string or \`true\`): it must be ${want}, read without running the module.`
  }
}

// Which folders hold build output, for every tool that walks a project. It is on
// this subpath because the subpath loads neither `typescript` nor `node:*`.
export { isBuildOutput } from './build-output'
