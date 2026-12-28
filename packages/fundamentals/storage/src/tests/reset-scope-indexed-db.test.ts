/** `resetScope()` and `useIndexedDB`: deleted by its note, and nothing on its way brings it back. */
// happy-dom's IndexedDB never answers: use a real one in memory.
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { effectScope, resetScope } from '@pyreon/reactivity'
import { _holdsUntil } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useIndexedDB } from '../index'
import { _resetDBCache, _resetRegistry } from '../internal'
import { signedOutElsewhereDuring } from './fixtures/other-tab'

const before = globalThis.indexedDB

/** A page load: what is in memory is gone, what is on disk stays. */
const nextPage = (): void => {
  _resetRegistry()
  _resetDBCache()
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  localStorage.clear()
  nextPage()
})

afterEach(() => {
  globalThis.indexedDB = before
  localStorage.clear()
  nextPage()
})

const open = (name: string, options = {}) => useIndexedDB(name, '', { debounceMs: 5, ...options })

/** What lies in the database, read without the hook. */
const onDisk = (): Promise<unknown[]> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open('pyreon-storage')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const all = db.transaction('kv').objectStore('kv').getAll()
      all.onsuccess = () => {
        db.close()
        resolve(all.result)
      }
    }
  })

async function store(name: string, value: string, options = {}): Promise<void> {
  const held = open(name, options)
  await held.whenReady()
  held.set(value)
  await held.flush()
}

describe('useIndexedDB and resetScope()', () => {
  it('forgets the value of the user and goes on storing for the next one', async () => {
    await store('draft', 'of Ada')
    const draft = open('draft')
    expect(await onDisk()).toEqual(['"of Ada"'])
    await resetScope('user')
    expect(draft()).toBe('')
    expect(await onDisk()).toEqual([])
    draft.set('of Bob')
    await draft.flush()
    nextPage()
    const again = open('draft')
    await again.whenReady()
    expect(again()).toBe('of Bob')
  })

  it('deletes what an earlier page stored, and keeps perUser: false', async () => {
    await store('draft', 'of Ada')
    await store('theme', 'dark', { perUser: false })
    nextPage()
    await resetScope('user')
    expect(await onDisk()).toEqual(['"dark"'])
  })

  it('a debounced write of the old user never lands', async () => {
    const draft = open('draft')
    await draft.whenReady()
    draft.set('of Ada')
    await resetScope('user')
    await new Promise((r) => setTimeout(r, 20))
    await draft.flush()
    expect(await onDisk()).toEqual([])
  })

  it('a page that leaves with a write waiting: what was typed and what it saves as it leaves is not stored, perUser: false is', async () => {
    const page = effectScope()
    const [typed, saved, wide] = page.runInScope(() => [open('typed'), open('saved'), open('wide', { perUser: false })])
    await wide!.whenReady()
    typed!.set('of Ada')
    wide!.set('yes')
    const gone = _holdsUntil(() => {
      saved!.set('of Ada')
      page.dispose()
      gone()
    }, 'page')
    await resetScope('user')
    await new Promise((r) => setTimeout(r, 20))
    await typed!.flush()
    expect(await onDisk()).toEqual(['"yes"'])
    expect(Object.keys({ ...localStorage }).filter((name) => name.includes('typed'))).toEqual([])
  })

  it.each(['a component', 'the module'])('a write of %s that waits for the database to open is not stored after the sign-out', async (where) => {
    let answer!: () => void
    const { open: opens } = IDBFactory.prototype
    const held = vi.spyOn(IDBFactory.prototype, 'open').mockImplementationOnce(function (this: IDBFactory, ...args) {
      const request = opens.apply(this, args)
      let use: ((event: Event) => void) | null = null
      // The app hears of it when the test says so.
      Object.defineProperty(request, 'onsuccess', {
        set: (fn) => {
          use = fn
        },
      })
      request.addEventListener('success', (event) => (answer = () => use?.(event)))

      return request
    })
    const component = effectScope()
    const draft = where === 'the module' ? open('draft') : component.runInScope(() => open('draft'))
    await vi.waitFor(() => expect(answer).toBeDefined())
    draft.set('of Ada')
    const written = draft.flush()
    component.dispose()
    await resetScope('user')
    answer()
    await written
    expect(await onDisk()).toEqual([])
    held.mockRestore()
  })

  it('a read on its way does not bring the value back', async () => {
    await store('draft', 'of Ada')
    nextPage()
    const draft = open('draft')
    await resetScope('user')
    await draft.whenReady()
    expect(draft()).toBe('')
  })

  it('does not read what lies there without a note once somebody signed out', async () => {
    await store('draft', 'of Ada')
    nextPage()
    localStorage.clear() // As 0.59 left it: a value, no note.
    await resetScope('user')
    const draft = open('draft')
    await draft.whenReady()
    expect(draft()).toBe('')
    expect(await onDisk()).toEqual([])
  })

  it('what lies there is deleted when another tab signs the user out during a write', async () => {
    await store('draft', 'first')
    localStorage.removeItem('pyreon:user-data:["db","pyreon-storage","kv","draft"]')
    await signedOutElsewhereDuring(() => store('draft', 'second'))
    await vi.waitFor(async () => expect(await onDisk()).toEqual([]))
  })

  it('a value of an earlier user that cannot be deleted keeps its note, so nobody reads it', async () => {
    const note = 'pyreon:user-data:["db","pyreon-storage","kv","draft"]'
    await store('draft', 'of Ada')
    localStorage.setItem(note, 'an earlier sign-out')
    nextPage()
    const { delete: remove } = IDBObjectStore.prototype
    const failed = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(function (this: IDBObjectStore, key) {
      const request = remove.call(this, key)
      this.transaction.abort()

      return request
    })
    const onError = vi.fn()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const draft = open('draft', { onError })
    await draft.whenReady()
    expect([draft(), await onDisk(), localStorage.getItem(note)]).toEqual(['', ['"of Ada"'], 'an earlier sign-out'])
    expect(onError).toHaveBeenCalledTimes(1)
    failed.mockRestore()
    nextPage()
    const again = open('draft')
    await again.whenReady()
    expect([again(), await onDisk(), localStorage.getItem(note)]).toEqual(['', [], null])
    vi.restoreAllMocks()
  })

  it('a tab whose user was signed out in another tab stores nothing any more', async () => {
    await store('draft', 'of Ada')
    localStorage.setItem('pyreon:reset', 'another tab, just now')
    await store('draft', 'of Ada, late')
    expect(await onDisk()).toEqual(['"of Ada"'])
  })
})
