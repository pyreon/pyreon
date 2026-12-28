import { type Dirent, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { KnownUsers } from '@pyreon/vite-plugin/internal'
import type { Plugin } from 'vite'
import { collectFileRouteModes, detectRouteExports, everyPageIslandsOnly, scanRouteFilesWithExports } from './fs-router'
import type { RenderMode, ZeroConfig } from './types'

/**
 * Build-time flags for zero's CLIENT entry.
 *
 * `__ZERO_HYDRATE__` — `false` compiles hydration out of the client bundle.
 * `startClient` picks `hydrateRoot` or `mount` at runtime, so both were always
 * bundled; in an app that is SPA everywhere no page ever carries server HTML,
 * and the hydration machinery (~23 KB raw / ~7 KB gz, measured on kanban) was
 * pure weight. Defined `false` only when that is provably true, `true`
 * otherwise, and never in dev, so nothing changes while developing.
 *
 * `__ZERO_ISLANDS_ONLY__` — `false` compiles the islands-only page support
 * (#4371) out of `startClient`: the marker check that hands an islands-only
 * page to the islands runtime, and the navigation guard that turns a
 * navigation to one into a full page load. Defined `false` only when no route
 * file exports `hydrate` and no `routeRules` entry declares it (so no page
 * can be marked), `true` otherwise.
 *
 * `__ZERO_STORED_PAGES__` — `false` compiles the hydration of a stored page
 * out of `startClient`: such a page is answered for more addresses than the one
 * it was rendered for, and hydrates at the query it states. Defined `false`
 * only when nothing in the app stores one (`mayStorePages`). A page cache the
 * build cannot see stays correct: the client reads what the page states and
 * renders it afresh.
 *
 * `__ZERO_APP_PAGES__` — `false` when EVERY page is islands-only
 * (`everyPageIslandsOnly`): no page ever starts the app, so
 * `startClientLazy` compiles its app path (the dynamic import of zero's app
 * client, and with it the router) out of the client build. Kept, the router
 * stayed alive in the build, and an island that imports anything from
 * `@pyreon/router` (a `<Link>` in a kit component) shared a chunk with
 * all of it. `true` on any doubt.
 *
 * `__ZERO_SESSION__` — `false` when nothing in the project imports
 * `@pyreon/zero/session`: `startClient`, `<Form>` and an action call then
 * carry no code that clears the page when an answer ends the session
 * (`signed-out.ts`). `true` on any doubt.
 *
 * `__ZERO_USERS__` — `false` when nothing in the app signs a user out. The
 * client then does not follow a sign-out in another tab, and the `layout`
 * option is rendered without a `<UserScope>` around it. The answer is the one
 * of `@pyreon/vite-plugin` (`globalThis.__PYREON_USERS__`, `users-flag.ts`
 * there), which searches the sources and checks the finished files; zero adds
 * what it knows itself: `zero({ users })`, the sessions, and what it could not
 * look into when it searched for them (`api.pyreonUsers`). The server build
 * after it gets the same (`buildSsrBundle`).
 */
/** Any module under `@pyreon/server`'s `src/` or `lib/`, in a workspace or in `node_modules`. */
const SERVER_CLIENT_DIR = /[\\/](?:core|@pyreon)[\\/]server[\\/](?:src|lib)[\\/]/

/**
 * Zero's own `client-islands` module: its source file, or its hashed lib chunk.
 * Its own expression, joined to the directory one below with each side in a
 * group: written as one literal `a|b$`, the `$` binds to `b` only and reads as
 * if the whole pattern were anchored.
 */
const ZERO_ISLANDS_FILE = /[\\/]client-islands(?:-[\w-]+)?\.[cm]?[jt]s$/

/**
 * `@pyreon/reactivity`'s signal module (its source, or its `signal-<hash>.js`
 * lib chunk). Not a dependency of the runtime itself, so the runtime group
 * does not take it along; but nearly every island reads signals, and so does
 * an entry with any shared state (pyreon.dev's colour mode). Left out, it
 * landed in the entry or in a chunk of its own, and every island chunk
 * imported the reactive core from two places (measured on pyreon.dev:
 * about 450 B gzip per page against keeping it in the runtime).
 */
const SIGNAL_MODULE = /[\\/](?:core|@pyreon)[\\/]reactivity[\\/](?:src[\\/]signal\.[cm]?[jt]s|lib[\\/]_chunks[\\/]signal-[\w-]+\.js)$/

/**
 * The framework's browser runtime: `@pyreon/reactivity`, `@pyreon/core`,
 * `@pyreon/runtime-dom` and `@pyreon/server`, source or lib. `entry-deps`
 * leaves these to the runtime group, which takes what it needs as
 * dependencies, so code the entry and the islands share is never copied into
 * the entry.
 */
const FRAMEWORK_RUNTIME = /[\\/](?:core|@pyreon)[\\/](?:reactivity|core|runtime-dom|server)[\\/](?:src|lib)[\\/]/

/** `@pyreon/runtime-dom`, source or lib (an app with app pages: its own shared chunk). */
const RUNTIME_DOM_MODULE = /[\\/](?:core|@pyreon)[\\/]runtime-dom[\\/](?:src|lib)[\\/]/

/** The island bootstrap: each expression kept whole inside its own group. */
const ISLANDS_RUNTIME_BOOTSTRAP = new RegExp(`(?:${SERVER_CLIENT_DIR.source})|(?:${ZERO_ISLANDS_FILE.source})`)

/** The bootstrap plus the signal module (every page islands-only). */
const ISLANDS_RUNTIME_MODULE = new RegExp(`(?:${ISLANDS_RUNTIME_BOOTSTRAP.source})|(?:${SIGNAL_MODULE.source})`)

/**
 * The server-island marker code: `@pyreon/server`'s `server-island.ts` (or
 * its `_chunks/server-island-<hash>.js` lib chunk, which `@pyreon/server`
 * builds as a file of its own), the name validator only it uses in the
 * browser (`island-name.ts`; the runtime group otherwise took it in through
 * `@pyreon/server/client`'s re-exports), and zero's `client-server-islands`.
 */
const SERVER_ISLAND_MODULE =
  /[\\/](?:core|@pyreon)[\\/]server[\\/](?:src[\\/](?:server-island|island-name)\.[cm]?[jt]s|lib[\\/]_chunks[\\/]server-island-[\w-]+\.js)$|[\\/]client-server-islands(?:-[\w-]+)?\.[cm]?[jt]s$/

/**
 * `island()` and the island prop encoder: `@pyreon/server`'s `island.ts` and
 * `island-codec.ts` (from `lib/`, the `_chunks/island-<hash>.js` chunk that
 * `@pyreon/server`'s own build makes of both, apart from the decoder; see its
 * `vl-tools.config.mjs`). The browser runs them only when an island renders
 * another `island()` (a demo that embeds a live chart); hydrating an island
 * needs the decoder (`island-decode.ts`) alone. In the runtime group, every
 * islands-only page downloaded them: 1,147 B gzip per page on pyreon.dev.
 */
const ISLAND_DECLARATION_MODULE =
  /[\\/](?:core|@pyreon)[\\/]server[\\/](?:src[\\/]island(?:-codec)?\.[cm]?[jt]s|lib[\\/]_chunks[\\/]island-[\w-]+\.js)$/

/**
 * The search in the sources of the app and its dependencies. Loaded when a
 * build asks: `@pyreon/zero/server` reaches this file, and must not load Vite.
 */
const search = () => import('@pyreon/vite-plugin/internal')

export function clientFlagsPlugin(userConfig: ZeroConfig, appMode: string): Plugin {
  let usersFlag = ''
  const doubts: string[] = []

  return {
    name: 'pyreon-zero:client-flags',
    api: { pyreonUsers: { said: userConfig.users, doubts } satisfies KnownUsers },
    async config(viteConfig, env) {
      if (env.command !== 'build') return
      const root = resolve(viteConfig.root ?? process.cwd())
      const routesDir = join(root, 'src', 'routes')
      const hydrate = !isSpaEverywhere(userConfig, appMode, routesDir)
      const islandsOnly = rulesDeclareHydrate(userConfig) || mayDeclareIslandsOnly(routesDir)
      const sessions = await mayUseSessions(root, doubts)
      usersFlag = (await search()).USERS_FLAG
      const appPages = !(islandsOnly && (await allPagesIslandsOnly(userConfig, appMode, routesDir)))

      return {
        ...(islandsOnly && !env.isSsrBuild ? { build: islandsRuntimeChunk(!appPages) } : {}),
        define: {
          __ZERO_HYDRATE__: JSON.stringify(hydrate),
          __ZERO_ISLANDS_ONLY__: JSON.stringify(islandsOnly),
          __ZERO_STORED_PAGES__: JSON.stringify(await mayStorePages(userConfig, appMode, root)),
          __ZERO_APP_PAGES__: JSON.stringify(appPages),
          __ZERO_SERVER_ISLANDS__: JSON.stringify(userConfig.serverIslands === true || (await mayDeclareServerIslands(root))),
          __ZERO_SESSION__: JSON.stringify(sessions),
          __ZERO_USERS__: 'true',
          // Said here, `pyreon` does not have to find it out. It has the doubts from `api`.
          ...(sessions && doubts.length === 0 ? { [usersFlag]: 'true' } : {}),
        },
      }
    },
    configResolved({ environments }) {
      // `pyreon` comes before zero and has written its answer.
      for (const { define } of Object.values(environments)) if (define?.__ZERO_USERS__) define.__ZERO_USERS__ = String(String(define[usersFlag]) !== 'false')
    },
  }
}

/**
 * True only when no page can be server-rendered: the app mode is `spa`, no
 * `routeRules` entry declares another mode, and no route file mentions
 * `renderMode` at all. Every doubt answers `false` (keep hydration) — a wrong
 * `true` would drop the code a server-rendered page needs, a wrong `false`
 * costs only bytes.
 */
export function isSpaEverywhere(userConfig: ZeroConfig, appMode: string, routesDir: string): boolean {
  if (appMode !== 'spa') return false
  for (const rule of Object.values(userConfig.routeRules ?? {})) {
    const mode = (rule as { renderMode?: string }).renderMode
    if (mode !== undefined && mode !== 'spa') return false
  }
  // Walk with `withFileTypes` rather than `existsSync` + `statSync` before
  // each read: the entry type comes from the same `readdir` call, so there
  // is no separate check that the file could change after (CodeQL
  // js/file-system-race), and a missing routes dir is simply ENOENT.
  const stack = [routesDir]
  try {
    while (stack.length > 0) {
      const dir = stack.pop()!
      let entries: Dirent[]
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch (err) {
        // No routes directory at all: nothing can declare a render mode.
        if (dir === routesDir && (err as NodeJS.ErrnoException).code === 'ENOENT') return true
        throw err
      }
      for (const entry of entries) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) stack.push(full)
        // A symlink's target is unknown without a second stat — keep hydration.
        else if (entry.isSymbolicLink()) return false
        else if (/\.[mc]?[jt]sx?$/.test(entry.name) && readFileSync(full, 'utf-8').includes('renderMode')) {
          return false
        }
      }
    }
  } catch {
    return false
  }

  return true
}

/**
 * False only when the app stores no page: none is `isr` or `ssg` by the
 * resolver every build step asks (page, layout, rule, `mode: 'auto'`, app
 * mode), no rule names one for a single path, and nothing in `src/` wraps the
 * server in `createISRHandler`. Every doubt answers `true`, which costs only
 * bytes.
 */
export async function mayStorePages(userConfig: ZeroConfig, appMode: string, root: string): Promise<boolean> {
  const stores = (mode: RenderMode | undefined): boolean => mode === 'isr' || mode === 'ssg'
  if (Object.values(userConfig.routeRules ?? {}).some((rule) => stores(rule?.renderMode))) return true
  try {
    const mode = userConfig._autoMode ? 'auto' : (appMode as RenderMode)
    const pages = await collectFileRouteModes(join(root, 'src', 'routes'), mode, userConfig.routeRules)
    if (pages.some((page) => page.source === 'computed' || stores(page.mode))) return true
  } catch {
    return true
  }

  return (await search()).treeMatches(join(root, 'src'), /\bcreateISRHandler\b/)
}

/** True when a `routeRules` entry declares `hydrate` (#4371): it can mark pages too. */
export function rulesDeclareHydrate(userConfig: ZeroConfig): boolean {
  return Object.values(userConfig.routeRules ?? {}).some((rule) => rule?.hydrate !== undefined)
}

/**
 * True when any route file under `routesDir` exports `hydrate` (#4371), read
 * with the SAME detector the route generator uses, so a page the server can
 * mark is a page this answers `true` for. Every doubt (a symlink, an
 * unreadable tree) answers `true`: a wrong `false` would drop the code an
 * islands-only page needs, a wrong `true` costs only bytes.
 */
export function mayDeclareIslandsOnly(routesDir: string): boolean {
  const stack = [routesDir]
  try {
    while (stack.length > 0) {
      const dir = stack.pop()!
      let entries: Dirent[]
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch (err) {
        if (dir === routesDir && (err as NodeJS.ErrnoException).code === 'ENOENT') return false
        throw err
      }
      for (const entry of entries) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) stack.push(full)
        else if (entry.isSymbolicLink()) return true
        else if (/\.[mc]?[jt]sx?$/.test(entry.name)) {
          const source = readFileSync(full, 'utf-8')
          if (source.includes('hydrate') && detectRouteExports(source, entry.name).hasHydrate) return true
        }
      }
    }
  } catch {
    return true
  }

  return false
}

/**
 * An import of `serverIsland` from the packages that define it, in source or
 * in a library's built output (`import { serverIsland as e } from "@pyreon/zero"`).
 * A mention in a comment or a doc string does not count.
 */
const SERVER_ISLAND_IMPORT =
  /import\s*\{[^}]*\bserverIsland\b[^}]*\}\s*from\s*['"]@pyreon\/(?:server(?:\/client)?|zero)['"]/

/** The packages that define `serverIsland`; a package can only declare one through them. */
const SERVER_ISLAND_PROVIDERS = ['@pyreon/server', '@pyreon/zero']

/** `@pyreon/zero/session` as a module name: a static, a dynamic or a re-export import. */
const SESSION_IMPORT = /['"`]@pyreon\/zero\/session['"`]/

/**
 * Whether the build can contain a server island (`__ZERO_SERVER_ISLANDS__`;
 * `false` compiles the server-island support out of zero's islands-only
 * client). `true` when the app's `src/` imports `serverIsland`, or when any
 * package in its dependency tree that depends on `@pyreon/server` or
 * `@pyreon/zero` (the only way to declare one) does, in any of its files.
 * Every doubt answers `true`. What this cannot see (a `serverIsland` reached
 * through a dynamic `import()` of the provider) fails loudly instead: the
 * server render throws when a marker is rendered in a build that compiled
 * the support out (`server-island.ts`).
 */
export async function mayDeclareServerIslands(root: string): Promise<boolean> {
  const { dependencyMatches, treeMatches } = await search()

  return treeMatches(join(root, 'src'), SERVER_ISLAND_IMPORT) || dependencyMatches(root, SERVER_ISLAND_PROVIDERS, SERVER_ISLAND_IMPORT)
}

/**
 * Whether the build can contain `sessionMiddleware` (`__ZERO_SESSION__`).
 * `true` when any source of the project (not only `src/`: middleware may live
 * beside it) names `@pyreon/zero/session`, or a dependency that depends on
 * `@pyreon/zero` does. What this cannot see fails loudly instead:
 * `sessionMiddleware()` throws in a build that compiled the client half out.
 */
export async function mayUseSessions(root: string, doubts: string[] = []): Promise<boolean> {
  const { dependencyMatches, noteDoubts, treeMatches } = await search()
  const doubt = noteDoubts(root, doubts)
  const certain = treeMatches(root, SESSION_IMPORT, [], doubt) || dependencyMatches(root, ['@pyreon/zero'], SESSION_IMPORT, doubt)
  if (certain) doubts.length = 0

  return certain || doubts.length > 0
}

/**
 * True when every page under `routesDir` is islands-only, read with the same
 * scan and resolver the route generator uses. Every doubt (no routes, a scan
 * error) answers `false`: a wrong `true` would drop the app a page needs.
 */
export async function allPagesIslandsOnly(
  userConfig: ZeroConfig,
  appMode: string,
  routesDir: string,
): Promise<boolean> {
  try {
    const routes = await scanRouteFilesWithExports(routesDir, appMode as never)

    return everyPageIslandsOnly(routes, userConfig.routeRules)
  } catch {
    return false
  }
}

/**
 * The client build of an app with islands-only pages (#4371) puts
 * `@pyreon/server/client` (the islands runtime `client-islands` imports, and
 * `island()`) and `client-islands` itself in ONE chunk. Without it the bundler splits the runtime into
 * a dozen tiny chunks shared between the runtime and the island components,
 * and every islands-only page requested all of them: measured on pyreon.dev,
 * 36 files and 55,843 B gzip on the home page against 21 files and 51,100 B
 * with the group (the site carried this group in its own config before).
 * Vite merges it with an app's own `codeSplitting.groups`.
 */
interface ChunkGroup {
  name: string
  priority: number
  test?: RegExp | ((id: string) => boolean)
  tags?: '$initial'[]
  includeDependenciesRecursively?: boolean
}

/**
 * `allIslandsOnly` (every page islands-only, `__ZERO_APP_PAGES__` false): the
 * framework runtime the entry and the islands share goes in the runtime chunk
 * (see the groups). In an app with app pages the entry starts the app
 * (`startClient` imports core, runtime-dom and the router statically), so
 * the runtime keeps to its own dependencies and the entry keeps what it
 * imports: app pages never load the island hydration code.
 */
export function islandsRuntimeChunk(
  allIslandsOnly: boolean,
): { rolldownOptions: { output: { codeSplitting: { groups: ChunkGroup[] } } } } {
  // The server-island marker code loads only on a page with a server island
  // (`client-marker.ts` imports it on demand). Without its own group, the
  // runtime group pulled it in as a dependency of `@pyreon/server/client` (a
  // group takes its modules' dependencies along), so every islands-only page
  // downloaded it: about 600 B gzip on pyreon.dev. Its own dependencies (the
  // codec, the base) stay with the runtime.
  const serverIsland: ChunkGroup = { name: 'server-island', priority: 4, test: SERVER_ISLAND_MODULE, includeDependenciesRecursively: false }
  // `island()` and the encoder load with the islands that call `island()` in
  // the browser, never with the runtime (ISLAND_DECLARATION_MODULE).
  const islandDeclaration: ChunkGroup = { name: 'island', priority: 4, test: ISLAND_DECLARATION_MODULE, includeDependenciesRecursively: false }
  if (!allIslandsOnly) {
    return {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              serverIsland,
              islandDeclaration,
              // What the entry itself needs stays out of the shared chunks, so a
              // page with no island loads only the entry.
              { name: 'entry-deps', tags: ['$initial'], priority: 3 },
              // The DOM runtime and the reactive core it imports: what app
              // pages and islands share. Its own chunk, so an app page (whose
              // app client imports the renderer) never loads the island
              // hydration code below; in one group with it, every app page did.
              { name: 'pyreon-runtime', priority: 2, test: RUNTIME_DOM_MODULE },
              // `@pyreon/server/client` (the hydrator, the island codec, the
              // strategies: all under its own `src/`/`lib/`) and zero's own
              // `client-islands`: loaded by islands-only pages only. Without
              // their dependencies: a group takes its modules' dependencies
              // along, so a module the APP client shares with the island code
              // (zero's `object-literal.ts`, `@pyreon/core`'s environment
              // flags) landed in this chunk and every app page imported it
              // from here, hydrator and all (Vite 8.4 / Rolldown 1.3 placed
              // them so; 8.3 happened not to). Such a module now gets a shared
              // chunk of its own.
              { name: 'islands-runtime', priority: 1, test: ISLANDS_RUNTIME_BOOTSTRAP, includeDependenciesRecursively: false },
            ],
          },
        },
      },
    }
  }

  return {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            serverIsland,
            islandDeclaration,
            // What the entry needs and the framework runtime does not (the
            // client dispatch, the islands registry, Vite's preload helper,
            // the app's own entry code) stays in the entry, so a page with no
            // island loads only the entry when the entry imports nothing
            // reactive (zero's own client code does not: `client-lazy.ts`,
            // `client-marker.ts`).
            { name: 'entry-deps', tags: ['$initial'], priority: 3, includeDependenciesRecursively: false, test: (id: string) => !FRAMEWORK_RUNTIME.test(id) },
            {
              // `@pyreon/server/client`, zero's own `client-islands`, the
              // signal module, and everything they import (the reactive core,
              // the DOM runtime): ONE chunk, cached across pages, that the
              // entry and every island import the shared code from. A
              // framework module the entry needs too (an app's own signals) is
              // not copied into the entry: the entry imports it from here, as
              // the islands do.
              name: 'islands-runtime',
              priority: 2,
              test: ISLANDS_RUNTIME_MODULE,
            },
          ],
        },
      },
    },
  }
}
