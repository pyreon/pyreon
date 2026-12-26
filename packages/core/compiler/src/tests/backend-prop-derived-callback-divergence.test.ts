/**
 * A const made from the props is put in inside JSX that a callback returns:
 *
 *   const cls = props.theme + '-btn'
 *   <ul>{props.items.map(i => <li class={cls}>{i}</li>)}</ul>
 *
 * `class` follows `props.theme` in each row, and the two backends write the same
 * code (`free_names` in native/src/lib.rs, `freeNames` in jsx.ts).
 */
import { describe, expect, it } from 'vitest'
import { transformJSX, transformJSX_JS } from '../jsx'

const js = (c: string): string => transformJSX_JS(c, 'c.tsx').code ?? ''
const rust = (c: string): string => transformJSX(c, 'c.tsx').code ?? ''

const CALLBACK_NESTED = `function C(props){ const cls = props.theme + '-btn'; return <List>{props.items.map(i => <li class={cls}>{i}</li>)}</List> }`
const TRANSITIVE_CB = `function C(props){ const a = props.x; const b = a + 1; return <List>{props.items.map(i => <li>{b}</li>)}</List> }`
const SHADOW_PARAM = `function C(props){ const a = props.x; return <ul>{props.items.map(a => <li>{a}</li>)}</ul> }`
const DIRECT = `function C(props){ const a = props.x; return <div>{a}</div> }`

describe('Round 7 — prop-derived inlining inside callback-nested JSX (JS≡Rust)', () => {
  it('JS backend inlines the prop-derived const in the callback (the contract)', () => {
    const out = js(CALLBACK_NESTED)
    // Walked (the `.map` child keeps the h() path): the inlined read is the
    // attribute's own accessor.
    expect(out).toContain("class={() => (props.theme + '-btn')}")
    expect(out).not.toMatch(/class=\{cls\}/)
  })

  it('CONTRACT: native backend now inlines callback-nested prop-derived (R7 fixed)', () => {
    expect(rust(CALLBACK_NESTED)).toBe(js(CALLBACK_NESTED))
    expect(rust(CALLBACK_NESTED)).toContain("class={() => (props.theme + '-btn')}")
  })

  it('CONTRACT: transitive prop-derived chain also inlines in a callback, both backends', () => {
    expect(rust(TRANSITIVE_CB)).toBe(js(TRANSITIVE_CB))
    expect(rust(TRANSITIVE_CB)).toContain('{() => ((props.x) + 1)}')
  })

  it('CONTRACT: a shadowing arrow param is NOT clobbered (filter prevents the R2 bug in Rust)', () => {
    // `items.map(a => <li>{a}</li>)` with outer `const a=props.x` — `a` is the
    // map param; recursing must NOT rewrite it to `(props.x)`.
    expect(rust(SHADOW_PARAM)).toBe(js(SHADOW_PARAM))
    expect(rust(SHADOW_PARAM)).not.toContain('(props.x) =>')
  })

  it('both backends agree on the DIRECT (non-callback) case (unchanged)', () => {
    expect(js(DIRECT)).toBe(rust(DIRECT))
  })
})
