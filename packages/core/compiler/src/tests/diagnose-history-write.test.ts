import { expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

it.each([
  'SecurityError: Attempt to use history.replaceState() more than 100 times per 10 seconds',
  // Pyreon's own line (`_writeHistory` of @pyreon/reactivity), which the app survives.
  '[Pyreon] The browser refused to write "/list?q=te" to the history, most likely because the page writes it too often (Safari allows 100 writes in 10 seconds).',
])('explains a refused history write: %s', (message) => {
  const found = diagnoseError(message)
  expect(found?.cause).toContain('rate-limits history writes')
  expect(found?.fix).toContain('Debounce')
})
