import { requestScopedSignal } from '../request-signal'
import { signal } from '../signal'

// The registry `@pyreon/runtime-server` publishes, stood in by a resolver over
// a "current request" variable. The real thing (AsyncLocalStorage, concurrent
// requests through renderToString) is covered by i18n's and zero's suites.
type Registry = Map<unknown, unknown>
let active: Map<string, Registry> | undefined
const g = globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }

function inRequest<T>(req: Map<string, Registry>, fn: () => T): T {
  const prev = active
  active = req
  try {
    return fn()
  } finally {
    active = prev
  }
}

beforeEach(() => {
  g.__PYREON_REQUEST_REGISTRY__ = (name: string) => {
    if (active === undefined) return undefined
    let map = active.get(name)
    if (map === undefined) {
      map = new Map()
      active.set(name, map)
    }

    return map
  }
})

afterEach(() => {
  delete g.__PYREON_REQUEST_REGISTRY__
  active = undefined
})

describe('requestScopedSignal', () => {
  test('outside a request it IS the base signal', () => {
    const base = signal('en')
    const s = requestScopedSignal(base)
    s.set('de')
    expect(base()).toBe('de')
    expect(s()).toBe('de')
  })

  test('inside a request, writes stay in that request and start from the base value', () => {
    const base = signal('en')
    const s = requestScopedSignal(base)
    const a = new Map<string, Registry>()
    const b = new Map<string, Registry>()
    inRequest(a, () => s.set('de'))
    inRequest(b, () => expect(s()).toBe('en'))
    inRequest(b, () => s.set('ar'))
    inRequest(a, () => expect(s.peek()).toBe('de'))
    expect(base()).toBe('en')
  })

  test('two facades never share an entry (keyed by their base, not a name)', () => {
    const one = requestScopedSignal(signal('x'))
    const two = requestScopedSignal(signal('y'))
    const req = new Map<string, Registry>()
    inRequest(req, () => {
      one.set('changed')
      expect(two()).toBe('y')
    })
  })

  test('a browser element named like the bridge is not a resolver', () => {
    g.__PYREON_REQUEST_REGISTRY__ = { tagName: 'DIV' }
    const base = signal(1)
    const s = requestScopedSignal(base)
    s.set(2)
    expect(base()).toBe(2)
  })

  test('the whole Signal contract is forwarded, _v included', () => {
    const base = signal(1)
    const s = requestScopedSignal(base)
    const seen: number[] = []
    const off = s.subscribe(() => seen.push(s.peek()))
    s.update((v) => v + 1)
    s.trigger()
    expect(seen).toEqual([2, 2])
    off()
    expect((s as unknown as { _v: number })._v).toBe(2)
    s.label = 'locale'
    expect(base.label).toBe('locale')
    expect(s.label).toBe('locale')
    let direct = 0
    const offDirect = s.direct(() => direct++)
    s.set(3)
    expect(direct).toBe(1)
    offDirect()
    expect(s.debug().value).toBe(3)
  })
})
