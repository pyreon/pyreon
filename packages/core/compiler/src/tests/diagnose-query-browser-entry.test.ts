// `@pyreon/query`'s browser build running inside a server request (#5019):
// the backstop's error must be explained by diagnose. The message below is the
// one `packages/fundamentals/query/src/client.ts` throws.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

const THROWN =
  "[Pyreon] @pyreon/query's browser build is running on a server, where its QueryClient is not " +
  "request-scoped, so visitors could share data. The server build resolved the `browser` export condition: " +
  'drop `browser` from its resolve conditions, or add `workerd`, `worker` or `edge-light`.'

describe('diagnose: @pyreon/query browser build on a server', () => {
  it('explains the misresolved export condition and how to fix it', () => {
    const d = diagnoseError(THROWN)
    expect(d?.cause).toContain('resolved the `browser` export condition of @pyreon/query')
    expect(d?.fix).toContain('ssr.resolve.conditions')
    expect(d?.fixCode).toContain("target: 'webworker'")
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
