// An element that the browser renders without children is emptied by hydration, and the
// warning says so. The general entry for a mismatch fits its first half, and its advice
// (render the same on both sides) does not help when a script fills the element.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

const mismatch = '[Pyreon] Hydration mismatch (tag): expected nothing, got p at root > main > div'

const hint =
  '. The browser renders <div id="chart"> empty, so what it held was removed. If a script fills it, do that in a ref, or in the onMount of the component that renders it, ' +
  "or give the element dangerouslySetInnerHTML={{ __html: '' }}: hydration then keeps what it holds."

describe('diagnose: an element that hydration emptied', () => {
  it('names the element and says how to keep its content', () => {
    const found = diagnoseError(mismatch + hint)
    expect(found?.cause).toContain('`<div id="chart">`')
    expect(found?.fix).toContain("dangerouslySetInnerHTML={{ __html: '' }}")
  })

  it('leaves any other mismatch to its own entry', () => {
    const found = diagnoseError(mismatch)
    expect(found?.cause).toContain('The server rendered p')
    expect(found?.cause).not.toContain('without children')
  })
})
