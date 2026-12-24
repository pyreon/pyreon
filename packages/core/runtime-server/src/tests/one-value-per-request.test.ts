import v8 from 'node:v8'
import vm from 'node:vm'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { createContext, h, provide, Suspense, useContext } from '@pyreon/core'
import type { Computed } from '@pyreon/reactivity'
import { computed, effect, effectScope, linked, signal } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { describe, expect, test, vi } from 'vitest'
import { renderToStream, renderToString, runWithRequestContext } from '../index'
import { _currentRequest, _requestPerVisitor } from '../internal'

/** A module-level `computed` that reads something of the current request has one value per request. */
const User = createContext('nobody')

const As = (p: { user: string; children?: VNodeChild }): VNodeChild => {
  provide(User, p.user)
  return p.children
}

const tick = (ms = 1): Promise<void> => new Promise((r) => setTimeout(r, ms))
const text = (html: string): string => html.replace(/<[^>]*>/g, '')

/** Render `read` for `user`, after a wait when requests are to interleave. */
const page = async (user: string, read: () => unknown, wait = false): Promise<string> => {
  const Reader = (async () => {
    if (wait) await tick()
    return h('p', null, () => read() as string)
  }) as unknown as ComponentFn

  return text(await renderToString(h(As, { user }, h(Reader, null))))
}

const users = Array.from({ length: 20 }, (_, i) => `user-${i}`)

const gc = async (): Promise<void> => {
  v8.setFlagsFromString('--expose-gc')
  const run = vm.runInNewContext('gc') as () => void
  for (let i = 0; i < 5; i++) {
    await tick(0)
    run()
  }
}

describe('context', () => {
  test('each request has its own value, one after the other and interleaved', async () => {
    const name = computed(() => useContext(User))
    const greeting = computed(() => `hi ${name()}`)
    for (const u of users) expect(await page(u, () => `${name()} ${greeting()}`)).toBe(`${u} hi ${u}`)
    expect(await Promise.all(users.map((u, i) => page(u, i % 2 ? name : greeting, true)))).toEqual(
      users.map((u, i) => (i % 2 ? u : `hi ${u}`)),
    )
    expect(name()).toBe('nobody')
  })

  test('a read at startup is a value of its own', async () => {
    const name = computed(() => useContext(User))
    expect(name()).toBe('nobody')
    expect(await page('anna', name)).toBe('anna')
    expect(name()).toBe('nobody')
  })

  test('through _v, with equals, and after dispose()', async () => {
    const plain = computed(() => useContext(User))
    const gated = computed(() => ({ user: useContext(User) }), { equals: (a, b) => a.user === b.user })
    const disposed = computed(() => useContext(User))
    disposed.dispose()
    for (const u of users) {
      expect(await page(u, () => `${plain._v}/${gated._v.user}/${disposed()}`)).toBe(`${u}/${u}/${u}`)
    }
  })

  test('linked() starts each request without a previous value', async () => {
    const seen: unknown[] = []
    const choice = linked(
      () => 'same',
      (source, previous: { source: string; value: string } | undefined) => {
        seen.push(previous)
        return `${source} ${useContext(User)}`
      },
    )
    expect(await page('anna', choice)).toBe('same anna')
    expect(await page('ben', choice)).toBe('same ben')
    expect(seen.every((previous) => previous === undefined)).toBe(true)
  })

  test('linked() in a component keeps its override and its previous value', async () => {
    const source = signal(1)
    const seen: unknown[] = []
    const Pick = (): VNodeChild => {
      const choice = linked(
        () => source(),
        (n, previous: { source: number; value: string } | undefined) => {
          seen.push(previous)
          return `${useContext(User)}${n}`
        },
      )
      const steps = [choice()]
      choice.set('own')
      steps.push(choice())
      source.set(2)
      steps.push(choice())

      return h('p', null, steps.join(' '))
    }
    expect(text(await renderToString(h(As, { user: 'anna' }, h(Pick, null))))).toBe('anna1 own anna2')
    expect(seen).toEqual([undefined, { source: 1, value: 'own' }])
  })

  test('a change of what it read reaches the value of the request, also after its first evaluation', async () => {
    const n = signal(0)
    const over = computed(() => n() * 2)
    const name = computed(() => `${useContext(User)}${over()}`)
    for (const u of ['anna', 'ben']) {
      n.set(0)
      expect(
        await page(u, () => {
          const before = name()
          n.set(1)
          return `${before} ${name()}`
        }),
      ).toBe(`${u}0 ${u}2`)
    }
  })

  test('kept in a variable by the request that created it, it has a value per request too', async () => {
    let shared: Computed<string> | undefined
    const Reader = (): VNodeChild => {
      shared ??= computed(() => useContext(User))
      return h('p', null, () => shared!())
    }
    expect(text(await renderToString(h(As, { user: 'anna' }, h(Reader, null))))).toBe('anna')
    expect(text(await renderToString(h(As, { user: 'ben' }, h(Reader, null))))).toBe('ben')
  })

  test('one that throws in a request answers the others', async () => {
    const name = computed(() => {
      const user = useContext(User)
      if (user === 'bad') throw new Error('refused')
      return user
    })
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await page('bad', () => name() ?? 'none')).toBe('none')
    expect(reported.mock.calls.length).toBe(1)
    reported.mockRestore()
    expect(await page('anna', name)).toBe('anna')
  })

  test('starting to read the request reaches those who read it before', async () => {
    const signedIn = signal(false)
    const name = computed(() => (signedIn() ? useContext(User) : 'guest'))
    const log: string[] = []
    const watching = effect(() => {
      log.push(name())
    })
    expect(await page('anna', name)).toBe('guest')
    signedIn.set(true)
    expect(await page('anna', name)).toBe('anna')
    expect(await page('ben', name)).toBe('ben')
    signedIn.set(false)
    expect(await page('ben', name)).toBe('guest')
    expect(log).toEqual(['guest', 'nobody', 'guest'])
    watching.dispose()
  })

  test.each([false, true])('a write in one request refreshes another inside its own (eager: %s)', async (eager) => {
    const n = signal(0)
    const name = computed(() => `${useContext(User)}${n()}`, eager ? { equals: Object.is } : undefined)
    let seen = ''
    let go!: () => void
    const written = new Promise<void>((r) => (go = r))
    const anna = runWithRequestContext(async () => {
      const Watch = (): VNodeChild => {
        // Subscribed, so that the write refreshes the value at once.
        effect(() => {
          seen = name()
        })

        return h(Late, null)
      }
      const Late = (async () => {
        await written
        return h('p', null, () => name())
      }) as unknown as ComponentFn

      return renderToString(h(As, { user: 'anna' }, h(Watch, null)))
    })
    await tick()
    expect(seen).toBe('anna0')
    await page('ben', () => {
      n.set(1)
      return ''
    })
    go()
    expect(text(await anna)).toBe('anna1')
  })
})

describe('two renders open in one request', () => {
  /** Renders `name` once `go()` is called; `end` after that. */
  const open = (user: string, name: () => string) => {
    const gates: (() => void)[] = []
    const gate = [0, 1].map((i) => new Promise<void>((resolve) => (gates[i] = resolve)))
    const Page = (async () => {
      await gate[0]
      const first = name()
      await gate[1]

      return h('p', null, () => `${first} ${name()}`)
    }) as unknown as ComponentFn
    const html = renderToString(h(As, { user }, h(Page, null)))
    const step = async (i: number): Promise<void> => (gates[i]!(), tick())

    return { read: () => step(0), end: async () => (await step(1), text(await html)) }
  }

  test.each([false, true])('each has its own value, whichever reads first and whoever writes (eager: %s)', async (eager) => {
    for (const olderFirst of [true, false]) {
      const n = signal(0)
      const name = computed(() => `${useContext(User)}${n()}`, eager ? { equals: Object.is } : undefined)
      const shown = await runWithRequestContext(async () => {
        const [older, newer] = [open('page', name), open('mail', name)]
        await (olderFirst ? older : newer).read()
        await (olderFirst ? newer : older).read()
        // Another request refreshes both.
        await runWithRequestContext(async () => n.set(1))

        return olderFirst ? [await older.end(), await newer.end()] : [await newer.end(), await older.end()].reverse()
      })
      expect(shown).toEqual(['page0 page1', 'mail0 mail1'])
    }
  })

  test('one after the other share the value of the request with its own code', async () => {
    let runs = 0
    const profile = computed(() => ({ user: useContext(User), run: ++runs }))
    const seen: unknown[] = []
    const Read = (): VNodeChild => (seen.push(profile()), h('p', null, profile().user))
    const shown = await runWithRequestContext(async () => {
      provide(User, 'anna')
      seen.push(profile())
      const html = [await renderToString(h(Read, null)), await renderToString(h(Read, null))]
      seen.push(profile())

      return html.map(text)
    })
    expect(shown).toEqual(['anna', 'anna'])
    expect(new Set(seen).size).toBe(1)
    expect(runs).toBe(1)
  })

  test('the code of the request refreshes it in the page that is open', async () => {
    const n = signal(0)
    const name = computed(() => `${useContext(User)}${n()}`)
    const shown = await runWithRequestContext(async () => {
      const older = open('page', name)
      await older.read()
      n.set(1)
      const here = name()

      return [here, await older.end()]
    })
    expect(shown).toEqual(['page1', 'page0 page1'])
  })

  test('a render inside a page has a value of its own, and the page keeps its own', async () => {
    const name = computed(() => useContext(User))
    const Mail = (async () => {
      const mail = await renderToString(h(As, { user: 'mail' }, h('p', null, () => name())))
      return h('p', null, () => `${text(mail)} ${name()}`)
    }) as unknown as ComponentFn
    // Without a request around it, and in one.
    const render = (): Promise<string> => renderToString(h(As, { user: 'page' }, h(Mail, null)))
    expect([text(await render()), text(await runWithRequestContext(render))]).toEqual(['mail page', 'mail page'])
  })
})

describe('evaluations', () => {
  test('once per request, with a stable value within it', async () => {
    let runs = 0
    const profile = computed(() => {
      runs++
      return { user: useContext(User) }
    })
    for (const [i, user] of users.entries()) {
      const seen: unknown[] = []
      const shown = await page(user, () => {
        seen.push(profile(), profile())
        return profile().user
      })
      expect(shown).toBe(user)
      expect(new Set(seen).size).toBe(1)
      expect(runs).toBe(i + 1)
    }
  })

  test('once for one that reads nothing of the request', async () => {
    let runs = 0
    const total = computed(() => ++runs)
    for (const u of users) expect(await page(u, total)).toBe('1')
  })

  test('once for one that a component creates', async () => {
    let runs = 0
    const Label = (): VNodeChild => {
      const label = computed(() => {
        runs++
        return useContext(User)
      })

      return h('p', null, () => label(), () => label())
    }
    expect(text(await renderToString(h(As, { user: 'anna' }, h(Label, null))))).toBe('annaanna')
    expect(runs).toBe(1)
  })
})

describe('the request', () => {
  const url = computed(() => _currentRequest()?.url ?? 'none')
  const render = (path: string, inHandler?: () => void) =>
    runWithRequestContext(
      async () => {
        inHandler?.()
        const html = await renderToString(h('p', null, () => url()))
        return { html: text(html), perVisitor: _requestPerVisitor() }
      },
      { request: new Request(`http://localhost/${path}`) },
    )

  test('each request has its own, and every page that shows it is marked per visitor', async () => {
    for (const path of ['a', 'b', 'c']) {
      expect(await render(path)).toEqual({ html: `http://localhost/${path}`, perVisitor: true })
    }
  })

  test('also when it was read before the render of the same request', async () => {
    for (const path of ['a', 'b']) {
      expect(await render(path, () => void url())).toEqual({ html: `http://localhost/${path}`, perVisitor: true })
    }
  })
})

describe('every way to reach the current request', () => {
  // A function published on `globalThis` for client-safe packages. One that is
  // added must be listed, with a call that reads something through it.
  const readers: Record<string, (fn: (...args: never[]) => unknown) => unknown> = {
    __PYREON_REQUEST_GROUP__: (fn) => fn(),
    __PYREON_REQUEST_REGISTRY__: (fn) => (fn as unknown as (name: string) => unknown)('any'),
    __PYREON_CURRENT_REQUEST__: (fn) => fn(),
    __PYREON_STYLER_REQUEST_STATE__: (fn) => fn(),
    __PYREON_OWN_REQUEST_SOURCE__: (fn) => (fn as unknown as (read: () => string) => () => string)(() => 'x')(),
    __PYREON_LOADER_REQUEST__: (fn) => {
      const ctx = {} as { request?: Request }
      ;(fn as unknown as (ctx: object, request: Request) => void)(ctx, new Request('http://localhost/'))
      return ctx.request
    },
  }
  const publishes = ['__PYREON_LOAD_OUTSIDE_REQUEST__']

  test('is listed here', async () => {
    const { readFileSync } = await import('node:fs')
    const source = readFileSync(new URL('../index.ts', import.meta.url), 'utf8')
    const published = new Set([...source.matchAll(/(?:\)\.|_setServerGlobal\(__pkgName, ')(__PYREON_[A-Z_]+__)(?: =|',)/g)].map((m) => m[1]!))
    expect([...published].sort()).toEqual([...Object.keys(readers), ...publishes].sort())
  })

  test.each([...Object.keys(readers), '_requestOwner'])('%s gives one value per request', async (name) => {
    let runs = 0
    const value = computed(() => {
      runs++
      if (name === '_requestOwner') return _requestOwner()
      return readers[name]!((globalThis as unknown as Record<string, (...args: never[]) => unknown>)[name]!)
    })
    const read = (): string => {
      value()
      return ''
    }
    await page('first', read)
    runs = 0
    await page('second', read)
    await page('third', read)
    expect(runs).toBe(2)
  })
})

describe('after the request, or outside its scope', () => {
  /** Run `late` in the async context of a request that has ended. */
  const afterRequest = async <T>(late: () => T, during: () => unknown = () => ''): Promise<T> => {
    let result!: Promise<T>
    await runWithRequestContext(async () => {
      result = tick(5).then(late)
      return renderToString(h(As, { user: 'anna' }, h('p', null, () => during() as string)))
    })

    return result
  }
  const counted = (more: () => unknown = () => '') => {
    const seen = { runs: 0, name: null as unknown as Computed<string> }
    seen.name = computed(() => {
      seen.runs++
      return `${useContext(User)}${more()}`
    })

    return seen
  }

  // First: the renderer's warning is given once per process.
  test('it needs no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await afterRequest(counted().name)
    expect(warn.mock.calls.length).toBe(0)
    warn.mockRestore()
  })

  test.each([false, true])('first read in a timer (read by another request before: %s)', async (warm) => {
    const c = counted()
    if (warm) await page('first', c.name)
    c.runs = 0
    expect(await afterRequest(() => [c.name(), c.name(), c.name()])).toEqual(['nobody', 'nobody', 'nobody'])
    expect(c.runs).toBe(1)
    expect(await page('ben', c.name)).toBe('ben')
  })

  test('read during the request, it keeps that value', async () => {
    const c = counted()
    expect(await afterRequest(c.name, c.name)).toBe('anna')
  })

  test.each(['cancel', 'abort'])('in an async component that goes on after a %s', async (how) => {
    const c = counted()
    let got: string | undefined
    const Slow = (async () => {
      await tick(15)
      got = c.name()
      return h('p', null, got)
    }) as unknown as ComponentFn
    const caller = new AbortController()
    const reader = renderToStream(
      h(As, { user: 'anna' }, h('main', null, h('b', null, 'shell'), h(Suspense, { fallback: h('i', null, 'wait') }, h(Slow, null)))),
      { signal: caller.signal },
    ).pipeThrough(new TextDecoderStream()).getReader()
    await reader.read()
    if (how === 'cancel') await reader.cancel('gone')
    else caller.abort('gone')
    await tick(40)
    expect(got).toBe('anna')
    expect(c.runs).toBe(1)
    expect(await page('ben', c.name)).toBe('ben')
  })

  test('the request ends while the computed evaluates', async () => {
    let end = (): void => {}
    const c = counted(() => {
      end()
      return ''
    })
    const html = await runWithRequestContext(async () => {
      const own = _requestOwner()!
      end = () => own.dispose()
      return renderToString(h(As, { user: 'anna' }, h('p', null, () => `${c.name()} ${c.name()}`)))
    })
    expect(text(html)).toBe('anna anna')
    end = () => {}
    expect(await page('ben', c.name)).toBe('ben')
  })

  test('computeds over computeds evaluate a fixed number of times, not one per path', async () => {
    let runs = 0
    let top: () => string = computed(() => useContext(User))
    for (let i = 0; i < 16; i++) {
      const below = top
      top = computed(() => {
        // Ends the test when every path evaluates: 3 to the power of 16.
        if (++runs > 200) throw new Error('evaluated once per path')
        return below() === below() ? below() : 'torn'
      })
    }
    expect(await afterRequest(top)).toBe('nobody')
    expect(runs).toBe(16)
  })

  test('an effect and a computed created there read it', async () => {
    const c = counted()
    const log: string[] = []
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const own = await afterRequest(() => {
      effect(() => {
        log.push(c.name())
      })

      return computed(() => `own ${c.name()}`)()
    })
    warn.mockRestore()
    expect([...log, own]).toEqual(['nobody', 'own nobody'])
  })

  test.each([false, true])('first read in a scope that has already stopped (in a request: %s)', async (inRequest) => {
    const c = counted()
    const scope = effectScope()
    scope.dispose()
    const read = (): string => scope.runInScope(() => c.name())
    expect(inRequest ? await page('anna', read) : read()).toBe(inRequest ? 'anna' : 'nobody')
    expect(c.runs).toBe(1)
  })

  test.each([false, true])('a scope that stops ends it for nobody else (in a request: %s)', async (inRequest) => {
    const n = signal(0)
    const c = counted(n)
    const run = (): string => {
      const scope = effectScope()
      const first = scope.runInScope(() => c.name())
      scope.dispose()
      n.set(n.peek() + 1)

      return `${first} ${c.name()}`
    }
    expect(inRequest ? await page('anna', run) : run()).toBe(inRequest ? 'anna0 anna1' : 'nobody0 nobody1')
  })

  test('dispose() stops it in the current request, outside requests, and in later ones', async () => {
    const n = signal(0)
    const c = counted(n)
    expect(c.name()).toBe('nobody0')
    const change = (): string => {
      const before = c.name()
      n.set(n.peek() + 1)
      return `${before} ${c.name()}`
    }
    expect(
      await page('anna', () => {
        c.name()
        c.name.dispose()
        return change()
      }),
    ).toBe('anna0 anna0')
    expect(c.name()).toBe('nobody0')
    expect(await page('ben', change)).toBe('ben1 ben1')
  })

  test('disposed by its own first evaluation, it keeps that value', () => {
    let runs = 0
    const self: Computed<number> = computed(() => {
      self.dispose()
      return ++runs
    })
    expect([self(), self(), self()]).toEqual([1, 1, 1])
  })

  test('the values of ended requests are freed', async () => {
    const values: WeakRef<object>[] = []
    const Profile = createContext<object | null>(null)
    const shared = signal(0)
    const profile = computed(() => ({ of: useContext(Profile), n: shared() }))
    const over = computed(() => ({ profile: profile() }))
    const last = linked(() => profile().of)
    const Page = (): VNodeChild => {
      const visitor = {}
      values.push(new WeakRef(visitor))
      provide(Profile, visitor)

      return h('p', null, () => {
        last()
        values.push(new WeakRef(profile()), new WeakRef(over()))
        return ''
      })
    }
    for (let i = 0; i < 60; i++) await renderToString(h(Page, null))
    await gc()
    expect(values).toHaveLength(180)
    // The last request may still sit in registers.
    expect(values.filter((v) => v.deref() !== undefined).length).toBeLessThanOrEqual(3)
    expect(profile().n).toBe(0)
  })
})

describe('a request that only the application knows', () => {
  test('outside a render nothing is kept; in one there is a value per request', async () => {
    const source = (globalThis as unknown as { __PYREON_OWN_REQUEST_SOURCE__: <T>(fn: () => T) => () => T })
      .__PYREON_OWN_REQUEST_SOURCE__
    let user = ''
    const read = source(() => user)
    const name = computed(() => read())
    const greeting = computed(() => `hi ${name()}`)
    for (const u of ['anna', 'ben']) {
      user = u
      expect(greeting()).toBe(`hi ${u}`)
      expect(await page(u, greeting)).toBe(`hi ${u}`)
    }
  })
})
