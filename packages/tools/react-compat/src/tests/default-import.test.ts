import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Root } from '../dom'
import ReactDOM, * as dom from '../dom'
import type { Dispatch, FC, ReactNode, SetStateAction } from '../index'
import React, * as react from '../index'

// React's packages are CommonJS, so `import React from 'react'` gives the module
// itself, types included. zustand, React Hook Form and many apps use that form.
describe.each([
  ['react', React, react],
  ['react-dom', ReactDOM, dom],
])('the default import of %s', (_name, defaultImport, namespace) => {
  it('carries every named export', () => {
    const byName: Record<string, unknown> = { ...defaultImport }
    const named = Object.entries(namespace).filter(([name]) => name !== 'default')

    expect(named.length).toBeGreaterThan(0)
    for (const [name, value] of named) expect(byName[name], name).toBe(value)
  })
})

describe('types of the default import (checked by tsc)', () => {
  it('React.* names the same types as the named imports', () => {
    expectTypeOf<React.FC<{ a: number }>>().toEqualTypeOf<FC<{ a: number }>>()
    expectTypeOf<React.ReactNode>().toEqualTypeOf<ReactNode>()
    expectTypeOf(() => React.useState(0)).returns.toEqualTypeOf<[number, Dispatch<SetStateAction<number>>]>()
  })

  it('ReactDOM.createRoot returns a Root', () => {
    expectTypeOf(ReactDOM.createRoot).returns.toEqualTypeOf<Root>()
  })
})
