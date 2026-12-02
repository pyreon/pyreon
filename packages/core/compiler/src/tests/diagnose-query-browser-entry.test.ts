// `@pyreon/query`'s browser build running inside a server request (#5019):
// the backstop's error must be explained by diagnose. The message below is the
// one `packages/fundamentals/query/src/client.ts` throws.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

const THROWN =
  "[Pyreon] @pyreon/query's browser build is running on a server, where it would share data between " +
  'visitors. Resolve its default entry for server code and server-rendering tests: add the ' +
  '`pyreon-server` export condition.'

describe('diagnose: @pyreon/query browser build on a server', () => {
  it('explains the misresolved export condition and how to fix it', () => {
    const d = diagnoseError(THROWN)
    expect(d?.cause).toContain('resolved the `browser` export condition')
    expect(d?.fix).toContain('`pyreon-server` export condition')
    expect(d?.fix).toContain('customExportConditions')
    expect(d?.fixCode).toContain("customExportConditions: ['pyreon-server', 'browser']")
  })

  it('the message is the one @pyreon/query throws (so the entry cannot drift from it)', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../../../../fundamentals/query/src/client.ts'), 'utf8')
    const flat = source.replace(/'\s*\+\s*'|"\s*\+\s*"|"\s*\+\s*'|'\s*\+\s*"/g, '')
    expect(flat).toContain(THROWN.slice('[Pyreon] '.length))
  })

  it('does not match an unrelated query message', () => {
    expect(diagnoseError('[Pyreon] No QueryClient found. Wrap your app with <QueryClientProvider client={client}>.')?.cause ?? '').not.toContain(
      '`browser` export condition',
    )
  })
})
