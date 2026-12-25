/**
 * What a channel that sends data as JSON asks about it: is a value JSX, and
 * where in the data is the first JSX (for its development warning).
 */
import { describe, expect, it } from 'vitest'
import { Fragment, h } from '../index'
import { _isJsx, _jsxPath, _jsxToJson, _withoutJsx, NATIVE_MARK } from '../internal'

/** What JSX compiles to on the server, as far as core knows it. */
const serverHtml = { withRootAttrs: () => serverHtml, toJSON: _jsxToJson }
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
      expect(_withoutJsx(data)).toEqual([JSON.stringify(data), data, false])
    }
    const data = { name: 'a' }
    expect(_withoutJsx(data)[1]).toBe(data)
    expect(_withoutJsx(undefined)[0]).toBeUndefined()
  })

  it('puts `null` in the place of JSX, whatever the JSX holds', () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    const rows = [{ n: 1, icon: h('b', null, 5n as never) }, { n: 2, icon: h('b', { cycle } as never) }, { n: 3, icon: serverHtml }]
    const expected = { rows: [{ n: 1, icon: null }, { n: 2, icon: null }, { n: 3, icon: null }] }
    expect(_withoutJsx({ rows })).toEqual([JSON.stringify(expected), expected, true])
  })

  it.each([
    ['a VNode', h('b', null)],
    ['compiled JSX', serverHtml],
  ])('tells that there was JSX: %s', (_name, icon) => {
    const model = { toJSON: () => ({ icon }) }
    for (const data of [icon, [icon], { a: { icon } }, { model }]) {
      expect(_withoutJsx(data)[2]).toBe(true)
      expect(_withoutJsx({ icon: null })[2]).toBe(false)
    }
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
    ['what a `toJSON` is', { rows: [{ toJSON: () => h('b', null) }] }, 'rows[0]'],
    ['what a `toJSON` returns', { rows: [{ toJSON: () => ({ name: 'a', icon: h('b', null) }) }] }, 'rows[0].icon'],
    ['what a `toJSON` leaves out', { model: { hidden: h('b', null), toJSON: () => ({}) }, at: new Date(0) }, undefined],
    ['nowhere', { parsed, n: null, s: 'x' }, undefined],
  ])('%s', (_name, data, path) => {
    expect(_jsxPath(data)).toBe(path)
  })

  it('ends on a cycle, and a `toJSON` that throws is not its error to report', () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    expect(_jsxPath(cycle)).toBeUndefined()
    const throws = () => {
      throw new Error('no JSON')
    }
    expect(_jsxPath({ toJSON: throws })).toBeUndefined()
  })
})
