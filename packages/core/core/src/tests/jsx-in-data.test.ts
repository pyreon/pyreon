/**
 * What a channel that sends data as JSON asks about it: is a value JSX, and
 * where in the data is the first JSX (for its development warning).
 */
import { describe, expect, it } from 'vitest'
import { Fragment, h } from '../index'
import { _isJsx, _jsxPath, _withoutJsx, NATIVE_MARK } from '../internal'

/** What JSX compiles to on the server, as far as core knows it. */
const serverHtml = { withRootAttrs: () => serverHtml, toJSON: () => null }
const nativeItem = { $$pyreon: NATIVE_MARK, el: null, cleanup: null }
const parsed: unknown = JSON.parse('{"type":"b","props":{},"children":["x"],"key":null,"withRootAttrs":true}')

describe('_isJsx', () => {
  it('is true for JSX in every form', () => {
    for (const v of [h('b', null), h(Fragment, null, 'a'), nativeItem, serverHtml]) expect(_isJsx(v)).toBe(true)
  })

  it('is false for data', () => {
    for (const v of [parsed, null, undefined, 0, 'b', [], [h('b', null)], () => h('b', null)]) expect(_isJsx(v)).toBe(false)
  })
})

describe('_withoutJsx', () => {
  it('gives the JSON and the value itself when there is no JSX', () => {
    for (const data of [{ parsed, rows: [1, null] }, { name: 'a' }, 'x', null]) {
      const [json, sent] = _withoutJsx(data)
      expect(json).toBe(JSON.stringify(data))
      expect(sent).toEqual(data)
    }
    const data = { name: 'a' }
    expect(_withoutJsx(data)[1]).toBe(data)
    expect(_withoutJsx(undefined)[0]).toBeUndefined()
  })

  it('puts `null` in the place of JSX, whatever the JSX holds', () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    const rows = [{ n: 1, icon: h('b', null, 5n) }, { n: 2, icon: h('b', { cycle } as never) }, { n: 3, icon: serverHtml }]
    const expected = { rows: [{ n: 1, icon: null }, { n: 2, icon: null }, { n: 3, icon: null }] }
    expect(_withoutJsx({ rows })).toEqual([JSON.stringify(expected), expected])
  })

  it('throws when the data itself is not JSON', () => {
    expect(() => _withoutJsx({ n: 5n, icon: h('b', null) })).toThrow(TypeError)
  })
})

describe('_jsxPath', () => {
  it.each([
    ['the data itself', h('b', null), ''],
    ['a field', { a: 1, icon: h('b', null) }, 'icon'],
    ['a field of a row', { rows: [{ icon: null }, { icon: h('b', null) }] }, 'rows[1].icon'],
    ['a row of a list', [parsed, serverHtml], '[1]'],
    ['nowhere', { parsed, n: null, s: 'x' }, undefined],
  ])('%s', (_name, data, path) => {
    expect(_jsxPath(data)).toBe(path)
  })

  it('ends on a cycle and leaves an object with `toJSON` alone', () => {
    const cycle: Record<string, unknown> = { model: { hidden: h('b', null), toJSON: () => ({}) } }
    cycle.self = cycle
    expect(_jsxPath(cycle)).toBeUndefined()
  })
})
