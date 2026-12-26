/**
 * `Fragment` is a symbol at runtime and has to stay one for every place that
 * compares it, passes it to `h()` or stores it in a vnode. Its type also has a
 * call signature, so that TypeScript accepts `<Fragment key={id}>`; the JSX side
 * is in `fragment-tag.types-fixture.tsx`.
 */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { Fragment, h } from '../h'
import type { ComponentFn, VNode } from '../types'

describe('the type of Fragment', () => {
  it('is still a symbol at runtime, the one from the global registry', () => {
    expect(typeof Fragment).toBe('symbol')
    expect(Fragment).toBe(Symbol.for('Pyreon.Fragment'))
  })

  it('fits where a symbol or a vnode type is expected', () => {
    expectTypeOf(Fragment).toMatchTypeOf<symbol>()
    expectTypeOf(Fragment).toMatchTypeOf<VNode['type']>()
    expectTypeOf(Fragment).toMatchTypeOf<string | ComponentFn | symbol>()
  })

  it('works with h() and in a comparison', () => {
    const vnode = h(Fragment, { key: 'a' }, 'one', h('b', null, 'two'))

    expect(vnode.type === Fragment).toBe(true)
    expect(vnode.key).toBe('a')
    expect(h(Fragment, null).type).toBe(Fragment)
  })
})
