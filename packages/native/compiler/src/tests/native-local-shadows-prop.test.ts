// The documented `BaseEdge` custom edge of @pyreon/flow: `const edge = () => getBezierPath(…)` in a component whose
// `EdgeComponentProps` has an `edge` field. Two members `edge` do not build in Swift, so the helper has a name of its own
// there (`state-beside-prop.ts`, with its own test for state, functions and hooks beside a prop).
//
// Found by compiling every manifest `api[].example` through the real compiler.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'
import { FIRST_PARTY_VALIDATE_OPTIONS } from '../../../../../scripts/native-first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } from '../validate'

const edgeSource = (helper: string) => `import { BaseEdge, getBezierPath } from '@pyreon/flow'
import type { EdgeComponentProps } from '@pyreon/flow'
export function Wire(props: EdgeComponentProps) {
  const ${helper} = () => getBezierPath({ sourceX: props.sourceX(), sourceY: props.sourceY(), targetX: props.targetX(), targetY: props.targetY() })
  return <BaseEdge path={${helper}().path} label="wire" labelX={${helper}().labelX} labelY={${helper}().labelY} />
}`

describe('a helper that shares a name with a prop', () => {
  for (const helper of ['edge', 'curve']) {
    it(`\`${helper}\` says nothing`, () => {
      for (const target of ['swift', 'kotlin'] as const) {
        expect(transform(edgeSource(helper), { target }).warnings).toEqual([])
      }
    })
    it.skipIf(!isSwiftcAvailable())(`\`${helper}\` type-checks on Swift`, () => {
      const r = transform(edgeSource(helper), { target: 'swift' })
      const v = validateSwiftWithStubs(r.code, FIRST_PARTY_VALIDATE_OPTIONS)
      expect(v.ok, v.ok ? '' : String((v as { error?: string }).error)).toBe(true)
    })
    it.skipIf(!isKotlincAvailable())(`\`${helper}\` type-checks on Kotlin`, () => {
      const v = validateKotlin(transform(edgeSource(helper), { target: 'kotlin' }).code, FIRST_PARTY_VALIDATE_OPTIONS)
      expect(v.ok, v.ok ? '' : String((v as { error?: string }).error)).toBe(true)
    })
  }
  // The SECOND defect behind the same documented example: a helper wrapping a plugin function had no return type,
  // so on Swift it was a Void function and `curve().path` failed to compile — whatever the helper was called.
  it('a helper wrapping a flow path builder is typed (not a Void function)', () => {
    expect(transform(edgeSource('curve'), { target: 'swift' }).code).toMatch(/func curve\(\) -> PyreonFlowPathResult/)
    expect(transform(edgeSource('edge'), { target: 'swift' }).code).toMatch(/func edge_\(\) -> PyreonFlowPathResult/)
    // Kotlin infers an expression-bodied function's type itself; the Swift annotation is what was missing.
    for (const helper of ['edge', 'curve']) {
      expect(transform(edgeSource(helper), { target: 'kotlin' }).code).toContain(`fun ${helper}() = pyreonBezierPath`)
    }
  })
})
