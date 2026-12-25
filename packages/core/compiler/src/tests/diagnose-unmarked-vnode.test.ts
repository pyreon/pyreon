// Core's dev warning for a plain object with the keys of a VNode
// (`warnUnmarkedVNode` in core/src/child-text.ts), and what `tsc` says about
// the same object literal. Both fed as the exact text; tsc's in backticks, so that
// `audit_test_environment` does not read the shape it prints as code of this file.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

const MESSAGES = [
  '[Pyreon] A plain object with `type`, `props` and `children` was rendered as text. Only JSX and h() create a VNode, and one that went through JSON is a plain object again. If this object is meant to be a VNode, build it with JSX or `h(type, props, ...children)`.',
  `error TS2741: Property '$$pyreon' is missing in type '{ type: string; props: {}; children: never[]; key: null; }' but required in type 'VNode'.`,
  `error TS2739: Type '{ type: string; props: {}; children: never[]; }' is missing the following properties from type 'VNode': key, $$pyreon`,
]

describe('diagnose: an object with the keys of a VNode that is not one', () => {
  it.each(MESSAGES)('%s', (message) => {
    const d = diagnoseError(message)
    expect(d?.cause).toContain('Only JSX and h() create one')
    expect(d?.fix).toContain('Create the element with JSX or h()')
    expect(d?.fixCode).toContain("h('b', null, 'new')")
  })

  it('leaves the detached text binding to its own entry', () => {
    const d = diagnoseError('[Pyreon] A VNode was coerced to "[object Object]" in a text binding')
    expect(d?.cause).toContain('String()-coerced into a TEXT binding')
  })
})
