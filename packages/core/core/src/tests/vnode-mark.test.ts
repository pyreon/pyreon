// @vitest-environment happy-dom
/**
 * What makes an object a VNode or a NativeItem (`vnode-mark.ts`): the mark its
 * creator gave it, never its keys. Everything that came out of `JSON.parse` is
 * data. The end-to-end behaviour of the client and server renderers is in
 * runtime-dom's `plain-object-is-text.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { For, Fragment, h, Portal } from '../index'
import { jsx } from '../jsx-runtime'
import {
  _createVNode,
  _isNativeItem,
  _isStructuralChild,
  _isVNode,
  _isVNodeLike,
  NATIVE_MARK,
  VNODE_MARK,
} from '../internal'
import type { VNode, VNodeChild } from '../types'

const Comp = (): VNode => h('i', null)
const nativeItem = () => ({ $$pyreon: NATIVE_MARK, el: document.createElement('span'), cleanup: null })

/** Every way the framework makes a VNode. */
const CREATORS: [name: string, make: () => VNode][] = [
  ['h() of an element', () => h('div', { id: 'a' }, 'x')],
  ['h() without props', () => h('div', null)],
  ['h() of a component', () => h(Comp, null)],
  ['h() of a fragment', () => h(Fragment, null, 'a', 'b')],
  ['h() with a key', () => h('li', { key: 1 })],
  ['h() with nested children arrays', () => h('ul', null, [h('li', null), [h('li', null)]])],
  ['jsx()', () => jsx('p', { children: 'x' })],
  ['jsx() with a key', () => jsx('p', { class: 'a' }, 'k')],
  ['<For>', () => For({ each: () => [1], by: (n) => n, children: (n) => h('li', null, n) })],
  ['<Portal>', () => Portal({ target: document.body, children: 'x' })],
  ['_createVNode', () => _createVNode('b', {}, [], null)],
]

describe('a VNode is what the framework created', () => {
  it.each(CREATORS)('%s', (_name, make) => {
    const vnode = make()
    expect(_isVNode(vnode)).toBe(true)
    expect(_isVNodeLike(vnode)).toBe(true)
    expect(_isNativeItem(vnode)).toBe(false)
    expect(_isStructuralChild(vnode)).toBe(true)
  })

  it('every creator writes the same keys in the same order (one hidden class)', () => {
    const shapes = new Set(CREATORS.map(([, make]) => Object.keys(make()).join()))
    expect([...shapes]).toEqual(['type,props,children,key,$$pyreon'])
  })

  it('a spread copy is a VNode', () => {
    const vnode = h('div', { id: 'a' }, 'x')
    expect(_isVNode({ ...vnode, props: { ...vnode.props, class: 'b' } })).toBe(true)
    expect(_isVNode(Object.assign({}, vnode))).toBe(true)
  })

  it('the mark is a registered symbol, so another copy of core makes the same one', () => {
    expect(VNODE_MARK).toBe(Symbol.for('pyreon.vnode'))
    expect(NATIVE_MARK).toBe(Symbol.for('pyreon.native'))
  })
})

describe('a NativeItem is not a VNode', () => {
  it('only the two tests for it are true', () => {
    expect(_isNativeItem(nativeItem())).toBe(true)
    expect(_isVNodeLike(nativeItem())).toBe(true)
    expect(_isVNode(nativeItem())).toBe(false)
  })
})

describe('a plain object is data, whatever its keys are', () => {
  it.each([
    ['the keys of a VNode', '{"type":"div","props":{},"children":[],"key":null}'],
    ['the keys of a VNode and the name of the mark', '{"type":"div","props":{},"children":[],"key":null,"$$pyreon":"Symbol(pyreon.vnode)"}'],
    ['the mark as true', '{"type":"div","props":{},"children":[],"key":null,"$$pyreon":true}'],
    ['the keys of a NativeItem', '{"__isNative":true,"el":{},"cleanup":null,"$$pyreon":true}'],
    ['no keys', '{}'],
  ])('%s', (_name, json) => {
    const value: unknown = JSON.parse(json)
    expect(_isVNode(value)).toBe(false)
    expect(_isNativeItem(value)).toBe(false)
    expect(_isVNodeLike(value)).toBe(false)
    expect(_isStructuralChild(value)).toBe(false)
    expect(_isStructuralChild([value])).toBe(false)
  })

  it('a VNode that went through JSON', () => {
    expect(_isVNode(JSON.parse(JSON.stringify(h('div', null, 'x'))))).toBe(false)
  })

  it('null, a primitive, an array and a function are not VNodes', () => {
    for (const v of [null, undefined, 0, 'div', true, [], [h('b', null)], Comp, new Date(0)]) {
      expect(_isVNodeLike(v)).toBe(false)
    }
  })
})

describe('types: a hand-built VNode is a type error', () => {
  it('the mark is required', () => {
    // @ts-expect-error — `$$pyreon` is missing: build a VNode with JSX or h()
    const vnode: VNode = { type: 'div', props: {}, children: [], key: null }
    // @ts-expect-error — nor is it a child
    const child: VNodeChild = { type: 'div', props: {}, children: [], key: null }
    expect([_isVNode(vnode), _isVNode(child)]).toEqual([false, false])
  })
})
