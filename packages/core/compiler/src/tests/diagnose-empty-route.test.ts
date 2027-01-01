// The router's message about a route that has nothing to show (`match.ts` in @pyreon/router). Fed the exact text.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: a route that shows nothing', () => {
  it('names the route and its three ways to show something', () => {
    const d = diagnoseError('[Pyreon Router] The route "/about" shows nothing. Give it a `component`, `children` or a `redirect`.')
    expect(d?.cause).toContain('`/about`')
    expect(d?.fix).toContain('`children`')
    expect(d?.fixCode).toContain('redirect')
  })

  it('names the layout that has no page at its own address, and the file that gives it one', () => {
    const d = diagnoseError(
      '[Pyreon Router] "/app" is not found: the layout at "/app" has no page for its own address. ' +
        'Give it a child there: with @pyreon/zero an `index.tsx` beside its `_layout.tsx`. A page that returns `null` is enough.',
    )
    expect(d?.cause).toContain('"/app" is the own address of a layout')
    expect(d?.fix).toContain('`index.tsx`')
    expect(d?.fix).toContain('a page that returns `null` is enough')
  })

  it('does not match another message about a route', () => {
    expect(diagnoseError('The route "/about" has no title')?.cause ?? '').not.toContain('nothing to show')
  })
})
