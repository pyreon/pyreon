/**
 * The parts of a page that the browser loads on demand while the server's HTML
 * shows them already, so their stylesheets belong into that HTML:
 *
 *   - its islands. The page says by name which ones it shows.
 *   - what `lazy()` loads on an islands-only page. The browser never loads the
 *     code of such a page, so the stylesheet would never come.
 */
import type { Rolldown } from 'vite'

/** A route file, by the id that the routes module gives it. */
export interface RouteFile {
  id: string
  /** The page is islands-only (`hydrate = 'islands'`). */
  islandsOnly: boolean
}

/** What Vite tells a plugin about the modules of a build. */
export type ModuleGraph = Pick<Rolldown.PluginContext, 'getModuleIds' | 'getModuleInfo' | 'resolve'>

export interface PageParts {
  /** The modules of each island, by its name. */
  islands: Map<string, string[]>
  /** What each route file loads with `lazy()` and shows without its own code, by its id. */
  routes: Map<string, string[]>
}

export async function partsOf(graph: ModuleGraph, routes: readonly RouteFile[]): Promise<PageParts> {
  const { ModuleSyntax, loaderCalls } = await import('@pyreon/vite-plugin/internal')
  /** What the calls of `callee` in a module load, each with the name it gives. */
  const loadedBy = async (module: string, callee: 'island' | 'lazy'): Promise<[name: string | undefined, file: string][]> => {
    const code = graph.getModuleInfo(module)?.code
    if (!code) return []
    const loaded = loaderCalls(new ModuleSyntax(code, module), callee).flatMap(({ name, imports }) =>
      imports.map(async (source): Promise<[string | undefined, string][]> => {
        const file = await graph.resolve(source, module)

        return file ? [[name, file.id]] : []
      }),
    )

    return (await Promise.all(loaded)).flat()
  }

  const islands = new Map<string, string[]>()
  for (const module of graph.getModuleIds()) {
    for (const [name, file] of await loadedBy(module, 'island')) {
      if (name) islands.set(name, [...(islands.get(name) ?? []), file])
    }
  }

  const lazyParts = async (route: string): Promise<string[]> => {
    const found = new Set<string>()
    const seen = new Set<string>()
    const visit = async (module: string): Promise<void> => {
      if (seen.has(module)) return
      seen.add(module)
      for (const file of graph.getModuleInfo(module)?.importedIds ?? []) await visit(file)
      for (const [, file] of await loadedBy(module, 'lazy')) {
        found.add(file)
        await visit(file)
      }
    }
    await visit(route)

    return [...found]
  }
  const parts = new Map<string, string[]>()
  for (const { id, islandsOnly } of routes) parts.set(id, islandsOnly ? await lazyParts(id) : [])

  return { islands, routes: parts }
}
