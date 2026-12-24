// @vitest-environment node
import { AsyncLocalStorage } from 'node:async_hooks'
import { type ComponentFn, createContext, h, provide, useContext } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { _currentRequest } from '@pyreon/runtime-server/internal'
import { describe, expect, it, vi } from 'vitest'
import { defineStore } from '../index'

/** `patch()` tells a subscriber once, whoever subscribed and whoever patches. */
const places: [string, <T>(fn: () => T) => Promise<T>][] = [
  ['outside a request', async (fn) => fn()],
  ['in a request', (fn) => runWithRequestContext(async () => fn())],
]

let id = 0

describe.each(places)('subscribed %s', (_name, subscribing) => {
  it.each(places)('patched %s', async (_other, patching) => {
    const cart = defineStore(`patched-across-requests-${id++}`, () => ({ items: signal(0), total: signal(0) }))()
    // A second subscriber of the signal: the store's own is then found by identity.
    effect(() => void cart.store.items())
    const seen: string[] = []
    await subscribing(() => cart.subscribe((mutation) => seen.push(mutation.type)))
    await patching(() => cart.patch({ items: 1, total: 10 }))
    expect(seen).toEqual(['patch'])
    await patching(() => cart.store.items.set(2))
    expect(seen).toEqual(['patch', 'direct'])
  })
})

describe('a subscriber runs in its own request', () => {
  const who = (): string => new URL(_currentRequest()?.url ?? 'http://localhost/nobody').pathname.slice(1)

  /** A request of `user` that stays open until `end()`; `run` runs a function in it. */
  const visit = async (user: string) => {
    let end!: () => void
    let run!: <T>(fn: () => T) => T
    const done = runWithRequestContext(
      () => {
        run = AsyncLocalStorage.snapshot()

        return new Promise<void>((resolve) => (end = resolve))
      },
      { request: new Request(`http://localhost/${user}`) },
    )

    return { run, end: () => (end(), done) }
  }

  const startupStore = () =>
    defineStore(`subscribers-per-request-${id++}`, () => {
      const count = signal(0)

      return { count, add: () => void count.update((n) => n + 1), fail: () => { throw new Error('the action failed') } }
    })()

  const writes: [string, (cart: ReturnType<typeof startupStore>) => void][] = [
    ['a write', (cart) => cart.store.count.set(cart.store.count.peek() + 1)],
    ['patch()', (cart) => cart.patch({ count: cart.store.count.peek() + 1 })],
    ['patch(fn)', (cart) => cart.patch((state) => void state.count.set(state.count.peek() + 1))],
  ]

  it.each(writes)('of %s to a store of all visitors, whoever subscribed first', async (_name, write) => {
    const cart = startupStore()
    const seen: string[] = []
    const subscribe = (user: string) => cart.subscribe(() => seen.push(`${user} in ${who()}`))
    const written = (run: (fn: () => void) => void) => {
      run(() => write(cart))

      return seen.splice(0)
    }
    const [anna, ben, cleo] = [await visit('anna'), await visit('ben'), await visit('cleo')]
    ben.run(() => subscribe('ben'))
    anna.run(() => subscribe('anna'))
    expect(written(anna.run)).toEqual(['ben in ben', 'anna in anna'])
    expect(written((fn) => fn())).toEqual(['ben in ben', 'anna in anna'])
    await ben.end()
    cleo.run(() => subscribe('cleo'))
    expect(written(anna.run)).toEqual(['ben in nobody', 'anna in anna', 'cleo in cleo'])
    await Promise.all([anna.end(), cleo.end()])
  })

  it('one function that every request gives its own store runs in the request that writes', async () => {
    const seen: string[] = []
    const log = () => void seen.push(who())
    const [anna, ben] = [await visit('anna'), await visit('ben')]
    for (const { run } of [anna, ben]) {
      run(() => {
        const cart = startupStore()
        cart.subscribe(log)
        cart.subscribe(log)
        cart.store.count.set(1)
      })
    }
    expect(seen).toEqual(['anna', 'ben'])
    await Promise.all([anna.end(), ben.end()])
  })

  it('unsubscribing from another request ends it', async () => {
    const cart = startupStore()
    const seen: string[] = []
    const [anna, ben] = [await visit('anna'), await visit('ben')]
    const stop = anna.run(() => cart.subscribe(() => seen.push(who())))
    ben.run(stop)
    ben.run(() => cart.store.count.set(1))
    expect(seen).toEqual([])
    await Promise.all([anna.end(), ben.end()])
  })

  it('its error reaches the patch of a request only when it is its own', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const cart = startupStore()
    const [anna, ben] = [await visit('anna'), await visit('ben')]
    anna.run(() =>
      cart.subscribe(() => {
        throw new Error('the subscriber failed')
      }),
    )
    const seen: string[] = []
    ben.run(() => cart.subscribe(() => seen.push(who())))
    ben.run(() => cart.patch({ count: 1 }))
    expect(seen).toEqual(['ben'])
    expect(error.mock.calls).toEqual([[expect.stringMatching(/^\[pyreon\]/i), new Error('the subscriber failed')]])
    expect(() => anna.run(() => cart.patch({ count: 2 }))).toThrow('the subscriber failed')
    error.mockRestore()
    await Promise.all([anna.end(), ben.end()])
  })

  it('a listener of startup runs in no request, and can refuse an action or a patch', async () => {
    const seen: string[] = []
    const refuse = (what: string) => () => {
      seen.push(`${what} in ${who()}`)
      throw new Error(`${what} refused`)
    }
    const [actions, writes] = [startupStore(), startupStore()]
    actions.onAction(refuse('action'))
    writes.subscribe(refuse('patch'))
    const anna = await visit('anna')
    anna.run(() => {
      expect(() => actions.store.add()).toThrow('action refused')
      expect(() => writes.patch({ count: 1 })).toThrow('patch refused')
      seen.push(`then ${who()}`)
    })
    expect(actions.store.count.peek()).toBe(0)
    expect(seen).toEqual(['action in nobody', 'patch in nobody', 'then anna'])
    await anna.end()
  })

  it('two pages open in one request: a listener refuses the action or the patch of each, also one that the other page gave', async () => {
    const Page = createContext('no page')
    const seen: string[] = []
    const refuse = (what: string) => () => {
      seen.push(`${what} in ${who()}, ${useContext(Page)}`)
      throw new Error(`${what} refused`)
    }
    /** A page that stays open until `end()`; `run` runs a function in a component of it. */
    const open = (name: string) => {
      let end!: () => void
      let run!: <T>(fn: () => T) => T
      const wait = new Promise<null>((resolve) => (end = () => resolve(null)))
      const Open = () => {
        provide(Page, name)
        run = AsyncLocalStorage.snapshot()

        return h((() => wait) as unknown as ComponentFn, null)
      }
      const html = renderToString(h(Open, null))

      return { run, end: () => (end(), html) }
    }
    const [startup, given] = [startupStore(), startupStore()]
    startup.onAction(refuse('action'))
    startup.subscribe(refuse('patch'))
    const anna = await visit('anna')
    const [page, mail] = anna.run(() => [open('page'), open('mail')])
    page!.run(() => given.onAction(refuse('action of the page')))
    mail!.run(() => given.subscribe(refuse('patch of the mail')))
    for (const { run } of [page!, mail!]) {
      expect(() => run(() => startup.store.add())).toThrow('action refused')
      expect(() => run(() => startup.patch({ count: startup.store.count.peek() + 1 }))).toThrow('patch refused')
      expect(() => run(() => given.store.add())).toThrow('action of the page refused')
      expect(() => run(() => given.patch({ count: given.store.count.peek() + 1 }))).toThrow('patch of the mail refused')
      expect(seen.splice(0)).toEqual([
        'action in nobody, no page',
        'patch in nobody, no page',
        'action of the page in anna, page',
        'patch of the mail in anna, mail',
      ])
    }
    await Promise.all([page!.end(), mail!.end()])
    await anna.end()
  })

  it('and so do onAction() and the callbacks it registers', async () => {
    const cart = startupStore()
    const seen: string[] = []
    const [anna, ben] = [await visit('anna'), await visit('ben')]
    const stop = anna.run(() =>
      cart.onAction(({ name, after, onError }) => {
        seen.push(`${name} ${who()}`)
        after(() => seen.push(`after ${who()}`))
        onError(() => seen.push(`onError ${who()}`))
      }),
    )
    ben.run(() => cart.store.add())
    expect(() => ben.run(() => cart.store.fail())).toThrow('the action failed')
    expect(seen).toEqual(['add anna', 'after anna', 'fail anna', 'onError anna'])
    ben.run(stop)
    ben.run(() => cart.store.add())
    expect(seen).toHaveLength(4)
    await Promise.all([anna.end(), ben.end()])
  })
})
