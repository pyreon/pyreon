import reactivityPlugin from '../../../../core/reactivity/src/native-plugin'
import { describe, expect, it } from 'vitest'
import { createCompiler, type CompilerPlugin } from '../index'

// `tier2Calls` names calls a package ships no native lowering for. A declaration of one gets the standing Tier-2 diagnostic naming the
// plugin and emits nothing — and, unlike `calls`, it does not CLAIM the name, so another module's same-named function is not read as
// this package's. A toy package proves the seam names no library.
const toy = (tier2Calls: readonly string[] | undefined): CompilerPlugin => ({
  name: '@acme/widgets',
  apiVersion: 2,
  modules: ['@acme/widgets'],
  ...(tier2Calls === undefined ? {} : { tier2Calls }),
})

const source = (from = '@acme/widgets') => `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { makeWidget } from '${from}'
export function App() {
  const own = makeWidget(1)
  const w = makeWidget(2)
  const n = signal(0)
  return <Stack><Text>{String(n())}</Text></Stack>
}`

const run = (plugin: CompilerPlugin, from?: string) => createCompiler({ plugins: [reactivityPlugin, plugin] }).transform(source(from), { target: 'swift' })

describe('tier2Calls', () => {
  it('reports the Tier-2 diagnostic for each declaration, naming the plugin and the binding, and declares nothing', () => {
    const r = run(toy(['makeWidget']))
    const hits = r.warnings.filter((w) => w.startsWith('makeWidget() declared (@acme/widgets, binding: `'))
    expect(hits).toHaveLength(2)
    expect(hits[0]).toContain('binding: `own`')
    expect(hits[1]).toContain('binding: `w`')
    expect(r.code).not.toMatch(/\bwidget\b|let own|let w\b/)
  })

  it('without the declaration the calls are not special', () => {
    expect(run(toy(undefined)).warnings.filter((w) => w.includes('Tier-2'))).toEqual([])
  })

  it('says nothing about a function of another package that has the name, and leaves it its name', () => {
    const r = run(toy(['makeWidget']), '@acme/mine')
    expect(r.warnings.filter((w) => w.includes('@acme/widgets'))).toEqual([])
    expect(r.code).toContain('makeWidget(1)')
  })

  it('REFUSES a malformed list by name', () => {
    expect(() => createCompiler({ plugins: [toy('makeWidget' as never)] })).toThrow('tier2Calls must be an array of callee names')
    expect(() => createCompiler({ plugins: [toy([''])] })).toThrow('tier2Calls must be an array of callee names')
  })
})
