// @vitest-environment happy-dom
/**
 * JSX in an island prop. JSON cannot say that an object is a VNode, and a plain
 * object is text, so `island()` gives elements and fragments a tag of their own.
 * A server island's props travel in a URL and carry data only.
 *
 * Uses `h()`: a compiled `<b/>` in a prop is a `_tpl` item in the browser.
 */
import { Fragment, h, type VNodeChild } from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { island } from '../island'
import { encodeIslandProps } from '../island-codec'
import { decodeIslandJsx, decodeIslandProps } from '../island-decode'

const wire = (value: unknown, jsx = true): unknown =>
  JSON.parse(JSON.stringify(encodeIslandProps(value, 'Test', jsx)))

const roundtrip = (value: unknown): Record<string, unknown> =>
  decodeIslandProps(wire(value), decodeIslandJsx) as Record<string, unknown>

afterEach(() => vi.restoreAllMocks())

describe('JSX in the props of an island()', () => {
  it('round-trips an element with its props, children and key', () => {
    const icon = h('b', { class: 'i', key: 7, title: '<b>' }, 'x', h('i', null, 1))
    const out = roundtrip({ icon }).icon
    expect(_isVNode(out)).toBe(true)
    expect(out).toEqual(icon)
  })

  it('round-trips a fragment, and JSX inside arrays, objects and Maps', () => {
    const value = {
      many: h(Fragment, null, 'a', h('b', null, 'b')),
      rows: [{ icon: h('b', null, 'x') }],
      byId: new Map([['a', h('i', null)]]),
    }
    expect(roundtrip(value)).toEqual(value)
  })

  it('keeps other tagged values inside the JSX', () => {
    const when = new Date(0)
    expect((roundtrip({ el: h('x-date', { when }) }).el as { props: unknown }).props).toEqual({ when })
  })

  it('leaves the functions of an element out, like any function in a prop', () => {
    const el = roundtrip({ el: h('button', { id: 'a', onClick: () => {} }, () => 'live') }).el
    expect(el).toEqual(h('button', { id: 'a' }, null))
  })

  it('turns a component into `null` and says so', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Icon = () => h('b', null)
    expect(roundtrip({ icon: h(Icon, null), label: 'kept' })).toEqual({ icon: null, label: 'kept' })
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]?.[0])).toContain('[Pyreon] island "Test": the JSX at "$.icon" was left out')
  })

  it('a plain object stays data, whatever its keys are', () => {
    for (const json of [
      '{"type":"b","props":{},"children":["x"],"key":null}',
      '{"__pyreon_t":"v","v":{"type":"b","props":{},"children":["x"],"key":null}}',
      '{"__pyreon_t":"e","v":{"__pyreon_t":"v","v":{"type":"b","props":{},"children":["x"],"key":null}}}',
    ]) {
      const out = roundtrip({ data: JSON.parse(json) }).data
      expect(_isVNode(out)).toBe(false)
      expect(out).toEqual(JSON.parse(json))
    }
  })

  it('leaves a malformed tag verbatim', () => {
    for (const v of ['b', [], {}, { type: 1, props: {}, children: [] }, null, undefined]) {
      const value = { __pyreon_t: 'v', v }
      expect(decodeIslandProps(value, decodeIslandJsx)).toEqual(value)
    }
  })

  it('renders in the browser after hydration', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const Badge = (props: { icon: VNodeChild; data: VNodeChild }) =>
      h('p', { id: 'badge' }, props.icon, props.data)
    const Island = island(async () => ({ default: Badge as never }), { name: 'JsxBadge', hydrate: 'load' })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const data = JSON.parse('{"type":"b","props":{},"children":["y"],"key":null}')
    mount(h(Island, { icon: h('b', { class: 'i' }, 'x'), data } as never), host)
    await vi.waitFor(() => expect(host.querySelector('#badge')).not.toBeNull())
    expect(host.querySelector('#badge')?.innerHTML).toBe('<b class="i">x</b>[object Object]')
    host.remove()
  })
})

describe('the props of a server island carry data only', () => {
  it('encodes JSX as `null` and says so', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(wire({ icon: h('b', null), label: 'kept' }, false)).toEqual({ icon: null, label: 'kept' })
    expect(String(error.mock.calls[0]?.[0])).toContain('travel in a URL, so they carry data only')
  })

  it('decodes the JSX tag as the plain object it is', () => {
    const value = { icon: { __pyreon_t: 'v', v: { type: 'b', props: {}, children: ['x'], key: null } } }
    expect(decodeIslandProps(value)).toEqual(value)
  })
})
