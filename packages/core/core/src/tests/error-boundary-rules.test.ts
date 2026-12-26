/**
 * #5185: the boundary rules a server render and hydration drive
 * (`ERROR_BOUNDARY_RENDER`), flow control passing through a plain boundary,
 * `createErrorBoundary`'s own rules, and the browser side of a server
 * fallback's marker (`_readServerFallback`). The server side of the marker is
 * `@pyreon/runtime-server`'s `serverFallback` (its own tests).
 */
import { effectScope, setContextOwner } from '@pyreon/reactivity'
import { _isFlowControl, _markFlowControl } from '@pyreon/reactivity/internal'
import { dispatchToErrorBoundary, ErrorBoundaryContext, runWithHooks } from '../component'
import { provide } from '../context'
import {
  _readServerFallback,
  createErrorBoundary,
  ERROR_BOUNDARY_RENDER,
  type ErrorBoundaryProps,
  type ErrorBoundaryRender,
  ErrorBoundary,
  SERVER_FALLBACK_MARKER,
  SERVER_RENDER_ERROR_MESSAGE,
} from '../error-boundary'
import { registerErrorHandler } from '../telemetry'
import type { VNodeChild } from '../types'

/** What the router's `redirect()` and `notFound()` throw, as far as this package sees it (it cannot import the router). */
const flowControl = (message: string): Error => {
  const err = new Error(message)
  _markFlowControl(err)

  return err
}

const redirectErr = flowControl('redirect')
const notFoundErr = flowControl('nf')

type Getter = (() => VNodeChild) & { [ERROR_BOUNDARY_RENDER]?: ErrorBoundaryRender }

/** Mounts `Boundary` with `props` under the current owner; its accessor. */
function mount(Boundary: (p: ErrorBoundaryProps) => VNodeChild, props: ErrorBoundaryProps): Getter {
  let out: VNodeChild = null
  runWithHooks(() => {
    out = Boundary(props)
    return null
  }, {})

  return out as unknown as Getter
}

let prevOwner: ReturnType<typeof setContextOwner> = null

beforeEach(() => {
  prevOwner = setContextOwner(effectScope())
})

afterEach(() => {
  setContextOwner(prevOwner)
})

describe('_isFlowControl', () => {
  test('redirect() and notFound() brands are flow control; errors and primitives are not', () => {
    expect(_isFlowControl(redirectErr)).toBe(true)
    expect(_isFlowControl(notFoundErr)).toBe(true)
    expect(_isFlowControl(new Error('x'))).toBe(false)
    // What came as data has no mark, whatever its names are.
    expect(_isFlowControl(JSON.parse('{"pyreon.flow":true,"Symbol(pyreon.flow)":true}'))).toBe(false)
    expect(_isFlowControl(JSON.parse(JSON.stringify(redirectErr)))).toBe(false)
    for (const v of [null, undefined, 0, 'boom', false]) expect(_isFlowControl(v)).toBe(false)
  })
})

describe('a plain <ErrorBoundary>', () => {
  test('carries its props, error signal and rules for the server renderer and hydration', () => {
    const props: ErrorBoundaryProps = { fallback: () => 'fb', children: 'child' }
    const getter = mount(ErrorBoundary, props)
    const render = getter[ERROR_BOUNDARY_RENDER]!
    expect(render.props).toBe(props)
    expect(render.error.peek()).toBeNull()
    expect(render.rules.read).toBe(_readServerFallback)
    expect(render.rules.accepts(new Error('x'))).toBe(true)
    expect(render.rules.accepts(redirectErr)).toBe(false)
    // Hydration adopting a server fallback sets the error: the fallback shows.
    render.error.set(new Error('server'))
    expect(getter()).toBe('fb')
  })

  test('a redirect() or notFound() thrown by its children is rethrown, not shown', () => {
    for (const thrown of [redirectErr, notFoundErr]) {
      const getter = mount(ErrorBoundary, {
        fallback: () => 'fb',
        children: () => {
          throw thrown
        },
      })
      expect(() => getter()).toThrow(thrown)
      expect(getter[ERROR_BOUNDARY_RENDER]!.error.peek()).toBeNull()
    }
  })

  test('a dispatched redirect() is not taken (no outer boundary: unhandled)', () => {
    const getter = mount(ErrorBoundary, { fallback: () => 'fb', children: 'child' })
    expect(dispatchToErrorBoundary(redirectErr)).toBe(false)
    expect(getter()).toBe('child')
  })

  test('a throwing fallback without an outer boundary rethrows', () => {
    const fallbackErr = new Error('fallback broke')
    const getter = mount(ErrorBoundary, {
      fallback: () => {
        throw fallbackErr
      },
      children: 'child',
    })
    dispatchToErrorBoundary(new Error('first'))
    expect(() => getter()).toThrow(fallbackErr)
  })

  test('takes every error of its content until the fallback shows, and keeps the first; an error of the fallback goes outside', () => {
    const taken: string[] = []
    const getter = mount(
      createErrorBoundary({
        accepts: (e) => {
          taken.push((e as Error).message)

          return true
        },
      }),
      { fallback: (e, reset) => [(e as Error).message, reset] as never, children: 'child' },
    )
    expect(getter()).toBe('child')
    expect(dispatchToErrorBoundary(new Error('first'))).toBe(true)
    expect(dispatchToErrorBoundary(new Error('second'))).toBe(true)
    const [message, reset] = getter() as unknown as [string, () => void]
    expect(message).toBe('first')
    expect(dispatchToErrorBoundary(new Error('of the fallback'))).toBe(false)
    expect(taken).toEqual(['first', 'second'])
    reset()
    expect(dispatchToErrorBoundary(new Error('again'))).toBe(true)
    expect((getter() as unknown as [string])[0]).toBe('again')
  })

  // Two parts of one content fail before the fallback shows, and the app has heard of one of them already.
  test.each([
    { heard: 'second', reported: ['first'] },
    { heard: 'first', reported: ['second'] },
  ])('two parts fail and the $heard is reported already: the boundary takes both, one report', ({ heard, reported }) => {
    const reports: unknown[] = []
    const stop = registerErrorHandler((ctx) => reports.push((ctx.error as Error).message))
    const outside: unknown[] = []
    provide(ErrorBoundaryContext, (err) => {
      outside.push(err)

      return true
    })
    const getter = mount(ErrorBoundary, { fallback: (e) => `fb ${(e as Error).message}`, children: 'child' })
    expect(getter()).toBe('child')
    for (const part of ['first', 'second']) expect(dispatchToErrorBoundary(new Error(part), part === heard)).toBe(true)
    expect(getter()).toBe('fb first')
    expect(outside).toEqual([])
    expect(reports).toEqual(reported)
    stop()
  })

  test('a throw the inner boundary does not take, and its fallback throwing, go to the outer boundary', () => {
    let outer: Getter | undefined
    let inner: Getter | undefined
    const fallbackErr = new Error('fallback broke')
    runWithHooks(() => {
      outer = ErrorBoundary({ fallback: (e) => `outer: ${(e as Error).message}`, children: 'outer child' }) as Getter
      inner = mount(createErrorBoundary({ accepts: (e) => (e as Error).message === 'mine' }), {
        fallback: () => {
          throw fallbackErr
        },
        children: () => {
          throw new Error('not mine')
        },
      })

      return null
    }, {})
    // Not taken by the inner boundary: the outer one shows it.
    expect(inner!()).toBeNull()
    expect(outer!()).toBe('outer: not mine')
  })
})

describe('createErrorBoundary', () => {
  test('defaults to what <ErrorBoundary> takes, and carries the status and reader it is given', () => {
    const read = (d: string) => (d === 'x' ? 'read' : null)
    const getter = mount(createErrorBoundary({ status: 404, read }), { fallback: (e) => `fb ${String(e)}`, children: 'c' })
    const rules = getter[ERROR_BOUNDARY_RENDER]!.rules
    expect(rules.status).toBe(404)
    expect(rules.read).toBe(read)
    expect(rules.accepts(new Error('x'))).toBe(true)
    expect(rules.accepts(notFoundErr)).toBe(false)
    expect(dispatchToErrorBoundary('boom')).toBe(true)
    expect(getter()).toBe('fb boom')
  })

  test('a boundary that takes only notFound() lets other errors through', () => {
    const getter = mount(createErrorBoundary({ accepts: (e) => e === notFoundErr }), {
      fallback: () => 'nf page',
      children: () => {
        throw new Error('real error')
      },
    })
    expect(() => getter()).toThrow('real error')
    expect(dispatchToErrorBoundary(notFoundErr)).toBe(true)
    expect(getter()).toBe('nf page')
  })
})

describe('_readServerFallback', () => {
  test('the production marker reads as the generic server error', () => {
    const err = _readServerFallback(SERVER_FALLBACK_MARKER) as Error
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe(SERVER_RENDER_ERROR_MESSAGE)
  })

  test('a development marker carries the name and message (an Error) or the value (`~`)', () => {
    const err = _readServerFallback(`${SERVER_FALLBACK_MARKER}:TypeError:bad%20%2D%2D%3A%20input`) as Error
    expect(err).toBeInstanceOf(Error)
    expect(err.name).toBe('TypeError')
    expect(err.message).toBe('bad --: input')
    expect(_readServerFallback(`${SERVER_FALLBACK_MARKER}:~:just%20a%20string`)).toBe('just a string')
    // Missing parts read as empty, never a throw.
    const bare = _readServerFallback(`${SERVER_FALLBACK_MARKER}:`) as Error
    expect(bare.name).toBe('')
    expect(bare.message).toBe('')
  })

  test('any other comment is not a marker', () => {
    for (const data of ['', '$', 'pyreon-error', 'pyreon-ebx', `x${SERVER_FALLBACK_MARKER}`]) {
      expect(_readServerFallback(data)).toBeNull()
    }
  })
})
