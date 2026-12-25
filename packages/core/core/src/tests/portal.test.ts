import { h } from '../h'
import { Portal, PortalSymbol } from '../portal'
import type { VNode } from '../types'

describe('Portal', () => {
  test('returns VNode with PortalSymbol type', () => {
    const fakeTarget = {} as Element
    const node = Portal({ target: fakeTarget, children: h('div', null) })
    expect(node.type).toBe(PortalSymbol)
  })

  test('VNode has null key', () => {
    const node = Portal({ target: {} as Element, children: 'content' })
    expect(node.key).toBeNull()
  })

  test('VNode has empty children array', () => {
    const node = Portal({ target: {} as Element, children: 'content' })
    expect(node.children).toEqual([])
  })

  test('props hold the target, and the children inside their id namespace', () => {
    const fakeTarget = {} as Element
    const child = h('span', null, 'content')
    const node = Portal({ target: fakeTarget, children: child })
    expect(node.props.target).toBe(fakeTarget)
    expect((node.props.children as VNode).props.children).toBe(child)
  })

  test('nothing is read before the Portal mounts', () => {
    const target = vi.fn(() => ({}) as Element)
    const children = vi.fn(() => 'content')
    const node = Portal({
      target,
      get children() {
        return children()
      },
    })
    expect(target).not.toHaveBeenCalled()
    expect(children).not.toHaveBeenCalled()
    expect(node.props.target).toBe(target.mock.results[0]?.value)
  })

  test('PortalSymbol is a unique symbol', () => {
    expect(typeof PortalSymbol).toBe('symbol')
    expect(PortalSymbol.toString()).toContain('pyreon.Portal')
  })
})
