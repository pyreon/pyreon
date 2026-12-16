/**
 * A destructured props default is rewritten on a scratch copy (its reads are
 * re-emitted at each read site). Rendering that copy must cost the default's
 * own span, not the whole file: rendering the file per default made the pass
 * quadratic (2,000 defaults in 180 KB: 1.9 s vs 4.4 ms). Counted as work —
 * characters rendered — never as time.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import MagicString from 'magic-string'
import { transformPlain } from '../plain'

type NativePlain = (code: string, filename: string, known: string[] | null) => { code: string; renderedBytes?: number } | null

let nativePlain: NativePlain | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  nativePlain =
    (createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as { transformPlain?: NativePlain })
      .transformPlain ?? null
} catch {
  // JS-only run.
}

/** `n` components, each with a props default reading the plain state; a padded file. */
function source(n: number): { code: string; defaultChars: number } {
  const lines = [`'use plain'`, `import { state } from '@pyreon/core/plain'`, `let count = state(0)`]
  let defaultChars = 0
  for (let i = 0; i < n; i++) {
    const def = `count + ${i}`
    defaultChars += def.length
    lines.push(`export function C${i}({ v = ${def} }) { return <i title="${'x'.repeat(60)}">{v}</i> }`)
  }

  return { code: lines.join('\n'), defaultChars }
}

describe('Plain Mode — a props default renders only its own span', () => {
  it('JS: characters rendered for defaults stay within the defaults themselves', () => {
    const slice = vi.spyOn(MagicString.prototype, 'slice')
    const toString = vi.spyOn(MagicString.prototype, 'toString')
    try {
      const { code, defaultChars } = source(400)
      const out = transformPlain(code, 'c.tsx')!
      expect(out.code).toContain('(props.v ?? (count() + 399))')
      const sliced = slice.mock.results.reduce((n, r) => n + String(r.value).length, 0)
      // Each default renders its own text plus the `()` its read gained.
      expect(sliced).toBeLessThanOrEqual(defaultChars * 2)
      // One whole-file render (the output), not one per default.
      expect(toString.mock.calls.length).toBeLessThanOrEqual(2)
    } finally {
      slice.mockRestore()
      toString.mockRestore()
    }
  })

  it('Rust: the bytes rendered for defaults grow with the defaults, not with defaults × file size', () => {
    if (!nativePlain) return
    const small = source(500)
    const large = source(2000)
    const a = nativePlain(small.code, 'c.tsx', null)!
    const b = nativePlain(large.code, 'c.tsx', null)!
    expect(b.code).toContain('(props.v ?? (count() + 1999))')
    expect(a.renderedBytes).toBeLessThanOrEqual(small.defaultChars * 2)
    expect(b.renderedBytes).toBeLessThanOrEqual(large.defaultChars * 2)
    // Linear: 4× the defaults, about 4× the work (a whole-file render each would be ~16×).
    expect(b.renderedBytes! / a.renderedBytes!).toBeLessThan(6)
  })
})
