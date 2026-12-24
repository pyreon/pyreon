import { afterEach, expect, it, vi } from 'vitest'
import { nameSkipped, reportSkipped } from '../note-lines'
import { stripAnsi } from '../term'

afterEach(() => {
  vi.restoreAllMocks()
})

it('names up to five folders and counts the rest', () => {
  expect(nameSkipped(['lib/'])).toBe('lib/')
  expect(nameSkipped(['a/', 'b/', 'c/', 'd/', 'e/', 'f/', 'g/'])).toBe('a/, b/, c/, d/, e/ and 2 more')
})

it('says on stderr what was skipped and how to include it, and nothing when nothing was', () => {
  const errors: string[] = []
  vi.spyOn(process.stderr, 'write').mockImplementation((text) => errors.push(stripAnsi(String(text))) > 0)
  reportSkipped('pyreon-lint .')
  reportSkipped('pyreon-lint .', [])
  expect(errors).toEqual([])
  reportSkipped('pyreon-lint .', ['lib/', 'dist/'])
  expect(errors.join('').replace(/\s+/g, ' ')).toMatch(/Skipped lib\/, dist\/\. .* pass the path: pyreon-lint \. lib\/ $/)
})
