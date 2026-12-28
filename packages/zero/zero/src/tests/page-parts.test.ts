import { describe, expect, it } from 'vitest'
import { type ModuleGraph, partsOf } from '../page-parts'

/** A module graph of files in one folder: the code of each, with the files that it imports. */
function graphOf(files: Record<string, { code: string; imports?: string[] }>): ModuleGraph {
  return {
    getModuleIds: () => Object.keys(files).values(),
    getModuleInfo: (id: string) => files[id] && { code: files[id].code, importedIds: files[id].imports ?? [] },
    resolve: async (source: string) => (source === './gone' ? null : { id: `${source.replace(/^\.?\//, '/')}.tsx` }),
  } as unknown as ModuleGraph
}

const graph = graphOf({
  '/page.tsx': { code: `const Dialog = lazy(() => import('./Dialog')); import('./analytics')`, imports: ['/card.tsx', '/islands.ts'] },
  '/card.tsx': { code: `const Emoji = lazy(() => import('./Emoji').then((m) => m.Emoji)); const Gone = lazy(() => import('./gone'))`, imports: ['/page.tsx'] },
  '/islands.ts': {
    code: `
      export const Counter = island(() => import('./Counter'), { name: 'Counter' })
      export const Menu = island(() => import('./menu').then((m) => m.Menu), { hydrate: 'idle', name: 'Menu' })
      export const Other = island(() => import('./Other'), { name: NAME })
    `,
  },
  '/Dialog.tsx': { code: `const Close = lazy(() => import('./Close'))` },
})

describe('the parts of a page that the browser loads on demand', () => {
  it('are the islands of the app, by name', async () => {
    const { islands } = await partsOf(graph, [])
    expect(Object.fromEntries(islands)).toEqual({ Counter: ['/Counter.tsx'], Menu: ['/menu.tsx'] })
  })

  it('are the lazy components of an islands-only page, with those inside them', async () => {
    const { routes } = await partsOf(graph, [
      { id: '/page.tsx', islandsOnly: true },
      { id: '/card.tsx', islandsOnly: false },
      { id: '/missing.tsx', islandsOnly: true },
    ])
    expect(Object.fromEntries(routes)).toEqual({ '/page.tsx': ['/Emoji.tsx', '/Dialog.tsx', '/Close.tsx'], '/card.tsx': [], '/missing.tsx': [] })
  })
})
