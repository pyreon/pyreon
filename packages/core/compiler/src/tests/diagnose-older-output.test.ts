// The error @pyreon/runtime-dom throws for output of an older compiler (`outdated` in
// runtime-dom/src/template.ts). Fed the exact text.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: a library that an older compiler built', () => {
  it('says what to build again', () => {
    const d = diagnoseError('[Pyreon] Compiled by an older @pyreon/compiler. Build this library again with the current one.')
    expect(d?.cause).toContain('A library ships JSX that an older @pyreon/compiler compiled')
    expect(d?.fix).toContain('Build the library again')
    expect(d?.fixCode).toContain('bun run build')
  })
})
