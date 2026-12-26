/** `resetScope('user')` and what the hooks keep: secrets, records, picked files, the last crash. */
import { effectScope, resetScope } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFilePicker, pickedFileFor } from '../file-picker'
import { useCrashReporter } from '../useCrashReporter'
import { useDatabase } from '../useDatabase'
import { useSecureStorage } from '../useSecureStorage'

const row = (id: string) => ({ id, fields: { text: id } })
/** What an earlier page of this browser, with Pyreon or without it, left behind. */
const leftBy = (collection: string, id: string): void => localStorage.setItem(`pyreon:db:${collection}`, JSON.stringify([row(id)]))

afterEach(async () => {
  vi.restoreAllMocks()
  await resetScope('test')
  localStorage.clear()
})

describe('useSecureStorage', () => {
  it('forgets every secret', async () => {
    useSecureStorage().write('token', 'ada')
    await resetScope('user')
    expect(useSecureStorage().contains('token')).toBe(false)
  })
})

describe('a handle of a component', () => {
  const inComponent = <T,>(hook: () => T): T => effectScope().runInScope(hook)

  it('stores nothing that arrives after its user signed out; one of the page goes on', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const secrets = inComponent(useSecureStorage)
    const db = inComponent(useDatabase)
    const pageSecrets = useSecureStorage()
    const pageDb = useDatabase()
    expect(secrets.write('token', 'ada')).toBe(true)
    db.insert('notes', row('ada'))
    await resetScope('user')
    expect(secrets.write('token', 'ada, late')).toBe(false)
    db.insert('notes', row('ada, late'))
    expect([pageSecrets.read('token'), pageDb.all('notes'), localStorage.getItem('pyreon:db:notes')]).toEqual([null, [], null])
    expect(warn).toHaveBeenCalledTimes(2)

    pageSecrets.write('token', 'bob')
    pageDb.insert('notes', row('bob'))
    expect(db.delete('notes', 'bob')).toBe(false)
    expect([inComponent(useSecureStorage).read('token'), inComponent(useDatabase).count('notes')]).toEqual(['bob', 1])
  })
})

describe('useDatabase', () => {
  it('deletes the collections of the user, on disk too', async () => {
    const db = useDatabase()
    db.insert('notes', row('ada'))
    await resetScope('user')
    expect(db.all('notes')).toEqual([])
    expect(JSON.stringify(localStorage)).not.toContain('ada')
  })

  it('keeps a collection marked perUser: false', async () => {
    const db = useDatabase({ perUser: false })
    db.insert('cities', row('Brno'))
    await resetScope('user')
    expect(db.count('cities')).toBe(1)
  })

  it('deletes them from memory where storage is blocked, except those marked', async () => {
    vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('blocked')
    })
    useDatabase().insert('notes', row('ada'))
    useDatabase({ perUser: false }).insert('cities', row('Brno'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(useDatabase().count('notes')).toBe(1)
    await expect(resetScope('user')).rejects.toThrow('1 of the resets failed') // What lies elsewhere is not known.
    expect(useDatabase().count('notes')).toBe(0)
    expect(useDatabase({ perUser: false }).count('cities')).toBe(1)
  })

  it('takes over what lay there before, and does not read what a signed-out user left', async () => {
    leftBy('notes', 'ada')
    expect(useDatabase().count('notes')).toBe(1)
    await resetScope('user')
    expect(localStorage.getItem('pyreon:db:notes')).toBeNull()

    leftBy('drafts', 'bob')
    await resetScope('user')
    expect(useDatabase().count('drafts')).toBe(0)
  })

  it('writes nothing after another tab signed the user out', async () => {
    const db = useDatabase()
    db.insert('notes', row('ada'))
    await resetScope('user')
    localStorage.setItem('pyreon:reset', 'another tab')
    db.insert('notes', row('late'))
    useDatabase({ perUser: false }).insert('cities', row('Brno'))
    expect(localStorage.getItem('pyreon:db:notes')).toBeNull()
    expect(localStorage.getItem('pyreon:db:cities')).toContain('Brno')
  })
})

describe('picked files', () => {
  it('are revoked and forgotten', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const file = new File(['scan'], 'passport.jpg')
    const pick = createFilePicker((input) => {
      Object.defineProperty(input, 'files', { value: [file] })
      input.click = () => void input.dispatchEvent(new Event('change'))
    })
    const uri = (await pick())!
    expect(pickedFileFor(uri)).toBe(file)
    await resetScope('user')
    expect(pickedFileFor(uri)).toBeUndefined()
    expect(revoke).toHaveBeenCalledWith(uri)
  })
})

describe('useCrashReporter', () => {
  it('forgets them also when the app kept only a part of it', async () => {
    const { breadcrumb, recordError } = (() => useCrashReporter())()
    breadcrumb('opened Ada')
    await new Promise((r) => setTimeout(r))
    globalThis.gc!()
    await resetScope('user')
    recordError('Bob could not save')
    expect(localStorage.getItem('pyreon.crash.last')).not.toContain('Ada')
  })

  it('forgets the last crash, in memory and on disk, and the breadcrumbs of the next', async () => {
    useCrashReporter().recordError('Ada could not save')
    await resetScope('user') // Nothing on the page read it.
    expect(localStorage.getItem('pyreon.crash.last')).toBeNull()

    useCrashReporter().recordError('Ada could not save')
    const crash = useCrashReporter()
    crash.start()
    expect(crash.hadCrash()).toBe(true)
    crash.breadcrumb('opened Ada')
    await resetScope('user')
    expect([crash.hadCrash(), crash.lastCrash(), localStorage.getItem('pyreon.crash.last')]).toEqual([false, '', null])
    crash.recordError('Bob could not save')
    expect(localStorage.getItem('pyreon.crash.last')).not.toContain('Ada')
  })
})
