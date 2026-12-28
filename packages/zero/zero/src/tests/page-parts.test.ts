import { describe, expect, it } from 'vitest'
import { type ModuleGraph, partsOf } from '../page-parts'

/** A module graph of files in one folder: the code of each, the files that it imports, and whether the list of routes loads it on demand. */
function graphOf(files: Record<string, { code: string; imports?: string[]; onDemand?: boolean }>): ModuleGraph {
  return {
    getModuleIds: () => Object.keys(files).values(),
    getModuleInfo: (id: string) => files[id] && { code: files[id].code, importedIds: files[id].imports ?? [], dynamicImporters: files[id].onDemand ? ['routes'] : [] },
    resolve: async (source: string) => (source === './gone' ? null : { id: `${source.replace(/^\.?\//, '/')}.tsx` }),
  } as unknown as ModuleGraph
}

const graph = graphOf({
  '/page.tsx': { code: `const Dialog = lazy(() => import('./Dialog')); import('./analytics')`, imports: ['/card.tsx', '/islands.ts'], onDemand: true },
  '/card.tsx': { code: `const Emoji = lazy(() => import('./Emoji').then((m) => m.Emoji)); const Gone = lazy(() => import('./gone'))`, imports: ['/page.tsx'] },
  '/layout.tsx': { code: `import { lazy as onDemand } from '@pyreon/core'; const Side = onDemand(() => import('./Side'))` },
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
    const { islands } = await partsOf(graph, new Map(), true)
    expect(Object.fromEntries(islands)).toEqual({ Counter: ['/Counter.tsx'], Menu: ['/menu.tsx'] })
  })

  it.each<[hydrate: string, isLinked: boolean]>([
    ['', false],
    [`{ name: 'Chat', hydrate: 'load' }`, false],
    [`{ name: 'Chat', hydrate: 'idle' }`, false],
    [`{ name: 'Chat', hydrate: 'visible' }`, false],
    [`{ name: 'Chat', hydrate: 'interaction' }`, true],
    [`{ name: 'Chat', hydrate: 'interaction(click)' }`, true],
    [`{ name: 'Chat', hydrate: 'media(print)' }`, true],
    [`{ name: 'Chat', hydrate: 'never' }`, true],
    [`{ name: 'Chat', hydrate: WHEN }`, true],
    [`{ name: 'Chat', ...REST }`, true],
  ])('are the lazy components of an island that may never run: %s', async (options, isLinked) => {
    const { islands } = await partsOf(
      graphOf({
        '/islands.ts': { code: `const Chat = island(() => import('./Chat'), ${options || `{ name: 'Chat' }`})` },
        '/Chat.tsx': { code: '', imports: ['/part.tsx'] },
        '/part.tsx': { code: `const Emoji = lazy(() => import('./Emoji'))` },
      }),
      new Map(),
      false,
    )
    expect(islands.get('Chat')).toEqual(isLinked ? ['/Chat.tsx', '/Emoji.tsx'] : ['/Chat.tsx'])
  })

  const files = new Map([
    ['/link/page.tsx', '/page.tsx'],
    ['/layout.tsx', '/layout.tsx'],
    ['/missing.tsx', '/missing.tsx'],
  ])

  it('are the lazy components of a route file, with those inside them, by its id when it loads on demand', async () => {
    const { routes, everywhere } = await partsOf(graph, files, true)
    expect(Object.fromEntries(routes)).toEqual({ '/link/page.tsx': ['/Emoji.tsx', '/Dialog.tsx', '/Close.tsx'] })
    expect(everywhere).toEqual(['/Side.tsx'])
  })

  it('are none of a route file in an app that starts on every page', async () => {
    const { routes, everywhere } = await partsOf(graph, files, false)
    expect(Object.fromEntries(routes)).toEqual({ '/link/page.tsx': [] })
    expect(everywhere).toEqual([])
  })
})
