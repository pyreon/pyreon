import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

// #5136: the browser callers of a zero server action keep a short message in
// production. The strings are the REAL runtime text from
// `packages/zero/zero/src/action-wire.ts` (`readActionAnswer`,
// `followActionRedirect`) and `actions-core.ts` (`postAction`), in both their
// production and development forms.
describe('diagnoseError — a server action answer from the browser (#5136)', () => {
  it('explains a 2xx answer that did not come from the action endpoint', () => {
    for (const message of [
      '[Pyreon] Action failed: HTTP 200',
      '[Pyreon] Action failed: HTTP 204: the answer did not come from the action endpoint. Check that <base>/_zero/actions/* and page POSTs reach the zero server, not a static host or SPA fallback.',
    ]) {
      const d = diagnoseError(`Error: ${message}`)
      expect(d?.cause).toContain('did not come from the action endpoint')
      expect(d?.fix).toContain('/_zero/actions/')
    }
  })

  it('explains a refusal in front of the zero server', () => {
    for (const message of ['[Pyreon] Action failed: HTTP 502', '[Pyreon] Action failed: HTTP 403 Forbidden']) {
      const d = diagnoseError(message)
      expect(d?.cause).toContain('before the action answered')
      expect(d?.cause).toContain(message.slice(-3) === 'den' ? 'HTTP 403' : 'HTTP 502')
    }
  })

  it('explains a binary argument to a direct call, short and long form', () => {
    for (const message of [
      '[Pyreon] Server action action_1a2b was called directly with a binary argument',
      '[Pyreon] Server action action_1a2b was called directly with a File, which JSON sends as {}. Submit files with <Form> or useSubmission(action).submit(formData).',
    ]) {
      expect(diagnoseError(message)?.fix).toContain('useSubmission(action).submit(formData)')
    }
  })

  it('explains a redirect target that is not navigable', () => {
    expect(diagnoseError('Error: [Pyreon] Action redirect to "javascript:alert(1)" is not navigable')?.fix).toContain(
      "redirect('/dashboard')",
    )
  })

  it('does not claim unrelated messages', () => {
    for (const other of ['[Pyreon Router] data endpoint returned HTTP 401', 'Action failed: Internal Server Error', 'TypeError: x is not a function']) {
      expect(diagnoseError(other)?.cause ?? '').not.toContain('server action')
    }
  })
})
