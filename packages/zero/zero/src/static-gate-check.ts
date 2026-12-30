/**
 * Build-time check: pages the prerender WROTE although code that decides per
 * request stands in front of them.
 *
 * A written page is a file, which the emitted server, a static host or a CDN
 * serves as it is. Middleware (the route's, a layout's or the server entry's)
 * never sees the request, and a guard that let the page through ran once,
 * during the build, for everybody. (One that did not decides again for each
 * visitor: see `_guardedInBuild`.) `mode: 'auto'` does not infer 'ssg' for a
 * page with route middleware or a guard, but a declared mode always wins.
 *
 * A page with a middleware of its own or of a layout stops the build, on every
 * host: it renders per request, or `ssg.withoutMiddleware` names it. The rest
 * is a warning, because the page may well be the same for every visitor: a
 * guard that let it through, app-wide middleware, and the middleware of a shell,
 * whose file holds nothing of the page.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findServerEntry, readEntryMiddleware } from './entry-source'
import { createLayoutChain, scanRouteFilesWithExports } from './fs-router'
import { hasServer } from './has-server'
import { expandRoutesForLocales } from './i18n-routing'
import { createPageFinder } from './page-paths'
import { matchesRouteGlob } from './route-globs'
import { stripLocalePrefix } from './seo-internals'
import type { FileRoute, ZeroConfig } from './types'

/** The URL paths a prerender wrote. */
export interface WrittenPaths {
  /** Pages rendered during the build, and the redirects written in place of a page. */
  rendered: readonly string[]
  /** `'spa'` pages of a static app, and pages that a guard did not let through: an empty shell, whose guard runs in the browser. */
  shells: readonly string[]
}

/** The written paths of one page file, and the files whose code does not decide about them. */
export interface StaticGate {
  /** The page's file, relative to the routes dir. */
  filePath: string
  paths: string[]
  /** An empty shell: see {@link WrittenPaths.shells}. */
  isShell: boolean
  /** Files with a `middleware` that covers the page: itself, then its layouts, nearest first. None for paths of `ssg.withoutMiddleware`. */
  middleware: string[]
  /** Files with a `guard` that covers the page, in the same order. */
  guards: string[]
}

/** Does `ssg.withoutMiddleware` name the page at `path`, as it is written or without the prefix of its language? */
function goesWithout({ ssg, i18n }: ZeroConfig, path: string): boolean {
  const names = i18n ? [path, stripLocalePrefix(path, i18n.locales, i18n.defaultLocale, 'prefix').unPrefixed] : [path]

  return ssg?.withoutMiddleware?.some((pattern) => names.some((name) => matchesRouteGlob(pattern, name))) === true
}

/** Group the written paths by page file, and keep the pages that middleware or a guard covers. */
export function findStaticGates(routes: readonly FileRoute[], written: WrittenPaths, config: ZeroConfig): StaticGate[] {
  const pageOf = createPageFinder(routes)
  const layoutsAbove = createLayoutChain(routes)
  const gates = new Map<string, StaticGate>()
  const add = (path: string, isShell: boolean): void => {
    const page = pageOf(path)
    if (!page) return
    // One line per file: its locales and enumerated paths have the same layouts.
    const isNamed = goesWithout(config, path)
    const key = JSON.stringify([page.filePath, isShell, isNamed])
    let gate = gates.get(key)
    if (!gate) {
      const chain = [page, ...layoutsAbove(page)]
      const filesWith = (name: 'hasMiddleware' | 'hasGuard'): string[] =>
        chain.filter((route) => route.exports?.[name]).map((route) => route.filePath)
      gate = {
        filePath: page.filePath,
        paths: [],
        isShell,
        middleware: isNamed ? [] : filesWith('hasMiddleware'),
        guards: isShell ? [] : filesWith('hasGuard'),
      }
      gates.set(key, gate)
    }
    gate.paths.push(path)
  }
  for (const path of written.rendered) add(path, false)
  for (const path of written.shells) add(path, true)

  return [...gates.values()].filter((gate) => gate.middleware.length > 0 || gate.guards.length > 0)
}

/** App-wide middleware of the server entry, and every path it does not run for. */
export interface EntryGate {
  entry: string
  paths: readonly string[]
}

const PATHS_SHOWN = 10

/** `/a, /b and 3 more` */
function listPaths(paths: readonly string[]): string {
  const shown = paths.slice(0, PATHS_SHOWN).join(', ')

  return paths.length > PATHS_SHOWN ? `${shown} and ${paths.length - PATHS_SHOWN} more` : shown
}

function describeGate(gate: StaticGate): string {
  const from = [
    ...(gate.middleware.length > 0 ? [`middleware in ${gate.middleware.join(', ')}`] : []),
    ...(gate.guards.length > 0 ? [`guard in ${gate.guards.join(', ')}`] : []),
  ].join('; ')

  return `    • ${listPaths(gate.paths)} (${gate.filePath}): ${from}`
}

/** Patterns of `ssg.withoutMiddleware` that name the pages of a file: `team/[id].tsx` is `/team/*`, in every language. */
function patternsFor(gate: StaticGate, scanned: readonly FileRoute[]): string[] {
  const { urlPath = '/' } = scanned.find(({ filePath }) => filePath === gate.filePath) ?? {}
  const pattern = urlPath.replace(/:[^/]*\*$/, '**').replace(/:[^/]+/g, '*')

  // `/**` is no pattern of the option: it would name the pages that come later, too.
  return pattern === '/**' ? gate.paths : [pattern]
}

/** Why the build stops, and what to do. `isStaticApp`: the build has no server. */
function formatStop(gates: readonly StaticGate[], scanned: readonly FileRoute[], isStaticApp: boolean): string {
  const patterns = [...new Set(gates.flatMap((gate) => patternsFor(gate, scanned)))]

  return [
    '[Pyreon] SSG: these prerendered pages have a middleware of their own or of a _layout above them. Middleware runs for a request, and a prerendered page is sent from its file, so it does not run for them:',
    ...gates.map((gate) => describeGate({ ...gate, guards: [] })),
    '  Say for each page which one it is:',
    isStaticApp
      ? "    • the middleware has to run: the app needs a server, zero({ mode: 'ssr' }) with an adapter that deploys one"
      : "    • the middleware has to run: export const renderMode = 'ssr' in the page, or 'isr' (it runs in front of the cache)",
    `    • the page is for everybody and needs none: zero({ ssg: { withoutMiddleware: [${listPaths(patterns.map((pattern) => `'${pattern}'`))}] } })`,
  ].join('\n')
}

/** The build warning, or `undefined` when no written page is concerned. `isStaticApp`: the build has no server. */
export function formatStaticGateWarning(gates: readonly StaticGate[], isStaticApp: boolean, app?: EntryGate): string | undefined {
  const hasMiddleware = app !== undefined || gates.some((gate) => gate.middleware.length > 0)
  const hasGuard = gates.some((gate) => gate.guards.length > 0)
  if (!hasMiddleware && !hasGuard) return undefined
  // 'ssr' / 'isr' on a route is a build error in a static app: it has no server.
  const modes = isStaticApp
    ? ["    • zero({ mode: 'ssr' }) with an adapter that deploys a server  (this app has none that could decide)"]
    : [
        "    • export const renderMode = 'ssr'  (rendered per request, behind middleware and guards)",
        ...(hasMiddleware ? ["    • export const renderMode = 'isr'  (for middleware: it runs in front of the cache)"] : []),
      ]

  return [
    '[Pyreon] SSG: the build wrote the pages below as files, the same for every visitor. Code that decides per request does not decide about them:',
    ...gates.map(describeGate),
    ...(app ? [`    • every prerendered page (${listPaths(app.paths)}): middleware in ${app.entry}`] : []),
    ...(hasMiddleware ? ['  Middleware does not run when a prerendered page is served as a file.'] : []),
    ...(hasGuard
      ? [
          '  A guard ran once, during the build, and let these pages through: they are there with their loader data, for everybody.',
        ]
      : []),
    '  Fix one of:',
    ...modes,
    '    • remove the middleware or guard, or move the page out of that layout, if the page is the same for everybody',
  ].join('\n')
}

/**
 * Stop when a page of this build has a middleware that cannot run for it, and
 * print the warning for the rest. `logInfo` hears what the build cannot tell.
 */
export async function checkStaticGates(root: string, config: ZeroConfig, written: WrittenPaths, logInfo: (text: string) => void): Promise<void> {
  const paths = [...written.rendered, ...written.shells]
  if (paths.length === 0) return
  const routesDir = join(root, 'src', 'routes')
  // An app without file routes has no route middleware and no guards.
  const scanned = existsSync(routesDir) ? await scanRouteFilesWithExports(routesDir, config.mode) : []
  const routes = config.i18n ? expandRoutesForLocales(scanned, config.i18n) : scanned
  const entry = findServerEntry(root, config)
  const app = entry === undefined ? undefined : readEntryMiddleware(readFileSync(join(root, entry), 'utf-8'), entry)
  // In `mode: 'auto'` a page's own mode decides whether there is a server, if the adapter can deploy one.
  const isStaticApp = !hasServer(config._autoMode ? { ...config, mode: 'ssr' } : config)
  const gates = findStaticGates(routes, written, config)
  const stopped = gates.filter((gate) => !gate.isShell && gate.middleware.length > 0)
  if (stopped.length > 0) throw new Error(formatStop(stopped, scanned, isStaticApp))
  const asked = paths.filter((path) => !goesWithout(config, path))
  const text = formatStaticGateWarning(gates, isStaticApp, entry !== undefined && app?.mayRefuse && asked.length > 0 ? { entry, paths: asked } : undefined)
  // oxlint-disable-next-line no-console
  if (text !== undefined) console.warn(text)
  if (app?.open && !app.mayRefuse) {
    logInfo(
      `[Pyreon] The build cannot tell from ${entry} which middleware the app has. ` +
        'If it decides who may see a page: it does not run when a prerendered page is served as a file.',
    )
  }
  if (app?.setsCsp) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] \`cspMiddleware\` in ${entry} does not run when a prerendered page is served as a file, so the page goes out without its header. ` +
        'Set the header at your host or CDN.',
    )
  }
}
