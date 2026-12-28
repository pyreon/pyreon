/** `resetScope()` and the stores: what the user left in them goes, and a late answer cannot bring it back. */
import { resetScope } from '@pyreon/reactivity'
import { _resetBeforeStart } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, defineSchemaStore, defineStore, effect, hydrateStores, resetAllStores, signal } from '../index'

afterEach(() => {
  resetAllStores()
  vi.restoreAllMocks()
})

const useCart = defineStore('scope-cart', () => {
  const items = signal<string[]>([])
  const count = computed(() => items().length)
  const load = async (answer: Promise<string[]>): Promise<void> => {
    items.set(await answer)
  }

  return { items, count, load }
})

describe("resetScope('user') and stores", () => {
  it('ends every store: the next use starts from setup()', async () => {
    useCart().store.items.set(['a book of Ada'])
    const before = useCart()
    await resetScope('user')
    expect(useCart()).not.toBe(before)
    expect(useCart().store.items()).toEqual([])
    expect(useCart().store.count()).toBe(0)
  })

  it('drops an answer that arrives after it, in the old store and in the new one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const old = useCart()
    let answer!: (items: string[]) => void
    const loading = old.store.load(new Promise((r) => (answer = r)))
    await resetScope('user')
    answer(['a book of Ada'])
    await loading
    old.patch({ items: ['patched'] })
    old.store.items.update((items) => [...items, 'updated'])
    expect(old.store.items()).toEqual([])
    expect(useCart().store.items()).toEqual([])
    expect(warn.mock.calls[0]![0]).toContain('was written to after its user signed out')
  })

  it('a computed over a signal the store keeps to itself: a part of the page that stays is told, by name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const useProfile = defineStore('scope-private', () => {
      const name = signal('')

      return { greeting: computed(() => `Hello ${name()}`), rename: (to: string) => name.set(to) }
    })
    useProfile().store.rename('Ada')
    const shown: string[] = []
    const { greeting } = useProfile().store
    const shell = effect(() => void shown.push(greeting()))
    await resetScope('user')
    expect(warn.mock.calls.flat().join()).toMatch(/The store "scope-private".*greeting.*<UserScope>/)
    expect(useProfile().store.greeting()).toBe('Hello ')
    shell.dispose()
  })

  it('stops the effects of a store, which would go on working for the old user', async () => {
    const online = signal(0)
    const seen: string[] = []
    const useSync = defineStore('scope-sync', () => {
      const token = signal('')
      effect(() => void seen.push(`${online()}:${token()}`))

      return { token }
    })
    useSync().store.token.set('ada')
    await resetScope('user')
    seen.length = 0
    online.set(1)
    expect(seen).toEqual([])
  })

  it('keeps a store marked perUser: false, for defineStore and defineSchemaStore', async () => {
    const useTheme = defineStore('scope-theme', () => ({ mode: signal('light') }), { perUser: false })
    const usePrefs = defineSchemaStore('scope-prefs', {
      schema: { '~standard': { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) } } as never,
      initial: { dense: false } as never,
      perUser: false,
    }) as unknown as () => { store: { dense: { (): boolean; set(v: boolean): void } } }
    useTheme().store.mode.set('dark')
    usePrefs().store.dense.set(true)
    await resetScope('user')
    expect(useTheme().store.mode()).toBe('dark')
    expect(usePrefs().store.dense()).toBe(true)
  })

  it('works on with a signal made outside setup(), and leaves one of a store that stays alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const user = signal('')
    const useAuth = defineStore('scope-auth', () => ({ user }))
    const useTheme = defineStore('scope-shared', () => ({ mode: signal('light') }), { perUser: false })
    const useSettings = defineStore('scope-settings', () => ({ theme: useTheme().store.mode }))
    useAuth().store.user.set('Ada')
    useSettings().store.theme.set('dark')
    await resetScope('user')
    expect(user()).toBe('')
    expect(useTheme().store.mode()).toBe('dark')
    useTheme().store.mode.set('dim')
    expect(useSettings().store.theme()).toBe('dim')
    useAuth().store.user.set('Bob')
    expect(user()).toBe('Bob')
    user.set('Bobby')
    expect(useAuth().store.user()).toBe('Bobby')
  })

  it('ends a schema store', async () => {
    const useProfile = defineSchemaStore('scope-profile', {
      schema: { '~standard': { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) } } as never,
      initial: { name: '' } as never,
    }) as unknown as () => { store: { name: { (): string; set(v: string): void } } }
    useProfile().store.name.set('Ada')
    await resetScope('user')
    expect(useProfile().store.name()).toBe('')
  })

  it('forgets the server state of a store that was not made yet', async () => {
    hydrateStores({ 'scope-late': { name: 'Ada' } })
    await resetScope('user')
    const useLate = defineStore('scope-late', () => ({ name: signal('nobody') }))
    expect(useLate().store.name()).toBe('nobody')
  })
})

it('a page that starts after a sign-out keeps the state the server wrote into it', async () => {
  hydrateStores({ 'scope-boot': { name: 'Bob' } })
  await _resetBeforeStart()
  const useBoot = defineStore('scope-boot', () => ({ name: signal('nobody') }))
  expect(useBoot().store.name()).toBe('Bob')
})

describe("resetScope('test') and stores", () => {
  it('ends the stores marked perUser: false too', async () => {
    const useTheme = defineStore('scope-theme', () => ({ mode: signal('light') }), { perUser: false })
    useTheme().store.mode.set('dark')
    await resetScope('test')
    expect(useTheme().store.mode()).toBe('light')
  })
})
