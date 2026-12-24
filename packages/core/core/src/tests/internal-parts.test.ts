/** Small parts of core that the other packages call, each for what they take for granted. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runWithHooks } from '../component'
import { h } from '../h'
import { _isShowingChildren, _loadOutsideRequest, _setSuspenseHydrating, _showsChildren, _suspenseHydrating } from '../internal'
import { onMount } from '../lifecycle'
import { registerErrorHandler, reportError } from '../telemetry'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a chunk that a request asks for first', () => {
  it('is loaded the way the server has published, and as it is without one', async () => {
    const load = vi.fn(async () => 'module')
    expect(await _loadOutsideRequest(load)).toBe('module')
    const outside = vi.fn((run: () => Promise<unknown>) => run())
    vi.stubGlobal('__PYREON_LOAD_OUTSIDE_REQUEST__', outside)
    expect(await _loadOutsideRequest(load)).toBe('module')
    expect(outside).toHaveBeenCalledExactlyOnceWith(load)
    // An element whose `id` has that name.
    vi.stubGlobal('__PYREON_LOAD_OUTSIDE_REQUEST__', {})
    expect(await _loadOutsideRequest(load)).toBe('module')
    expect(load).toHaveBeenCalledTimes(3)
  })
})

describe('an error handler that a request registers', () => {
  it('hears the errors of that request only, and ends with it', () => {
    const requestOf = () => {
      const ends: (() => void)[] = []

      return { onEnd: (fn: () => void) => void ends.push(fn), end: () => ends.forEach((fn) => fn()) }
    }
    const [ada, bob] = [requestOf(), requestOf()]
    let active: unknown
    vi.stubGlobal('__PYREON_REQUEST_GROUP__', () => active)
    const seen: string[] = []
    const during = (request: unknown, run: () => void): void => {
      active = request
      run()
      active = undefined
    }
    const report = (): void => reportError({ component: 'Page', phase: 'render', error: new Error('no'), timestamp: 0 })
    const stop = registerErrorHandler(() => void seen.push('all'))
    during(ada, () => registerErrorHandler(() => void seen.push('ada')))
    during(ada, report)
    during(bob, report)
    report()
    expect(seen).toEqual(['all', 'ada', 'all', 'all'])

    ada.end()
    during(ada, report)
    stop()
    during(ada, report)
    expect(seen).toEqual(['all', 'ada', 'all', 'all', 'all'])
  })
})

describe('_showsChildren', () => {
  it('marks a component that a layer may give other children in place', () => {
    const Provider = (props: { children?: unknown }) => props.children
    expect(_isShowingChildren(Provider)).toBe(false)
    expect(_showsChildren(Provider)).toBe(Provider)
    expect(_isShowingChildren(Provider)).toBe(true)
    expect(_isShowingChildren('div')).toBe(false)
  })
})

describe('_suspenseHydrating', () => {
  it('says whether server content is adopted now', () => {
    expect(_suspenseHydrating()).toBe(false)
    const before = _setSuspenseHydrating(true)
    expect([before, _suspenseHydrating()]).toEqual([false, true])
    _setSuspenseHydrating(before)
    expect(_suspenseHydrating()).toBe(false)
  })
})

describe('a component that returns a compiled element it had in a variable', () => {
  it('builds it while its setup is open: a hook in its JSX is its own', () => {
    const mounted = (): void => {}
    const { vnode, hooks } = runWithHooks(
      (() => ({
        t() {
          onMount(mounted)

          return h('p', null, 'late')
        },
      })) as never,
      {},
    )

    expect(vnode).toMatchObject({ type: 'p' })
    expect(hooks.mount).toEqual([mounted])
  })
})
