/** Compile-time test: `ref` of every HTML tag has the element that the browser makes for it. */
import { describe, expectTypeOf, it } from 'vitest'
import type {} from '../jsx-runtime'
import type { RefCallback } from '../ref'

type Tags = keyof HTMLElementTagNameMap & keyof JSX.IntrinsicElements

/** The tags whose `ref` refuses a function for their own element. */
type Refused = {
  [K in Tags]: RefCallback<HTMLElementTagNameMap[K]> extends JSX.IntrinsicElements[K]['ref'] ? never : K
}[Tags]

describe('ref of a tag', () => {
  it('takes a function for the element of that tag', () => {
    expectTypeOf<Refused>().toBeNever()
    expectTypeOf<'div' | 'tr' | 'h1' | 'input'>().toExtend<Tags>()
  })
})
