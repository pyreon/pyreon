import { describe, expect, expectTypeOf, it } from 'vitest'
import React, * as compat from '../compat'
import * as hooks from '../hooks'
import * as main from '../index'

// `preact/compat` is aliased to `@pyreon/preact-compat/compat`: Preact's
// React-shaped API in one module — the main entry plus the hooks.
describe('@pyreon/preact-compat/compat', () => {
  it('re-exports every name of the main entry and of ./hooks', () => {
    const names = new Set(Object.keys(compat))
    for (const n of Object.keys(main)) expect(names, n).toContain(n)
    for (const n of Object.keys(hooks)) expect(names, n).toContain(n)
  })

  it('the hooks are the same functions (one render context)', () => {
    expect(compat.useState).toBe(hooks.useState)
    expect(compat.memo).toBe(hooks.memo)
    expect(compat.h).toBe(main.h)
  })

  // React code aliased to `preact/compat` starts with `import React from 'react'`.
  it('the default import carries every named export', () => {
    const byName: Record<string, unknown> = { ...React }
    const named = Object.entries(compat).filter(([name]) => name !== 'default')

    expect(named.length).toBeGreaterThan(0)
    for (const [name, value] of named) expect(byName[name], name).toBe(value)
    expectTypeOf(React.useState).toEqualTypeOf(hooks.useState)
  })

  it('only `preact/compat` has a default export, as in Preact', () => {
    expect(Object.keys(main)).not.toContain('default')
    expect(Object.keys(hooks)).not.toContain('default')
  })

  it('tells elements, fragments and memo components apart, as Preact 11.3 does', () => {
    const Row = compat.memo(function Row() {
      return null
    })
    const asks = (value: unknown) => [compat.isElement(value), compat.isFragment(value), compat.isMemo(value)]
    expect(asks(compat.h('a', null))).toEqual([true, false, false])
    expect(asks(compat.h(compat.Fragment, null))).toEqual([true, true, false])
    expect(asks(Row)).toEqual([false, false, true])
    for (const value of [compat.h(Row, null), 'x', null, undefined]) expect(asks(value).slice(1)).toEqual([false, false])
  })
})
