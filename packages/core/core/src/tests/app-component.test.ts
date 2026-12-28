import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _appComponent, _renderAppComponent, _setAppComponent } from '../app-component'
import { nativeCompat } from '../compat-marker'
import { h } from '../h'
import type { VNode } from '../types'

const Own = (props: { n?: number }): VNode => h('p', null, String(props.n))
const wrapped = () => null
const wrap = (component: unknown) => (component === Own ? wrapped : component)

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  _setAppComponent('', null)
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  _setAppComponent('', null)
  warn.mockRestore()
})

describe('_appComponent', () => {
  it('gives a component back as it is in an app without a layer', () => {
    expect(_appComponent(Own)).toBe(Own)
  })

  it('asks the layer for the component to mount', () => {
    _setAppComponent('test', wrap)
    expect(_appComponent(Own)).toBe(wrapped)
  })

  it('leaves a tag name, a component of the framework, and nothing at all to the caller', () => {
    const asked = vi.fn(wrap)
    const native = nativeCompat(() => null)
    _setAppComponent('test', asked)
    expect(_appComponent(native)).toBe(native)
    expect(_appComponent('div')).toBe('div')
    expect(_appComponent(undefined)).toBe(undefined)
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('_renderAppComponent', () => {
  it('calls the component in an app without a layer: no element, no instance', () => {
    expect(_renderAppComponent(Own, { n: 1 })).toEqual(h('p', null, '1'))
  })

  it('gives an element of the wrapper with a layer', () => {
    _setAppComponent('test', wrap)
    const props = { n: 1 }
    const out = _renderAppComponent(Own, props) as VNode
    expect(out.type).toBe(wrapped)
    expect(out.props).toBe(props)
  })
})

describe('what a developer is told', () => {
  it('nothing for one layer, also when hot reload loads it again', () => {
    _setAppComponent('react', wrap)
    _appComponent(Own)
    _setAppComponent('react', (c: unknown) => c)
    expect(warn).not.toHaveBeenCalled()
  })

  it('two layers are on the page', () => {
    _setAppComponent('react', wrap)
    _setAppComponent('vue', wrap)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toMatch(/^\[Pyreon\] Two compat layers are on this page, "react" and "vue"\./)
  })

  it('the layer loaded after components of the app were mounted without it', () => {
    _appComponent(Own)
    _setAppComponent('react', wrap)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toMatch(/^\[Pyreon\] The "react" compat layer loaded after the app had started\./)
  })

  it('nothing when only components of the framework were mounted before it', () => {
    _appComponent(nativeCompat(() => null))
    _setAppComponent('react', wrap)
    expect(warn).not.toHaveBeenCalled()
  })
})
