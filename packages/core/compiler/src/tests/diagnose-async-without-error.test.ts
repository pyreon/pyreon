import { expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

it('explains an <Async> whose source failed and that has no `error` prop', () => {
  const found = diagnoseError(
    '[Pyreon] <Async> received an error but has no `error` prop, so nothing was rendered. Pass `error={(e) => …}` to display it. (An <ErrorBoundary> does not show it: the source reports the error and does not throw it.)',
  )
  expect(found?.cause).toContain('has no `error` prop')
  expect(found?.fixCode).toContain('error={(e) =>')
})
