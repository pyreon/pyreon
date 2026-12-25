/**
 * What `.set()` writes, a reload shows again, or the developer hears about it
 * in the console when it is written. Every case reloads for real: a second
 * `useUrlState` with the same default reads the URL that `.set()` left behind.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UrlStateOptions } from '../index'
import { useUrlState } from '../index'
import { ownScope, tick } from './helpers'

ownScope()

let warn: ReturnType<typeof vi.spyOn>
let key = ''
let tests = 0

beforeEach(() => {
  key = `f${tests++}`
  history.replaceState(null, '', '/')
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  history.replaceState(null, '', '/')
})

/** Set `value`, then reload: what the page shows, and what the console said about the write. */
async function setAndReload(defaultValue: unknown, value: unknown, options?: UrlStateOptions): Promise<{ shown: unknown; said: string[] }> {
  const state = useUrlState<unknown>(key, defaultValue, options)
  state.set(value)
  expect(state()).toBe(value)
  await tick()
  const said = warn.mock.calls.map((call: unknown[]) => String(call[0]))

  return { shown: useUrlState<unknown>(key, defaultValue, options)(), said }
}

type Case = [name: string, defaultValue: unknown, value: unknown, options?: UrlStateOptions]

const LONE_SERIALIZE: UrlStateOptions = { serialize: (v) => `p${v}` }
const REPEAT: UrlStateOptions = { arrayFormat: 'repeat' }

describe('a value that a reload shows again is written without a word', () => {
  const cases: Case[] = [
    ['every key of the default', { a: '' }, { a: 'x' }],
    ['a key the default does not have', { a: '' }, { a: 'x', b: 1 }],
    ['an `undefined` optional field', { a: '' }, { a: 'x', b: undefined }],
    ['any value over `null`', { user: null }, { user: { id: 1 } }],
    ['an object equal to the default', { a: '' }, { a: '' }],
    ['a number', 1, 2],
    ['a number without an end', 1, Number.POSITIVE_INFINITY],
    ['a default that is not a number', Number.NaN, Number.NaN],
    ['a boolean', false, true],
    ['an empty string', 'x', ''],
    ['an empty array', ['a'], []],
    ['elements with a comma', ['a'], ['a,b', 'c%2C']],
    ['repeated elements', ['a'], ['b', ''], REPEAT],
    ['numbers in the repeat format', [0], [1, 2], REPEAT],
    ['a custom codec', 1, 5, { serialize: (v) => `p${v}`, deserialize: (raw) => Number(raw.slice(1)) }],
  ]

  it.each(cases)('%s', async (_name, defaultValue, value, options) => {
    const { shown, said } = await setAndReload(defaultValue, value, options)
    expect(shown).toEqual(value)
    expect(said).toEqual([])
  })
})

describe('a value that a reload does not show again is reported when it is set', () => {
  const cases: [...Required<Case>, reason: string][] = [
    ['a key of the default is missing', { a: '' }, { b: 1 }, {}, 'value.a is missing, the default has string'],
    ['a field of another type', { a: '' }, { a: null }, {}, 'value.a is null, the default has string'],
    ['a field deeper down', { a: { b: 1 } }, { a: {} }, {}, 'value.a.b is missing, the default has number'],
    ['`NaN` in an object', { min: 0 }, { min: Number.NaN }, {}, 'value.min is null, the default has number'],
    ['`NaN`', 1, Number.NaN, {}, 'it reads back as 1'],
    ['`NaN` in an array', [0], [1, Number.NaN], {}, 'it reads back as [0]'],
    ['one empty string in an array', ['a'], [''], {}, 'it reads back as []'],
    ['an object in an array', [{ id: 1 }], [{ id: 2 }], {}, 'it reads back as [{"id":1}]'],
    ['objects in an array', [], [{ id: 2 }], {}, 'it reads back as ["[object Object]"]'],
    ['no elements in the repeat format', ['a'], [], REPEAT, 'it reads back as ["a"]'],
    ['a `serialize` the inferred half cannot read', 1, 5, LONE_SERIALIZE, 'it reads back as "p1"'],
  ]

  it.each(cases)('%s', async (_name, defaultValue, value, options, reason) => {
    const { shown, said } = await setAndReload(defaultValue, value, options)
    expect(shown).not.toEqual(value)
    expect(said).toHaveLength(1)
    expect(said[0]).toContain(`[Pyreon] url-state: a reload does not show the value just set for ?${key}: ${reason}.`)
  })
})

it('a custom codec may drop detail: what counts is what it writes', async () => {
  const day: UrlStateOptions<Date> = {
    serialize: (d) => d.toISOString().slice(0, 10),
    deserialize: (raw) => new Date(raw),
  }
  useUrlState('day', new Date(0), day).set(new Date('2026-05-01T13:45:00Z'))
  await tick()
  expect(location.search).toBe('?day=2026-05-01')
  expect(warn).not.toHaveBeenCalled()
})

it('`reset()` and `remove()` say nothing', () => {
  const state = useUrlState(key, { a: '' })
  state.reset()
  state.remove()
  expect(warn).not.toHaveBeenCalled()
})
