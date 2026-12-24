import { describe, expect, it } from 'vitest'
import { _hostVNode, blanksOff, BOOLEAN_PROP_RE, type HostVNode, isBlank, shallowEqualProps } from '../compat-shared'
import { h } from '../h'

describe('shallowEqualProps', () => {
  it('equal for same-key same-value objects', () => {
    expect(shallowEqualProps({ a: 1, b: 'x' }, { a: 1, b: 'x' })).toBe(true)
  })

  it('not equal when a value differs', () => {
    expect(shallowEqualProps({ a: 1 }, { a: 2 })).toBe(false)
  })

  it('not equal when key counts differ', () => {
    expect(shallowEqualProps({ a: 1 }, { a: 1, b: 2 })).toBe(false)
  })

  it('uses Object.is semantics (NaN equal, ±0 distinct)', () => {
    expect(shallowEqualProps({ n: NaN }, { n: NaN })).toBe(true)
    expect(shallowEqualProps({ z: 0 }, { z: -0 })).toBe(false)
  })

  it('empty objects are equal', () => {
    expect(shallowEqualProps({}, {})).toBe(true)
  })
})

describe('_hostVNode', () => {
  it('is the element as a renderer reads it: what its layer makes of it, or the element itself', () => {
    const own = h('label', { htmlFor: 'name' })
    const read = h('label', { for: 'name' })
    const ofLayer: HostVNode = { ...own, _host: (vnode) => (vnode === ofLayer ? read : own) }

    expect(_hostVNode(own)).toBe(own)
    expect(_hostVNode(ofLayer)).toBe(read)
  })
})

describe('a value that switches a boolean attribute off', () => {
  it.each(['', 0, NaN, false])('is %j', (value) => {
    expect(isBlank(value)).toBe(true)
  })

  it.each([null, undefined, 'false', 'disabled', 1, true, []])('is not %j', (value) => {
    expect(isBlank(value)).toBe(false)
  })

  it('counts for the names React has', () => {
    for (const name of ['disabled', 'readOnly', 'autoFocus', 'defaultChecked', 'noValidate', 'formNoValidate']) {
      expect(BOOLEAN_PROP_RE.test(name), name).toBe(true)
    }
    for (const name of ['readonly', 'title', 'default', 'disable', 'openly', 'value', 'data-open']) {
      expect(BOOLEAN_PROP_RE.test(name), name).toBe(name === 'default')
    }
  })
})

describe('blanksOff', () => {
  const off = (tag: string, props: Record<string, unknown>, kept = /^$/) => {
    blanksOff(tag, props, kept)

    return props
  }

  it('makes false of a blank value, in both spellings', () => {
    expect(off('input', { disabled: '', readOnly: 0, readonly: NaN })).toEqual({ disabled: false, readOnly: false, readonly: false })
  })

  it('leaves no value at all, a value that is on, and other names', () => {
    const props = { checked: undefined, disabled: null, required: 'required', title: '', value: 0 }

    expect(off('input', { ...props })).toEqual(props)
  })

  it('leaves what the framework writes as an attribute', () => {
    expect(off('div', { hidden: '', inert: '' }, /^hidden=/)).toEqual({ hidden: '', inert: false })
  })

  it('leaves a custom element, which reads its attributes itself', () => {
    expect(off('my-input', { disabled: '' })).toEqual({ disabled: '' })
  })
})
