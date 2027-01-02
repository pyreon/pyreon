import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effect, signal } from '@pyreon/reactivity'
import {
  _appComponent,
  _childInLayer,
  _isAppChild,
  _keepsPlaces,
  _renderAppComponent,
  _runBody,
  _setAppComponent,
  _slotInLayer,
} from '../app-component'
import { nativeCompat } from '../compat-marker'
import { h } from '../h'
import type { ComponentFn, VNode } from '../types'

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

  it('gives an element of our own component with a layer: the body that asks runs for every render', () => {
    _setAppComponent('test', wrap)
    const body = vi.fn(() => null)
    const Ours = nativeCompat(body)
    expect((_renderAppComponent(Ours, {}) as VNode).type).toBe(Ours)
    expect(body).not.toHaveBeenCalled()
  })
})

describe('_childInLayer', () => {
  const read = () => 'value'
  const show = (value: unknown) => h('p', null, String(value))

  it('is nothing in an app without a layer', () => {
    expect(_childInLayer(read, show)).toBeNull()
  })

  it('is the body of a component that the layer runs, and shows what the function gives', () => {
    const asked = vi.fn((component: unknown) => (_isAppChild(component) ? wrapped : component))
    _setAppComponent('test', asked)
    const out = _childInLayer(read, show) as VNode
    expect(out.type).toBe(wrapped)
    expect((asked.mock.calls[0]![0] as ComponentFn)(out.props)).toEqual(h('p', null, 'value'))
  })

  it('is another component for another function, and the same one for a function that is made again', () => {
    _setAppComponent('test', (component) => component)
    const typeOf = (one: () => unknown) => (_childInLayer(one, show) as VNode).type
    const inJsx = (n: number) => () => n
    expect(typeOf(() => 'a')).not.toBe(typeOf(() => 'b'))
    expect(typeOf(inJsx(1))).toBe(typeOf(inJsx(2)))
  })

  it('keeps the 1,000 functions that were asked for last, in an app that evaluates one text after the other', () => {
    _setAppComponent('test', (component) => component)
    const typeOf = (text: string) => (_childInLayer(new Function(`return ${text}`) as () => unknown, show) as VNode).type
    const [a, b] = [typeOf('"a"'), typeOf('"b"')]
    for (let i = 0; i < 998; i++) typeOf(String(i))
    expect(typeOf('"a"')).toBe(a)
    // One more than 1,000: `b` is the one that nobody has asked for since.
    typeOf('"new"')
    expect(typeOf('"a"')).toBe(a)
    expect(typeOf('"b"')).not.toBe(b)
  })
})

describe('_keepsPlaces', () => {
  it('is for a layer that patches the page with the elements of the next render', () => {
    expect(_keepsPlaces()).toBe(false)
    _setAppComponent('test', wrap)
    expect(_keepsPlaces()).toBe(false)
    _setAppComponent('test', () => Object.assign(() => null, { _compat: true }))
    expect(_keepsPlaces()).toBe(true)
  })
})

describe('_slotInLayer', () => {
  /** What the layer gets for each content of the slot, one after the other. */
  const seen = (contents: unknown[]): unknown[] => {
    _setAppComponent('test', (component) => component)
    const got: unknown[] = []
    let now: unknown
    const { props, type } = _slotInLayer(() => now, (content) => (got.push(content), null)) as VNode
    for (now of contents) (type as ComponentFn)(props)

    return got
  }

  it('is nothing in an app without a layer', () => {
    expect(_slotInLayer(() => 'x', () => null)).toBeNull()
  })

  it('one component for a function of the same code, and it calls the last one', () => {
    const at = (n: number) => (props: { ref?: unknown }) => h('p', { ref: props.ref as never }, String(n))
    const [one, two] = seen([at(1), at(2)])
    expect(one).toBe(two)
    expect((two as (props: object) => VNode)({}).children).toEqual(['2'])
  })

  it('one without parameters stays one that can be a value to follow, with its own text', () => {
    const at = (n: number) => () => n
    const [one, two] = seen([at(1), at(2)]) as (() => number)[]
    expect(one).toBe(two)
    expect([one!.length, one!(), String(one)]).toEqual([0, 2, String(at(1))])
  })

  it('another one for another code, and everything else as it is', () => {
    const [one, two] = seen([(props: object) => [props, 1], (props: object) => [props, 2]])
    expect(one).not.toBe(two)
    const Marked = Object.assign((_props: object) => null, { displayName: 'Marked' })
    const others = [Marked, h('p', null), signal(0), null]
    expect(seen(others).map((content, i) => content === others[i])).toEqual([true, true, true, true])
  })
})

describe('_runBody', () => {
  /** How often the body runs for two values of a signal that it reads. */
  const runs = (component: unknown): number => {
    const turn = signal(0)
    const body = vi.fn(() => turn())
    const { dispose } = effect(() => void _runBody(component, body))
    turn.set(1)
    dispose()

    return body.mock.calls.length
  }

  it('does not follow the signals of a component of the app, but those of a function among the children', () => {
    _setAppComponent('test', (component) => component)
    expect(runs(Own)).toBe(1)
    expect(runs((_childInLayer(() => null, () => null) as VNode).type)).toBe(2)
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
