/**
 * Universal file-path classifiers for lint rules.
 *
 * What belongs here:
 *   - Conventions that exist in every project the linter runs on
 *     (test files, example directories — the `*.test.*` convention
 *     is not Pyreon-specific).
 *
 * What does NOT belong here:
 *   - Monorepo-specific paths like `packages/core/runtime-dom/` —
 *     those are implementation knowledge of one particular codebase
 *     and have no meaning in a user's app. Exemptions for such paths
 *     belong in the consuming project's lint config via the
 *     `exemptPaths: string[]` rule option — see `utils/exempt-paths.ts`
 *     and the Pyreon monorepo's `.pyreonlintrc.json` at repo root for
 *     reference.
 */

/**
 * Matches files that are tests by convention. Universal — the
 * `*.test.*` / `*.spec.*` / `/tests/` / `/__tests__/` conventions
 * exist in every codebase this linter runs on, not just Pyreon.
 */
export function isTestFile(filePath: string): boolean {
  return (
    filePath.includes('/tests/') ||
    filePath.includes('/test/') ||
    filePath.includes('/__tests__/') ||
    filePath.includes('.test.') ||
    filePath.includes('.spec.')
  )
}

/**
 * Matches files that run on the SERVER by convention.
 *
 * Deliberately NOT a substring test. Two rules independently shipped
 * `filePath.includes('server')`, and the string `observer` contains `server` —
 * so `use-intersection-observer.ts`, a client-only hook, was classified as a
 * server file by both. Reproduced directly against `lintFile`: it fired.
 *
 * A role a rule gets wrong does not surface as an error. It silently applies
 * the wrong rule set, which is the same failure mode as a stale glob in an
 * `overrides` block — the thing a framework-aware linter exists to avoid.
 *
 * Matches, by word boundary rather than substring:
 *   - a `server/` PATH SEGMENT — `src/server/handler.ts`
 *   - a filename whose stem is or ends in `server`, delimited by `.` or `-` —
 *     `server.ts`, `foo.server.ts`, `entry-server.tsx`
 *
 * Does NOT match `observer.ts`, `use-resize-observer.ts`, `webserver-utils.ts`.
 */
export function isServerFile(filePath: string): boolean {
  const p = filePath.replace(/\\/g, '/')
  const base = p.slice(p.lastIndexOf('/') + 1)
  if (/(^|[.-])server\.[cm]?[jt]sx?$/.test(base)) return true

  return p.split('/').includes('server')
}

/** Where a file runs. `shared` is the safe default: it must satisfy BOTH sides. */
export type FileRole = 'server' | 'client' | 'shared' | 'build' | 'test'

const NODE_BUILTIN = /from\s+['"]node:|require\(\s*['"]node:/
const SERVER_ENTRY = /from\s+['"]@pyreon\/(?:zero\/server|server)['"]/
const CLIENT_ENTRY = /\bisland\s*\(|from\s+['"]@pyreon\/server\/client['"]/
/** Directories whose contents are tooling, not shipped app code. */
const BUILD_DIRS = new Set(['scripts', 'bench', 'benchmarks', 'e2e'])
/** Config-file stems, matched on the basename rather than by regex. */
const BUILD_CONFIG_STEMS = ['vite', 'vitest', 'playwright', 'rollup', 'esbuild', 'tsup']

/**
 * True when the file is an fs-router API route — `routes/api/**.ts`.
 *
 * Mirrors `@pyreon/compiler`'s `isApiRoute`, which the fs-router and the
 * api-route registry share so they cannot disagree. Reimplemented here rather
 * than imported because the linter must not take a dependency on the compiler
 * for a path test — but the SHAPE is deliberately identical: a `.ts`/`.js`
 * file under a top-level `api/` inside a routes dir. A `.tsx` under `api/` is
 * a page route and still renders, so it is NOT server-only.
 */
export function isApiRouteFile(filePath: string): boolean {
  // String operations, not a regex. The obvious `/(?:^|\/)routes\/(.+)$/`
  // backtracks polynomially on a path with many `/routes/a` repetitions —
  // CodeQL flagged it `js/polynomial-redos`, high severity, and it is a real
  // input class because a linter is handed whatever paths the caller has.
  // Slicing at the last `/routes/` is linear and says the same thing.
  const p = filePath.replace(/\\/g, '/')
  const marker = '/routes/'
  const idx = p.lastIndexOf(marker)
  const rel =
    idx >= 0 ? p.slice(idx + marker.length) : p.startsWith('routes/') ? p.slice(7) : null
  if (rel === null || !rel.startsWith('api/')) return false

  return TS_JS_EXT.some((e) => rel.endsWith(e))
}

/** Server-executable route extensions — `.tsx`/`.jsx` are page routes. */
const TS_JS_EXT = ['.ts', '.js', '.mts', '.mjs', '.cts', '.cjs']

/**
 * True when the file's NAME proves it only runs in the browser: a
 * `*.client.<ext>` file, a file named exactly `entry-client.<ext>`, or a file
 * under an `entry-client/` directory. These are never imported by the server
 * render, so a rule about what breaks during SSR has nothing to report there.
 *
 * Deliberately narrow. `api-client.ts`, `query-client.ts`, `db-client.ts` or
 * `entry-clientside.ts` say nothing about where they run, and the server runs
 * many of them (the create-zero template's `query-client.ts` runs per request),
 * so `no-window-in-ssr` must keep checking them.
 */
export function isClientOnlyPath(filePath: string): boolean {
  const p = filePath.replace(/\\/g, '/')
  const base = p.slice(p.lastIndexOf('/') + 1)
  if (/\.client\.[cm]?[jt]sx?$/.test(base) || /^entry-client\.[cm]?[jt]sx?$/.test(base)) return true

  return p.includes('/entry-client/') || p.startsWith('entry-client/')
}

/**
 * True when the file is a client-only entry or declares an island.
 *
 * The source markers (`island(`, an `@pyreon/server/client` import) say the
 * file REACHES the client, not that it runs only there: island declarations
 * and isomorphic code import from `@pyreon/server/client` too, and the server
 * renders them. SSR rules therefore use `isClientOnlyPath`, not this.
 */
export function isClientFile(filePath: string, source = ''): boolean {
  if (isClientOnlyPath(filePath)) return true
  // The broader name conventions the file ROLE has always used (`*-client.ts`,
  // anything under an `entry-client` path). A role picks which rule set
  // applies; it is not proof the server never runs the file.
  const p = filePath.replace(/\\/g, '/')
  if (/(^|[.-])client\.[cm]?[jt]sx?$/.test(p.slice(p.lastIndexOf('/') + 1))) return true
  if (p.includes('/entry-client')) return true
  return CLIENT_ENTRY.test(source)
}

/**
 * Resolve where a file runs, strongest signal first.
 *
 * Ordered by how much the signal PROVES, not by convenience: a `node:` import
 * cannot run in a browser, so it outranks any filename convention. Conventions
 * outrank the default. The default is `shared`, which is the strict answer —
 * a file that might run in both places has to satisfy both rule sets, and
 * guessing either side would silently disable the other's rules.
 */
export function resolveFileRole(filePath: string, source = ''): FileRole {
  if (isTestFile(filePath)) return 'test'
  // Proof — the module graph settles it.
  if (NODE_BUILTIN.test(source) || SERVER_ENTRY.test(source)) return 'server'
  if (isApiRouteFile(filePath)) return 'server'
  if (isClientFile(filePath, source)) return 'client'
  // Convention.
  if (isServerFile(filePath)) return 'server'
  if (isBuildFile(filePath)) return 'build'

  return 'shared'
}

/**
 * Does a rule declaring `appliesTo` run on this file?
 *
 * Plain membership — a rule that wants isomorphic files must SAY `'shared'`.
 *
 * The first cut auto-expanded `shared` to match `server` or `client`, on the
 * reasoning that an isomorphic file runs in both and should satisfy both. That
 * is true for a CONSTRAINT (`no-locale-dependent-format` genuinely applies to
 * any file that renders on both sides) and false for a ROLE (`no-sync-fs-in-
 * request-path` is about a request path, and a shared utility is not one).
 *
 * Measured on this repo, the auto-expansion produced 469 findings from the
 * floating-promise rule and 149 from the sync-fs rule — almost all in build
 * scripts and compiler internals, where both constructs are correct. Explicit
 * listing took them to a reviewable handful. A rule that wants both says both.
 */
export function roleMatches(appliesTo: readonly FileRole[], role: FileRole): boolean {
  return appliesTo.includes(role)
}

/** True when the file is build tooling rather than shipped app code. */
export function isBuildFile(filePath: string): boolean {
  const p = filePath.replace(/\\/g, '/')
  const segments = p.split('/')
  for (const seg of segments) if (BUILD_DIRS.has(seg)) return true
  const base = segments[segments.length - 1] ?? ''
  // `vite.config.ts`, `vitest.browser.config.ts` — split on '.' rather than
  // matching `[a-z.]*config`, which is the same backtracking shape.
  const parts = base.split('.')

  return parts.length >= 3 && BUILD_CONFIG_STEMS.includes(parts[0] ?? '') && parts.includes('config')
}
