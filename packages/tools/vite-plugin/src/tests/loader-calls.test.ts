import { describe, expect, it } from 'vitest'
import { loaderCalls } from '../island-calls'
import { ModuleSyntax } from '../module-syntax'

describe('the calls that load a component on demand', () => {
  const callsOf = (code: string, callee: 'island' | 'lazy') => loaderCalls(new ModuleSyntax(code, '/app/src/parts.tsx'), callee)
  const code = `
    const Counter = island(() => import('./Counter'), { name: 'Counter' })
    const Menu = island(() => import('./menu').then((m) => m.Menu), { hydrate: 'idle', name: 'Menu' })
    const Other = island(() => import('./Other'), { name: NAME })
    const load = () => import('./late')
    const Late = island(load, { name: 'Late' })
    const Dialog = lazy(() => import('./Dialog'))
  `

  it('have the imports of the loader, and the options that are written down', () => {
    expect(callsOf(code, 'island')).toEqual([
      { name: 'Counter', hydrate: 'load', imports: ['./Counter'] },
      { name: 'Menu', hydrate: 'idle', imports: ['./menu'] },
      { name: undefined, hydrate: 'load', imports: ['./Other'] },
    ])
    expect(callsOf(code, 'lazy')).toEqual([{ name: undefined, hydrate: 'load', imports: ['./Dialog'] }])
  })

  it.each([
    [`{ name: 'Menu', hydrate: WHEN }`],
    [`{ name: 'Menu', ...REST }`],
    [`OPTIONS`],
  ])('say nothing about `hydrate` when the call does not tell: %s', (options) => {
    expect(callsOf(`island(() => import('./menu'), ${options})`, 'island')).toMatchObject([{ hydrate: undefined }])
  })

  it.each([
    ['under the name that the import gives it', `import { lazy as onDemand } from '@pyreon/core'; onDemand(() => import('./Dialog'))`, 1],
    ['under a name in quotes', `import { 'lazy' as onDemand } from '@pyreon/core'; onDemand(() => import('./Dialog'))`, 1],
    ['without an import', `lazy(() => import('./Dialog'))`, 1],
    ['not something else with this name', `import { delay as lazy } from './time'; lazy(() => import('./Dialog'))`, 0],
    ['not the type', `import type { lazy as onDemand } from '@pyreon/core'; onDemand(() => import('./Dialog'))`, 0],
  ])('are found %s', (_where, text, count) => {
    expect(callsOf(text, 'lazy')).toHaveLength(count)
  })

  it('are none in a module without such a call, or one that does not parse', () => {
    expect(callsOf(`import('./Dialog')`, 'lazy')).toEqual([])
    expect(callsOf(`island(() => import('./Counter')`, 'island')).toEqual([])
  })
})
