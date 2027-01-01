/**
 * CPSE engine — the `styles()` extractVars mode.
 *
 * Proves the general engine: WITH an `extractVars` sink, every flat
 * `prop: value` declaration becomes a value-agnostic `prop: var(--u-<hash>)`
 * and the value lands in the sink — across `convert` (gap), `side` (padding),
 * `simple` (color), `convert_fallback` (width) kinds, reusing all of
 * processDescriptor's resolution. WITHOUT the sink the output is unchanged
 * (the off-path is byte-identical by construction — the existing
 * `styles.test.ts` suite is the regression lock for that).
 */
import { describe, expect, it } from 'vitest'
import { cpseVarName } from '../cpse'
import styles from '../styles/styles/index'

const mockCss = (strings: TemplateStringsArray, ...vals: unknown[]): string => {
  let r = ''
  for (let i = 0; i < strings.length; i++) {
    r += strings[i]
    if (i < vals.length) r += String(vals[i])
  }

  return r
}

describe('styles() CPSE extractVars mode', () => {
  it('OFF (no sink) → classic value-baked CSS (unchanged)', () => {
    const out = String(styles({ theme: { gap: 36 }, css: mockCss, rootSize: 16 }))
    expect(out).toContain('gap: 2.25rem;') // 36/16, value baked into the rule
  })

  it('ON → value-agnostic rule + the value in the sink (convert: gap)', () => {
    const vars: Record<string, string> = {}
    const out = String(styles({ theme: { gap: 36 }, css: mockCss, rootSize: 16, extractVars: vars }))
    const v = cpseVarName('gap')
    expect(out).toContain(`gap:var(${v});`) // value-agnostic
    expect(out).not.toContain('2.25rem') // value NOT in the rule
    expect(vars[v]).toBe('2.25rem') // …it's in the sink
  })

  it('ON → covers side (padding), simple (color), convert_fallback (width)', () => {
    const vars: Record<string, string> = {}
    const out = String(
      styles({
        theme: { padding: 8, color: 'red', width: 160 },
        css: mockCss,
        rootSize: 16,
        extractVars: vars,
      }),
    )
    expect(out).toContain(`padding:var(${cpseVarName('padding')});`)
    expect(out).toContain(`color:var(${cpseVarName('color')});`)
    expect(out).toContain(`width:var(${cpseVarName('width')});`)
    expect(vars[cpseVarName('padding')]).toBe('0.5rem') // 8/16
    expect(vars[cpseVarName('color')]).toBe('red') // simple passthrough
    expect(vars[cpseVarName('width')]).toBe('10rem') // 160/16
    // NO resolved values leak into the value-agnostic CSS.
    expect(out).not.toContain('0.5rem')
    expect(out).not.toContain('10rem')
    expect(out).not.toMatch(/:\s*red;/)
  })

  it('ON → breakpoint suffix gives per-breakpoint var names', () => {
    const vars: Record<string, string> = {}
    String(
      styles({ theme: { gap: 16 }, css: mockCss, rootSize: 16, extractVars: vars, breakpoint: 'sm' }),
    )
    expect(vars[cpseVarName('gap', 'sm')]).toBe('1rem')
    expect(cpseVarName('gap', 'sm')).not.toBe(cpseVarName('gap')) // distinct
  })

  it('CONSERVATIVE: already-var values are not double-wrapped (idempotent)', () => {
    const vars: Record<string, string> = {}
    const out = String(
      styles({ theme: { color: 'var(--brand)' }, css: mockCss, rootSize: 16, extractVars: vars }),
    )
    expect(out).toContain('color: var(--brand);') // left verbatim
    expect(Object.keys(vars)).toHaveLength(0) // nothing extracted
  })
})

// `cpseRewrite` bail arms — the guard contract that keeps CPSE safe on
// non-flat input: structural fragments (selectors / at-rules / url()) and
// empty fragments return UNCHANGED with no vars extracted; a malformed
// value-less token is left verbatim (never mangled into a var).
describe('cpseRewrite — bail arms', () => {
  it('returns an empty fragment unchanged', async () => {
    const { cpseRewrite } = await import('../cpse')
    const vars: Record<string, string> = {}
    expect(cpseRewrite('', vars)).toBe('')
    expect(Object.keys(vars)).toHaveLength(0)
  })

  it('returns a STRUCTURAL fragment unchanged (at-rule / nesting / url)', async () => {
    const { cpseRewrite } = await import('../cpse')
    const vars: Record<string, string> = {}
    const frag = '@media (min-width: 600px){ color: red; }'
    expect(cpseRewrite(frag, vars)).toBe(frag)
    expect(Object.keys(vars)).toHaveLength(0)
  })

  it('leaves a malformed value-less token verbatim, still rewriting its siblings', async () => {
    const { cpseRewrite } = await import('../cpse')
    const vars: Record<string, string> = {}
    const out = cpseRewrite('bogus-token; color: red;', vars)
    expect(out).toContain('bogus-token;')
    expect(out).toMatch(/color:var\(--u-[0-9a-z]+\);/) // rewriter emits compact form
    expect(Object.values(vars)).toContain('red')
  })

  it('a side before a wider one keeps its own value', () => {
    const vars: Record<string, string> = {}
    const out = String(
      styles({ theme: { marginTop: 0, marginY: 8 }, css: mockCss, rootSize: 16, extractVars: vars }),
    )
    const top = cpseVarName('margin-top')
    expect(out).toContain(`margin-top:var(${top});`)
    expect(vars[top]).toBe('0')
    expect(vars[cpseVarName('margin-bottom')]).toBe('0.5rem')
  })
})
