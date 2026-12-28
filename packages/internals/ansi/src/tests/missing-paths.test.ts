import { afterEach, expect, it, vi } from 'vitest'
import { missingAnnotations, reportMissing } from '../missing-paths'
import { stripAnsi } from '../term'

afterEach(() => {
  vi.restoreAllMocks()
})

it('names each missing path on stderr, with the command and the fix', () => {
  const errors: string[] = []
  vi.spyOn(process.stderr, 'write').mockImplementation((text) => errors.push(stripAnsi(String(text))) > 0)
  reportMissing('pyreon check', [])
  expect(errors).toEqual([])
  reportMissing('pyreon check', ['typo/', 'src/gone.ts'])
  expect(errors).toHaveLength(2)
  expect(errors[0]).toMatch(/pyreon check · path not found: typo\/\n\s*fix: pass an existing file or directory/)
  expect(errors[1]).toContain('path not found: src/gone.ts')
})

it('makes one GitHub error annotation per path', () => {
  expect(missingAnnotations('pyreon-lint', [])).toEqual([])
  expect(missingAnnotations('pyreon-lint', ['typo/'])).toEqual([
    '::error title=pyreon-lint::path not found: typo/ — pass an existing file or directory',
  ])
})
