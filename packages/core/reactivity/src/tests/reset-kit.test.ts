// @vitest-environment happy-dom
/**
 * How `resetScope()` clears what the packages give it: a router, a query cache, a mutation cache, stored values, the
 * title, a database. The packages have their own tests with the real ones; here each is the least that the kit needs.
 */
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import { effect, resetScope, type Signal, signal } from '../index'
import { _claimUserData, _held, _holds, _holdsInstance, _resetBeforeStart, _resetState, type Holder, type HolderKind, type UserDataEntry } from '../internal'
import { type Flight, type HeldMutationCache, type HeldQueryCache, type HeldRouter, ResetKit } from '../reset-kit'

const undo: (() => void)[] = []
let warn: ReturnType<typeof vi.spyOn>
let reload: ReturnType<typeof vi.spyOn>

/** A package's holder, for one test: the real call has no way back. */
function holds(holder: Holder): void {
  _holds(holder)
  undo.push(() => void _resetState().splice(_resetState().indexOf(holder), 1))
}

function holdsInstance<T extends object>(owner: T, holder: Holder<T>, kind: HolderKind): void {
  _holdsInstance(owner, holder, kind)
  undo.push(() => void (_resetState().own = _resetState().own?.filter(([ref]) => ref.deref() !== owner)))
}

/** What waits for a timer of the reset has run. */
async function settled(): Promise<void> {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve))
}

beforeEach(() => {
  reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  localStorage.clear()
  sessionStorage.clear()
  document.title = ''
  _resetState().stamp = ''
})

afterEach(() => {
  for (const off of undo.splice(0)) off()
  Object.assign(_resetState(), { joins: undefined, startedOver: undefined, leaves: undefined })
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  for (const el of [document.documentElement, document.body]) el.removeAttribute('style')
  history.replaceState(null, '', '/')
})

type Filled = { clear: ReturnType<typeof vi.fn>; size: number }

const filled = (): Filled => {
  const held: Filled = { size: 1, clear: vi.fn(() => void (held.size = 0)) }

  return held
}

/** A router that shows a page of the user. `visit` is what loading the page at its address does. */
function router(visit: (self: FakeRouter) => string = (self) => (self._initialGate.set(false), 'shown'), mode = 'history') {
  const self = {
    _blockers: new Set<() => Promise<boolean>>(),
    mode,
    _base: '/base',
    _lastNavPath: null as string | null,
    _cancel: vi.fn(),
    _visit: vi.fn(async () => visit(self as FakeRouter)),
    _onIdle: undefined as (() => void) | undefined,
    _reportFailure: vi.fn(),
    _destroyed: undefined as boolean | undefined,
    _navigationStartTime: 1000,
    _committedMiddlewareData: { user: 'ada' } as Record<string, unknown>,
    _currentPath: signal('/orders'),
    _initialGate: signal(false),
    _initialError: signal<{ error: unknown } | null>(null),
    _loaderNotFound: signal<string | null>('/orders/7'),
    _guardNotFound: {} as object | undefined,
    _loaderData: filled(),
    _loaderDataKeys: filled(),
    _loaderCache: filled(),
    _scrollPositions: filled(),
  }

  return self as FakeRouter
}

type FakeRouter = HeldRouter & {
  _lastNavPath: string | null
  _blockers: Set<() => Promise<boolean>>
  _cancel: ReturnType<typeof vi.fn>
  _visit: ReturnType<typeof vi.fn>
  _reportFailure: ReturnType<typeof vi.fn>
  _currentPath: Signal<string>
  _loaderData: Filled
  _scrollPositions: Filled
}

const routed = (self: FakeRouter): FakeRouter => {
  holdsInstance(self, (kit, held) => kit.router(held), 'page')

  return self
}

describe('a router', () => {
  it('shows nothing and holds nothing while it runs, and loads its page at the end', async () => {
    const page = routed(router())
    const cancel = page._cancel
    document.body.innerHTML = '<p data-pyreon-route-announcer>Orders of Ada</p>'
    const done = resetScope('user')

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(page._initialGate.peek()).toBe(true)
    expect([page._loaderNotFound.peek(), page._guardNotFound, page._committedMiddlewareData]).toEqual([null, undefined, {}])
    expect([page._loaderData, page._loaderDataKeys, page._loaderCache, page._scrollPositions].map((held) => (held as Filled).size)).toEqual([0, 0, 0, 0])
    expect(document.body.innerHTML).toBe('')
    expect(page._visit).not.toHaveBeenCalled()
    await done
    await settled()

    expect([page._visit.mock.calls.length, cancel.mock.calls.length]).toEqual([1, 1])
    expect(page._initialGate.peek()).toBe(false)
    // It is as it was: nothing of the reset is left on it.
    expect([page._cancel, page._blockers.size, page._onIdle]).toEqual([cancel, 0, undefined])
  })

  it('a navigation that the app starts before the end waits for it, and goes on when all went well', async () => {
    const page = routed(router())
    const done = resetScope('user')
    const [ask] = page._blockers
    let refused: boolean | undefined
    void ask!().then((answer) => (refused = answer))
    await Promise.resolve()
    expect(refused).toBeUndefined()
    await done
    await settled()

    expect(refused).toBe(false)
  })

  it.each([
    ['history', '/base/login'],
    ['hash', '/#/login'],
    ['memory', '/'],
  ])('the page that it went to is loaded as a document when a reset fails (%s)', async (mode, address) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const page = routed(router(undefined, mode))
    holds(() => {
      throw new Error('stays')
    })
    const done = resetScope('user')
    const [ask] = page._blockers
    page._lastNavPath = '/login'
    await expect(done).rejects.toThrow('1 of the resets failed')

    expect(await ask!()).toBe(true)
    expect(location.pathname + location.hash).toBe(address)
    expect(page._visit).not.toHaveBeenCalled()
    expect(reload).toHaveBeenCalled()
  })

  it('a navigation of the app goes first: the page is loaded when that ends with nothing to show', async () => {
    const page = routed(router())
    await resetScope('user')
    page._navigationStartTime = 2000 // `push('/login')`, right after the reset
    await settled()
    expect(page._visit).not.toHaveBeenCalled()

    page._onIdle!() // It was refused.
    expect(page._navigationStartTime).toBe(0)
    await settled()
    expect(page._visit).toHaveBeenCalledTimes(1)
  })

  it('a navigation of the app that shows a page is all there is', async () => {
    const page = routed(router())
    await resetScope('user')
    page._navigationStartTime = 2000
    await settled()
    page._initialGate.set(false)
    page._onIdle!()
    await settled()

    expect(page._visit).not.toHaveBeenCalled()
    expect(page._onIdle).toBeUndefined()
  })

  it('a visit that another navigation ended is followed by the page that one leaves', async () => {
    const results = ['superseded', 'shown']
    const page = routed(router(() => results.shift()!))
    await resetScope('user')
    await settled()
    expect(page._visit).toHaveBeenCalledTimes(1)
    page._onIdle!()
    await settled()

    expect(page._visit).toHaveBeenCalledTimes(2)
    expect(page._onIdle).toBeUndefined()
  })

  it('two resets, one in the other or one after the other, load the page once', async () => {
    const page = routed(router(() => 'refused'))
    const cancel = page._cancel
    await Promise.all([resetScope('user'), resetScope('user')])
    await resetScope('user')
    await settled()

    expect(page._visit).toHaveBeenCalledTimes(1)
    expect(page._cancel).toBe(cancel)
  })

  it('that no provider shows any more loads nothing, and what waited for the end has ended', async () => {
    const page = routed(router())
    const cancel = page._cancel
    const done = resetScope('user')
    page._cancel() // The provider leaves, and destroys it. What the app has started since goes on.
    page._destroyed = true
    expect(cancel).toHaveBeenCalledTimes(1)
    await done
    await settled()

    expect(cancel).toHaveBeenCalledTimes(2)
    expect(page._navigationStartTime).toBe(1)
    expect(page._visit).not.toHaveBeenCalled()
  })

  it('that sent the visitor to another site meanwhile loads nothing', async () => {
    const page = routed(router())
    const done = resetScope('user')
    page._onIdle = undefined
    await done
    await settled()

    expect(page._visit).not.toHaveBeenCalled()
  })

  it("a test's reset leaves the page that was there, and loads nothing", async () => {
    const page = routed(router())
    page._initialError.set({ error: 'of the test' })
    await resetScope('test')
    await settled()

    expect([page._initialGate.peek(), page._initialError.peek(), page._loaderNotFound.peek()]).toEqual([false, null, '/orders/7'])
    expect(page._visit).not.toHaveBeenCalled()
  })

  describe('whose page resets whenever it is shown', () => {
    const again = async (times: number): Promise<void> => {
      for (let i = 0; i < times; i++) {
        await resetScope('user')
        await settled()
      }
    }

    it('is loaded ten times in a row, then it shows why', async () => {
      const page = routed(router())
      await again(10)
      expect([page._visit.mock.calls.length, page._reportFailure.mock.calls.length]).toEqual([10, 0])
      await again(1)

      expect(page._visit).toHaveBeenCalledTimes(10)
      expect(page._reportFailure).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('loaded 10 times in a row') }), '/orders')
      expect(page._initialError.peek()).toEqual({ error: page._reportFailure.mock.calls[0]![0] })
    })

    it('the same for one that shows nothing', async () => {
      const page = routed(router(() => 'refused'))
      vi.useFakeTimers({ toFake: ['Date'] })
      for (let i = 0; i < 11; i++) {
        vi.setSystemTime(Date.now() + 60_000)
        await again(1)
      }

      expect([page._visit.mock.calls.length, page._reportFailure.mock.calls.length]).toEqual([10, 1])
    })

    it('counts from the start again once a page was there for ten seconds', async () => {
      const page = routed(router())
      vi.useFakeTimers({ toFake: ['Date'] })
      await again(6)
      vi.setSystemTime(Date.now() + 10_000)
      await again(6)

      expect([page._visit.mock.calls.length, page._reportFailure.mock.calls.length]).toEqual([12, 0])
    })
  })
})

describe('the title of the tab', () => {
  const by = (...tags: string[]) => ({ resolve: () => tags.map((tag) => ({ tag })) })

  it('of the page that left goes, unless what is still there sets one', async () => {
    let head: ReturnType<typeof by> | undefined = by('meta')
    holds((kit) => kit.title(head))
    document.head.innerHTML = '<title>Shop</title><title>Orders of Ada</title>'
    await resetScope('user')
    expect(document.head.querySelectorAll('title')).toHaveLength(1)
    expect(document.title).toBe('')

    document.title = 'Shop'
    head = by('meta', 'title')
    await resetScope('user')
    expect(document.title).toBe('Shop')
    // No head has written one: it is of the template.
    head = undefined
    await resetScope('user')
    expect(document.title).toBe('Shop')
  })

  it('stays on a page that has not started: it is for whoever is there now', async () => {
    holds((kit) => kit.title(by()))
    document.title = 'Sign in'
    await _resetBeforeStart()

    expect(document.title).toBe('Sign in')
  })
})

describe('a query cache', () => {
  type FakeQuery = ReturnType<HeldQueryCache['getAll']>[number] & { cancel: Mock<() => Promise<void>>; setState: Mock<(state: object) => void> }
  const query = (observers: { listens: boolean; setOptions: Mock<(options: never) => void> }[] = [], perUser?: boolean): FakeQuery => ({
    options: { perUser },
    resetState: { data: 'initial, of Ada', dataUpdatedAt: 7, status: 'success', fetchStatus: 'idle' },
    observers: observers.map((one) => ({ options: { of: one }, hasListeners: () => one.listens, setOptions: one.setOptions })),
    setState: vi.fn(),
    cancel: vi.fn(async () => {}),
  })
  const observer = (listens: boolean) => ({ listens, setOptions: vi.fn<(options: never) => void>() })
  const cacheOf = (...queries: FakeQuery[]) => {
    const cache = {
      getAll: () => [...queries],
      remove: vi.fn((gone: unknown) => void queries.splice(queries.indexOf(gone as FakeQuery), 1)),
    }
    holdsInstance(cache as HeldQueryCache, (kit, held) => kit.queries(held), 'work')

    return { cache, queries }
  }

  it('ends its fetches at once, forgets the answers, and asks again for what is on the page', async () => {
    const shown = observer(true)
    const left = observer(false)
    const orders = query([shown, left])
    const { queries } = cacheOf(orders)
    const done = resetScope('user')
    expect(orders.cancel).toHaveBeenCalledExactlyOnceWith({ silent: true })
    expect(queries).toHaveLength(1)
    await done

    expect(queries).toHaveLength(0)
    expect(orders.setState).toHaveBeenCalledExactlyOnceWith({ data: undefined, dataUpdatedAt: 0, status: 'pending', fetchStatus: 'idle' })
    expect(shown.setOptions).toHaveBeenCalledExactlyOnceWith({ of: shown })
    expect(left.setOptions).not.toHaveBeenCalled()
  })

  it('keeps what does not belong to the user, until a test resets', async () => {
    const rates = query([], false)
    const { queries } = cacheOf(rates)
    await resetScope('user')
    expect([rates.cancel.mock.calls.length, queries.length]).toEqual([0, 1])
    await resetScope('test')
    expect([rates.cancel.mock.calls.length, queries.length]).toEqual([1, 0])
  })

  it('of a page that has not started stays: the server filled it for whoever is there now', async () => {
    const orders = query()
    const { queries } = cacheOf(orders)
    await _resetBeforeStart()

    expect([orders.cancel.mock.calls.length, queries.length]).toEqual([0, 1])
  })
})

describe('a mutation cache', () => {
  type Options = Record<string, unknown>
  const mutation = (status: string, options: Options = {}) => {
    const self = {
      options,
      state: { status },
      setOptions(next: Options) {
        self.options = next
      },
    }

    return self
  }
  type FakeMutation = ReturnType<typeof mutation>
  const flight = (of: FakeMutation) => ({ mutation: of, observer: { reset: vi.fn() }, reject: vi.fn() })
  const cacheOf = (mutations: FakeMutation[], config: Options = {}, flights?: Flight[]) => {
    const cache = {
      config,
      getAll: () => [...mutations],
      remove: (gone: unknown) => void mutations.splice(mutations.indexOf(gone as FakeMutation), 1),
      ...(flights && { flights: new Set(flights) }),
    } as unknown as HeldMutationCache & { config: Record<'onSuccess' | 'onError' | 'onSettled', (...args: unknown[]) => unknown> }
    holdsInstance(cache as HeldMutationCache, (kit, held) => kit.mutations(held), 'work')

    return cache
  }

  it('is empty, and no callback of the user runs any more', async () => {
    const onSuccess = vi.fn()
    const all = { onSuccess: vi.fn(), onError: vi.fn(), onSettled: vi.fn() }
    const save = mutation('pending', { onSuccess, mutationFn: () => 'sent', retry: 3 })
    const saved = mutation('success', { onSuccess })
    const mutations = [save, saved]
    const cache = cacheOf(mutations, all)
    await resetScope('user')
    await settled()

    expect(mutations).toEqual([])
    // It has answered: there is nothing to end.
    expect(saved.options.onSuccess).toBe(onSuccess)
    expect(save.options).toMatchObject({ onMutate: undefined, onSuccess: undefined, onError: undefined, onSettled: undefined, retry: 3 })
    // Not sent as the next user.
    expect(await (save.options.mutationFn as () => Promise<unknown>)()).toBeUndefined()
    // What a component sets on it afterwards changes nothing.
    save.setOptions({ onSuccess })
    expect(save.options.onSuccess).toBeUndefined()

    let reason: unknown
    try {
      cache.config.onSuccess('data', 'variables', 'context', save, 'client')
    } catch (err) {
      reason = err
    }
    expect(reason).toMatchObject({ name: 'AbortError', message: expect.stringContaining('perUser: false') })
    expect(cache.config.onError(reason, 'variables', 'context', save, 'client')).toBeUndefined()
    expect(cache.config.onSettled(undefined, reason, 'variables', 'context', save, 'client')).toBeUndefined()
    expect([all.onSuccess, all.onError, all.onSettled].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0])
    expect(warn).not.toHaveBeenCalled()
  })

  it('tells of the mutations of the next user as before', async () => {
    const all = {
      onSuccess: vi.fn(function (this: unknown, data: unknown) {
        return [this, data]
      }),
    }
    const cache = cacheOf([mutation('pending')], all)
    await resetScope('user')
    await resetScope('user')

    expect(cache.config.onSuccess('saved', 'variables', 'context', mutation('success'), 'client')).toEqual([all, 'saved'])
    expect(all.onSuccess).toHaveBeenCalledExactlyOnceWith('saved', 'variables', 'context', expect.anything(), 'client')
    // One that the app did not give.
    expect(cache.config.onError('error', 'variables', 'context', mutation('error'), 'client')).toBeUndefined()
  })

  it('whoever waits for one goes on with an AbortError, also for one that the app took out', async () => {
    const save = mutation('pending')
    const waits = flight(save)
    const cache = cacheOf([], {}, [waits])
    await resetScope('user')

    expect(waits.observer.reset).toHaveBeenCalledBefore(waits.reject)
    expect(waits.reject).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'AbortError' }))
    expect(cache.flights!.size).toBe(0)
  })

  it('one that does not belong to the user goes on', async () => {
    const signOut = mutation('pending', { perUser: false })
    const waits = flight(signOut)
    const mutations = [signOut]
    const cache = cacheOf(mutations, {}, [waits])
    await resetScope('user')

    expect([mutations.length, cache.flights!.size, waits.reject.mock.calls.length]).toEqual([1, 1, 0])
    await resetScope('test')
    expect([mutations.length, cache.flights!.size, waits.reject.mock.calls.length]).toEqual([0, 0, 1])
  })

  it('of a page that has not started stays', async () => {
    const mutations = [mutation('pending')]
    cacheOf(mutations)
    await _resetBeforeStart()

    expect(mutations).toHaveLength(1)
  })

  it.each([
    ['with a key', { mutationKey: ['sign-out'], onSuccess: () => {} }, 'The mutation ["sign-out"] called'],
    ['without one', { onSettled: () => {} }, 'A mutation called'],
    ['with nothing that would run', {}, undefined],
  ])('in development, one that called the reset itself hears why its callbacks do not run: %s', async (_name, options, says) => {
    const signOut = mutation('pending', options)
    const cache = cacheOf([signOut])
    await resetScope('user')
    // It is answered now.
    for (let i = 0; i < 2; i++) expect(() => cache.config.onSuccess('data', 'variables', 'context', signOut, 'client')).toThrow('Cancelled by resetScope')

    expect(warn.mock.calls.map(([said]: unknown[]) => String(said))).toEqual(says === undefined ? [] : [expect.stringContaining(says)])
  })
})

describe('stored values', () => {
  const stored = (value: string, extra: object = {}) => {
    const cell = Object.assign(signal(value), { remove: vi.fn() })
    const entry = { defaultValue: '', signal: cell, applyExternal: vi.fn((next: unknown) => cell.set(next as string)), ...extra }

    return entry
  }
  const registryOf = (entries: Record<string, unknown>) => {
    const registry = new Map<string, unknown>(Object.entries(entries))
    holds((kit) => kit.stored(registry))

    return registry
  }

  it('are back at their default, and the ones of the page go on', async () => {
    const draft = stored('of Ada')
    const cart = stored('7', { forPage: true })
    const theme = stored('dark', { options: { perUser: false } })
    localStorage.setItem('theme', 'dark')
    const registry = registryOf({ 'entry:local:draft': draft, 'entry:local:cart': cart, 'entry:local:theme': theme, other: 1 })
    await resetScope('user')

    expect([draft, cart, theme].map((entry) => entry.signal.peek())).toEqual(['', '', 'dark'])
    expect([draft, cart, theme].map((entry) => entry.signal.remove.mock.calls.length)).toEqual([0, 0, 0])
    expect([...registry.keys()]).toEqual(['entry:local:cart', 'entry:local:theme', 'other'])
    // No note is made for it: the next user may read it.
    expect(Object.entries(localStorage).filter(([key]) => key.includes('theme'))).toEqual([['theme', 'dark']])
  })

  it('that lie in memory only go, except for those that all users share', async () => {
    const memory = new Map([['draft', 'of Ada'], ['theme', 'dark']])
    registryOf({ 'scope:memory': memory, 'scope:shared': new Map([['theme', true]]) })
    await resetScope('user')
    expect([...memory.keys()]).toEqual(['theme'])
    await resetScope('test')
    expect(memory.size).toBe(0)
  })

  it('a test also removes what is marked as nobody’s', async () => {
    const theme = stored('dark', { options: { perUser: false } })
    const registry = registryOf({ 'entry:local:theme': theme })
    await resetScope('test')

    expect(theme.signal.remove).toHaveBeenCalledTimes(1)
    expect(registry.size).toBe(0)
  })

  it('are removed one by one where no note says what lies there', () => {
    const draft = stored('of Ada')
    const kit = new ResetKit('user', false, false, false)
    kit.stored(new Map([['entry:local:draft', draft]]))
    kit.end(false)

    expect([draft.signal.remove.mock.calls.length, draft.applyExternal.mock.calls.length]).toEqual([1, 0])
  })

  it('of a request: the cookies that it carries are not read after it', () => {
    const registry = new Map<string, unknown>()
    const kit = new ResetKit('user', false, true, true)
    kit.stored(registry)
    kit.end(false)

    expect(registry.get('scope:ended')).toBe(true)
  })

  it('stay in the hands of the page that has not started', async () => {
    const draft = stored('for Bob')
    const registry = registryOf({ 'entry:local:draft': draft })
    await _resetBeforeStart()

    expect([...registry.keys()]).toEqual(['entry:local:draft'])
  })

  it('are put back by the storage, not by a store that shows one', async () => {
    const draft = stored('of Ada')
    const name = signal('ada')
    const stores = new Map<string, unknown>([
      [
        'cart',
        {
          store: { draft: draft.signal, name },
          // What it was when the store was made, as a store does it.
          reset: () => {
            draft.signal.set('of Ada')
            name.set('')
          },
        },
      ],
    ])
    registryOf({ 'entry:local:draft': draft })
    holds((kit) => kit.instances(stores))
    await resetScope('user')

    expect([draft.signal.peek(), name.peek()]).toEqual(['', ''])
    // Only the store has ended: whoever stores for the next user can write.
    draft.signal.set('of Bob')
    expect(draft.signal.peek()).toBe('of Bob')
  })
})

describe('a store', () => {
  it('shows a signal of one that stays: that one keeps its value', async () => {
    const theme = signal('dark')
    const cart = { store: { theme }, reset: () => theme.set('light') }
    const stores = new Map<string, unknown>([['cart', cart], ['prefs', { perUser: false, store: { theme } }]])
    holds((kit) => kit.instances(stores))
    await resetScope('user')

    expect([theme.peek(), [...stores.keys()].join()]).toEqual(['dark', 'prefs'])
  })

  it('whose signal is made outside its setup function writes again when the next user has the store', async () => {
    const items = signal(['of Ada'])
    const make = () => ({ store: { items }, reset: () => items.set([]) })
    const stores = new Map<string, unknown>([['cart', make()]])
    holds((kit) => kit.instances(stores))
    await resetScope('user')
    items.set(['late'])
    expect(items.peek()).toEqual([])
    stores.set('cart', make())
    items.set(['of Bob'])

    expect(items.peek()).toEqual(['of Bob'])
  })

  it('that a part of the page still reads is named in development', async () => {
    const name = signal('ada')
    const stores = new Map<string, unknown>([['cart', { store: { name, title: signal('Cart') }, reset: () => name.set('') }]])
    const seen = effect(() => void name())
    undo.push(() => seen.dispose())
    holds((kit) => kit.instances(stores))
    await resetScope('user')

    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/The store "cart" .* still reads it \(name\)/))
  })

  it('of a page that has not started stays', async () => {
    const stores = new Map<string, unknown>([['cart', { store: {} }]])
    holds((kit) => kit.instances(stores))
    await _resetBeforeStart()

    expect(stores.size).toBe(1)
  })
})

describe('a noted database', () => {
  type Stores = Record<string, Map<string, unknown>>

  /** The least of an IndexedDB: databases with stores of keys, each answer in a task of its own. */
  function databases(all: Record<string, Stores>, fails?: 'open' | 'delete' | 'commit') {
    const opened = { now: 0 }
    const error = new DOMException('no', 'UnknownError')
    type Request = { result?: unknown; error?: unknown; transaction?: { abort(): void }; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void }
    const answer = (fn: (request: Request) => void): Request => {
      const request: Request = {}
      setTimeout(() => fn(request))

      return request
    }
    const fake = {
      deleteDatabase: (name: string) =>
        answer((request) => {
          if (fails === 'delete') return void ((request.error = error), request.onerror!())
          delete all[name]
          request.onsuccess!()
        }),
      open: (name: string) =>
        answer((request) => {
          if (fails === 'open') return void ((request.error = error), request.onerror!())
          if (!(name in all)) {
            let isAborted = false
            all[name] = {}
            request.transaction = { abort: () => (isAborted = true) }
            request.onupgradeneeded!()
            if (isAborted) return void (delete all[name], request.onerror!())
          }
          opened.now++
          request.result = {
            objectStoreNames: { contains: (store: string) => store in all[name]! },
            close: () => opened.now--,
            transaction: (store: string) => {
              const tx: { error: unknown; oncomplete?: () => void; onabort?: () => void; objectStore: unknown } = {
                error,
                objectStore: () => ({ delete: (key: string) => void (fails === 'commit' || all[name]![store]!.delete(key)) }),
              }
              setTimeout(() => (fails === 'commit' ? tx.onabort!() : tx.oncomplete!()))

              return tx
            },
          }
          request.onsuccess!()
        }),
    }
    vi.stubGlobal('indexedDB', fake)
    undo.push(() => vi.unstubAllGlobals())

    return opened
  }
  const note = (...entry: UserDataEntry): void => void _claimUserData(localStorage, localStorage, entry, () => {})
  /** The notes that are left. */
  const notes = (): number => Object.keys(localStorage).filter((key) => key.includes('"db"')).length

  it('loses the key of the user, and nothing else', async () => {
    const all: Record<string, Stores> = { app: { kv: new Map<string, unknown>([['draft', 'of Ada'], ['rates', 1]]) } }
    const opened = databases(all)
    note('db', 'app', 'kv', 'draft')
    await resetScope('user')
    await settled()

    expect([...all.app!.kv!.keys()]).toEqual(['rates'])
    expect([opened.now, notes()]).toEqual([0, 0])
  })

  it('goes as a whole when no store is noted', async () => {
    const all: Record<string, Stores> = { app: {}, other: {} }
    databases(all)
    note('db', 'app')
    await resetScope('user')
    await settled()

    expect([Object.keys(all), notes()]).toEqual([['other'], 0])
  })

  it('that is not there any more is not made', async () => {
    const all: Record<string, Stores> = { app: { kv: new Map() } }
    const opened = databases(all)
    note('db', 'gone', 'kv', 'draft')
    note('db', 'app', 'gone', 'draft')
    await resetScope('user')
    await settled()

    expect([Object.keys(all), opened.now, notes()]).toEqual([['app'], 0, 0])
  })

  it.each([
    ['open', ['app', 'kv', 'draft']],
    ['delete', ['app']],
    ['commit', ['app', 'kv', 'draft']],
  ] as const)('that does not delete it (%s) fails the reset, and what lies there is not read', async (fails, entry) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const opened = databases({ app: { kv: new Map([['draft', 'of Ada']]) } }, fails)
    note(...(['db', ...entry] as unknown as UserDataEntry))
    const err = await resetScope('user').catch((e: AggregateError) => e)

    expect((err as AggregateError).errors.map(String)).toEqual(['UnknownError: no'])
    expect([opened.now, notes()]).toEqual([0, 1])
  })

  it('that takes more than a second does not hold the page back', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    databases({})
    ;(globalThis.indexedDB as unknown as { deleteDatabase: () => object }).deleteDatabase = () => ({}) // Another tab has it open.
    note('db', 'app')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let isOver = false
    const done = resetScope('user').then(() => (isOver = true))
    while (vi.getTimerCount() === 0) await new Promise((resolve) => setImmediate(resolve))
    vi.advanceTimersByTime(999)
    await new Promise((resolve) => setImmediate(resolve))
    expect(isOver).toBe(false)
    vi.advanceTimersByTime(1)
    await done

    expect(said).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('did not wait any longer for IndexedDB'))
    expect(notes()).toBe(1)
  })
})

describe('state of a module', () => {
  it('is emptied, or cleared as its package says', async () => {
    const before = [..._resetState()]
    const cache = _held(new Map([['ada', 1]]))
    const last = _held({ user: 'ada' }, (_kit, held) => void (held.user = ''))
    undo.push(() => void _resetState().splice(0, Infinity, ...before))
    await resetScope('user')

    expect([cache.size, last.user]).toEqual([0, ''])
  })

  it('of an instance is cleared also where the platform has no WeakRef', async () => {
    vi.stubGlobal('WeakRef', undefined)
    const clear = vi.fn()
    holdsInstance({ clear }, (kit, held) => kit.clear(held), 'work')
    vi.unstubAllGlobals()
    await resetScope('user')

    expect(clear).toHaveBeenCalledTimes(1)
  })
})

describe('requests in flight', () => {
  it('end with the reason, once', async () => {
    const flight = { abort: vi.fn() }
    ;(globalThis as { [key: symbol]: unknown })[Symbol.for('pyreon/in-flight')] = new Set([flight])
    await resetScope('user')
    await resetScope('user')

    expect(flight.abort).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'AbortError', message: expect.stringContaining("resetScope('user')") }))
  })
})

describe('a document that still arrives', () => {
  it('its islands end as they come in, until it is there', async () => {
    let state = 'loading'
    Object.defineProperty(document, 'readyState', { configurable: true, get: () => state })
    undo.push(() => void delete (document as { readyState?: unknown }).readyState)
    _resetState().stale = undefined
    const island = (id: string): void => {
      const el = document.createElement('pyreon-island')
      el.id = id
      el.setAttribute('data-props', '{"user":"ada"}')
      document.body.append(el)
    }
    const islands = (): string => [...document.querySelectorAll('pyreon-island')].map((el) => el.id).join()
    await resetScope('user')
    island('arrives')
    await settled()
    expect(islands()).toBe('')
    state = 'interactive'
    document.dispatchEvent(new Event('DOMContentLoaded'))
    island('of the next page')
    await settled()

    expect(islands()).toBe('of the next page')
  })
})
