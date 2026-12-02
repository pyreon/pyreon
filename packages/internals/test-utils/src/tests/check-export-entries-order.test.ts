import { describe, expect, it } from 'vitest'
import { conditionOrderViolations } from '../../../../../scripts/check-export-entries'

// Invariant 6 of check-export-entries (#5019): resolution follows the key
// order of a conditions object, so a split export's server conditions must
// precede `browser`, and `browser` must precede the fallbacks.
const ok = {
  bun: './src/index.ts',
  'pyreon-server': './lib/index.js',
  workerd: './lib/index.js',
  worker: './lib/index.js',
  'edge-light': './lib/index.js',
  deno: './lib/index.js',
  browser: './lib/browser.js',
  import: './lib/index.js',
  types: './lib/types/index.d.ts',
}

const kinds = (cond: Record<string, unknown>) => conditionOrderViolations('p', '.', cond).map((v) => v.detail)

describe('check-export-entries: condition order', () => {
  it("accepts @pyreon/query's order, and any export without `browser`", () => {
    expect(kinds(ok)).toEqual([])
    expect(kinds({ bun: './src/index.ts', import: './lib/index.js', types: './lib/types/index.d.ts' })).toEqual([])
  })

  it('refuses a server condition after `browser`', () => {
    const { workerd, ...rest } = ok
    const bad = { ...rest, workerd }
    // `workerd` now sits after `browser` and `import`.
    expect(kinds(bad).join('\n')).toMatch(/`workerd` must come before `browser`/)
  })

  it('refuses `browser` after `import`', () => {
    const { browser, import: imp, types } = ok
    expect(kinds({ bun: ok.bun, 'pyreon-server': ok['pyreon-server'], import: imp, browser, types }).join('\n')).toMatch(
      /`browser` must come before `import`/,
    )
  })

  it('requires `pyreon-server` first', () => {
    const { 'pyreon-server': _ps, ...rest } = ok
    expect(kinds(rest).join('\n')).toMatch(/`pyreon-server` must be its first condition/)
    const { bun, workerd, ...others } = ok
    expect(kinds({ bun, workerd, ...others }).join('\n')).toMatch(/`pyreon-server` must be its first/)
  })

  it('refuses a server condition aimed at the browser build', () => {
    expect(kinds({ ...ok, workerd: './lib/browser.js' }).join('\n')).toMatch(
      /`workerd` must point at the same file as `import`/,
    )
    expect(kinds({ ...ok, 'pyreon-server': './lib/other.js' }).join('\n')).toMatch(/`pyreon-server` must point at the same file/)
  })
})
