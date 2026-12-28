/**
 * Which modules of a server build a page is made of, when the pages never run
 * in the browser (`hydrate = 'islands'`).
 *
 * The server has a route file whole. A page shows what its component, its error
 * component, its loader and its `meta` use. What the other exports use runs around the page
 * (`UNSHOWN_ROUTE_EXPORTS`), and so does the handler of an action, which the
 * page only names. The rules are those for the browser's copy of a file:
 * `withoutServerExports` and `transformServerActions`.
 */
import { parseSync } from 'oxc-parser'
import type { Rolldown } from 'vite'
import { ACTIONS_MODULE, transformServerActions } from './actions-transform'
import { type AstNode, moduleLang, walk } from './module-ast'
import { UNSHOWN_ROUTE_EXPORTS } from './route-exports'
import { withoutServerExports } from './route-server-exports'

type ModuleInfoOf = (id: string) => Pick<Rolldown.ModuleInfo, 'importedIds' | 'dynamicallyImportedIds'> | null
type Resolve = (specifier: string, importer: string) => Promise<{ id: string } | null>

/** Says whether a page uses what a module imports. */
type IsUsed = (imported: string) => boolean

export class ShownModules {
  /** For the modules of which a page uses only a part. */
  private readonly partly = new Map<string, IsUsed>()

  constructor(private readonly routeFiles: ReadonlySet<string>) {}

  /** Reads a module as it was written, before any transform. */
  async read(code: string, id: string, resolve: Resolve): Promise<void> {
    const isRoute = this.routeFiles.has(id)
    if (!isRoute && !code.includes(ACTIONS_MODULE)) return
    const named = transformServerActions(code, id, id, false) ?? code
    const shown = isRoute ? (withoutServerExports(named, id, UNSHOWN_ROUTE_EXPORTS) ?? named) : named
    if (shown === code) return
    const [all, used] = [importsOf(code, id), importsOf(shown, id)]
    const idsOf = async (specifiers: Iterable<string>): Promise<Set<string | undefined>> =>
      new Set(await Promise.all([...specifiers].map(async (one) => (await resolve(one, id))?.id)))
    const usedIds = await idsOf(used.specifiers)
    if (all.globs > 0 && used.globs === 0) {
      // Vite writes the imports of an `import.meta.glob`: only the others can be told by name.
      this.partly.set(id, (imported) => usedIds.has(imported))

      return
    }
    const goneIds = await idsOf([...all.specifiers].filter((one) => !used.specifiers.has(one)))
    this.partly.set(id, (imported) => usedIds.has(imported) || !goneIds.has(imported))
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
      const isUsed = this.partly.get(id)
      const imported = [...info.importedIds, ...info.dynamicallyImportedIds]
      queue.push(...(isUsed ? imported.filter(isUsed) : imported))
    }

    return found
  }
}

/** The specifiers that `code` imports, statically and on demand, and how often it calls `import.meta.glob`. */
function importsOf(code: string, filename: string): { specifiers: Set<string>; globs: number } {
  const specifiers = new Set<string>()
  const { program } = parseSync(filename, code, { sourceType: 'module', lang: moduleLang(filename) })
  walk(program, null, (node) => {
    if (!/^(?:Import(?:Declaration|Expression)|Export(?:Named|All)Declaration)$/.test(node.type)) return
    const value = (node.source as AstNode | null)?.value
    if (typeof value === 'string') specifiers.add(value)
  })

  return { specifiers, globs: code.split('import.meta.glob').length - 1 }
}
