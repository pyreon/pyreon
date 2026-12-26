import {
  _bind,
  computed,
  createSelector,
  effect,
  type EffectScope,
  effectScope,
  onCleanup,
  renderEffect,
  setErrorHandler,
  signal,
  watch,
} from '../index'
import {
  _bound,
  _boundListener,
  _computedsPerRequest,
  _setRequestOwnerReader,
  _unbound,
  type CallbackBinder,
} from '../internal'

/**
 * On a server the sources call what the installed binder made of a callback. The
 * host here is the smallest there can be: the current place is a variable. The
 * same through real requests is in `request-callbacks.cases.ts` of
 * `@pyreon/runtime-server`.
 */
let here = 'nowhere'
const placeOf = new WeakMap<object, string>()

function at<T>(place: string, fn: () => T): T {
  const outer = here
  here = place
  try {
    return fn()
  } finally {
    here = outer
  }
}

const left = new WeakSet<object>()

const bind: CallbackBinder['bind'] = (fn) => {
  const place = here
  const run = (...args: Parameters<typeof fn>): void => at(place, () => fn(...args))
  placeOf.set(run, place)

  return run
}

const binder: CallbackBinder = {
  bind,
  listen: (fn) => (left.has(fn) ? fn : bind(fn)),
  leave: (fn) => void left.add(fn),
  within: (bound, fn) => at(placeOf.get(bound)!, fn),
}

const request: EffectScope = effectScope()

const install = (): void =>
  _setRequestOwnerReader(
    () => undefined,
    _computedsPerRequest({ current: () => (here === 'nowhere' ? null : request), runIn: (_request, fn) => fn() }),
    binder,
  )

afterEach(() => {
  _setRequestOwnerReader(null)
  setErrorHandler((err) => console.error(err))
})

describe('without a binder (a browser)', () => {
  it('a source calls the callback itself', () => {
    const fn = (): void => {}
    expect([_bound(fn), _boundListener(fn), _unbound(fn)]).toEqual([fn, fn, fn])
  })
})

describe('with a binder', () => {
  beforeEach(install)

  const kinds: [string, (count: () => number, run: () => void) => unknown][] = [
    ['effect', (count, run) => effect(() => (count(), run()))],
    ['renderEffect', (count, run) => renderEffect(() => (count(), run()))],
    ['_bind', (count, run) => _bind(() => (count(), run()))],
    ['watch', (count, run) => watch(count, run, { immediate: true })],
  ]

  it.each(kinds)('%s runs again where it was created', (_name, create) => {
    const count = signal(0)
    const seen: string[] = []
    at('a', () => create(count, () => seen.push(here)))
    at('b', () => count.set(1))
    expect(seen).toEqual(['a', 'a'])
  })

  it('subscribe, direct and a selector call a listener where it was given', () => {
    const count = signal(0)
    const double = computed(() => count() * 2)
    const is = createSelector(count)
    const seen: string[] = []
    double()
    at('a', () => {
      count.subscribe(() => seen.push(`subscribe ${here}`))
      count.direct(() => seen.push(`direct ${here}`))
      double.direct(() => seen.push(`computed ${here}`))
      is.subscribe(1, (matches) => seen.push(`selector ${here} ${matches}`))
    })
    seen.length = 0
    at('b', () => count.set(1))
    expect(seen.sort()).toEqual(['computed a', 'direct a', 'selector a true', 'subscribe a'])
  })

  it('subscribe calls an unbound listener where the write is', () => {
    const count = signal(0)
    const seen: string[] = []
    at('a', () => count.subscribe(_unbound(() => seen.push(here))))
    at('b', () => count.set(1))
    expect(seen).toEqual(['b'])
  })

  it('the clean-ups of an effect run where it was created', () => {
    const count = signal(0)
    const seen: string[] = []
    const watching = at('a', () =>
      effect(() => {
        count()
        onCleanup(() => seen.push(here))
        return () => seen.push(here)
      }),
    )
    at('b', () => count.set(1))
    expect(seen).toEqual(['a', 'a'])
    at('b', () => watching.dispose())
    expect(seen).toEqual(['a', 'a', 'a', 'a'])
    at('b', () => count.set(2))
    expect(seen).toHaveLength(4)
  })

  it.each([undefined, { equals: Object.is }])('a computed created in a request reports there (options: %o)', (options) => {
    const seen: string[] = []
    setErrorHandler(() => seen.push(here))
    const count = signal(0)
    const failing = () =>
      computed(() => {
        if (count() === 1) throw new Error('the computed failed')
      }, options)
    const inRequest = at('a', failing)
    const outside = failing()
    at('a', () => inRequest())
    outside()
    at('b', () => (count.set(1), inRequest(), outside()))
    expect(seen.sort()).toEqual(['a', 'b'])
  })
})
