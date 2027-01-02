// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _bind,
  batch,
  computed,
  createResource,
  effect,
  linked,
  type LinkedSignal,
  registerReset,
  renderEffect,
  resetScope,
  resetSignal,
  runUntracked,
  setErrorHandler,
  type Signal,
  signal,
  watch,
} from '../index'
import {
  _claimUserData,
  _consumeTransfer,
  _deliverTransfer,
  _dropUserNote,
  _effectOwned,
  _followSignOuts,
  _forUser,
  _holds,
  _holdsInstance,
  _holdsUntil,
  _isUsed,
  _loadAgain,
  _loadWhenBack,
  _removeUserKey,
  _resetBeforeStart,
  _resetState,
  _resetUser,
  _userStamp,
  type Holder,
  type UserDataEntry,
} from '../internal'
import { takeErrors, tellApp } from '../reset-broken'
import { _keepWhatFailed } from '../reset-tabs'

const inline = (el: HTMLElement, name: string): string[] => [el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]

/** All that is in `<html>`, and nothing else about it: every browser still gives that a click and a key. */
const isHidden = (): boolean =>
  inline(document.documentElement, 'content-visibility').join() === 'hidden,important' && document.documentElement.style.display === '' && document.body?.style.display !== 'none'

/** The way of a browser without `content-visibility`: `<body>`, since an `<html>` that is not displayed gets no click. */
const isBodyHidden = (): boolean => inline(document.body, 'display').join() === 'none,important' && !document.documentElement.getAttribute('style')

const unhide = (): void => {
  for (const el of [document.documentElement, document.body]) el.removeAttribute('style')
}

const undo: (() => void)[] = []
const on = (off: () => void): void => void undo.push(off)

/** A package's holder, for one test: the real call has no way back. */
const holds = (holder: Holder): void => {
  _holds(holder)
  on(() => void _resetState().splice(_resetState().indexOf(holder), 1))
}

/** A real one, also under fake timers. */
const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })

/** A reset that fails loads the document. Here nothing follows. */
let reloads: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  reloads = vi.spyOn(location, 'reload').mockImplementation(() => {})
  unhide()
  for (const pair of document.cookie.split('; ')) document.cookie = `${pair.split('=')[0]}=; Max-Age=-1; Path=/`
  localStorage.clear()
  sessionStorage.clear()
  _resetState().stamp = '' // Nobody has signed out in this browser, as this page knows it.
})

afterEach(() => {
  for (const off of undo.splice(0)) off()
  // After a reset that failed, every page that comes stays empty.
  _resetState().joins = undefined
  // Nor is this a document that was loaded because of one.
  Object.assign(_resetState(), { startedOver: undefined, leaves: undefined })
  _loadWhenBack(false)
  vi.restoreAllMocks()
  history.replaceState(null, '')
  vi.useRealTimers()
})

describe('registerReset / resetScope', () => {
  it("runs 'user' registrations for both scopes and 'test' ones only for 'test'", async () => {
    const seen: string[] = []
    on(registerReset((scope) => void seen.push(`user:${scope}`)))
    on(registerReset((scope) => void seen.push(`test:${scope}`), { scope: 'test' }))
    await resetScope('user')
    expect(seen).toEqual(['user:user'])
    seen.length = 0
    await resetScope('test')
    expect(seen).toEqual(['user:test', 'test:test'])
  })

  it('returns the function that unregisters it', async () => {
    const fn = vi.fn()
    registerReset(fn)()
    await resetScope('user')
    expect(fn).not.toHaveBeenCalled()
  })

  it('gives what starts meanwhile the end of all that run, also when one fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const state = _resetState()
    const ends: (() => void)[] = []
    on(registerReset(() => new Promise<void>((resolve, reject) => {
      ends.push(ends.length === 0 ? () => reject(new Error('broken')) : resolve)
    })))
    const first = resetScope('test')
    const overFirst = state.over
    const second = resetScope('test')
    const overAll = state.over
    const log: string[] = []
    void overFirst!.then(() => log.push('first'))
    void overAll!.then(() => log.push('all'))
    await vi.waitFor(() => expect(ends).toHaveLength(2))
    ends[1]!()
    await second
    expect([log, state.over === overAll]).toEqual([[], true])

    ends[0]!()
    await expect(first).rejects.toThrow('1 of the resets failed')
    await overAll
    expect([log, state.over]).toEqual([['first', 'all'], undefined])
  })

  it('clears one task after the call, so what an ended request still wrote goes too', async () => {
    const user = signal<string | null>('ada')
    const draft = signal('')
    on(registerReset(() => {
      user.set(null)
      draft.set('')
    }))
    const request = new Promise((_, reject) => {
      const { signal: ends } = { signal: resetSignal() }
      ends.addEventListener('abort', () => reject(ends.reason))
    })
    const saving = request.catch(async () => {
      await Promise.resolve()
      await Promise.resolve()
      draft.set('put back by a catch')
    })
    const done = resetScope('user')
    expect(user.peek()).toBe('ada')
    await saving
    expect(draft.peek()).toBe('put back by a catch')
    await done
    expect([user.peek(), draft.peek()]).toEqual([null, ''])
  })

  it('ends what the ended work has started', async () => {
    const seen: boolean[] = []
    resetSignal().addEventListener('abort', () => {
      queueMicrotask(() => {
        const again = resetSignal()
        again.addEventListener('abort', () => seen.push(again.aborted))
      })
    })
    await resetScope('user')
    expect(seen).toEqual([true])
  })

  it('runs every reset when some throw or reject, and reports them together at the end', async () => {
    const last = vi.fn()
    let settled = false
    on(registerReset(() => {
      throw new Error('one')
    }))
    on(registerReset(async () => {
      await Promise.resolve()
      throw new Error('two')
    }))
    on(registerReset(async () => {
      await new Promise((r) => setTimeout(r, 5))
      settled = true
    }))
    on(registerReset(last))
    const err = await resetScope('user').then(
      () => null,
      (e: unknown) => e as AggregateError,
    )
    expect(last).toHaveBeenCalledOnce()
    expect(settled).toBe(true)
    expect(err).toBeInstanceOf(AggregateError)
    expect(err!.message).toContain('[Pyreon]')
    expect(err!.errors.map((e: Error) => e.message)).toEqual(['one', 'two'])
  })

  it('gives up on an async part after 5 s, says so, and leaves no timer behind', async () => {
    vi.useFakeTimers()
    const show = vi.fn()
    on(_holdsUntil(() => show, 'page'))
    on(registerReset(() => new Promise<void>(() => {})))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let settled = false
    const done = resetScope('user')
      .catch((e: AggregateError) => e.errors.map(String))
      .finally(() => (settled = true))
    await nextTask()
    await vi.advanceTimersByTimeAsync(4_999)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await done).toEqual([expect.stringContaining('after 5 s')])
    expect(show).not.toHaveBeenCalled()
    undo.splice(0).forEach((off) => off())
    on(registerReset(async () => {}))
    await resetScope('user')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('lets effects see everything cleared at once', async () => {
    const a = signal('a')
    const b = signal('b')
    const seen: string[] = []
    const fx = effect(() => void seen.push(`${a()}${b()}`))
    on(registerReset(() => a.set('')))
    on(registerReset(() => b.set('')))
    await resetScope('user')
    expect(seen).toEqual(['ab', ''])
    fx.dispose()
  })

  it.each([
    ['fails', 0],
    ['fails while the first one is still running', 20],
  ])("'test': what waited for a later call that %s is not left for the next test", async (_when, ms) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let clearings = 0
    const startsOver = vi.fn()
    holds((kit) => {
      if (clearings === 0) kit.shown.push(startsOver)
    })
    const off = registerReset(() => {
      if (++clearings === 2) throw new Error('x')

      return new Promise<void>((resolve) => setTimeout(resolve, ms))
    })
    const ended: string[] = []
    const calls = ['first', 'second'].map((name) => resetScope('test').finally(() => ended.push(name)))
    const results = await Promise.allSettled(calls)
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected'])
    if (ms) expect(ended).toEqual(['second', 'first'])
    off()
    await resetScope('test')
    expect(startsOver).not.toHaveBeenCalled()
  })

  it('takes the pages off before the resets, and puts them back after the async parts', async () => {
    const order: string[] = []
    on(registerReset(async () => {
      order.push('reset')
      await Promise.resolve()
      order.push('async part')
    }))
    on(_holdsUntil(() => {
      order.push('off')
      return () => void order.push('back')
    }, 'page'))
    await resetScope('user')
    expect(order).toEqual(['off', 'reset', 'async part', 'back'])
  })

  it('what is shown calls it again: the rest is shown by that call, once, when it has cleared', async () => {
    const log: string[] = []
    let clearings = 0
    holds(() => void clearings++)
    const shown = (name: string) => (): void => {
      log.push(`${name} after ${clearings}`)
      if (name === again && clearings === 1) void resetScope('user')
    }
    for (const name of ['part 1', 'part 2']) on(_holdsUntil(() => shown(name), 'page'))
    // A form: it starts over when the page is back.
    holds((kit) => {
      if (clearings === 1) kit.shown.push(shown('form 1'), shown('form 2'))
    })
    let again = 'part 1'
    await resetScope('user')
    await vi.waitFor(() => expect(log).toHaveLength(5))
    expect(log).toEqual(['part 1 after 1', 'part 1 after 2', 'part 2 after 2', 'form 1 after 2', 'form 2 after 2'])

    clearings = log.length = 0
    again = 'form 1'
    await resetScope('user')
    await vi.waitFor(() => expect(log).toHaveLength(6))
    expect(log).toEqual(['part 1 after 1', 'part 2 after 1', 'form 1 after 1', 'part 1 after 2', 'part 2 after 2', 'form 2 after 2'])
  })

  it.each([
    // Twice at a time counts once.
    ['a part of the page', 2],
    ['what starts over with it', 1],
  ])('%s calls it whenever it is shown: after ten times in a row the call is refused, and the page stays', async (who, calls) => {
    const refused: unknown[] = []
    let [built, others] = [0, 0]
    let signsOut = true
    const shown = (name: string) => (): void => {
      if (name !== who) return void others++
      built++
      if (signsOut) for (let i = 0; i < calls; i++) resetScope('user').catch((err: unknown) => refused.push(err))
    }
    for (const name of ['a part of the page', 'another part']) on(_holdsUntil(() => shown(name), 'page'))
    holds((kit) => void kit.shown.push(shown('what starts over with it')))
    await resetScope('user')
    await vi.waitFor(() => expect(refused).toHaveLength(calls))
    expect(built).toBe(11)
    expect(String(refused[0])).toContain("[Pyreon] resetScope('user') was called 10 times in a row by the page it had just shown")

    // One from outside, as a click, is one like any other.
    others = built = refused.length = 0
    signsOut = false
    for (let i = 0; i < 12; i++) await resetScope('user')
    expect([built, others]).toEqual([12, 24])
    signsOut = true
    await resetScope('user')
    await vi.waitFor(() => expect(refused).toHaveLength(calls))
  })

  it('leaves the pages empty when a reset fails, says so, and loads the document before it rejects', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const back = vi.fn()
    on(_holdsUntil(() => back, 'page'))
    on(registerReset(() => {
      throw new Error('x')
    }))
    const loadsWhenItRejects = await resetScope('user').then(() => -1, () => reloads.mock.calls.length)
    expect(loadsWhenItRejects).toBe(1)
    expect(isHidden()).toBe(true)
    expect(back).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith(expect.stringContaining('the page is loaded again'), expect.objectContaining({ message: 'x' }))
  })

  it.each([
    ["resetScope('test')", (): Promise<void> => resetScope('test'), 'may still be there, and the next test may meet it.'],
    ['a page that has not started', _resetBeforeStart, 'may still be there.'],
    ['a sign-out that has more to do first', _resetUser, 'may still be there, so the page is loaded again.'],
  ])('%s that fails loads nothing', async (_name, reset, says) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    on(registerReset(() => {
      throw new Error('x')
    }))
    await expect(reset()).rejects.toThrow(says)
    expect(reloads).not.toHaveBeenCalled()
  })

  type Listener = (reason: unknown) => void

  it('a failure nobody awaits stays an unhandled rejection, for the error reporter of the app', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    on(registerReset(() => Promise.reject(new Error('the disk is gone'))))
    const seen: unknown[] = []
    const node = process as unknown as {
      listeners(event: string): Listener[]
      removeAllListeners(event: string): void
      on(event: string, listener: Listener): void
      off(event: string, listener: Listener): void
    }
    const others = node.listeners('unhandledRejection')
    node.removeAllListeners('unhandledRejection')
    const listener: Listener = (reason) => void seen.push(reason)
    node.on('unhandledRejection', listener)
    try {
      void resetScope('user')
      await vi.waitFor(() => expect(seen).toHaveLength(1))
    } finally {
      node.off('unhandledRejection', listener)
      for (const other of others) node.on('unhandledRejection', other)
    }
    expect(seen).toEqual([expect.objectContaining({ errors: [new Error('the disk is gone')] })])
  })

  it('waits for anything with a `then`', async () => {
    let settled = false
    const thenable = {
      // oxlint-disable-next-line unicorn/no-thenable
      then: (done: () => void) =>
        void setTimeout(() => {
          settled = true
          done()
        }, 5),
    }
    on(registerReset(() => thenable as unknown as Promise<void>))
    await resetScope('user')
    expect(settled).toBe(true)
  })

  it('waits for an open batch (an event handler), so a page really leaves first', async () => {
    const shown = signal(true)
    const order: string[] = []
    const fx = effect(() => {
      if (!shown()) order.push('left the page')
    })
    on(_holdsUntil(() => {
      shown.set(false)
      return () => {}
    }, 'page'))
    on(registerReset(() => void order.push('reset')))
    let done: Promise<void> | undefined
    batch(() => {
      done = resetScope('user')
    })
    await done
    expect(order).toEqual(['left the page', 'reset'])
    fx.dispose()
  })
})

describe('resetSignal', () => {
  it('is aborted by the next reset, then a new one is handed out', async () => {
    const first = resetSignal()
    expect(resetSignal()).toBe(first)
    await resetScope('user', { tabs: false })
    expect(first.aborted).toBe(true)
    expect((first.reason as DOMException).name).toBe('AbortError')
    expect(resetSignal().aborted).toBe(false)
  })

  it('is aborted before the resets run', async () => {
    const s = resetSignal()
    let aborted = false
    on(registerReset(() => {
      aborted = s.aborted
    }))
    await resetScope('user')
    expect(aborted).toBe(true)
  })
})

describe('a part of the page that is still broken when the reset is over', () => {
  type User = { name: string } | null
  const later = (): Promise<void> => new Promise((r) => setTimeout(r, 2))
  const NOBODY = /null/
  /** What the reset rejects with; empty when it succeeds. */
  const errorsOf = (reset: Promise<void>): Promise<string[]> =>
    reset.then(() => [], (error: AggregateError) => error.errors.map((one: Error) => one.message))

  /** The error handler of the app, which hears of what is no business of a reset. */
  let heard: ReturnType<typeof vi.fn<(error: unknown) => void>>
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    heard = vi.fn()
    setErrorHandler(heard)
    // oxlint-disable-next-line no-console
    on(() => setErrorHandler((error) => console.error('[pyreon] Unhandled effect error:', error)))
  })

  const parts: Record<string, (user: Signal<User>) => () => void> = {
    'a binding': (user) => renderEffect(() => void user()!.name),
    'a compiled binding': (user) => _bind(() => void user()!.name),
    'a boundary': (user) => {
      const list = _effectOwned(() => void user()!.name)

      return () => list.dispose()
    },
    'an effect': (user) => {
      const write = effect(() => void user()!.name)

      return () => write.dispose()
    },
    'a listener': (user) => user.subscribe(() => void user.peek()!.name),
    'a direct updater': (user) => user.direct(() => void user.peek()!.name),
    'a computed': (user) => {
      const name = computed(() => user()!.name)

      return renderEffect(() => void name())
    },
    'a computed that compares': (user) => {
      const name = computed(() => user()!.name, { equals: Object.is })

      return renderEffect(() => void name())
    },
  }
  const orders: Record<string, (user: { set(value: User): void }) => Promise<void>> = {
    'just before the call': (user) => {
      user.set(null)

      return resetScope('user')
    },
    'long before it': async (user) => {
      user.set(null)
      await later()

      return resetScope('user')
    },
    'in the same event handler': (user) => {
      let done!: Promise<void>
      batch(() => {
        user.set(null)
        done = resetScope('user')
      })

      return done
    },
    'in a reset': (user) => {
      on(registerReset(() => user.set(null)))

      return resetScope('user')
    },
    'in a reset, after a wait': (user) => {
      on(registerReset(async () => {
        await later()
        user.set(null)
      }))

      return resetScope('user')
    },
    'by a request that was ended': (user) => {
      resetSignal().addEventListener('abort', () => user.set(null))

      return resetScope('user')
    },
  }

  it.each(Object.keys(parts).flatMap((part) => Object.keys(orders).map((order) => [part, order] as const)))(
    '%s that cannot show nobody, and the user goes %s: the reset fails, with one error',
    async (part, order) => {
      const user = signal<User>({ name: 'ada' })
      on(parts[part]!(user))
      expect(await errorsOf(orders[order]!(user))).toEqual([expect.stringMatching(NOBODY)])
    },
  )

  it.each(['two events', 'one event handler'])('a double click (%s): both fail; once the part is repaired the next one succeeds', async (how) => {
    const user = signal<User>({ name: 'ada' })
    const off = registerReset(() => user.set(null))
    on(off)
    on(renderEffect(() => void user()!.name))
    const both: Promise<string[]>[] = []
    const click = (): void => void both.push(errorsOf(resetScope('user')))
    if (how === 'two events') {
      click()
      await new Promise((r) => setTimeout(r, 1))
      click()
    } else {
      batch(() => {
        click()
        click()
      })
    }
    const [first, second] = await Promise.all(both)
    expect(first).toEqual([expect.stringMatching(NOBODY)])
    expect(second).toEqual(first)
    // Another try a while later: the old name still stands there.
    await later()
    expect(await errorsOf(resetScope('user'))).toEqual(first)
    // Repaired: from now on it is a guest who is there when nobody is.
    off()
    user.set({ name: 'guest' })
    expect(await errorsOf(resetScope('user'))).toEqual([])
  })

  it('failed twice in one reset: listed once', async () => {
    const [leaving, user] = [signal(false), signal<User>({ name: 'ada' })]
    on(_holdsUntil(() => void leaving.set(true), 'page'))
    on(registerReset(() => user.set(null)))
    on(renderEffect(() => {
      if (leaving() || !user()) throw new Error('broken')
    }))
    expect(await errorsOf(resetScope('user'))).toEqual(['broken'])
  })

  it('that broke in the reset: error monitoring hears of it each time it throws, the error handler does not', async () => {
    const reported = vi.fn()
    const bridge = globalThis as { __pyreon_report_error__?: ((error: unknown) => void) | undefined }
    bridge.__pyreon_report_error__ = reported
    on(() => void (bridge.__pyreon_report_error__ = undefined))
    const user = signal<User>({ name: 'ada' })
    on(registerReset(() => user.set(null)))
    on(renderEffect(() => void user()!.name))
    expect(await errorsOf(resetScope('user'))).toHaveLength(1)
    expect([reported.mock.calls.length, heard.mock.calls.length]).toEqual([2, 0]) // In the reset, and asked at its end.
  })

  it('that is right again before the end: monitoring heard of it when it threw, and hears nothing twice', async () => {
    const reported = vi.fn()
    const bridge = globalThis as { __pyreon_report_error__?: ((error: unknown) => void) | undefined }
    bridge.__pyreon_report_error__ = reported
    on(() => void (bridge.__pyreon_report_error__ = undefined))
    const user = signal<User>({ name: 'ada' })
    on(user.subscribe(() => void user.peek()!.name))
    on(registerReset(() => user.set(null)))
    on(registerReset(async () => {
      await later()
      user.set({ name: 'guest' })
    }))
    expect(await errorsOf(resetScope('user'))).toEqual([])
    expect([reported.mock.calls.length, heard.mock.calls.length, bridge.__pyreon_report_error__ === reported]).toEqual([1, 1, true])
  })

  it('that is right again before the end is no error of another reset that takes errors at that moment', () => {
    const take = vi.fn()
    on(takeErrors(take))
    tellApp(new Error('right again'))
    expect([take.mock.calls.length, heard.mock.calls.length]).toEqual([0, 1])
  })

  it.each(Object.keys(parts))('%s that broke in the reset and is right again before its end: no error of it, the error handler hears of it', async (part) => {
    const user = signal<User>({ name: 'ada' })
    on(parts[part]!(user))
    on(registerReset(() => user.set(null)))
    on(registerReset(async () => {
      await later()
      user.set({ name: 'guest' })
    }))
    expect(await errorsOf(resetScope('user'))).toEqual([])
    expect(heard.mock.calls).toEqual([[expect.objectContaining({ message: expect.stringMatching(NOBODY) })]])
  })

  it('an effect that broke in the reset and is over before its end: the same', async () => {
    const user = signal<User>({ name: 'ada' })
    const report = effect(() => void user()!.name)
    on(registerReset(() => user.set(null)))
    on(registerReset(async () => {
      await later()
      report.dispose()
    }))
    expect(await errorsOf(resetScope('user'))).toEqual([])
    expect(heard).toHaveBeenCalledOnce()
  })

  it('counts no more once it ran right again, or has left the page', async () => {
    const user = signal<User>({ name: 'ada' })
    const names: string[] = []
    on(renderEffect(() => void names.push(user()!.name)))
    const gone = Object.values(parts).map((make) => make(user))
    user.set(null)
    for (const off of gone) off()
    user.set({ name: 'guest' })
    expect(heard).toHaveBeenCalledTimes(1 + Object.keys(parts).length)
    heard.mockClear()
    expect(await errorsOf(resetScope('user'))).toEqual([])
    expect(heard).not.toHaveBeenCalled()
    expect(names).toEqual(['ada', 'guest']) // Nor is it asked.
  })

  it('an effect counts by its last run, and is never asked for another one: it could send something twice', async () => {
    const step = signal(0)
    const sent = vi.fn((): void => {
      if (step() % 2) throw new Error(`blocked ${step()}`)
    })
    const report = effect(sent)
    const next = async (): Promise<string[]> => {
      _resetState().joins = undefined
      step.update((n) => n + 1)
      const runs = sent.mock.calls.length
      const errors = await errorsOf(resetScope('user'))
      expect(sent).toHaveBeenCalledTimes(runs)

      return errors
    }
    expect(await next()).toEqual(['blocked 1'])
    expect(await next()).toEqual([])
    expect(await next()).toEqual(['blocked 3'])
    step.set(5)
    expect(await errorsOf(resetScope('user'))).toEqual(['blocked 5']) // Twice in a row: the last one, once.
    report.dispose()
    expect(await errorsOf(resetScope('user'))).toEqual([])
  })

  it('a listener is not called again either', async () => {
    const user = signal<User>({ name: 'ada' })
    const sent = vi.fn(() => void user.peek()!.name)
    on(user.subscribe(sent))
    user.set(null)
    expect(await errorsOf(resetScope('user'))).toHaveLength(1)
    expect(sent).toHaveBeenCalledOnce()
  })

  it('an effect whose first run threw counts too, a `watch` and a `createResource` as well', async () => {
    const user = signal<User>(null)
    const first = effect(() => void user()!.name)
    expect(await errorsOf(resetScope('user'))).toHaveLength(1)
    first.dispose()
    user.set({ name: 'ada' })
    on(watch(() => user()!.name, () => {}))
    const profile = createResource(() => user()!.name, async (name) => name)
    on(() => profile.dispose())
    expect(await errorsOf(resetScope('user'))).toEqual([])
    user.set(null)
    expect(await errorsOf(resetScope('user'))).toHaveLength(2)
  })

  it('an effect that ends in the run that throws leaves nothing behind that counts', async () => {
    const go = signal(false)
    const gone: { dispose(): void } = effect(() => {
      if (!go()) return
      gone.dispose()
      throw new Error('last words')
    })
    go.set(true)
    expect(heard).toHaveBeenCalledOnce()
    expect(await errorsOf(resetScope('user'))).toEqual([])
  })

  it('a listener that throws first and runs well later in one update is not broken', async () => {
    const [first, second] = [signal(0), signal(0)]
    on(first.subscribe(() => {
      if (first.peek() !== second.peek()) throw new Error('half')
    }))
    on(second.subscribe(() => first.set(second.peek())))
    const other = effect(() => {
      if (first() === 1) first.set(0)
    })
    on(() => other.dispose())
    first.set(1)
    expect([first.peek(), heard.mock.calls.length]).toEqual([0, 1])
    expect(await errorsOf(resetScope('user'))).toEqual([])
  })

  // The only reader of a signal is called by the write itself, any other one by the flush.
  const ways: Record<string, (user: Signal<User>, next: User) => void> = {
    'by the write': (user, next) => user.set(next),
    'by the flush': (user, next) => batch(() => user.set(next)),
  }
  it.each(
    Object.keys(parts).flatMap((part) => Object.keys(ways).flatMap((breaks) => Object.keys(ways).map((repairs) => [part, breaks, repairs] as const))),
  )('%s that threw when it was run %s, and is right again when it is run %s, is not broken', async (part, breaks, repairs) => {
    const user = signal<User>({ name: 'ada' })
    on(parts[part]!(user))
    ways[breaks]!(user, null)
    expect(await errorsOf(resetScope('user'))).toHaveLength(1)
    ways[repairs]!(user, { name: 'guest' })
    expect(await errorsOf(resetScope('user'))).toEqual([])
    ways[breaks]!(user, null)
    expect(await errorsOf(resetScope('user'))).toHaveLength(1)
  })

  it("resetScope('test') answers for what throws in it, not for what the test broke", async () => {
    const user = signal<User>({ name: 'ada' })
    for (const part of Object.values(parts)) on(part(user))
    user.set(null)
    expect(await errorsOf(resetScope('test'))).toEqual([])
    user.set({ name: 'ada' })
    on(registerReset(() => user.set(null)))
    expect(await errorsOf(resetScope('test'))).toHaveLength(Object.keys(parts).length)
  })

  describe('a computed made at module level hands out the last value when it throws: after a reset it has none', () => {
    const chains: Record<string, (user: () => User) => () => unknown> = {
      'one': (user) => computed(() => user()!.name),
      'one that compares': (user) => computed(() => user()!.name, { equals: Object.is }),
      'two that compare': (user) => {
        const name = computed(() => user()!.name, { equals: Object.is })

        return computed(() => [name()], { equals: () => false })
      },
      'two': (user) => {
        const name = computed(() => user()!.name)

        return computed(() => [name()])
      },
    }
    const goes: Record<string, (user: { set(value: User): void }) => Promise<unknown>> = {
      ...orders,
      'after the call': async (user) => {
        await resetScope('user')
        user.set(null)
      },
    }

    it.each(Object.keys(chains).flatMap((chain) => Object.keys(goes).map((order) => [chain, order] as const)))(
      '%s, the user goes %s: the next page never gets the old name',
      async (chain, order) => {
        const user = signal<User>({ name: 'ada' })
        const name = chains[chain]!(user)
        const page = signal(true)
        on(_holdsUntil(() => {
          page.set(false)

          return () => void page.set(true)
        }, 'page'))
        let shown: unknown
        const list = _effectOwned(() => {
          shown = 'nothing'

          // Both ways to read it: in a binding, and once while the page is built.
          return page() ? renderEffect(() => void (shown = [runUntracked(name), name()])) : undefined
        })
        on(() => list.dispose())
        expect(JSON.stringify(shown)).toContain('ada')
        const failed = await goes[order]!(user).then(() => false, () => true)
        // One that compares runs in every update, so what it reads counts as shown: the reset can fail, and the page stays empty.
        if (failed) expect([chain, shown]).toEqual(['two that compare', 'nothing'])
        else expect(JSON.stringify(shown)).toMatch(/null/)
        expect(JSON.stringify(shown)).not.toContain('ada')
        user.set({ name: 'bob' })
        if (!failed) expect(JSON.stringify(shown)).toContain('bob')
      },
    )

    it('only the first time it throws: later it has a value of the new user', async () => {
      const user = signal<User>({ name: 'ada' })
      const name = computed(() => user()!.name)
      on(renderEffect(() => void name()))
      await resetScope('user')
      user.set(null)
      expect(name()).toBeUndefined()
      user.set({ name: 'bob' })
      expect(name()).toBe('bob')
      user.set(null)
      expect(name()).toBe('bob')
    })

    it('one with an `equals` of its own: that never gets the value that is gone, however often it throws', async () => {
      const user = signal<User>({ name: 'ada' })
      const who = computed(() => ({ id: user()!.name }), { equals: (a, b) => a.id === b.id })
      on(registerReset(() => user.set(null)))
      let shown: unknown
      const page = signal(true)
      on(_holdsUntil(() => {
        page.set(false)

        return () => void page.set(true)
      }, 'page'))
      const list = _effectOwned(() => (page() ? renderEffect(() => void (shown = (who() as { id: string } | undefined)?.id)) : undefined))
      on(() => list.dispose())
      await resetScope('user').catch(() => {})
      _resetState().joins = undefined
      user.set({ name: '' })
      user.set(null)
      user.set(null)
      user.set({ name: 'bob' })
      expect(runUntracked(who)).toEqual({ id: 'bob' })
      page.set(false)
      page.set(true)
      expect(shown).toBe('bob')
      user.set({ name: 'bea' })
      expect(shown).toBe('bea')
    })

    it('one that nobody shows any more fails no reset', async () => {
      const user = signal<User>({ name: 'ada' })
      const name = computed(() => user()!.name)
      const greeting = computed(() => `Hello ${name()}`)
      const off = renderEffect(() => void greeting())
      user.set(null)
      off()
      expect(await errorsOf(resetScope('user'))).toEqual([])
      expect(greeting()).toBe('Hello undefined')
    })

    it('one that is disposed stays so: nothing evaluates it again', async () => {
      const user = signal<User>({ name: 'ada' })
      const evaluate = vi.fn(() => user()!.name)
      const name = computed(evaluate)
      const off = renderEffect(() => void name())
      user.set(null)
      off()
      name.dispose()
      await resetScope('user')
      name()
      user.set({ name: 'bob' })
      name()
      expect(evaluate).toHaveBeenCalledTimes(2)
    })

    it('before the first reset the last value stays', async () => {
      vi.resetModules()
      const fresh = await import('../index')
      fresh.setErrorHandler(() => {})
      expect(fresh.resetScope).not.toBe(resetScope)
      const user = fresh.signal<User>({ name: 'ada' })
      const name = fresh.computed(() => user()!.name)
      expect(name()).toBe('ada')
      user.set(null)
      expect(name()).toBe('ada')
    })
  })

  describe('a linked starts again with its scope', () => {
    const made: Record<string, (user: () => User) => LinkedSignal<string>> = {
      'over a function': (user) => linked(() => user()!.name),
      'over a function, with a compute': (user) => linked(() => [user()!.name], (list) => list[0]!),
      'over a computed': (user) => linked(computed(() => user()!.name)),
      'one that compares': (user) => linked(() => user()!.name, { equals: (a, b) => a.trim() === b.trim() }),
      'one that compares, over a computed': (user) => linked(computed(() => user()!.name), { equals: (a, b) => a.trim() === b.trim() }),
    }

    it.each(Object.keys(made).flatMap((kind) => [[kind, 'a write'], [kind, 'a write before the last change'], [kind, 'nothing']] as const))('%s, after %s', async (kind, before) => {
      const user = signal<User>({ name: 'start' })
      const name = made[kind]!(user)
      on(registerReset(() => user.set(null)))
      if (before !== 'nothing') {
        name.set('written')
        expect(name()).toBe('written')
      }
      if (before === 'a write before the last change') user.set({ name: 'ada' })
      name()
      await resetScope('user')
      expect(name()).toBeUndefined()
      user.set({ name: 'start' })
      expect(name()).toBe('start')
      name.set('written again')
      expect(name()).toBe('written again')
    })

    const sources: Record<string, (user: Signal<User>) => () => User | string> = {
      'a signal': (user) => user,
      'a computed': (user) => computed(() => user()?.name ?? ''),
      'a computed that throws': (user) => computed(() => user()!.name),
      'a function': (user) => () => user(),
    }

    it.each(Object.keys(sources).flatMap((kind) => [[kind, 'shown'], [kind, 'read'], [kind, 'not read']] as const))('compute gets no previous value: %s, %s', async (kind, use) => {
      const user = signal<User>({ name: 'start' })
      const previous: (string | undefined)[] = []
      const choice = linked(sources[kind]!(user), (_source, prev: { value: string } | undefined) => {
        previous.push(prev?.value)

        return 'computed'
      })
      on(registerReset(() => user.set(null)))
      if (use === 'shown') on(renderEffect(() => void choice()))
      choice.set('written')
      if (use !== 'not read') expect(choice()).toBe('written')
      previous.length = 0
      // A part that is shown and has no value then is still broken, which the reset reports.
      expect(await errorsOf(resetScope('user'))).toHaveLength(kind === 'a computed that throws' && use === 'shown' ? 1 : 0)
      choice()
      user.set({ name: 'start' })
      choice()
      expect(previous[0]).toBeUndefined()
      expect(previous).not.toContain('written')
      choice.set('written again')
      user.set({ name: 'next' })
      expect(choice()).toBe('computed')
      expect(previous.at(-1)).toBe('written again')
    })

    const kept = (_source: unknown, prev: { value: string } | undefined): string => prev?.value ?? 'computed'
    const reads: Record<string, (choice: LinkedSignal<string>) => unknown> = {
      'a call': (choice) => choice(),
      'peek()': (choice) => choice.peek(),
      'update()': (choice) => choice.update((value) => value),
      'a computed over it': (choice) => computed(() => choice())(),
    }

    it.each(Object.keys(reads))('a read in the reset, by %s', async (how) => {
      const user = signal<User>({ name: 'start' })
      const choice = linked(user, kept)
      let inReset: string | undefined
      on(registerReset(() => user.set(null)))
      on(
        registerReset(() => {
          reads[how]!(choice)
          inReset = choice()
        }),
      )
      choice.set('written')
      await resetScope('user')
      expect([inReset, choice()]).toEqual(['computed', 'computed'])
    })

    it.each(Object.keys(sources))('a source that is equal again before anybody reads: %s', async (kind) => {
      const start = { name: 'start' }
      const user = signal<User>(start)
      const choice = linked(sources[kind]!(user), kept)
      on(registerReset(() => user.set(null)))
      choice.set('written')
      expect(choice()).toBe('written')
      await resetScope('user')
      user.set(start)
      expect(choice()).toBe('computed')
    })

    it.each(['before', 'after'])('a value that is set in the reset counts, %s its source is emptied', async (order) => {
      const user = signal<User>({ name: 'start' })
      const [mine, other] = [linked(user, kept), linked(signal('stays'), kept)]
      const empties = (): void => user.set(null)
      const sets = (): void => {
        mine.set('set in the reset')
        other.set('set in the reset')
      }
      for (const run of order === 'before' ? [sets, empties] : [empties, sets]) on(registerReset(run))
      for (const choice of [mine, other]) choice.set('written')
      for (let round = 0; round < 2; round++) {
        await resetScope('user')
        expect([mine(), other()]).toEqual(['set in the reset', 'set in the reset'])
        mine.set('written again')
      }
    })

    it('a value that is set while the page leaves, or by work that ends, is one of before', async () => {
      const user = signal<User>({ name: 'start' })
      const [draft, undone] = [linked(user, kept), linked(user, kept)]
      on(_holdsUntil(() => draft.set('draft'), 'page'))
      on(_holdsUntil(() => () => undone.set('undone'), 'work'))
      on(registerReset(() => user.set(null)))
      await resetScope('user')
      expect([draft(), undone()]).toEqual(['computed', 'computed'])
      user.set({ name: 'next' })
      expect([draft(), undone()]).toEqual(['computed', 'computed'])
    })

    it('a source that stays keeps the value, and the next compute gets no previous one', async () => {
      const list = signal(['a', 'b'])
      const choice = linked(list, (all, prev: { value: string } | undefined) => (prev && all.includes(prev.value) ? prev.value : all[0]!))
      choice.set('b')
      await resetScope('user')
      expect(choice()).toBe('b')
      list.set(['a', 'b', 'c'])
      expect(choice()).toBe('a')
      choice.set('c')
      list.set(['b', 'c'])
      expect(choice()).toBe('c')
    })
  })

  it('in a long session the parts that are gone do not pile up', async () => {
    const user = signal<User>(null)
    for (let round = 0; round < 4; round++) {
      user.set({ name: 'ada' })
      ;(() => {
        for (let i = 0; i < 300; i++) on(renderEffect(() => void user()!.name))
      })()
      user.set(null)
      for (const off of undo.splice(1)) off()
      heard.mockClear()
      await later()
      globalThis.gc!()
    }
    const looked = vi.spyOn(WeakRef.prototype, 'deref')
    await resetScope('user')
    expect(new Set(looked.mock.contexts).size).toBeLessThan(700)
  })

  it('is not kept in memory by that', async () => {
    const user = signal<User>({ name: 'ada' })
    const seen: WeakRef<object>[] = []
    ;(() => {
      for (let i = 0; i < 200; i++) {
        const row = { i }
        seen.push(new WeakRef(row))
        const off = renderEffect(() => void (user()!.name + row.i))
        on(off)
      }
    })()
    user.set(null)
    expect(heard).toHaveBeenCalledTimes(200)
    for (const off of undo.splice(1)) off()
    heard.mockClear() // It holds the errors.
    await later()
    globalThis.gc!()
    // The engine may still have the last one at hand.
    expect(seen.filter((ref) => ref.deref()).length).toBeLessThanOrEqual(1)
  })
})

describe('_holdsInstance', () => {
  it('hands the owner to the holder, and lets go of an owner nobody uses', async () => {
    const owner = { grants: 1 }
    const seen: unknown[] = []
    _holdsInstance(owner, (_kit, o) => {
      o.grants = 0
    })
    ;(() => _holdsInstance({}, (_kit, o) => void seen.push(o)))()
    await new Promise((r) => setTimeout(r))
    globalThis.gc!()
    await resetScope('user')
    expect(owner.grants).toBe(0)
    expect(seen).toEqual([])
  })

  it('does not pile up when instances are made in a loop', async () => {
    const size = (): number => _resetState().own?.length ?? 0
    const before = size()
    ;(() => {
      for (let i = 0; i < 50; i++) _holdsInstance({}, () => {})
    })()
    expect(size()).toBeGreaterThan(before + 40)
    await new Promise((r) => setTimeout(r))
    globalThis.gc!()
    const owner = {}
    _holdsInstance(owner, () => {})
    expect(size()).toBeLessThanOrEqual(before + 1)
  })

  it('runs once for an owner that registered twice', async () => {
    const owner = {}
    const holder = vi.fn()
    _holdsInstance(owner, holder)
    _holdsInstance(owner, holder)
    await resetScope('user')
    expect(holder).toHaveBeenCalledOnce()
  })

  it('a part of the page leaves before every reset, wherever it registered, and comes back last', async () => {
    const order: string[] = []
    holds(() => void order.push('package'))
    on(registerReset(() => void order.push('app')))
    const page = {}
    _holdsInstance(
      page,
      () => {
        order.push('off')

        return () => void order.push('back')
      },
      'page',
    )
    await resetScope('user')
    expect(order).toEqual(['off', 'package', 'app', 'back'])
  })
})

/** What a package does before it reads: it takes what lies there as this user's, or removes it. */
const note = (storage: Storage, entry: UserDataEntry): boolean => _claimUserData(storage, localStorage, entry, () => {})

describe('kit.instances', () => {
  const store = (perUser?: boolean) => {
    const name = signal('ada')
    const calls: string[] = []

    return {
      calls,
      store: { name, greet: () => 'hi', nothing: null },
      reset: () => {
        calls.push('reset')
        name.set('')
      },
      dispose: () => void calls.push('dispose'),
      ...(perUser === undefined ? {} : { perUser }),
    }
  }

  it('resets, ends and drops each, and an old handle can no longer write', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const user = store()
    const prefs = store(false)
    const registry = new Map<string, unknown>([['user', user], ['prefs', prefs]])
    holds((kit) => kit.instances(registry))
    await resetScope('user')
    expect(user.calls).toEqual(['reset', 'dispose'])
    expect([...registry.keys()]).toEqual(['prefs'])
    user.store.name.set('ada again')
    user.store.name.update((v) => `${v}!`)
    expect(user.store.name.peek()).toBe('')
    expect(warn).toHaveBeenCalledTimes(2)
    prefs.store.name.set('kept')
    expect(prefs.store.name.peek()).toBe('kept')
    await resetScope('test')
    expect(registry.size).toBe(0)
  })

  it('one instance that throws stops no other', async () => {
    const a = { ...store(), reset: () => {
      throw new Error('a')
    } }
    const b = store()
    const registry = new Map<string, unknown>([['a', a], ['b', b]])
    holds((kit) => kit.instances(registry))
    await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
    expect(a.calls).toEqual(['dispose'])
    expect(b.calls).toEqual(['reset', 'dispose'])
    expect(registry.size).toBe(0)
  })
})

describe('notes on disk', () => {
  /** What a package does before it reads. */
  const owns = (key: string): boolean =>
    _claimUserData(localStorage, localStorage, ['key', key], () => _removeUserKey(localStorage, key))

  it('what is noted is cleared although no holder knows it; the rest stays', async () => {
    for (const [storage, key] of [[localStorage, 'draft'], [sessionStorage, 'step']] as const) {
      storage.setItem(key, 'A')
      expect(note(storage, ['key', key])).toBe(true)
    }
    localStorage.setItem('theme', 'dark')
    await resetScope('user', { tabs: false })
    expect(localStorage.getItem('draft')).toBeNull()
    expect(sessionStorage.getItem('step')).toBeNull()
    expect(localStorage.getItem('theme')).toBe('dark')
    const notes = Object.entries({ ...localStorage }).filter(([k]) => k.startsWith('pyreon:user-data'))
    expect(notes).toEqual([['pyreon:user-data:["key","theme"]', '?']])
  })

  it('a dropped note keeps the key', async () => {
    localStorage.setItem('sidebar', 'open')
    note(localStorage, ['key', 'sidebar'])
    _dropUserNote(localStorage, ['key', 'sidebar'])
    await resetScope('user', { tabs: false })
    expect(localStorage.getItem('sidebar')).toBe('open')
  })

  it('a value without a note (0.59, other code) is adopted while nobody signed out', async () => {
    localStorage.setItem('draft', 'A')
    expect(owns('draft')).toBe(true)
    await resetScope('user')
    expect(localStorage.getItem('draft')).toBeNull()
  })

  it('a value without a note that lay there at a sign-out is refused, once', async () => {
    localStorage.setItem('draft', 'A, from a page nobody opened since the update')
    await resetScope('user')
    expect(owns('draft')).toBe(false)
    expect(localStorage.getItem('draft')).toBeNull()
    await Promise.resolve()
    // What is written there now is the new user's.
    localStorage.setItem('draft', 'B')
    expect(owns('draft')).toBe(true)
  })

  it('a value whose note is from before the last sign-out is refused', async () => {
    localStorage.setItem('draft', 'A')
    note(localStorage, ['key', 'draft'])
    const old = localStorage.getItem('pyreon:user-data:["key","draft"]')!
    await resetScope('user')
    // A tab that did not hear of the sign-out yet writes it back.
    localStorage.setItem('draft', 'A, late')
    localStorage.setItem('pyreon:user-data:["key","draft"]', old)
    expect(owns('draft')).toBe(false)
    expect(localStorage.getItem('draft')).toBeNull()
  })

  it("a tab whose user was signed out elsewhere reads nothing and deletes nothing: it may be the next user's", () => {
    localStorage.setItem('draft', 'B')
    localStorage.setItem('pyreon:user-data:["key","draft"]', 'the sign-out')
    localStorage.setItem('pyreon:reset', 'the sign-out')
    expect(owns('draft')).toBe(false)
    expect(localStorage.getItem('draft')).toBe('B')
  })

  it('what a loaded hook marks perUser: false stays, also when it has a note from before the mark', async () => {
    localStorage.setItem('sidebar', 'open')
    note(localStorage, ['key', 'sidebar'])
    holds((kit) => void kit.kept.add('local:sidebar'))
    await resetScope('user')
    expect(localStorage.getItem('sidebar')).toBe('open')
  })

  it('a cookie nobody noted is refused by name after a sign-out', async () => {
    document.cookie = 'cart=7; Path=/'
    await resetScope('user')
    expect(localStorage.getItem('pyreon:user-data:["cookie","cart"]')).toMatch(/^\?-?\d+$/)
    document.cookie = 'cart=; Max-Age=-1; Path=/'
  })

  it('a cookie goes with the path it was set with', async () => {
    history.replaceState(null, '', '/shop/cart')
    document.cookie = 'cart=7; Path=/shop'
    document.cookie = 'theme=dark; Path=/'
    note(localStorage, ['cookie', 'cart', '/shop'])
    await resetScope('user')
    expect(document.cookie).toBe('theme=dark')
    history.replaceState(null, '', '/')
  })
})

describe('a step that throws', () => {
  const boom = (): never => {
    throw new Error('boom')
  }
  const page = {}
  /** `global` cannot be listed any more after `lists` times, for one test. */
  const unlisted = (global: 'localStorage' | 'sessionStorage', lists: number): void => {
    const storage = globalThis[global]
    const own = Object.getOwnPropertyDescriptor(globalThis, global)!
    const get = (_: unknown, key: string): unknown => {
      if (key === 'length' && lists-- === 0) boom()
      const value = Reflect.get(storage, key) as unknown

      return typeof value === 'function' ? value.bind(storage) : value
    }
    Object.defineProperty(globalThis, global, { configurable: true, value: new Proxy({}, { get }) })
    on(() => Object.defineProperty(globalThis, global, own))
  }
  const steps: Record<string, () => void> = {
    'a page that leaves': () => _holdsInstance(page, boom, 'page'),
    'a page that is built again': () => _holdsInstance(page, () => boom, 'page'),
    'work that is ended': () => _holdsInstance(page, boom, 'work'),
    'work that is cleared': () => _holdsInstance(page, () => boom, 'work'),
    'an instance': () => _holdsInstance(page, boom),
    'a module': () => holds(boom),
    'a step after every holder': () => holds((kit) => void kit.last.push(boom)),
    'a binding on the page that cannot show nobody': () => {
      const user = signal<string | null>('ada')
      const show = (): void => void (user.peek() ?? boom())
      on(user.subscribe(show))
      on(registerReset(() => user.set(null)))
    },
    'the state the server wrote': () => void vi.spyOn(document, 'querySelectorAll').mockImplementation(boom),
    'sessionStorage': () => unlisted('sessionStorage', 0),
    'localStorage, once what is noted has gone': () => unlisted('localStorage', 1),
    'the cookies': () => void vi.spyOn(document, 'cookie', 'get').mockImplementation(boom),
  }

  it.each(Object.entries(steps))('%s: the disk is cleared all the same, and the other tabs hear of it', async (_name, arrange) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const own = _resetState().own
    on(() => void (_resetState().own = own))
    localStorage.setItem('draft', 'A')
    note(localStorage, ['key', 'draft'])
    const user = _forUser()
    arrange()

    const err = await resetScope('user').catch((e: unknown) => e as AggregateError)

    expect((err as AggregateError).errors.map((e: Error) => e.message)).toEqual(['boom'])
    expect(localStorage.getItem('draft')).toBeNull()
    expect(localStorage.getItem('pyreon:reset')).toMatch(/^\d+\./)
    expect(user(true)).toBe(true)
  })
})

describe('what is on the page while it is cleared', () => {
  it('is up to date, whatever throws before it, computeds that compare included', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = signal<{ name: string } | null>({ name: 'ada' })
    const name = computed(() => user()?.name ?? 'nobody', { equals: Object.is })
    const same = computed(() => user(), { equals: (a, b) => a!.name === b!.name })
    const seen: string[] = []
    const offs = [
      renderEffect(() => void user()!.name),
      renderEffect(() => void same()),
      renderEffect(() => void (name() === 'nobody' && user()!.name)),
      renderEffect(() => void seen.push(name())),
      renderEffect(() => void user()!.name),
      renderEffect(() => void seen.push(user()?.name ?? 'nobody')),
    ]
    for (const off of offs) on(off)
    on(registerReset(() => user.set(null)))
    seen.length = 0
    const err = await resetScope('user').catch((e: unknown) => e as AggregateError)
    expect((err as AggregateError).errors.map((e) => (e as Error).constructor)).toEqual([TypeError, TypeError, TypeError, TypeError])
    expect(seen).toEqual(['nobody', 'nobody'])
  })

  /** A part of the page: `gone` when it has left. */
  const part = (leaves?: () => void) => {
    const shown = signal(true)
    on(
      _holdsUntil(() => {
        shown.set(false)

        return () => shown.set(true)
      }, 'page'),
    )
    let there = true
    const run = effect(() => {
      if (there && !shown()) leaves?.()
      there = shown()
    })
    on(() => run.dispose())

    return { shown, isThere: () => there }
  }

  it('called by an effect: the page leaves when the effect has ended, in the order of the update', async () => {
    const page = part()
    const [ended, later] = [signal(false), signal(0)]
    const order: string[] = []
    const reset: Promise<void>[] = []
    const effects = [
      effect(() => void order.push(`first ${ended()}`)),
      effect(() => {
        if (!ended()) return
        reset.push(resetScope('user'))
        order.push(`page ${page.isThere()}`)
        later.set(1)
      }),
      effect(() => void order.push(`last ${ended()}`)),
      effect(() => void order.push(`later ${later()} page ${page.isThere()}`)),
    ]
    on(() => effects.forEach((one) => one.dispose()))
    order.length = 0
    ended.set(true)
    expect(order).toEqual(['first true', 'page true', 'last true', 'later 1 page false'])
    later.set(2)
    expect(order.at(-1)).toBe('later 2 page false')
    await Promise.all(reset)
    expect(page.isThere()).toBe(true)
  })

  it('a listener that saves is not waited for, and its failure is its own', async () => {
    const cart = signal(['A'])
    on(registerReset(() => cart.set([])))
    // The session has ended: the server refuses it, or never answers.
    const answer = new Promise<void>(() => {})
    const then = vi.spyOn(answer, 'then')
    on(cart.subscribe(() => answer))
    await resetScope('user')
    // Nobody has asked for the answer, so one that fails is an unhandled rejection as ever.
    expect([cart.peek(), then.mock.calls.length]).toEqual([[], 0])
  })

  it.each(['in its first run', 'later'])('what a listener reads while the page leaves is not read by the effect that resets (%s)', async (when) => {
    const [ended, saved, cart] = [signal(when === 'in its first run'), signal(0), signal(['A'])]
    on(registerReset(() => cart.set([])))
    part(() => saved.set(1))
    on(saved.subscribe(() => void cart()))
    const resets: Promise<void>[] = []
    const watch = effect(() => void (ended() && resets.push(resetScope('user'))))
    on(() => watch.dispose())
    ended.set(true)
    await Promise.all(resets)
    await nextTask()
    expect(resets).toHaveLength(1)
  })

  it.each(['by itself', 'in an event handler'])('it has left when what is in flight ends (called %s)', async (how) => {
    const order: string[] = []
    part(() => order.push('the page has left'))
    resetSignal().addEventListener('abort', () => order.push('the request has ended'))
    let done!: Promise<void>
    const reset = (): void => void (done = resetScope('user'))
    if (how === 'by itself') reset()
    else batch(reset)
    await done
    expect(order).toEqual(['the page has left', 'the request has ended'])
  })

  it.each(['by itself', 'in an event handler'])('an effect that never ends is cut off as in any update (called %s)', async (how) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const [leaving, count] = [signal(false), signal(0)]
    const page = part(() => leaving.set(true))
    let runs = 0
    const endless = effect(() => {
      runs++
      if (leaving()) count.set(count() + 1)
    })
    on(() => endless.dispose())
    let done!: Promise<void>
    const reset = (): void => void (done = resetScope('user'))
    if (how === 'by itself') reset()
    else batch(reset)
    expect(page.isThere()).toBe(false)
    expect(runs).toBeLessThan(100)
    await done
    expect(warn.mock.calls.flat().join()).toContain('possible infinite re-enqueue loop')
  })

  describe('an error of that update', () => {
    const boom = (message: string) => (): never => {
      throw new Error(message)
    }

    it.each(['by itself', 'in an event handler', 'in an effect'])(
      'goes to the reset, once, and not to the error handler, which hears of the next one (called %s)',
      async (how) => {
        const said = vi.spyOn(console, 'error').mockImplementation(() => {})
        const [leaving, cart, ended] = [signal(false), signal(['A']), signal(false)]
        on(registerReset(() => cart.set([])))
        part(() => leaving.set(true))
        const total = computed(() => (leaving() ? boom('a computed')() : 0))
        for (const off of [
          leaving.subscribe(boom('while the page leaves')),
          renderEffect(() => void total()),
          renderEffect(() => void (cart().length === 0 && boom('while it is cleared')())),
        ]) on(off)
        const broken = effect(() => void (leaving() && boom('an effect')()))
        on(() => broken.dispose())
        let errors!: Promise<unknown>
        const reset = (): void => void (errors = resetScope('user').catch((e: AggregateError) => e.errors.map((one: Error) => one.message)))
        if (how === 'by itself') reset()
        else if (how === 'in an event handler') batch(reset)
        else {
          const watch = effect(() => void (ended() && reset()))
          on(() => watch.dispose())
          ended.set(true)
        }
        expect(new Set((await errors) as string[])).toEqual(new Set(['an effect', 'while the page leaves', 'a computed', 'while it is cleared']))
        expect(await errors).toHaveLength(4)
        expect(said.mock.calls.map(([first]) => String(first).slice(0, 27))).toEqual(["[Pyreon] resetScope('user')"])
        // After two that overlapped, too.
        const both: Promise<void>[] = []
        batch(() => both.push(resetScope('user'), resetScope('user')))
        await Promise.allSettled(both)
        said.mockClear()
        leaving.set(false)
        on(leaving.subscribe(boom('later')))
        leaving.set(true)
        expect(said.mock.calls.map(([, error]) => String(error))).toContain('Error: later')
      },
    )

    it('that comes before the reset in the same update is one, too: what it left on the page is not up to date', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const user = signal<{ name: string } | null>({ name: 'ada' })
      on(renderEffect(() => void user()!.name))
      let reset!: Promise<void>
      const watch = effect(() => void (user() === null && (reset = resetScope('user'))))
      on(() => watch.dispose())
      user.set(null)
      await expect(reset).rejects.toThrow('1 of the resets failed')
    })

    it('an error handler that the app sets meanwhile stays', async () => {
      const mine = vi.fn()
      const leaving = signal(false)
      part(() => leaving.set(true))
      const off = leaving.subscribe(() => setErrorHandler(mine))
      // oxlint-disable-next-line no-console
      on(() => setErrorHandler((error) => console.error('[pyreon] Unhandled effect error:', error)))
      await resetScope('user')
      off()
      on(leaving.subscribe(boom('later')))
      leaving.set(false)
      expect(mine.mock.calls.map(([error]) => String(error))).toEqual(['Error: later'])
    })
  })

  it('a part that comes because another one left, leaves as well', async () => {
    const open = signal(false)
    part(() => open.set(true))
    let menu: ReturnType<typeof part> | undefined
    const shell = effect(() => void (open() && (menu ??= part())))
    on(() => shell.dispose())
    const done = resetScope('user')
    expect(menu?.shown.peek()).toBe(false)
    await done
    expect(menu?.shown.peek()).toBe(true)
  })
})

describe('notes nobody can read', () => {
  it('are dropped one by one, and stop nothing', async () => {
    const broken = ['x', '["key"]', '["key",5]', '["db",5]', '{"key":"draft"}', 'null', '["other","draft"]', '']
    for (const name of broken) localStorage.setItem(`pyreon:user-data:${name}`, '1')
    localStorage.setItem('draft', 'A')
    note(localStorage, ['key', 'draft'])
    await resetScope('user')
    expect(Object.keys({ ...localStorage })).toEqual(['pyreon:reset'])
  })
})

describe('a full localStorage', () => {
  /** `localStorage` with room for `room` characters. happy-dom has no quota. */
  const quota = (room: number): void => {
    const { setItem } = localStorage
    const used = (): number => Object.entries({ ...localStorage }).reduce((n, [k, v]) => n + k.length + v.length, 0)
    Object.defineProperty(localStorage, 'setItem', {
      configurable: true,
      value: (key: string, value: string) => {
        const old = localStorage.getItem(key)
        if (used() - (old === null ? 0 : key.length + old.length) + key.length + value.length > room) {
          throw new DOMException('full', 'QuotaExceededError')
        }
        setItem.call(localStorage, key, value)
      },
    })
    on(() => Object.defineProperty(localStorage, 'setItem', { configurable: true, value: setItem }))
  }
  const store = (key: string, value: string): boolean =>
    _claimUserData(localStorage, localStorage, ['key', key], () => _removeUserKey(localStorage, key), () => localStorage.setItem(key, value))

  it('takes no value whose note has no room', () => {
    quota(30)
    expect(() => store('d', 'A')).toThrow('full')
    expect(localStorage.getItem('d')).toBeNull()
  })

  it('has room for the stamp of a sign-out, from the first note on', async () => {
    store('d', 'A')
    const before = localStorage.getItem('pyreon:reset')!
    expect(_userStamp(localStorage)).toBe('')
    localStorage.setItem('other', 'x'.repeat(100))
    quota(Object.entries({ ...localStorage }).reduce((n, [k, v]) => n + k.length + v.length, 0))
    await resetScope('user')
    const after = localStorage.getItem('pyreon:reset')!
    expect(after).toMatch(/^\d+\./)
    expect(after).toHaveLength(before.length)
  })

  it('at a sign-out, a value that cannot be noted goes: the next user could read it', async () => {
    localStorage.setItem('pyreon:reset', '0'.repeat(22))
    localStorage.setItem('d', 'A')
    quota(36)
    await resetScope('user')
    expect(localStorage.getItem('d')).toBeNull()
  })
})

describe('a sign-out in another tab, at the same moment', () => {
  it('takes back what was written between its note and the sign-out', () => {
    const key = ['key', 'draft'] as const
    note(localStorage, ['key', 'other']) // This page knows its user.
    const write = (): void => {
      localStorage.setItem('pyreon:reset', `${Date.now()}.elsewhere`)
      localStorage.setItem('draft', 'A')
    }
    _claimUserData(localStorage, localStorage, key, () => _removeUserKey(localStorage, 'draft'), write)
    expect(localStorage.getItem('draft')).toBeNull()
    _resetState().stamp = undefined
  })
})

describe('no localStorage', () => {
  it('visible cookies go, and the call says that the rest is not known', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const own = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
    })
    on(() => Object.defineProperty(globalThis, 'localStorage', own))
    document.cookie = 'cart=7; Path=/'
    document.cookie = 'theme=dark; Path=/'
    holds((kit) => void kit.kept.add('cookie:theme'))
    const err = await resetScope('user').catch((e: AggregateError) => e)
    expect(document.cookie).toBe('theme=dark')
    expect((err as AggregateError).errors.map(String)).toEqual([expect.stringContaining('gives the page no localStorage')])
    document.cookie = 'theme=; Max-Age=-1; Path=/'
    await expect(resetScope('test')).resolves.toBeUndefined()
  })
})

describe('no localStorage, and cookies that cannot be read', () => {
  it('are two errors, and the call ends', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(document, 'cookie', 'get').mockImplementation(() => {
      throw new Error('sandboxed')
    })
    const err = await resetScope('user').catch((e: AggregateError) => e)
    expect((err as AggregateError).errors.map(String)).toEqual(['Error: sandboxed', expect.stringContaining('gives the page no localStorage')])
  })
})

describe('_forUser', () => {
  it('says from the clearing on that its user is gone, and nothing before that', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const gone = _forUser()
    let during: boolean | undefined
    on(registerReset(() => {
      during = gone()
    }))
    expect(gone()).toBe(false)
    await resetScope('user')
    expect([during, gone(), _forUser()()]).toEqual([false, true, false])
  })
})

describe("the document's server state", () => {
  it('unapplied, later and inline state of the old user is gone', async () => {
    const g = globalThis as Record<string, unknown>
    g.__PYREON_TRANSFER__ = [{ k: 'reset-test', v: 'A queued' }]
    g.__PYREON_LOADER_DATA__ = { '/': 'A' }
    const script = document.createElement('script')
    script.type = 'text/plain'
    script.textContent = 'window.__PYREON_LOADER_DATA__={"/":"A"}'
    const own = document.createElement('script')
    own.type = 'text/plain'
    own.textContent = 'console.log(1)'
    document.body.append(script, own)

    const reset = resetScope('user')
    // At once: a client that starts while the reset runs finds nothing, and leaves the markup.
    expect(g.__PYREON_LOADER_DATA__).toBeUndefined()
    expect(_resetState().stale).toBe(true)
    // A page that is still streaming writes more.
    g.__PYREON_LOADER_DATA__ = { '/': 'A late' }
    await reset

    const applied: unknown[] = []
    _consumeTransfer('reset-test', (v) => applied.push(v))
    ;(g.__PYREON_TRANSFER__ as unknown[]).push({ k: 'reset-test', v: 'A streamed late' })
    expect(applied).toEqual([])
    // What an action answers from now on is the next user's: it reaches who asked before the sign-out too.
    await resetScope('user')
    _deliverTransfer('reset-test', 'of B')
    expect(applied).toEqual(['of B'])
    expect(g.__PYREON_LOADER_DATA__).toBeUndefined()
    expect([...document.querySelectorAll('script')]).toEqual([own])
    await resetScope('test')
    expect(_resetState().stale).toBeUndefined()
    own.remove()
    delete g.__PYREON_TRANSFER__
  })
})

describe('the islands of a page without an app', () => {
  const page = `<pyreon-island id="waits" data-props="{}"></pyreon-island>
    <pyreon-island id="runs" data-props="{}" data-island-hydrated></pyreon-island>
    <pyreon-island id="owned" data-props="{}" data-island-owned></pyreon-island>
    <pyreon-island id="still"></pyreon-island>
    <pyreon-server-island id="asks" data-pyreon-si="1"></pyreon-server-island>`
  const left = (): string[] => [...document.body.querySelectorAll('[id]')].map((el) => el.id)
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('that wait leave at once, and whoever holds one takes it for started', async () => {
    document.body.innerHTML = page
    const waits = document.getElementById('waits')!
    const reset = resetScope('user')
    expect(left()).toEqual(['runs', 'owned', 'still', 'asks'])
    expect(waits.hasAttribute('data-island-hydrated')).toBe(true)
    // What is on its way for a server island is dropped, and it is not asked for again.
    expect(document.getElementById('asks')!.getAttribute('data-pyreon-si')).toBe('')
    await reset
  })

  it('stay when a test resets', async () => {
    document.body.innerHTML = page
    await resetScope('test')
    expect(left()).toEqual(['waits', 'runs', 'owned', 'still', 'asks'])
    expect(document.getElementById('asks')!.getAttribute('data-pyreon-si')).toBe('1')
  })
})

describe('other tabs', () => {
  const stamp = (): string | null => localStorage.getItem('pyreon:reset')
  const spies = () => ({
    reload: vi.spyOn(location, 'reload').mockImplementation(() => {}),
    clear: vi.spyOn(sessionStorage, 'clear'),
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    unhide()
    await resetScope('user') // This page knows the last stamp again.
  })

  it("are told by 'user', not by 'test' and not with tabs: false", async () => {
    await resetScope('test')
    await resetScope('user', { tabs: false })
    expect(stamp()).toBeNull()
    await resetScope('user')
    const first = stamp()
    expect(first).toMatch(/^\d+\./)
    await resetScope('user')
    expect(stamp()).not.toBe(first)
  })

  it('a tab that is told starts over, and writes nothing any more', () => {
    const { reload, clear } = spies()
    localStorage.setItem('pyreon:reset', 'by another tab')
    expect(_userStamp(localStorage)).toBeUndefined()
    expect(note(localStorage, ['key', 'draft'])).toBe(false)
    window.dispatchEvent(new StorageEvent('storage', { key: 'pyreon:reset' }))
    expect(reload).toHaveBeenCalledOnce()
    expect(clear).toHaveBeenCalledOnce()
    expect(isHidden()).toBe(true)
  })

  it.each(['', '0.first'])('a tab is told although the storage was emptied since (found there: %j)', (found) => {
    const { reload } = spies()
    localStorage.clear()
    if (found) localStorage.setItem('pyreon:reset', found)
    window.dispatchEvent(new StorageEvent('storage', { key: 'pyreon:reset', newValue: `${Date.now()}.elsewhere` }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('a tab that signed out itself since is not told of an earlier one', async () => {
    const { reload } = spies()
    await resetScope('user')
    window.dispatchEvent(new StorageEvent('storage', { key: 'pyreon:reset', newValue: `${Date.now() - 5}.elsewhere` }))
    expect(reload).not.toHaveBeenCalled()
  })

  it('listens once per page, however many ask for it', () => {
    const add = vi.spyOn(window, 'addEventListener')
    _followSignOuts()
    expect(add).not.toHaveBeenCalled() // Loading resetScope did it.
    _resetState().follows = false
    _followSignOuts()
    _followSignOuts()
    expect(add.mock.calls.map(([type]) => type)).toEqual(['storage', 'pageshow'])
  })

  it('another key, a cleared storage and its own reset are not a sign-out elsewhere', async () => {
    const { reload } = spies()
    await resetScope('user')
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }))
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(reload).not.toHaveBeenCalled()
    expect(note(localStorage, ['key', 'draft'])).toBe(true)
  })

  it('a sign-out after this page was asked for and before it follows starts it over, once', () => {
    const { reload } = spies()
    vi.spyOn(window, 'addEventListener').mockImplementation(() => {}) // This page listens already.
    const load = (): void => {
      _resetState().follows = false
      _followSignOuts()
    }
    localStorage.setItem('pyreon:reset', `${Math.floor(performance.timeOrigin) - 5}.before`)
    _resetState().stamp = undefined
    load()
    expect(reload).not.toHaveBeenCalled()

    localStorage.setItem('pyreon:reset', `${Date.now()}.since`)
    _resetState().stamp = undefined
    sessionStorage.setItem('step', 'A')
    load()
    expect(reload).toHaveBeenCalledOnce()
    expect(sessionStorage.getItem('step')).toBeNull()
    // It may show the user who left, and it runs until the next one is there.
    expect(note(localStorage, ['key', 'draft'])).toBe(false)
  })

  it('a page shown again from the back/forward cache starts over too', () => {
    const { reload } = spies()
    window.dispatchEvent(new Event('pageshow'))
    expect(reload).not.toHaveBeenCalled()
    localStorage.setItem('pyreon:reset', 'by another page')
    window.dispatchEvent(new Event('pageshow'))
    expect(reload).toHaveBeenCalledOnce()
  })
})

describe('a document that was loaded because a reset had failed in the one before', () => {
  const heard = vi.fn()
  const spies = () => ({
    reload: vi.spyOn(location, 'reload').mockImplementation(() => {}),
    said: vi.spyOn(console, 'error').mockImplementation(() => {}),
  })
  /** What loading the page does here: its history entry stays, `resetScope` is loaded anew. */
  const nextDocument = (): void => {
    // It is asked for after the sign-out, so it does not start over for that one.
    localStorage.removeItem('pyreon:reset')
    _loadWhenBack(false)
    for (const off of listeners.splice(0)) off()
    Object.assign(_resetState(), { follows: false, leaves: undefined })
    hears(['storage', 'pageshow']) // This page listens to other tabs already.
    _followSignOuts()
  }
  const listen = window.addEventListener.bind(window)
  /** What a document listens to goes with it. */
  const listeners: (() => void)[] = []
  const hears = (not: string[] = []): void =>
    void vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
      if (not.includes(type)) return
      listen(type, listener, true)
      listeners.push(() => window.removeEventListener(type, listener, true))
    })
  /** What a visitor does. An event a script makes is not trusted. */
  const does = (type: string, more: object = {}, isTrusted = true): void => {
    const event = new Event(type)
    for (const [key, value] of Object.entries({ ...more, isTrusted })) Object.defineProperty(event, key, { value })
    window.dispatchEvent(event)
  }
  /** Fails in every document: an app's own reset, and a part of the page. */
  const broken = (): void => {
    on(registerReset(() => {
      throw new Error('no backend')
    }))
    const tick = signal(0)
    on(renderEffect(() => {
      if (tick() > 0) throw new Error('widget')
    }))
    tick.set(1)
    heard.mockClear()
  }

  beforeEach(() => {
    setErrorHandler(heard)
    hears()
  })
  afterEach(() => {
    for (const off of listeners.splice(0)) off()
    unhide()
  })

  it('works: what fails there too is reported, the page comes back, and it is not loaded once more', async () => {
    const { reload } = spies()
    broken()
    const page: string[] = []
    on(_holdsUntil(() => {
      page.push('left')

      return () => void page.push('back')
    }, 'page'))
    await expect(resetScope('user')).rejects.toThrow('2 of the resets failed')
    expect([page.splice(0), heard.mock.calls]).toEqual([['left'], []])
    expect(reload).toHaveBeenCalledOnce()
    expect(isHidden()).toBe(true)

    nextDocument()
    _resetState().joins = undefined // Memory is new.
    await resetScope('user')
    expect(page).toEqual(['left', 'back'])
    expect(heard.mock.calls.map(([error]) => (error as Error).message)).toEqual(['no backend', 'widget'])
    _loadAgain()
    expect(reload).toHaveBeenCalledOnce()
  })

  it.each([
    ['once somebody clicked', (): void => does('pointerdown')],
    ['once somebody pressed a key', (): void => does('keydown', { key: 'a' })],
    ['once a screen reader or voice control clicked: no `pointerdown`', (): void => does('click', { detail: 0 })],
    ['once somebody signed in', _isUsed],
    ['half a minute after it began', (): void => void vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000)],
    ['the next time the page is loaded for another reason', nextDocument],
  ])('is one like any other %s: a reset fails there, and the page is loaded again', async (_when, then) => {
    const { reload } = spies()
    broken()
    _loadAgain()
    nextDocument()
    then()
    await expect(resetScope('user')).rejects.toThrow('2 of the resets failed')
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['a key event of a script', (): void => does('keydown', { key: 'a' }, false)],
    ['`element.click()` in a script', (): void => document.body.click()],
    ['a field that the browser fills in', (): void => does('keydown')],
    ['a key that is still held down from the page before', (): void => does('keydown', { key: 'Enter', repeat: true })],
    // Chromium keeps it over a page load: a reset that always fails would load the page for ever.
    ['what the visitor did in the document before', (): void => {
      Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { hasBeenActive: true } })
      on(() => void delete (navigator as { userActivation?: unknown }).userActivation)
    }],
  ])('%s is no use of it', async (_what, then) => {
    const { reload } = spies()
    broken()
    _loadAgain()
    nextDocument()
    then()
    await resetScope('user')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('counts as just loaded when it took long to come', async () => {
    const { reload } = spies()
    broken()
    _loadAgain()
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 60_000)
    nextDocument()
    await resetScope('user')
    expect(reload).toHaveBeenCalledOnce()
  })

  it.each([
    ['still loads, for a minute now', 0, true],
    ['has just loaded', 20_000, true],
    // The app loads `resetScope` at the sign-out, so the mark is read that late.
    ['has loaded long ago', 40_000, false],
  ])('counts from the moment it had loaded, not from when it is looked at (it %s)', async (_what, ago, works) => {
    const { reload } = spies()
    broken()
    _loadAgain()
    const loadEventEnd = ago && Date.now() - ago - performance.timeOrigin
    if (!ago) vi.spyOn(Date, 'now').mockReturnValue(performance.timeOrigin + 60_000)
    vi.spyOn(performance, 'getEntriesByType').mockImplementation((type) => (type === 'navigation' ? [{ loadEventEnd } as never] : []))
    nextDocument()
    await resetScope('user').catch(() => {})
    expect(reload).toHaveBeenCalledTimes(works ? 1 : 2)
  })

  it('reports every error, also with a handler that throws, and shows the page', async () => {
    const { reload } = spies()
    broken()
    _loadAgain()
    nextDocument()
    const page: string[] = []
    on(_holdsUntil(() => () => {
      page.push('back')
      throw new Error('a part of it')
    }, 'page'))
    setErrorHandler((err) => {
      heard(err)
      throw new Error(`the handler, for ${(err as Error).message}`)
    })
    const reported: string[] = []
    vi.stubGlobal('reportError', (err: Error) => reported.push(err.message))
    on(vi.unstubAllGlobals)
    await resetScope('user')
    expect(heard.mock.calls.map(([error]) => (error as Error).message)).toEqual(['no backend', 'widget', 'a part of it'])
    expect(reported).toEqual(['the handler, for no backend', 'the handler, for widget', 'the handler, for a part of it'])
    expect(page).toEqual(['back'])
    does('click')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('a sign-out there that has to leave the page leaves the next click to do it', () => {
    const { reload } = spies()
    _loadAgain()
    nextDocument()
    _loadAgain()
    expect(reload).toHaveBeenCalledOnce()
    does('click')
    expect(reload).toHaveBeenCalledTimes(2)
  })

  describe('when the page stays although it was to leave (the visitor chose to stay, or came back to it)', () => {
    const failedOnce = async (): Promise<ReturnType<typeof spies>> => {
      const all = spies()
      broken()
      await resetScope('user').catch(() => {})
      expect(all.reload).toHaveBeenCalledOnce()

      return all
    }

    it.each([
      ['a click', 'click', { detail: 1 }],
      ['a key', 'keydown', { key: 'Enter' }],
      ['the return from the back/forward cache', 'pageshow', { persisted: true }],
    ])('%s loads it, every time', async (_what, type, more) => {
      const { reload } = await failedOnce()
      does(type, more)
      expect(reload).toHaveBeenCalledTimes(2)
      does(type, more)
      expect(reload).toHaveBeenCalledTimes(3)
    })

    it.each([
      ['the second click of a double click', 'click', { detail: 2 }],
      ['a key that is held down', 'keydown', { key: 'Enter', repeat: true }],
      ['Cmd+Tab to another window', 'keydown', { key: 'Meta' }],
      ['a field that the browser fills in', 'keydown', {}],
      ['the first time it is shown', 'pageshow', { persisted: false }],
    ])('%s does not: what it leaves for may be on its way', async (_what, type, more) => {
      const { reload } = await failedOnce()
      does(type, more)
      expect(reload).toHaveBeenCalledOnce()
    })

    /** For one test: a browser that does not know `content-visibility`. */
    const older = (): void => {
      vi.stubGlobal('CSS', { supports: (name: string) => name !== 'content-visibility' })
      on(vi.unstubAllGlobals)
    }

    it.each([
      ['', 'content-visibility', 'auto', false],
      [' (a browser without `content-visibility`)', 'display', 'grid', true],
    ])('nothing does once a later reset has cleared everything, and what the app had there is back%s', async (_where, name, own, isOlder) => {
      const { reload } = spies()
      if (isOlder) older()
      const el = isOlder ? document.body : document.documentElement
      const off = registerReset(() => {
        throw new Error('no backend')
      })
      el.style.setProperty(name, own, 'important')
      await resetScope('user').catch(() => {})
      does('click')
      expect([reload.mock.calls.length, isOlder ? isBodyHidden() : isHidden()]).toEqual([2, true])
      off()
      await resetScope('user')
      expect(inline(el, name)).toEqual([own, 'important'])
      does('click')
      expect(reload).toHaveBeenCalledTimes(2)
    })

    it('a reset that works does not show a document that the app hides', async () => {
      document.documentElement.style.setProperty('content-visibility', 'hidden')
      document.body.style.display = 'none'
      await resetScope('user')
      expect([inline(document.documentElement, 'content-visibility'), inline(document.body, 'display')]).toEqual([['hidden', ''], ['none', '']])
    })

    it('nothing of it is seen, also when the app has shown it again', () => {
      spies()
      _loadAgain()
      document.documentElement.style.setProperty('content-visibility', 'visible')
      does('click')
      expect(isHidden()).toBe(true)
    })

    it.each([
      ['', 'content-visibility', 'hidden', false],
      [' (a browser without `content-visibility`)', 'display', 'none', true],
    ])('a script in the head runs before there is a body: the document is hidden, and so is the body that comes%s', async (_where, name, value, isOlder) => {
      const { reload } = spies()
      if (isOlder) older()
      const { body } = document
      body.remove()
      expect(document.body).toBeNull()
      _loadAgain()
      expect(inline(document.documentElement, name)).toEqual([value, 'important'])
      document.documentElement.append(body)
      does('click')
      expect([reload.mock.calls.length, isOlder ? isBodyHidden() : isHidden()]).toEqual([2, true])
      await resetScope('user')
      expect([inline(document.documentElement, name), inline(document.body, name)]).toEqual([['', ''], ['', '']])
    })

    const signOutElsewhere = (): void => {
      localStorage.setItem('pyreon:reset', '1700000000000-elsewhere')
      window.dispatchEvent(new StorageEvent('storage', { key: 'pyreon:reset', newValue: '1700000000000-elsewhere' }))
    }

    it('a click loads it too after a sign-out in another tab', () => {
      const { reload } = spies()
      signOutElsewhere()
      expect([reload.mock.calls.length, isHidden()]).toEqual([1, true])
      does('click')
      expect(reload).toHaveBeenCalledTimes(2)
    })

    it('the tab does not name the user after a sign-out in another one, nor when a later reset shows the page', async () => {
      spies()
      document.title = 'Inbox of Ada'
      signOutElsewhere()
      expect(document.title).toBe('')
      _isUsed()
      await resetScope('user')
      expect([isHidden(), document.title]).toEqual([false, ''])
    })

    it('a reset that works does not show the page of a user whom another tab signed out: it still has to go', async () => {
      const { reload } = spies()
      signOutElsewhere()
      await resetScope('user')
      expect(isHidden()).toBe(true)
      does('click')
      expect(reload).toHaveBeenCalledTimes(2)
    })

    /** One reset fails, the next one works: the page is shown, and may still be on its way out. */
    const thenFine = async (): Promise<ReturnType<typeof spies>> => {
      const all = spies()
      const off = registerReset(() => {
        throw new Error('no backend')
      })
      await resetScope('user').catch(() => {})
      off()
      await resetScope('user')
      expect([all.reload.mock.calls.length, isHidden()]).toEqual([1, false])

      return all
    }

    it('and a later reset has shown it, the next one is like any other once somebody uses this one', async () => {
      const { reload } = await thenFine()
      does('keydown', { key: 'r' })
      expect([history.state, sessionStorage.getItem('pyreon:reset-loaded')]).toEqual([{}, null])
      nextDocument()
      broken()
      await expect(resetScope('user')).rejects.toThrow('2 of the resets failed')
      expect(reload).toHaveBeenCalledTimes(2)
    })

    it('but not before: two resets in every document, the first of which fails, would load the page for ever', async () => {
      const { reload } = await thenFine()
      nextDocument()
      broken()
      await resetScope('user')
      expect(reload).toHaveBeenCalledOnce()
    })

    // The press is heard twice: as the way back, and as use of the page. In both orders.
    describe.each([
      ['a key', 'keydown', { key: 'Enter' }],
      ['a click', 'click', { detail: 1 }],
      ['a click without a `pointerdown`', 'click', { detail: 0 }],
    ])('%s loads the next one, which knows it', (what, type, more) => {
      const press = (): void => {
        if (!what.includes('without')) does('pointerdown')
        does(type, more)
      }

      it('on a page that was hidden (the way back hears it first)', async () => {
        const { reload } = await failedOnce()
        press()
        expect(reload).toHaveBeenCalledTimes(2)
        nextDocument()
        _resetState().joins = undefined
        await resetScope('user')
        expect(reload).toHaveBeenCalledTimes(2)
      })

      it('on one that was just loaded and has to go once more (use hears it first)', () => {
        const { reload } = spies()
        _loadAgain()
        nextDocument()
        _loadAgain()
        press()
        expect(reload).toHaveBeenCalledTimes(2)
        nextDocument()
        expect(_resetState().startedOver).toBeGreaterThan(0)
      })
    })
  })

  describe('a browser that refuses to keep the mark', () => {
    const refuse = (what: 'history' | 'storage'): void => {
      const no = (): never => {
        throw new DOMException('no', 'QuotaExceededError')
      }
      if (what === 'history') vi.spyOn(history, 'replaceState').mockImplementation(no)
      else vi.spyOn(sessionStorage, 'setItem').mockImplementation(no)
    }

    it('in the storage: the page is loaded again, the history has it', () => {
      const { reload } = spies()
      refuse('storage')
      _loadAgain()
      expect([reload.mock.calls.length, isHidden()]).toEqual([1, true])
      vi.mocked(sessionStorage.setItem).mockRestore()
      nextDocument()
      expect(_resetState().startedOver).toBeGreaterThan(0)
    })

    it.each([
      ['with an error', (): void => refuse('history')],
      ['without one, like Chrome', (): void => void vi.spyOn(history, 'replaceState').mockImplementation(() => {})],
    ])('in the history, %s: the address is loaded, because a reload would send a form once more', (_how, refuses) => {
      const { reload } = spies()
      const go = vi.spyOn(location, 'replace').mockImplementation(() => {})
      const [address] = location.href.split('#')
      refuses()
      _loadAgain()
      _loadAgain('/login#top') // The page a sign-out goes to.
      // With a `#` it would only scroll.
      expect([reload.mock.calls.length, go.mock.calls, isHidden()]).toEqual([0, [[address], ['/login']], true])
      vi.mocked(history.replaceState).mockRestore()
      nextDocument()
      expect(_resetState().startedOver).toBeGreaterThan(0)
    })

    it('and to read it: the page starts, and knows it from the history', () => {
      const { reload } = spies()
      _loadAgain()
      expect(reload).toHaveBeenCalledOnce()
      vi.spyOn(globalThis, 'sessionStorage', 'get').mockImplementation(() => {
        throw new DOMException('no', 'SecurityError')
      })
      nextDocument()
      expect(_resetState().startedOver).toBeGreaterThan(0)
    })

    it('in both: it stays as it is, and says so', () => {
      const { reload, said } = spies()
      refuse('history')
      refuse('storage')
      _loadAgain()
      expect(reload).not.toHaveBeenCalled()
      expect(isHidden()).toBe(false)
      expect(said.mock.calls[0]?.[0]).toMatch(/^\[Pyreon\] A reset failed, and the page could not be loaded again/)
    })
  })

  it('also when the app went to another address right after: that document is the next one, and only that', async () => {
    const { reload } = spies()
    broken()
    await resetScope('user').catch(() => {})
    history.replaceState(null, '') // `location.assign('/login')`: an entry of its own.
    nextDocument()
    _resetState().joins = undefined
    await resetScope('user')
    expect(reload).toHaveBeenCalledOnce()
    nextDocument()
    await expect(resetScope('user')).rejects.toThrow('2 of the resets failed')
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it.each(['history entry', 'storage'])('also where only the %s is left', async (where) => {
    const { reload } = spies()
    broken()
    await resetScope('user').catch(() => {})
    if (where === 'storage') history.replaceState(null, '')
    else sessionStorage.clear()
    nextDocument()
    _resetState().joins = undefined
    await resetScope('user')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('also in production, which keeps no text of what failed', async () => {
    const { reload } = spies()
    vi.stubEnv('NODE_ENV', 'production')
    on(vi.unstubAllEnvs)
    _keepWhatFailed('') // Earlier tests are no production.
    broken()
    await resetScope('user').catch(() => {})
    expect(sessionStorage.getItem('pyreon:reset-loaded')).toBe('1')
    history.replaceState(null, '')
    nextDocument()
    _resetState().joins = undefined
    await resetScope('user')
    expect(reload).toHaveBeenCalledOnce()
  })

  it("does not change resetScope('test'): that still fails", async () => {
    spies()
    broken()
    _loadAgain()
    nextDocument()
    await expect(resetScope('test')).rejects.toThrow('1 of the resets failed') // The widget broke before.
  })

  it('loads the address it is given, and keeps what the app has in the history entry', () => {
    const { reload } = spies()
    const before = location.href
    on(() => history.replaceState(null, '', before))
    history.replaceState({ mine: 1 }, '')
    _loadAgain('#/login')
    expect(location.hash).toBe('#/login')
    expect(history.state).toMatchObject({ mine: 1 })
    expect(reload).toHaveBeenCalledOnce()
  })

  it('development: says once more what failed, because a page load empties the console', async () => {
    const { said } = spies()
    broken()
    await resetScope('user').catch(() => {})
    const [first] = said.mock.calls
    expect(first?.[0]).toMatch(/2 of the resets failed, .* 1 of them: something outside <UserScope> threw when it last ran\./)
    said.mockClear()
    nextDocument()
    expect(said).toHaveBeenCalledOnce()
    const [again] = said.mock.calls[0] as [string]
    expect(again).toContain('loaded after a sign-out that failed in the page before it')
    expect(again).toContain('Error: no backend')
    expect(again).toContain('Error: widget')
    said.mockClear()
    nextDocument()
    expect(said).not.toHaveBeenCalled()
  })
})
