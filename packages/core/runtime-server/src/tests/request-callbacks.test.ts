import { AsyncLocalStorage } from 'node:async_hooks'
import v8 from 'node:v8'
import vm from 'node:vm'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { createContext, h, provide, registerErrorHandler, Suspense, useContext } from '@pyreon/core'
import {
  _bind,
  computed,
  createSelector,
  effect,
  type EffectScope,
  effectScope,
  onCleanup,
  renderEffect,
  setCurrentScope,
  signal,
  watch,
} from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderToStream, renderToString, runWithRequestContext } from '../index'
import { _currentRequest, _requestPerVisitor } from '../internal'

/**
 * A callback never runs in another request: it runs in the one that created it;
 * if there is none, or it has ended, it runs in no request.
 */
const User = createContext('nobody')
const cookie = (): string => _currentRequest()?.headers.get('cookie') ?? 'nobody'
/** Who is asking, by a context and by the request. */
const here = (): string => `${useContext(User)} ${cookie()}`
const all = (user: string): string => `${user} ${user}`
const nobody = all('nobody')

const tick = (ms = 1): Promise<void> => new Promise((r) => setTimeout(r, ms))
const requestOf = (user: string): Request => new Request('http://localhost/', { headers: { cookie: user } })

/** A request of `user` that stays open until `end()`. `run` works inside it. */
const visit = async (user: string) => {
  let end!: () => void
  const wait = new Promise<void>((resolve) => (end = resolve))
  const jobs: (() => void)[] = []
  let wake!: () => void
  let work = new Promise<void>((resolve) => (wake = resolve))
  const done = runWithRequestContext(
    async () => {
      provide(User, user)
      const ended = wait.then(() => 'end' as const)
      while ((await Promise.race([work, ended])) !== 'end') {
        work = new Promise<void>((resolve) => (wake = resolve))
        for (const job of jobs.splice(0)) job()
      }
    },
    { request: requestOf(user) },
  )

  return {
    async run<T>(fn: () => T): Promise<T> {
      let result: { value: T } | { thrown: unknown } | undefined
      jobs.push(() => {
        try {
          result = { value: fn() }
        } catch (thrown) {
          result = { thrown }
        }
      })
      wake()
      while (result === undefined) await tick(0)
      if ('thrown' in result) throw result.thrown

      return result.value
    },
    async end() {
      end()
      await done
    },
  }
}

const sources = () => {
  const count = signal(0)

  return { count, double: computed(() => count() * 2), is: createSelector(() => count()) }
}

type Sources = ReturnType<typeof sources>

/** Every way to have a source call `run`. */
const kinds: [string, (from: Sources, run: () => void) => unknown][] = [
  ['effect', ({ count }, run) => effect(() => (count(), run()))],
  ['renderEffect', ({ count }, run) => renderEffect(() => (count(), run()))],
  ['_bind', ({ count }, run) => _bind(() => (count(), run()))],
  ['watch', ({ count }, run) => watch(() => count(), run, { immediate: true })],
  ['effect over a computed', ({ double }, run) => effect(() => (double(), run()))],
  ['signal.subscribe', ({ count }, run) => (run(), count.subscribe(run))],
  ['signal.direct', ({ count }, run) => (run(), count.direct(run))],
  ['computed.direct', ({ double }, run) => (double(), run(), double.direct(run))],
  ['selector.subscribe', ({ is }, run) => is.subscribe(1, run)],
]

const users = ['anna', 'ben', 'cleo']

describe.each(kinds)('%s', (_kind, create) => {
  test.each(['string', 'stream'])('three pages at once: each run is in its own request (%s)', async (mode) => {
    const from = sources()
    const seen: Record<string, string[]> = {}
    const As = (p: { user: string; children?: VNodeChild }): VNodeChild => {
      provide(User, p.user)
      return p.children
    }
    const Counter = (p: { user: string }): VNodeChild => {
      const mine: string[] = (seen[p.user] = [])
      create(from, () => mine.push(here()))
      return h('p', null, p.user)
    }
    const Wait = (async (p: { user: string }) => {
      await tick(5)
      if (p.user === 'ben') from.count.set(1)
      await tick(5)

      return null
    }) as unknown as ComponentFn<{ user: string }>
    const page = (user: string) => h(As, { user }, h(Counter, { user }), h(Wait, { user }))

    await Promise.all(
      users.map((user) =>
        runWithRequestContext(
          async () => {
            if (mode === 'string') return renderToString(page(user))
            const reader = renderToStream(page(user)).pipeThrough(new TextDecoderStream()).getReader()
            while (!(await reader.read()).done);

            return ''
          },
          { request: requestOf(user) },
        ),
      ),
    )
    expect(seen).toEqual(Object.fromEntries(users.map((user) => [user, [all(user), all(user)]])))
  })

  test('after its request has ended it runs in no request', async () => {
    const from = sources()
    const seen: string[] = []
    const longer = effectScope()
    const anna = await visit('anna')
    await anna.run(() => longer.runInScope(() => create(from, () => seen.push(here()))))
    const ben = await visit('ben')
    await ben.run(() => from.count.set(1))
    await anna.end()
    await ben.run(() => from.count.set(from.count() === 1 ? 0 : 1))
    await ben.end()
    longer.dispose()
    expect(seen).toEqual([all('anna'), all('anna'), nobody])
  })

  test('created outside a request, it runs in no request', async () => {
    const from = sources()
    const seen: string[] = []
    const scope = effectScope()
    scope.runInScope(() => create(from, () => seen.push(here())))
    const ben = await visit('ben')
    await ben.run(() => from.count.set(1))
    await ben.end()
    scope.dispose()
    expect(seen).toEqual([nobody, nobody])
  })

  test('reading the request marks the page of its own visitor', async () => {
    const from = sources()
    const anna = await visit('anna')
    const ben = await visit('ben')
    let on = false
    await anna.run(() => create(from, () => void (on && cookie())))
    on = true
    await ben.run(() => from.count.set(1))
    expect([await anna.run(_requestPerVisitor), await ben.run(_requestPerVisitor)]).toEqual([true, false])
    await Promise.all([anna.end(), ben.end()])
  })
})

describe('an error', () => {
  const heard: string[] = []
  let log: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    heard.length = 0
    log = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => log.mockRestore())

  const listen = (user: string) => () => void registerErrorHandler(() => heard.push(`${user}, asked by ${here()}`))
  const failing = (create: (from: Sources, run: () => void) => unknown, from: Sources) =>
    create(from, () => {
      if (from.count.peek() === 1) throw new Error('the callback failed')
    })
  const only = (...names: string[]) => kinds.filter(([kind]) => names.includes(kind))
  const listeners = only('signal.subscribe', 'signal.direct')
  const effects = only('effect', 'renderEffect', '_bind')
  const throwing = [...only('renderEffect', '_bind'), ...listeners]

  test.each(kinds)('of %s goes to the handlers of its own request', async (_kind, create) => {
    const from = sources()
    const anna = await visit('anna')
    const ben = await visit('ben')
    await anna.run(listen('anna'))
    await ben.run(listen('ben'))
    await anna.run(() => failing(create, from))
    await ben.run(() => from.count.set(1))
    expect(heard).toEqual([`anna, asked by ${all('anna')}`])
    await Promise.all([anna.end(), ben.end()])
  })

  test.each(throwing)('of %s in the same request goes to its handlers, and the write returns', async (_kind, create) => {
    const from = sources()
    const anna = await visit('anna')
    await anna.run(listen('anna'))
    await anna.run(() => failing(create, from))
    await anna.run(() => from.count.set(1))
    expect(heard).toEqual([`anna, asked by ${all('anna')}`])
    await anna.end()
  })

  test('in a page that the same visitor gets it goes to the handlers of that page, from the request of the callback', async () => {
    const from = sources()
    const seen: string[] = []
    const anna = await visit('anna')
    await anna.run(() =>
      from.count.subscribe(() => {
        seen.push(here())
        throw new Error('the callback failed')
      }),
    )
    let there = ''
    const write = async (): Promise<void> => {
      listen('the page')()
      there = here()
      from.count.set(1)
    }
    await anna.run(() => runWithRequestContext(write, { request: requestOf('the page') }))
    expect(seen).toEqual([all('anna')])
    expect(there).not.toBe(all('anna'))
    expect(heard).toEqual([`the page, asked by ${there}`])
    await anna.end()
  })

  test.each(listeners)('of %s created outside every request goes to the handlers of the request that writes', async (_kind, create) => {
    const from = sources()
    const seen: string[] = []
    create(from, () => {
      seen.push(here())
      if (from.count.peek() === 1) throw new Error('the callback failed')
    })
    seen.length = 0
    const anna = await visit('anna')
    await anna.run(listen('anna'))
    await anna.run(() => from.count.set(1))
    expect(seen).toEqual([nobody])
    expect(heard).toEqual([`anna, asked by ${all('anna')}`])
    await anna.end()
  })

  test.each(effects)('of %s created outside every request is reported there', async (_kind, create) => {
    const from = sources()
    const stop = registerErrorHandler(() => heard.push(`the server, asked by ${here()}`))
    const startup = effectScope()
    startup.runInScope(() => failing(create, from))
    const anna = await visit('anna')
    await anna.run(listen('anna'))
    await anna.run(() => from.count.set(1))
    expect(heard).toEqual([`the server, asked by ${nobody}`])
    startup.dispose()
    stop()
    await anna.end()
  })

  test.each(throwing)('of %s is logged when the request has ended', async (_kind, create) => {
    const from = sources()
    const longer = effectScope()
    const anna = await visit('anna')
    await anna.run(listen('anna'))
    await anna.run(() => longer.runInScope(() => failing(create, from)))
    await anna.end()
    from.count.set(1)
    longer.dispose()
    expect(heard).toEqual([])
    expect(log.mock.calls).toEqual([[expect.stringMatching(/^\[pyreon\]/i), new Error('the callback failed')]])
  })

  test('of a computed goes to the request that created it', async () => {
    for (const options of [undefined, { equals: Object.is }]) {
      heard.length = 0
      const from = sources()
      const anna = await visit('anna')
      const ben = await visit('ben')
      await anna.run(listen('anna'))
      await ben.run(listen('ben'))
      const value = await anna.run(() => {
        const c = computed(() => {
          if (from.count() === 1) throw new Error('the computed failed')
          return from.count()
        }, options)
        c()
        return c
      })
      await ben.run(() => (from.count.set(1), value()))
      expect(heard).toEqual([`anna, asked by ${all('anna')}`])
      await Promise.all([anna.end(), ben.end()])
    }
  })

  test('of a computed created outside a request goes to the request that reads it', async () => {
    const value = computed(() => {
      throw new Error('the computed failed')
    })
    const ben = await visit('ben')
    await ben.run(listen('ben'))
    await ben.run(value)
    expect(heard).toEqual([`ben, asked by ${all('ben')}`])
    await ben.end()
  })

  test('of a handler never reaches another request', async () => {
    const from = sources()
    const anna = await visit('anna')
    const ben = await visit('ben')
    await anna.run(() => from.count.subscribe(() => {
      throw new Error('the callback failed')
    }))
    log.mockImplementationOnce(() => {
      throw new Error('the log failed')
    })
    await ben.run(() => from.count.set(1))
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('[Pyreon'), new Error('the log failed'))
    await Promise.all([anna.end(), ben.end()])
  })
})

describe('the clean-ups of an effect', () => {
  const watched = (from: Sources, seen: string[]) =>
    effect(() => {
      from.count()
      onCleanup(() => seen.push(`onCleanup ${here()}`))
      effect(() => () => seen.push(`inner ${here()}`))

      return () => seen.push(`returned ${here()}`)
    })
  const annas = ['inner', 'onCleanup', 'returned'].map((name) => `${name} ${all('anna')}`)

  test('run in its request: before a new run, at dispose() and at the end', async () => {
    const from = sources()
    const seen: string[] = []
    const anna = await visit('anna')
    const ben = await visit('ben')
    const first = await anna.run(() => watched(from, seen))
    await ben.run(() => from.count.set(1))
    expect(seen.splice(0)).toEqual(annas)
    await ben.run(() => first.dispose())
    expect(seen.splice(0)).toEqual(annas)
    await anna.run(() => watched(from, seen))
    await anna.end()
    expect(seen).toEqual(annas)
    await ben.end()
  })

  test('run in its request when another one cancels the stream', async () => {
    const from = sources()
    const seen: string[] = []
    const Page = (): VNodeChild => {
      provide(User, 'anna')
      watched(from, seen)
      return h(Suspense, { fallback: 'wait' }, h((() => new Promise(() => {})) as unknown as ComponentFn, null))
    }
    const reader = runWithRequestContext(async () => renderToStream(h(Page, null)).pipeThrough(new TextDecoderStream()).getReader(), {
      request: requestOf('anna'),
    })
    const page = await reader
    await page.read()
    const ben = await visit('ben')
    await ben.run(() => void page.cancel())
    expect(seen.map((line) => line.split(' ')[2])).toEqual(['anna', 'anna', 'anna'])
    await ben.end()
  })
})

test('onUpdate hooks run in the request of the effect', async () => {
  const from = sources()
  const seen: string[] = []
  const anna = await visit('anna')
  const ben = await visit('ben')
  const scope: EffectScope = effectScope()
  await anna.run(() => {
    scope.addUpdateHook(() => seen.push(here()))
    setCurrentScope(scope)
    effect(() => void from.count())
    setCurrentScope(null)
  })
  await ben.run(() => from.count.set(1))
  await tick()
  scope.dispose()
  expect(seen).toEqual([all('anna')])
  await Promise.all([anna.end(), ben.end()])
})

test('a late boundary: in its request until the page has ended', async () => {
  const from = sources()
  const seen: string[] = []
  const longer = effectScope()
  const Late = (async () => {
    await tick(2)
    longer.runInScope(() => effect(() => void (from.count(), seen.push(cookie()))))
    return null
  }) as unknown as ComponentFn
  const Slow = (async () => (await tick(10), null)) as unknown as ComponentFn
  const anna = await visit('anna')
  const ben = await visit('ben')
  const page = await anna.run(() =>
    renderToStream(
      h('div', null, h(Suspense, { fallback: 'a' }, h(Late, null)), h(Suspense, { fallback: 'b' }, h(Slow, null))),
    ).pipeThrough(new TextDecoderStream()).getReader(),
  )
  await tick(5)
  await ben.run(() => from.count.set(1))
  while (!(await page.read()).done);
  await anna.end()
  await ben.run(() => from.count.set(2))
  longer.dispose()
  expect(seen).toEqual(['anna', 'anna', 'nobody'])
  await ben.end()
})

test('a page rendered inside a page keeps its own', async () => {
  const from = sources()
  const seen: Record<string, string[]> = { outer: [], inner: [] }
  const mark = (name: string) => {
    provide(User, name)
    effect(() => void (from.count(), seen[name]!.push(useContext(User))))
  }
  const Wait = (async () => (await tick(2), from.count.set(from.count.peek() + 1), null)) as unknown as ComponentFn
  const Inner = (): VNodeChild => (mark('inner'), h(Wait, null))
  const Outer = (async () => {
    mark('outer')
    await runWithRequestContext(() => renderToString(h(Inner, null)), { request: requestOf('inner') })
    return h(Wait, null)
  }) as unknown as ComponentFn
  await renderToString(h(Outer, null))
  expect(seen.inner).toEqual(['inner', 'inner'])
  expect(new Set(seen.outer)).toEqual(new Set(['outer']))
})

describe('two renders open in one request', () => {
  /** A page of `user` that stays open until `end()`; `inside` runs in a component of it. */
  const open = (user: string, mode: string, inside: () => void) => {
    let end!: () => void
    const wait = new Promise<null>((resolve) => (end = () => resolve(null)))
    const Page = (): VNodeChild => {
      provide(User, user)
      inside()
      return h((() => wait) as unknown as ComponentFn, null)
    }
    const drain = async (): Promise<void> => {
      const reader = renderToStream(h(Page, null)).getReader()
      while (!(await reader.read()).done);
    }
    const done = mode === 'string' ? renderToString(h(Page, null)) : drain()

    return { end: async () => (end(), await done) }
  }

  describe.each(['string', 'stream'])('%s', (mode) => {
    test.each(kinds)('%s runs in the one that created it, never in the other', async (_kind, create) => {
      for (const olderFirst of [true, false]) {
        const from = sources()
        const seen: string[] = []
        const note = (name: string) => () => seen.push(`${name}: ${useContext(User)}`)
        const anna = await visit('anna')
        const [older, newer] = await anna.run(() => {
          create(from, note('request'))

          return [open('page', mode, () => create(from, note('page'))), open('mail', mode, () => create(from, note('mail')))]
        })
        const written = async (): Promise<string[]> => {
          await tick()
          seen.length = 0
          from.count.set(from.count.peek() === 1 ? 0 : 1)

          return [...seen].sort()
        }
        expect(await written()).toEqual(['mail: mail', 'page: page', 'request: anna'])
        await (olderFirst ? older : newer)!.end()
        expect(await written()).toEqual(
          olderFirst ? ['mail: mail', 'page: anna', 'request: anna'] : ['mail: anna', 'page: page', 'request: anna'],
        )
        await (olderFirst ? newer : older)!.end()
        expect(await written()).toEqual(['mail: anna', 'page: anna', 'request: anna'])
        await anna.end()
      }
    })

    test('a render inside a page: each one sees what its own components provide', async () => {
      const from = sources()
      const seen: string[] = []
      const watch = (name: string) => () => void effect(() => void (from.count(), seen.push(`${name}: ${here()}`)))
      const anna = await visit('anna')
      let mail!: ReturnType<typeof open>
      const page = await anna.run(() =>
        open('page', mode, () => {
          watch('page')()
          mail = open('mail', mode, watch('mail'))
        }),
      )
      const ben = await visit('ben')
      seen.length = 0
      await ben.run(() => from.count.set(1))
      expect(seen.sort()).toEqual(['mail: mail anna', 'page: page anna'])
      await mail.end()
      await page.end()
      await Promise.all([anna.end(), ben.end()])
    })
  })
})

test('nothing keeps a render of a request that has ended, nor what it provided', async () => {
  const from = sources()
  const longer = effectScope()
  const Held = createContext<object>({})
  const provided: WeakRef<object>[] = []
  // A computed of the application, which outlives every page that reads it.
  const everyones = computed(() => useContext(Held))
  // Both pages of a request are open at the same time.
  const Late = (async () => (await tick(), 'page')) as unknown as ComponentFn
  const Page = (): VNodeChild => {
    const value = { of: 'a visitor' }
    provided.push(new WeakRef(value))
    provide(Held, value)
    longer.runInScope(() => {
      for (const [, create] of kinds) create(from, () => {})
    })
    expect(everyones()).toBe(value)

    return h('p', null, h(Late, null))
  }
  for (let i = 0; i < 20; i++) {
    await runWithRequestContext(async () => {
      await Promise.all([renderToString(h(Page, null)), renderToString(h(Page, null))])
    })
  }
  v8.setFlagsFromString('--expose-gc')
  const gc = vm.runInNewContext('gc') as () => void
  for (let i = 0; i < 5; i++) {
    await tick(0)
    gc()
  }
  expect(provided).toHaveLength(40)
  expect(provided.filter((ref) => ref.deref() !== undefined)).toHaveLength(0)
  longer.dispose()
})

test('one listener given twice is called once per write', async () => {
  const from = sources()
  let calls = 0
  const listener = () => void calls++
  const anna = await visit('anna')
  const [stop] = await anna.run(() => [from.count.subscribe(listener), from.count.subscribe(listener)] as const)
  from.count.set(1)
  expect(calls).toBe(1)
  stop()
  from.count.set(2)
  expect(calls).toBe(1)
  await anna.end()
})

describe('a listener of the application given in several requests', () => {
  /** Every channel that takes a function of the application. */
  const channels: [string, (from: Sources, run: () => void) => () => void][] = [
    ['signal.subscribe', ({ count }, run) => count.subscribe(run)],
    ['signal.direct', ({ count }, run) => count.direct(run)],
    ['computed.direct', ({ double }, run) => (double(), double.direct(run))],
    ['selector.subscribe', ({ is }, run) => is.subscribe(1, run)],
  ]
  // A development build wraps what the others get, so there one function is two listeners, as before.
  test.each(channels.slice(0, 1))('%s: is called once per write, however many requests have ended', async (_channel, give) => {
    const from = sources()
    let calls = 0
    const shared = () => void calls++
    for (let i = 0; i < 50; i++) {
      const anna = await visit('anna')
      await anna.run(() => give(from, shared))
      await anna.end()
    }
    from.count.set(1)
    expect(calls).toBe(1)
  })

  test.each(channels)('%s: of two open requests, it runs in the one that writes, and for a third one in none', async (channel, give) => {
    // The selector was created outside a request, so it reads its source there: none of the two calls the listener.
    const direct = channel !== 'selector.subscribe'
    const from = sources()
    const seen: string[] = []
    const shared = () => void seen.push(here())
    const [anna, ben, cleo] = await Promise.all(users.map(visit))
    const written = async (visitor: typeof anna) => {
      seen.length = 0
      await visitor!.run(() => from.count.set(from.count.peek() === 1 ? 0 : 1))

      return [...new Set(seen)]
    }
    await anna!.run(() => give(from, shared))
    expect(await written(cleo)).toEqual([all('anna')])
    await ben!.run(() => give(from, shared))
    expect(await written(anna)).toEqual([direct ? all('anna') : nobody])
    expect(await written(ben)).toEqual([direct ? all('ben') : nobody])
    expect(await written(cleo)).toEqual([nobody])
    await anna!.end()
    expect(await written(cleo)).toEqual([all('ben')])
    await ben!.end()
    expect(await written(cleo)).toEqual([nobody])
    await cleo!.end()
  })

  test.each(channels)('%s: given at startup too, it runs in no request, and its error does not reach the write', async (_channel, give) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const from = sources()
    const seen: string[] = []
    const shared = () => {
      seen.push(here())
      if (from.count.peek() === 1) throw new Error('the listener failed')
    }
    give(from, shared)
    const [anna, ben] = await Promise.all([visit('anna'), visit('ben')])
    await anna.run(() => give(from, shared))
    seen.length = 0
    await ben.run(() => from.count.set(1))
    expect([...new Set(seen)]).toEqual([nobody])
    expect(log.mock.calls).toEqual([[expect.stringMatching(/^\[pyreon\]/i), new Error('the listener failed')]])
    log.mockRestore()
    await Promise.all([anna.end(), ben.end()])
  })

  test('its error is reported once for each write, whoever writes', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const from = sources()
    const shared = (): void => {
      throw new Error('the listener failed')
    }
    const [anna, ben, cleo] = await Promise.all(users.map(visit))
    await anna!.run(() => from.count.subscribe(shared))
    await ben!.run(() => from.count.subscribe(shared))
    await anna!.run(() => from.count.set(1))
    await cleo!.run(() => from.count.set(2))
    from.count.set(3)
    expect(log.mock.calls).toEqual(Array.from({ length: 3 }, () => [expect.stringMatching(/^\[pyreon\]/i), new Error('the listener failed')]))
    log.mockRestore()
    await Promise.all([anna!.end(), ben!.end(), cleo!.end()])
  })
})

test('a request that has ended writes: its own callback runs in no request', async () => {
  const from = sources()
  const seen: string[] = []
  const longer = effectScope()
  const anna = await visit('anna')
  let late!: Promise<void>
  await anna.run(() => {
    longer.runInScope(() => effect(() => void (from.count(), seen.push(cookie()))))
    late = tick(20).then(() => from.count.set(1))
  })
  await anna.end()
  await late
  longer.dispose()
  expect(seen).toEqual(['anna', 'nobody'])
})

test('an AsyncLocalStorage of the application is the one of whoever writes', async () => {
  const from = sources()
  const own = new AsyncLocalStorage<string>()
  const seen: string[] = []
  const anna = await visit('anna')
  await anna.run(() => own.run('anna', () => effect(() => void (from.count(), seen.push(`${cookie()} ${own.getStore()}`)))))
  own.run('ben', () => from.count.set(1))
  expect(seen).toEqual(['anna anna', 'anna ben'])
  await anna.end()
})

test('nothing keeps a request that has ended', async () => {
  const from = sources()
  const longer = effectScope()
  const requests: WeakRef<Request>[] = []
  const visitOnce = async (): Promise<void> => {
    const anna = await visit('anna')
    await anna.run(() => {
      requests.push(new WeakRef(_currentRequest()!))
      longer.runInScope(() => {
        for (const [, create] of kinds) create(from, () => {})
      })
    })
    await anna.end()
  }
  for (let i = 0; i < 20; i++) await visitOnce()
  v8.setFlagsFromString('--expose-gc')
  const gc = vm.runInNewContext('gc') as () => void
  for (let i = 0; i < 5; i++) {
    await tick(0)
    gc()
  }
  expect(requests).toHaveLength(20)
  expect(requests.filter((ref) => ref.deref() !== undefined)).toHaveLength(0)
  longer.dispose()
})
