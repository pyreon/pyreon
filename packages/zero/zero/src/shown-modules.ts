/**
 * Which modules of a server build a page is made of, when the pages never run
 * in the browser (`hydrate = 'islands'`).
 *
 * The server has a route file whole. A page shows what its component, its error
 * component, its loader and its `meta` use. What the other exports use runs around the page
 * (`UNSHOWN_ROUTE_EXPORTS`), and so does the handler of an action, which the
 * page only names. The rules are those for the browser's copy of a file
 * (`withoutServerExports`): in doubt an import counts.
 */
import { parseSync } from 'oxc-parser'
import type { Rolldown } from 'vite'
import { SERVER_FN } from './actions-transform'
import { type AstNode, walk } from './module-ast'
import { UNSHOWN_ROUTE_EXPORTS } from './route-exports'
import { namesUsed, withoutServerExports } from './route-server-exports'

type ModuleInfoOf = (id: string) => Pick<Rolldown.ModuleInfo, 'importedIds' | 'dynamicallyImportedIds'> | null
type Resolve = (specifier: string, importer: string) => Promise<{ id: string } | null>

const NONE: ReadonlySet<string> = new Set()

export class ShownModules {
  /** What a module imports and no page uses, by its id. */
  private readonly unused = new Map<string, ReadonlySet<string>>()

  constructor(private readonly routeFiles: ReadonlySet<string>) {}

  /**
   * Reads what the build made of a module. In that code every import stands
   * where it is used, also one that a glob, a template (`` import(`./${name}.tsx`) ``)
   * or a plugin brought, and the types are gone.
   */
  async read(code: string, id: string, resolve: Resolve): Promise<void> {
    this.unused.delete(id)
    const isRoute = this.routeFiles.has(id)
    if (!isRoute && !code.includes(SERVER_FN)) return
    const { rest, names } = withoutActionHandlers(code)
    const shown = withoutServerExports(rest, 'module.js', isRoute ? UNSHOWN_ROUTE_EXPORTS : NONE, names) ?? rest
    if (shown === code) return
    const used = importsOf(shown)
    const gone = [...importsOf(code)].filter((specifier) => !used.has(specifier))
    const idsOf = async (specifiers: Iterable<string>): Promise<string[]> => {
      const found = await Promise.all([...specifiers].map((specifier) => resolve(specifier, id)))

      return found.flatMap((file) => file?.id ?? [])
    }
    const usedIds = await idsOf(used)
    this.unused.set(id, new Set((await idsOf(gone)).filter((one) => !usedIds.includes(one))))
  }

  /** The modules that the pages and layouts use, themselves with them. */
  all(moduleInfo: ModuleInfoOf): Set<string> {
    const found = new Set<string>()
    const queue = [...this.routeFiles]
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      if (found.has(id)) continue
      found.add(id)
      const info = moduleInfo(id)
      if (info === null) continue
      const unused = this.unused.get(id) ?? NONE
      queue.push(...[...info.importedIds, ...info.dynamicallyImportedIds].filter((one) => !unused.has(one)))
    }

    return found
  }
}

const parse = (code: string): AstNode => parseSync('module.js', code, { sourceType: 'module' }).program as unknown as AstNode

/** The server's code of a module without the handlers of its actions, and the names that those use. */
function withoutActionHandlers(code: string): { rest: string; names: ReadonlySet<string> } {
  const names = new Set<string>()
  if (!code.includes(SERVER_FN)) return { rest: code, names }
  let rest = code
  walk(parse(code), null, (node) => {
    if (node.type !== 'CallExpression' || (node.callee as AstNode).name !== SERVER_FN) return
    const handler = (node.arguments as AstNode[])[1]
    if (handler === undefined) return
    namesUsed(handler, names)
    rest = rest.slice(0, handler.start) + '0'.padEnd(handler.end - handler.start) + rest.slice(handler.end)

    return false
  })

  return { rest, names }
}

/** The specifiers that `code` imports, statically and on demand. */
function importsOf(code: string): Set<string> {
  const specifiers = new Set<string>()
  walk(parse(code), null, (node) => {
    if (!/^(?:Import(?:Declaration|Expression)|Export(?:Named|All)Declaration)$/.test(node.type)) return
    const value = (node.source as AstNode | null)?.value
    if (typeof value === 'string') specifiers.add(value)
  })

  return specifiers
}
