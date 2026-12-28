// A lazy `search` that is asked before its module is there refuses every address. The console error must be explained.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

const MESSAGE =
  '[Pyreon Router] This lazy `search` is not loaded yet, so it refuses every address. Hand the `defineSearch(…)` itself to what is not a route.'

describe('diagnose: a lazy `search` that is not loaded', () => {
  it('names who asked too early, and what to hand over instead', () => {
    const found = diagnoseError(MESSAGE)
    expect(found?.cause).toContain('`lazySearch(…)`')
    expect(found?.fix).toContain('Hand the `defineSearch(…)` itself')
    expect(found?.fixCode).toContain('useUrlState(search)')
  })

  it('does not match another message about a `search`', () => {
    expect(diagnoseError('[Pyreon Router] The `search` of "/list" is a plain schema or function.')?.cause ?? '').not.toContain('lazySearch')
  })
})
