/**
 * Stores, storage and queries at one sign-out, each with a hand in the
 * others: a store field that lives in storage, a mutation that writes a store.
 * The result must not depend on which package an app imports first, so two
 * test files run this, one per order.
 */
import { h, onMount, onUnmount, UserScope } from '@pyreon/core'
import { effectScope, registerReset, resetScope, resetSignal, signal } from '@pyreon/reactivity'
import { _bindText, mount } from '@pyreon/runtime-dom'
import type { useStorage as UseStorage } from '@pyreon/storage'
import type { defineStore as DefineStore } from '@pyreon/store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as Query from '../index'

interface Packages {
  useStorage: typeof UseStorage
  defineStore: typeof DefineStore
  query: Pick<typeof Query, 'QueryClient' | 'QueryClientProvider' | 'useMutation'>
}

const wait = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export function together(order: string, { useStorage, defineStore, query }: Packages): void {
  describe(`one sign-out for stores, storage and queries (${order})`, () => {
    afterEach(async () => {
      vi.restoreAllMocks()
      await resetScope('test')
      localStorage.clear()
    })

    it('a store field that lives in storage goes back to its default, not to what lay on disk', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const useCart = defineStore('together-cart', () => ({ items: useStorage('cart', ''), open: signal(false) }))
      localStorage.setItem('cart', '"of Ada"') // From an earlier page.
      const adas = useCart()
      expect(adas.store.items()).toBe('of Ada')
      adas.store.open.set(true)
      await resetScope('user')
      expect([adas.store.items(), localStorage.getItem('cart')]).toEqual(['', null])

      const bobs = useCart()
      expect([bobs.store.items(), bobs.store.open()]).toEqual(['', false])
      bobs.store.items.set('of Bob')
      adas.store.items.set('of Ada, late')
      adas.patch({ items: 'of Ada, later' })
      expect([useCart().store.items(), localStorage.getItem('cart')]).toEqual(['of Bob', '"of Bob"'])
    })

    it('a storage signal of the page, exposed by a store, goes on for the next user', async () => {
      const token = useStorage('token', '')
      const useAuth = defineStore('together-auth', () => ({ token }))
      useAuth().store.token.set('of Ada')
      await resetScope('user')
      expect([token(), localStorage.getItem('token')]).toEqual(['', null])
      useAuth().store.token.set('of Bob')
      expect([token(), localStorage.getItem('token')]).toEqual(['of Bob', '"of Bob"'])
      token.set('of Bob, again')
      expect(useAuth().store.token()).toBe('of Bob, again')
      // What a compiled template reads.
      const text = document.createTextNode('')
      _bindText(token, text)()
      expect(text.data).toBe('of Bob, again')
    })

    it('a storage signal that a store for every user exposes is cleared, with nothing written for the next one', async () => {
      const draft = useStorage('draft', '', { writeDebounceMs: 5 })
      const useShell = defineStore('together-shell', () => ({ draft, wide: signal(false) }), { perUser: false })
      useShell().store.wide.set(true)
      draft.set('of Ada')
      await resetScope('user')
      await wait(20)
      expect([useShell().store.wide(), draft(), localStorage.getItem('draft')]).toEqual([true, '', null])
    })

    it.each(['typed just before', 'saved in its unmount hook'])('a draft of a page, %s: the late write stores nothing for the next user', async (how) => {
      const user = signal('Ada')
      let draft!: ReturnType<typeof UseStorage<string>>
      const Editor = () => {
        const mine = user.peek()
        draft = useStorage('page-draft', '', { writeDebounceMs: 5 })
        const wide = useStorage('page-wide', '', { writeDebounceMs: 5, perUser: false })
        const keep = (): void => {
          draft.set(`of ${mine}`)
          wide.set('yes')
        }
        if (how === 'typed just before') onMount(keep)
        else onUnmount(keep)

        return h('p', null, () => draft())
      }
      const el = document.createElement('div')
      const unmount = mount(h(UserScope, null, () => (user() ? h(Editor, null) : null)), el)
      const undo = registerReset(() => user.set(''))
      await resetScope('user')
      undo()
      await wait(20)
      expect([localStorage.getItem('page-draft'), localStorage.getItem('page-wide')]).toEqual([null, '"yes"'])
      user.set('Bob')
      expect(el.textContent).toBe(how === 'typed just before' ? 'of Bob' : '')
      draft.set('of Bob')
      await wait(20)
      expect(localStorage.getItem('page-draft')).toBe('"of Bob"')
      unmount()
    })

    it('a request whose abort fails it at once writes nothing back anywhere', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const useName = defineStore('together-name', () => ({ saved: useStorage('name', ''), shown: signal('') }))
      const client = new query.QueryClient()
      const component = effectScope()
      const name = component.runInScope(() => useStorage('name', ''))
      let save!: Query.UseMutationResult<string, Error, string>
      const View = () => {
        save = query.useMutation<string, Error, string>({
          // What `fetch` does: the abort rejects in a microtask.
          mutationFn: () =>
            new Promise((_, reject) => {
              const ends = resetSignal()
              ends.addEventListener('abort', () => queueMicrotask(() => reject(ends.reason)))
            }),
          onMutate: () => void client.setQueryData(['name'], 'Ada'),
          onError: () => {
            client.setQueryData(['name'], 'Ada')
            useName().store.saved.set('Ada')
          },
        })

        return h('p', null, () => save.status())
      }
      const el = document.createElement('div')
      const unmount = mount(h(query.QueryClientProvider, { client }, h(View, null)), el)
      name.set('Ada')
      useName().store.shown.set('Ada')
      const saving = save.mutateAsync('Ada').catch((err: Error) => {
        useName().store.shown.set('Ada')
        name.set('Ada')

        return err.name
      })
      await wait()
      await resetScope('user')
      expect(await saving).toBe('AbortError')
      await wait(5)
      expect(client.getQueryCache().getAll()).toEqual([])
      expect([useName().store.saved(), useName().store.shown(), localStorage.getItem('name')]).toEqual(['', '', null])
      expect(JSON.stringify({ ...localStorage })).not.toContain('Ada')
      expect(el.textContent).toBe('idle')
      unmount()
      component.dispose()
    })
  })
}
