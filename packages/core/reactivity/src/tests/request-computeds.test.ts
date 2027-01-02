import type { Computed, EffectScope } from '../index'
import {
  computed,
  effect,
  effectScope,
  getContextOwner,
  linked,
  runWithContextOwner,
  setErrorHandler,
  setSnapshotCapture,
  signal,
} from '../index'
import {
  _computedsPerRequest,
  _noteRequestRead,
  _ownRequestSource,
  _setRequestOwnerReader,
} from '../internal'

/**
 * A computed that reads something of the current request has one value per
 * request. The host here is the smallest there can be: the current request is
 * a variable. The same through real renders, interleaved ones too, is in
 * `one-value-per-request.test.ts` of `@pyreon/runtime-server`.
 */
let current: EffectScope | null = null
const names = new WeakMap<EffectScope, string>()
const errors: unknown[] = []

function runIn<T>(request: EffectScope | null, fn: () => T): T {
  const outer = current
  current = request
  try {
    return fn()
  } finally {
    current = outer
  }
}

/** A request of `name`. */
function visit(name: string): EffectScope {
  const request = effectScope()
  names.set(request, name)

  return request
}

/** The visitor of the current request, as `useContext` reads it on a server. */
function visitor(): string {
  _noteRequestRead()

  return current === null ? 'nobody' : names.get(current)!
}

/** A computed over the visitor and `more`, which counts its evaluations. */
function counted(more: () => unknown = () => ''): { runs: number; name: Computed<string> } {
  const seen = { runs: 0, name: null as unknown as Computed<string> }
  seen.name = computed(() => {
    seen.runs++

    return `${visitor()}${more()}`
  })

  return seen
}

beforeEach(() => {
  errors.length = 0
  setErrorHandler((err) => errors.push(err))
  _setRequestOwnerReader(
    () => {
      _noteRequestRead()

      return current ?? undefined
    },
    _computedsPerRequest({ current: () => current, runIn }),
  )
})

afterEach(() => {
  _setRequestOwnerReader(null)
  setSnapshotCapture(null)
  setErrorHandler((err) => console.error(err))
})

describe('one value per request', () => {
  test('each request has its own, evaluated once', () => {
    const c = counted()
    const anna = visit('anna')
    const ben = visit('ben')
    expect(runIn(anna, () => [c.name(), c.name()])).toEqual(['anna', 'anna'])
    expect(runIn(ben, c.name)).toBe('ben')
    expect(c.name()).toBe('nobody')
    expect(runIn(anna, () => `${c.name()} ${c.name._v}`)).toBe('anna anna')
    expect(c.runs).toBe(3)
  })

  test('one that reads nothing of the request is evaluated once for all', () => {
    let runs = 0
    const total = computed(() => ++runs)
    expect([total(), runIn(visit('anna'), total), runIn(visit('ben'), total)]).toEqual([1, 1, 1])
  })

  test('a computed over it has its own per request too', () => {
    const c = counted()
    const greeting = computed(() => `hi ${c.name()}`)
    expect(runIn(visit('anna'), greeting)).toBe('hi anna')
    expect(runIn(visit('ben'), greeting)).toBe('hi ben')
    expect(greeting()).toBe('hi nobody')
    expect(c.runs).toBe(3)
  })

  test('the first reader may stop its scope: the value belongs to the request', () => {
    const n = signal(0)
    const c = counted(n)
    runIn(visit('anna'), () => {
      const scope = effectScope()
      expect(scope.runInScope(() => c.name())).toBe('anna0')
      scope.dispose()
      n.set(1)
      expect(c.name()).toBe('anna1')
    })
  })

  test('a kept value becomes one per request when an evaluation starts to read the request', () => {
    const signedIn = signal(false)
    const name = computed(() => (signedIn() ? visitor() : 'guest'))
    const log: string[] = []
    const watching = effect(() => {
      log.push(name())
    })
    const anna = visit('anna')
    expect(runIn(anna, name)).toBe('guest')
    signedIn.set(true)
    expect(runIn(anna, name)).toBe('anna')
    expect(runIn(visit('ben'), name)).toBe('ben')
    signedIn.set(false)
    expect(runIn(anna, name)).toBe('guest')
    expect(log).toEqual(['guest', 'nobody', 'guest'])
    watching.dispose()
  })
})

describe('a change of what it read', () => {
  test.each([false, true])('refreshes each value inside its own request (with equals: %s)', (gated) => {
    const n = signal(0)
    let runs = 0
    const name = computed(
      () => {
        runs++

        return `${visitor()}${n()}`
      },
      gated ? { equals: Object.is } : undefined,
    )
    const anna = visit('anna')
    // Subscribed, so that the write refreshes both values at once.
    const watch = (): void => {
      effect(() => {
        name()
      })
    }
    runIn(anna, watch)
    watch()
    runIn(visit('ben'), () => n.set(1))
    runs = 0
    expect([runIn(anna, name), name()]).toEqual(['anna1', 'nobody1'])
    expect(runs).toBe(0)
  })

  test('reaches the direct listeners outside every request, one or several', () => {
    const n = signal(0)
    const { name } = counted(n)
    const seen: string[] = []
    expect(name._v).toBe('nobody0')
    const first = name.direct(() => seen.push(`first ${name._v}`))
    n.set(1)
    expect(seen).toEqual(['first nobody1'])
    const second = name.direct(() => seen.push(`second ${name._v}`))
    n.set(2)
    expect(seen.slice(1)).toEqual(['first nobody2', 'second nobody2'])
    first()
    second()
    n.set(3)
    expect(seen).toHaveLength(3)
  })
})

describe('linked()', () => {
  test('gives a request its own previous value, never the one of another request', () => {
    const source = signal(1)
    const choice = linked(source, (n, previous: { source: number; value: string } | undefined) =>
      `${visitor()}${n}${previous === undefined ? '' : ` after ${previous.value}`}`,
    )
    const anna = visit('anna')
    expect(runIn(anna, choice)).toBe('anna1')
    source.set(2)
    expect(runIn(anna, choice)).toBe('anna2 after anna1')
    expect(runIn(visit('ben'), choice)).toBe('ben2')
  })

  test('each request has its own value', () => {
    const name = linked(() => {
      const who = visitor()
      if (who === 'nobody') throw new Error(who)

      return who
    })
    const anna = visit('anna')
    expect(runIn(anna, name)).toBe('anna')
    runIn(anna, () => name.set('written'))
    expect([runIn(anna, name), runIn(visit('ben'), name), name(), runIn(visit('nobody'), name)]).toEqual(['written', 'ben', undefined, undefined])
    expect(errors).toEqual([new Error('nobody'), new Error('nobody')])
  })
})

describe('an evaluation that throws', () => {
  test('is reported once, and the request recovers with the next change', () => {
    const n = signal(1)
    const { name } = counted(() => {
      if (n() === 1) throw new Error('one')

      return n()
    })
    runIn(visit('anna'), () => {
      expect(name()).toBeUndefined()
      expect(errors).toEqual([new Error('one')])
      n.set(2)
      expect(name()).toBe('anna2')
      n.set(1)
      expect(name()).toBe('anna2')
    })
    expect(errors).toHaveLength(2)
  })

  test('without a read of the request, the value before it stays', () => {
    const n = signal(0)
    const half = computed(() => {
      if (n() === 1) throw new Error('odd')

      return n()
    })
    expect(half()).toBe(0)
    n.set(1)
    expect(runIn(visit('anna'), half)).toBe(0)
    expect(errors).toEqual([new Error('odd')])
  })
})

describe('a request that has ended', () => {
  test('gets one value and links to nothing', () => {
    const n = signal(0)
    const c = counted(n)
    const anna = visit('anna')
    anna.dispose()
    expect(runIn(anna, () => [c.name(), c.name()])).toEqual(['anna0', 'anna0'])
    expect(c.runs).toBe(1)
    expect(n.debug().subscriberCount).toBe(0)
  })
})

describe('dispose()', () => {
  test('before the first read, each request still gets one value', () => {
    const c = counted()
    c.name.dispose()
    c.name.dispose()
    for (const user of ['anna', 'ben']) {
      expect(runIn(visit(user), () => [c.name(), c.name()])).toEqual([user, user])
    }
    expect(c.runs).toBe(2)
  })

  test('stops it in the current request and outside every request', () => {
    const n = signal(0)
    const { name } = counted(n)
    expect(name()).toBe('nobody0')
    runIn(visit('anna'), () => {
      expect(name()).toBe('anna0')
      name.dispose()
      n.set(1)
      expect(name()).toBe('anna0')
    })
    expect(name()).toBe('nobody0')
    expect(n.debug().subscriberCount).toBe(0)
  })

  test('outside every request, too', () => {
    const n = signal(0)
    const { name } = counted(n)
    expect(name()).toBe('nobody0')
    name.dispose()
    n.set(1)
    expect(name()).toBe('nobody0')
  })

  test('of one that reads nothing of the request keeps the last value', () => {
    const n = signal(0)
    const clean = computed(() => n())
    const stale = computed(() => n())
    expect([clean(), stale()]).toEqual([0, 0])
    clean.dispose()
    n.set(1)
    stale.dispose()
    expect([clean(), stale()]).toEqual([0, 0])
  })

  test('lets go of the place where it was created', async () => {
    // As `@pyreon/core` installs it: a computed is created at the active owner.
    setSnapshotCapture({
      capture: getContextOwner,
      restore: (place, fn) => runWithContextOwner(place as EffectScope, fn),
    })
    const kept: Computed<string>[] = []
    const places: WeakRef<EffectScope>[] = []
    for (let i = 0; i < 20; i++) {
      const place = effectScope()
      const { name } = runWithContextOwner(place, () => counted())
      expect(name()).toBe('nobody')
      name.dispose()
      kept.push(name)
      places.push(new WeakRef(place))
    }
    const { gc } = globalThis as { gc?: () => void }
    if (gc === undefined) throw new Error('this test needs --expose-gc (see vitest.config.ts execArgv)')
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 0))
      gc()
    }
    expect(kept).toHaveLength(20)
    // The last one may still sit in a register.
    expect(places.filter((p) => p.deref() !== undefined).length).toBeLessThanOrEqual(1)
  })

  test('by its own first evaluation keeps that value', () => {
    let runs = 0
    const self: Computed<number> = computed(() => {
      self.dispose()

      return ++runs
    })
    expect([self(), self()]).toEqual([1, 1])
  })
})

describe('a request that only the application knows', () => {
  test('keeps nothing outside a render, and one value per request in one', () => {
    let user = 'anna'
    let runs = 0
    const name = computed(_ownRequestSource(() => `${user}${++runs}`))
    expect([name(), name()]).toEqual(['anna1', 'anna2'])
    user = 'ben'
    expect(name()).toBe('ben3')
    expect(runIn(visit('ben'), () => [name(), name()])).toEqual(['ben4', 'ben4'])
  })

  test('linked() has no previous value there', () => {
    let user = 'anna'
    const previous: unknown[] = []
    const choice = linked(
      _ownRequestSource(() => user),
      (name, before: { source: string; value: string } | undefined) => {
        previous.push(before)

        return `hi ${name}`
      },
    )
    expect(choice()).toBe('hi anna')
    user = 'ben'
    expect([choice(), choice()]).toEqual(['hi ben', 'hi ben'])
    expect(previous).toEqual([undefined, undefined, undefined])
  })

  test('an evaluation that throws is reported each time', () => {
    const name = computed(
      _ownRequestSource((): string => {
        throw new Error('no session')
      }),
    )
    expect([name(), name()]).toEqual([undefined, undefined])
    expect(errors).toEqual([new Error('no session'), new Error('no session')])
  })

  test('in a browser the source is read as it is', () => {
    _setRequestOwnerReader(null)
    expect(_ownRequestSource(() => 'anna')()).toBe('anna')
  })
})
