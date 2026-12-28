/**
 * `reconcile` of `@pyreon/reactivity` replaces JSX as one value and merges into
 * data, whatever the keys of that data are. Tested here because reactivity sits
 * below `h()`.
 */
import { createStore, effect, reconcile } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import { h } from '../index'
import { _isVNode } from '../internal'

/** The keys of a VNode, out of JSON: a plain object. */
const asData = (id: string) => JSON.parse(`{"type":"i","props":{"id":"${id}"},"children":["y"],"key":null}`)

describe('reconcile', () => {
  it('replaces JSX as one value: no effect sees data inside a VNode', () => {
    const icon = h('b', { id: 'a' }, 'x')
    const data = asData('data')
    const state = createStore({ icon, icons: [icon] } as Record<string, any>)
    const seen = new Set<string>()
    effect(() => {
      for (const v of [state.icon, state.icons[0]]) seen.add(`${_isVNode(v) ? 'VNode' : 'data'} ${v.type} ${v.props.id}`)
    })
    reconcile({ icon: data, icons: [data] }, state)
    expect([_isVNode(state.icon), _isVNode(state.icons[0])]).toEqual([false, false])
    expect(icon).toEqual(h('b', { id: 'a' }, 'x'))
    reconcile({ icon, icons: [icon] }, state)
    expect([_isVNode(state.icon), _isVNode(state.icons[0])]).toEqual([true, true])
    expect(seen).toEqual(new Set(['VNode b a', 'data i data']))
  })

  it('merges into a plain object that has the keys of a VNode', () => {
    const state = createStore({ icon: asData('a') } as Record<string, any>)
    const { icon } = state
    reconcile({ icon: asData('b') }, state)
    expect(state.icon).toBe(icon)
    expect(icon.props.id).toBe('b')
    expect(_isVNode(icon)).toBe(false)
  })
})
