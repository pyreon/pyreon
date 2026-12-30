/** `mode: 'auto'` for the whole app: does what is in its folder need a server? */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { eachAppSource, scanActionModules } from './action-manifest'
import { resolveConfig } from './config'
import { resolveAutoModeSync } from './fs-router'
import { hasServer } from './has-server'
import type { ZeroConfig } from './types'

/**
 * An import of `serverIsland` from the packages that define it, in source or
 * in a library's built output (`import { serverIsland as e } from "@pyreon/zero"`).
 * A mention in a comment or a doc string does not count.
 */
export const SERVER_ISLAND_IMPORT =
  /import\s*\{[^}]*\bserverIsland\b[^}]*\}\s*from\s*['"]@pyreon\/(?:server(?:\/client)?|zero)['"]/

export interface AutoMode {
  mode: 'ssr' | 'ssg'
  /** How many page routes were read. */
  pages: number
  /** What needs a server although no page does: `src/routes/api/x.ts is an API route`. */
  because?: string
}

/**
 * The app-level pipeline of the app in `root`. A server answers the pages that
 * need one, and everything that is no page: an API route, a server action, the
 * content of a server island. With an adapter that deploys only files nothing
 * of that can be answered, so there only the pages decide.
 */
export function autoModeOf(root: string, config: ZeroConfig): AutoMode {
  const { mode, pages, apiRoutes } = resolveAutoModeSync(join(root, 'src', 'routes'), config.routeRules, {
    existsSync,
    readdirSync,
    readFileSync,
    statSync,
  })
  if (mode === 'ssr' || !hasServer({ ...resolveConfig(config), mode: 'ssr' })) return { mode, pages }
  const because = answeredByServer(root, apiRoutes)

  return because === undefined ? { mode, pages } : { mode: 'ssr', pages, because }
}

function answeredByServer(root: string, apiRoutes: readonly string[]): string | undefined {
  if (apiRoutes[0] !== undefined) return `src/routes/${apiRoutes[0]} is an API route`
  const named = (file: string): string => relative(root, file).split(sep).join('/')
  const [action] = scanActionModules(root).values()
  if (action !== undefined) return `${named(action)} defines a server action`
  let island: string | undefined
  eachAppSource(root, (file, code) => {
    if (SERVER_ISLAND_IMPORT.test(code)) island ??= file
  })

  return island && `${named(island)} has a server island`
}

/** The line that announces the decision. */
export function autoModeLine({ mode, pages, because }: AutoMode): string {
  return (
    `[Pyreon] mode: 'auto' → '${mode}' (${pages} page route(s) scanned${because === undefined ? '' : `, and ${because}, which needs a server`}; ` +
    'the build mode table shows the per-route inference — explicit renderMode exports and routeRules always win)'
  )
}
