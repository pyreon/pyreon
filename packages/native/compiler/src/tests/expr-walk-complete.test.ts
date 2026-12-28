// `forEachExpr` reaches every sub-expression of every ExprIR kind (#5233). It skipped template interpolations,
// `await`, JSON arguments and `new Map` / `new Set` arguments, so a check walking with it missed a call, a read or a
// write there (#5200's narrowing check narrowed past a writer inside a template). One sample per kind, keyed by the
// kind, so adding a kind to `ExprIR` without a sample here fails to compile.
import { describe, expect, it } from 'vitest'
import { forEachExpr } from '../expr-walk'
import { transform } from './first-party-plugins'
import type { ExprIR } from '../types'

const id = (name: string): ExprIR => ({ kind: 'identifier', name })

/** Every kind, each holding the marker `m` in its sub-expression slots (none for a leaf). */
const SAMPLES: { [K in ExprIR['kind']]: { expr: Extract<ExprIR, { kind: K }>; markers: number } } = {
  literal: { expr: { kind: 'literal', value: 1 }, markers: 0 },
  identifier: { expr: { kind: 'identifier', name: 'x' }, markers: 0 },
  call: { expr: { kind: 'call', callee: id('m'), args: [id('m')] }, markers: 2 },
  member: { expr: { kind: 'member', object: id('m'), property: 'p' }, markers: 1 },
  index: { expr: { kind: 'index', object: id('m'), index: id('m') }, markers: 2 },
  binary: { expr: { kind: 'binary', op: '+', left: id('m'), right: id('m') }, markers: 2 },
  comparison: { expr: { kind: 'comparison', op: '==', left: id('m'), right: id('m') }, markers: 2 },
  logical: { expr: { kind: 'logical', op: '&&', left: id('m'), right: id('m') }, markers: 2 },
  unary: { expr: { kind: 'unary', op: '!', argument: id('m') }, markers: 1 },
  update: { expr: { kind: 'update', op: '=', argument: id('m'), value: id('m') }, markers: 2 },
  ternary: { expr: { kind: 'ternary', cond: id('m'), then: id('m'), otherwise: id('m') }, markers: 3 },
  arrow: { expr: { kind: 'arrow', params: [], body: id('m') }, markers: 1 },
  'ext-expr': { expr: { kind: 'ext-expr', plugin: 'p', type: 'n', payload: {}, args: [id('m')] }, markers: 1 },
  'jsx-element': {
    expr: {
      kind: 'jsx-element',
      tag: 'Text',
      attrs: [{ kind: 'attr', name: 'a', value: id('m') }],
      children: [{ kind: 'expr', expr: id('m') }],
    },
    markers: 2,
  },
  'jsx-fragment': { expr: { kind: 'jsx-fragment', children: [{ kind: 'expr', expr: id('m') }] }, markers: 1 },
  array: { expr: { kind: 'array', elements: [id('m')] }, markers: 1 },
  object: { expr: { kind: 'object', fields: [{ name: 'f', value: id('m') }] }, markers: 1 },
  paren: { expr: { kind: 'paren', inner: id('m') }, markers: 1 },
  spread: { expr: { kind: 'spread', argument: id('m') }, markers: 1 },
  template: { expr: { kind: 'template', quasis: ['a', 'b'], exprs: [id('m')] }, markers: 1 },
  await: { expr: { kind: 'await', expr: id('m') }, markers: 1 },
  'json-parse': { expr: { kind: 'json-parse', arg: id('m') }, markers: 1 },
  'json-stringify': { expr: { kind: 'json-stringify', arg: id('m') }, markers: 1 },
  'new-collection': {
    expr: {
      kind: 'new-collection',
      collection: 'map',
      seed: id('m'),
      entries: [[id('m'), id('m')]],
      pairsFrom: { source: id('m'), param: 'x', key: id('m'), value: id('m') },
      copyOf: id('m'),
    },
    markers: 7,
  },
}

describe('forEachExpr visits every sub-expression of every kind (#5233)', () => {
  it.each(Object.entries(SAMPLES))('%s', (_kind, { expr, markers }) => {
    let seen = 0
    forEachExpr(expr as ExprIR, (n) => {
      if (n.kind === 'identifier' && n.name === 'm') seen++
    })
    expect(seen).toBe(markers)
  })
})

// The consequence it had: an effect whose only read sits in a template literal ran once and never again, because its
// dependency was not seen (`.onChange(of:)` / the `DisposableEffect` key were missing). The web reruns it.
describe('an effect re-runs on a read inside a template literal (#5233)', () => {
  const SRC = (body: string) => `import { Stack, Text } from '@pyreon/primitives'
import { signal, effect } from '@pyreon/reactivity'
export function App() {
  const count = signal(0)
  const log = signal('')
  effect(() => { ${body} })
  return <Stack><Text>{log()}</Text></Stack>
}`
  for (const [where, body] of [
    ['a template', 'log.set(`n=${count()}`)'],
    ['JSON.stringify', 'log.set(JSON.stringify(count()))'],
  ] as const) {
    it(`${where}: Swift .onChange(of: count), Kotlin DisposableEffect(count)`, () => {
      expect(transform(SRC(body), { target: 'swift' }).code).toContain('.onChange(of: count) { __pyEffect0() }')
      expect(transform(SRC(body), { target: 'kotlin' }).code).toContain('DisposableEffect(count) {')
    })
  }
})
