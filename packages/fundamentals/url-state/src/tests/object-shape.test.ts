/**
 * An object value from the URL has the shape of the default, or the default is
 * used: the object counterpart of the element check for arrays.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUrlState } from '../index'
import { ownScope, tick } from './helpers'

ownScope()

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  history.replaceState(null, '', '/')
})

const read = <T>(defaultValue: T, json: string): T => {
  history.replaceState(null, '', `/?f=${encodeURIComponent(json)}`)

  return useUrlState('f', defaultValue)()
}

describe('a value with the shape of the default is used', () => {
  const cases: [name: string, defaultValue: unknown, json: string][] = [
    ['flat', { min: 0, q: '', on: false }, '{"min":5,"q":"a","on":true}'],
    ['nested', { a: { b: { c: 1 } } }, '{"a":{"b":{"c":2}}}'],
    ['an array field', { tags: ['x'] }, '{"tags":["a","b"]}'],
    ['an empty array field', { tags: ['x'] }, '{"tags":[]}'],
    ['an array of objects', { rows: [{ id: 1 }] }, '{"rows":[{"id":2},{"id":3}]}'],
    ['an empty array in the default takes any elements', { tags: [] }, '{"tags":[1,"a"]}'],
    ['an empty object in the default takes any fields', {}, '{"a":{"b":1}}'],
    ['`null` in the default takes any value', { user: null }, '{"user":{"id":1}}'],
    ['a key the default does not have is kept', { q: '' }, '{"q":"a","tag":"b"}'],
    ['an `undefined` field of the default is optional', { q: '', tag: undefined }, '{"q":"a"}'],
    ['a Date in the default is a string in JSON', { from: new Date(0) }, '{"from":"2026-01-01"}'],
    ['a `null` default takes any value', null, '{"a":1}'],
  ]
  it.each(cases)('%s', (_name, defaultValue, json) => {
    expect(read(defaultValue, json)).toEqual(JSON.parse(json))
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('any other value is the default, with a warning that names the key', () => {
  const range = { min: 0, max: 100 }
  const cases: [name: string, defaultValue: unknown, json: string, reason: string][] = [
    ['a field of another type', range, '{"min":"5","max":50}', 'value.min is string, the default has number'],
    ['a missing field', range, '{"min":5}', 'value.max is missing, the default has number'],
    ['a `null` field', range, '{"min":null,"max":1}', 'value.min is null, the default has number'],
    ['a field deeper down', { a: { b: 1 } }, '{"a":{"b":[]}}', 'value.a.b is array, the default has number'],
    ['an array element', { ids: [1] }, '{"ids":[1,"2"]}', 'value.ids.1 is string, the default has number'],
    ['an object for an array', { ids: [1] }, '{"ids":{"0":1}}', 'value.ids is object, the default has array'],
    ['an array', range, '[1,2]', 'value is array, the default has object'],
    ['a string', range, '"a"', 'value is string, the default has object'],
    ['`null`', range, 'null', 'value is null, the default has object'],
    ['an inherited name', { toString: 'a' }, '{}', 'value.toString is function, the default has string'],
  ]
  it.each(cases)('%s', (_name, defaultValue, json, reason) => {
    expect(read(defaultValue, json)).toBe(defaultValue)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain(reason)
  })
})

it('a navigation to a value of another shape goes back to the default', () => {
  history.replaceState(null, '', `/?f=${encodeURIComponent('{"min":5}')}`)
  const f = useUrlState('f', { min: 0 })
  expect(f()).toEqual({ min: 5 })
  history.replaceState(null, '', `/?f=${encodeURIComponent('{"min":[]}')}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
  expect(f()).toEqual({ min: 0 })
})

it('what `.set()` writes reads back', () => {
  history.replaceState(null, '', '/')
  const value = { min: 5, tags: ['a'], extra: { on: true } }
  useUrlState<Record<string, unknown>>('f', { min: 0, tags: ['x'] }).set(value)
  expect(useUrlState<Record<string, unknown>>('f', { min: 0, tags: ['x'] })()).toEqual(value)
})

it('in production another shape is the default too, and nothing is printed', () => {
  vi.stubEnv('NODE_ENV', 'production')
  history.replaceState(null, '', `/?f=${encodeURIComponent('{"min":"5"}')}`)
  const fallback = { min: 0 }
  expect(useUrlState('f', fallback)()).toBe(fallback)
  expect(warn).not.toHaveBeenCalled()
  vi.unstubAllEnvs()
})

it('a custom `deserialize` decides for itself', () => {
  history.replaceState(null, '', '/?f=5')
  const f = useUrlState('f', { min: 0 }, { deserialize: (raw) => ({ min: raw as unknown as number }) })
  expect(f()).toEqual({ min: '5' })
})

it('the shape is the one the default had when it was first needed', () => {
  history.replaceState(null, '', `/?f=${encodeURIComponent('{"min":5}')}`)
  const defaultValue: { min: unknown } = { min: 0 }
  const f = useUrlState('f', defaultValue)
  defaultValue.min = 'changed by the app'
  history.replaceState(null, '', `/?f=${encodeURIComponent('{"min":7}')}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
  expect(f()).toEqual({ min: 7 })
})

it('a default that JSON cannot express works with a custom codec', async () => {
  history.replaceState(null, '', '/?n=5')
  const f = useUrlState('n', { n: 1n }, { serialize: (v) => String(v.n), deserialize: (raw) => ({ n: BigInt(raw) }) })
  expect(f()).toEqual({ n: 5n })
  f.set({ n: 6n })
  await tick()
  expect(location.search).toBe('?n=6')
  expect(warn).not.toHaveBeenCalled()
})
