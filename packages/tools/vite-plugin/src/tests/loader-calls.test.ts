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

  it('have the imports of the loader, and the name when it is written down', () => {
    expect(callsOf(code, 'island')).toEqual([
      { name: 'Counter', imports: ['./Counter'] },
      { name: 'Menu', imports: ['./menu'] },
      { name: undefined, imports: ['./Other'] },
    ])
    expect(callsOf(code, 'lazy')).toEqual([{ name: undefined, imports: ['./Dialog'] }])
  })

  it('are none in a module without such a call, or one that does not parse', () => {
    expect(callsOf(`import('./Dialog')`, 'lazy')).toEqual([])
    expect(callsOf(`island(() => import('./Counter')`, 'island')).toEqual([])
  })
})
