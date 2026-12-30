/**
 * The parts of a page that the browser loads on demand while the server's HTML
 * shows them already, so their stylesheets belong into that HTML:
 *
 *   - its islands. The page says by name which ones it shows.
 *   - what `lazy()` loads where the browser does not run the code: anywhere on
 *     an islands-only page, and in an island that waits for the visitor or
 *     never becomes interactive. The stylesheet would come late or never.
 */
import type { Rolldown } from 'vite'

/** What Vite tells a plugin about the modules of a build. */
export type ModuleGraph = Pick<Rolldown.PluginContext, 'getModuleIds' | 'getModuleInfo' | 'resolve'>

export interface PageParts {
  /** The modules of each island, by its name. */
  islands: Map<string, string[]>
  /** The route files that load on demand, by id, each with what it loads with `lazy()`. An answer of the server names these when it shows them. */
  routes: Map<string, string[]>
  /** What the other route files load with `lazy()`. They are in the list of routes, and with it on every page: the layouts, the error pages, a page with a loader. */
  everywhere: string[]
}

/** These load their code by themselves, before the visitor sees the island or soon after the page. */
const STARTS_BY_ITSELF = new Set(['load', 'idle', 'visible'])

/**
 * `files` are the route files, by the ids that the routes module gives them,
 * with the module of each. In an app that starts on every page nothing counts
 * that they load with `lazy()`.
 */
export async function partsOf(graph: ModuleGraph, files: ReadonlyMap<string, string>, hasIslandsOnlyPages: boolean): Promise<PageParts> {
  const { ModuleSyntax, loaderCalls } = await import('@pyreon/vite-plugin/internal')
  /** The calls of `callee` in a module, each with the modules that it loads. */
  const callsIn = async (module: string, callee: 'island' | 'lazy'): Promise<{ name: string | undefined; hydrate: string | undefined; loaded: string[] }[]> => {
    const code = graph.getModuleInfo(module)?.code
    if (!code) return []

    return await Promise.all(
      loaderCalls(new ModuleSyntax(code, module), callee).map(async ({ name, hydrate, imports }) => {
        const found = await Promise.all(imports.map((source) => graph.resolve(source, module)))

        return { name, hydrate, loaded: found.flatMap((file) => (file ? [file.id] : [])) }
      }),
    )
  }
  /** What a module loads with `lazy()`, itself or in what it imports, and what is in those parts. */
  const lazyIn = async (start: string): Promise<string[]> => {
    const found = new Set<string>()
    const seen = new Set<string>()
    const visit = async (module: string): Promise<void> => {
      if (seen.has(module)) return
      seen.add(module)
      for (const file of graph.getModuleInfo(module)?.importedIds ?? []) await visit(file)
      for (const file of (await callsIn(module, 'lazy')).flatMap(({ loaded }) => loaded)) {
        found.add(file)
        await visit(file)
      }
    }
    await visit(start)

    return [...found]
  }

  const islands = new Map<string, string[]>()
  for (const module of graph.getModuleIds()) {
    for (const { name, hydrate, loaded } of await callsIn(module, 'island')) {
      if (!name) continue
      const parts = islands.get(name) ?? []
      parts.push(...loaded)
      if (hydrate === undefined || !STARTS_BY_ITSELF.has(hydrate)) {
        for (const file of loaded) parts.push(...(await lazyIn(file)))
      }
      islands.set(name, parts)
    }
  }
  const routes = new Map<string, string[]>()
  const everywhere: string[] = []
  for (const [id, module] of files) {
    const loaded = hasIslandsOnlyPages ? await lazyIn(module) : []
    if (graph.getModuleInfo(module)?.dynamicImporters.length) routes.set(id, loaded)
    else everywhere.push(...loaded)
  }

  return { islands, routes, everywhere }
}
