/** `resetScope()` and the `asHook` singletons: what the user left goes, and a late answer cannot bring it back. */
import { effect, resetScope } from '@pyreon/reactivity'
import { _resetBeforeStart } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { arrayOf, destroy, identifier, isAlive, model, reference, resetAllHooks, resetHook } from '../index'

afterEach(() => {
  resetAllHooks()
  vi.restoreAllMocks()
})

const Address = model({ state: { city: '' } })
const Item = model({ state: { id: identifier(), title: '' } })

const Cart = model({
  state: { owner: '', items: arrayOf(Item), address: Address, chosen: reference(Item) },
})
  .volatile(() => ({ error: '' }))
  .actions((self) => ({
    async load(answer: Promise<string>) {
      self.owner.set(await answer)
    },
  }))

const schema = { '~standard': { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) } } as never

describe("resetScope('user') and asHook singletons", () => {
  const useCart = Cart.asHook('cart')

  const fill = () => {
    const cart = useCart()
    cart.owner.set('Ada')
    cart.items.set([Item.create({ id: 'b1', title: 'a book' })])
    cart.address().city.set('London')
    cart.chosen.set('b1')
    cart.error.set('Ada has no money')

    return cart
  }

  it('makes a new one for the next user', async () => {
    const ada = fill()
    await resetScope('user')
    const bob = useCart()
    expect(bob).not.toBe(ada)
    expect([bob.owner(), bob.items(), bob.address().city(), bob.chosen.id(), bob.error()]).toEqual(['', [], '', null, ''])
  })

  it('shows initial values where the old one is still on the page', async () => {
    const ada = fill()
    const address = ada.address()
    const seen: unknown[] = []
    const watcher = effect(
      () => void seen.push([ada.owner(), ada.items().length, address.city(), ada.chosen.id(), ada.error()].join('|')),
    )
    await resetScope('user')
    watcher.dispose()
    expect(seen).toEqual(['Ada|1|London|b1|Ada has no money', '|0|||'])
  })

  it('drops an answer that arrives after it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ada = fill()
    let answer!: (owner: string) => void
    const loading = ada.load(new Promise((r) => (answer = r)))
    await resetScope('user')
    answer('Ada, late')
    await loading
    ada.error.set('late')
    ada.chosen.setId('late')
    ada.address().city.set('late')
    expect([ada.owner(), ada.error(), ada.chosen.id(), ada.address().city(), useCart().owner()]).toEqual(['', '', null, '', ''])
    expect(warn.mock.calls.map(([text]) => text)).toContain(
      '[Pyreon] state-tree: owner.set() called on a destroyed model instance — ignored.',
    )
  })

  it('runs beforeDestroy, so a timer or a socket of the user ends', async () => {
    const close = vi.fn()
    const useFeed = model({ state: { open: true } })
      .lifecycle(() => ({ beforeDestroy: close }))
      .asHook('feed')
    const feed = useFeed()
    await resetScope('user')
    expect(close).toHaveBeenCalledTimes(1)
    expect(isAlive(feed)).toBe(false)
  })

  it('ends a schema model', async () => {
    const useProfile = model({ schema, initial: { name: '' } }).asHook('profile') as unknown as () => {
      name: { (): string; set(v: string): void }
    }
    const ada = useProfile()
    ada.name.set('Ada')
    await resetScope('user')
    expect(ada.name()).toBe('')
    expect(useProfile().name()).toBe('')
  })

  it("keeps one marked perUser: false, which resetScope('test') ends", async () => {
    const useTheme = model({ state: { mode: 'light' } }).asHook('theme', { perUser: false })
    useTheme().mode.set('dark')
    await resetScope('user')
    expect(useTheme().mode()).toBe('dark')
    await resetScope('test')
    expect(useTheme().mode()).toBe('light')
  })
})

it('before the app starts, one that a module filled stays: the page loaded after the sign-out', async () => {
  const useNews = model({ state: { headline: '' } }).asHook('news')
  const news = useNews()
  news.headline.set('of this page')
  await _resetBeforeStart()
  expect(useNews()).toBe(news)
  expect(news.headline()).toBe('of this page')
})

describe('destroy() and resetHook()', () => {
  it('drops a write to a destroyed instance', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const cart = Cart.create()
    destroy(cart)
    cart.owner.set('late')
    expect(cart.owner()).toBe('')
  })

  it('resetHook() destroys the instance it drops', () => {
    const useCart = Cart.asHook('gone')
    const cart = useCart()
    resetHook('gone')
    expect(isAlive(cart)).toBe(false)
  })
})
