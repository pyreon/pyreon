/** An address is the input of a stranger: hand-edited, cut off, made up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUrlState } from '../index'
import { ownScope } from './helpers'

let warn: ReturnType<typeof vi.spyOn>

ownScope()

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  history.replaceState(null, '', '/')
})

const read = <T>(fallback: T, text: string): T => {
  history.replaceState(null, '', `/?f=${encodeURIComponent(text)}`)

  return useUrlState('f', fallback)()
}

describe('a value that is refused reads as the default, and development says why', () => {
  const nested = (levels: number) => `${'{"a":'.repeat(levels)}1${'}'.repeat(levels)}`
  const cases: [name: string, fallback: unknown, text: string, reason: string][] = [
    ['text that is no JSON', { a: 1 }, '{oops', 'JSON'],
    ['a key that reaches a prototype', {}, '{"__proto__":{"admin":true}}', 'the key __proto__ is not allowed'],
    ['the same deeper down', {}, '{"a":[{"constructor":{"prototype":1}}]}', 'the key constructor is not allowed'],
    ['more than 32 levels', {}, nested(33), 'nested deeper than 32 levels'],
    ['more than 8192 characters', '', 'x'.repeat(8193), 'longer than 8192 characters'],
  ]
  it.each(cases)('%s', (_name, fallback, text, reason) => {
    expect(read(fallback, text)).toBe(fallback)
    expect(warn).toHaveBeenCalledTimes(1)
    const said = String(warn.mock.calls[0]?.[0])
    expect(said).toContain('?f=')
    expect(said).toContain(reason)
    expect(said.length).toBeLessThan(400)
  })

  it.each([
    ['32 levels', {}, nested(32), JSON.parse(nested(32))],
    ['8192 characters', '', 'x'.repeat(8192), 'x'.repeat(8192)],
  ])('what is at the limit is read: %s', (_name, fallback: unknown, text, value) => {
    expect(read(fallback, text)).toEqual(value)
    expect(warn).not.toHaveBeenCalled()
  })
})

it.each(['comma', 'repeat'] as const)('one element of another type refuses the whole list (%s format)', (arrayFormat) => {
  history.replaceState(null, '', arrayFormat === 'comma' ? '/?n=1,x' : '/?n=1&n=x')
  expect(useUrlState('n', [7], { arrayFormat })()).toEqual([7])
})

it('a `deserialize` that throws costs its own parameter, not the page', () => {
  history.replaceState(null, '', '/?x=anything&page=2')
  const x = useUrlState('x', 'fallback', {
    deserialize: () => {
      throw new Error('boom')
    },
  })
  expect(x()).toBe('fallback')
  expect(useUrlState('page', 1)()).toBe(2)
})

it('says so when a value is too long to be read back', () => {
  useUrlState('f', '').set('x'.repeat(8193))
  expect(String(warn.mock.calls[0]?.[0])).toContain('longer than 8192 characters')
})
