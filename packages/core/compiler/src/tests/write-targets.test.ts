/**
 * A type layer or parentheses around a write target (`n!++`, `(n as number) = 6`)
 * change nothing: the name is written. The oracle is metamorphic: with the layer
 * taken out of the output, it has to be the output of the bare name. One table for
 * every rule that asks "is this name written", on both backends.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'
import { migrateToPlain } from '../plain-migrate'

type Emit = (source: string) => string

const backends: [string, Emit][] = [
  ['JavaScript', (source) => transformJSX_JS(source, 'write.tsx', { templatizeComponentChildren: true }).code],
]

try {
  const native = createRequire(import.meta.url)('../../native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string }
  }
  backends.push(['Rust', (source) => native.transformJsx(source, 'write.tsx', false, null, null, null, false, true).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const LAYERS = ['(n)', 'n!', '(n as any)', '(n satisfies unknown)', '((n as any)!)']

const WRITES = [
  'W = 6',
  'W += 1',
  'W++',
  '--W',
  '[W] = [6]',
  '[W = 1] = [6]',
  '[...W] = [6]',
  '({ a: W } = { a: 6 })',
  '({ a: W = 1 } = { a: 6 })',
  'for (W of [6]) {}',
  'for (W in { a: 6 }) {}',
]

const CASES = WRITES.flatMap((write) => LAYERS.map((layer) => [write.replace('W', layer), write.replace('W', 'n'), layer]))

/** Each source asks another rule about the write; `ok` says the bare name is judged right. */
const RULES: [string, (write: string) => string, (code: string) => boolean][] = [
  [
    'an element that is kept takes the value where the JSX stands',
    (write) => `function App() { let n = 5; const el = <p>{n}</p>; ${write}; return el }`,
    (code) => code.includes('}))(n)'),
  ],
  [
    'a row takes the counter that its loop changes, when the change can be followed',
    (write) => `function App() { let n = 5; return <ul>{xs.map((x) => { ${write}; return <li key={x.id}>{n}</li> })}</ul> }`,
    (code) => /\.map\(\(x\) => \{ (?:n|--)/.test(code) === code.includes(', 1, x.id))(n)'),
  ],
  [
    'a written signal name is not called',
    (write) => `const n = signal(0)\nconst App = () => <p title={(() => { ${write}; return n })()}>x</p>`,
    (code) => !/n\(\)(?:\)|!| as | satisfies )*\s*(?:=[^=]|\+\+|\+=)/.test(code),
  ],
  [
    'a written props parameter is not folded',
    (write) => `const App = (n) => { ${write}; return <Row label={n.label} /> }`,
    (code) => !/_p[pk]\(/.test(code),
  ],
]

describe.each(backends)('%s: a layer around a write target changes nothing', (_name, emit) => {
  describe.each(RULES)('%s', (_rule, source, ok) => {
    it.each(CASES)('%s', (write, bare, layer) => {
      const expected = emit(source(bare))
      expect(ok(expected)).toBe(true)
      const plain = (code: string): string => code.replaceAll(layer, 'n').replaceAll('(n)', 'n')
      expect(plain(emit(source(write)))).toBe(plain(expected))
    })
  })
})

describe('the plain-mode migration leaves a signal binding that is written', () => {
  it.each([...CASES.map(([write]) => write), ...WRITES.map((write) => write.replace('W', 'n')), '({ n } = { n: 6 })'])('%s', (write) => {
    const result = migrateToPlain(
      `import { signal } from '@pyreon/reactivity'\nexport function App() {\n  let n = signal(0)\n  const swap = () => { ${write} }\n  return <button onClick={swap}>{n()}</button>\n}\n`,
      'write.tsx',
    )
    expect(result.code).toBeNull()
    expect(result.declined.map((d) => d.code)).toContain('reassigned')
  })
})
