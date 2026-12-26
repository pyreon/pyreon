/**
 * `persistViaIndexedDB` and a sign-out: the database of the user who leaves is
 * deleted, and no later edit of their document makes it again, whichever tab
 * signed them out. The databases are those of fake-indexeddb.
 */
import 'fake-indexeddb/auto'
import { resetScope } from '@pyreon/reactivity'
import { _noteName } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it } from 'vitest'
import { createYjsDoc, type YjsCrdtDoc } from '../crdt/yjs-adapter'
import { persistViaIndexedDB, type YjsPersistence } from '../crdt/yjs-persistence'

let seq = 0
const freshName = (): string => `reset-${++seq}`
const open: YjsPersistence[] = []

/** `doc` with something in it, stored in `name`. */
async function stored(name: string, doc = createYjsDoc()): Promise<YjsCrdtDoc> {
  const persist = persistViaIndexedDB(doc, name)
  open.push(persist)
  await persist.whenSynced
  edit(doc, 'first')
  await settle()

  return doc
}

const edit = (doc: YjsCrdtDoc, value: string): void => void doc.yDoc.getMap('notes').set('title', value)
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 40))

/** The databases of one name, with whatever a user adds to it. */
const databases = async (name: string): Promise<string[]> =>
  (await indexedDB.databases()).map((db) => db.name!).filter((db) => db.split('@')[0] === name)

const deleted = (name: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })

/** What `resetScope('user')` in another tab does to the disk. The tab of the test does not know of it. */
async function signOutInAnotherTab(name: string): Promise<void> {
  localStorage.removeItem(_noteName(['db', name]))
  localStorage.setItem('pyreon:reset', `${Date.now()}.another0`)
  await deleted(name)
}

afterEach(async () => {
  for (const persist of open.splice(0)) await persist.dispose()
  await resetScope('test')
  localStorage.clear()
})

describe('persistViaIndexedDB and a sign-out', () => {
  it('deletes the database, and an edit after it stores nothing', async () => {
    const name = freshName()
    const doc = await stored(name)
    expect(await databases(name)).toHaveLength(1)
    await resetScope('user')
    expect(await databases(name)).toEqual([])
    edit(doc, 'of the next user')
    await settle()
    expect(await databases(name)).toEqual([])
  })

  it('gives the next user a database of their own', async () => {
    const name = freshName()
    await stored(name)
    const [first] = await databases(name)
    await resetScope('user')
    const next = createYjsDoc()
    const persist = persistViaIndexedDB(next, name)
    open.push(persist)
    await persist.whenSynced
    expect(next.yDoc.getMap('notes').toJSON()).toEqual({})
    expect(await databases(name)).toEqual([expect.not.stringMatching(new RegExp(`^${first}$`))])
  })

  it('in another tab: an edit that still comes in does not bring the database back', async () => {
    const name = freshName()
    const doc = await stored(name)
    const [own] = await databases(name)
    await signOutInAnotherTab(own!)
    edit(doc, 'late')
    await settle()
    edit(doc, 'later')
    await settle()
    expect(await databases(name)).toEqual([])
  })

  it('in another tab whose app then empties localStorage: the same', async () => {
    const name = freshName()
    const doc = await stored(name)
    const [own] = await databases(name)
    await signOutInAnotherTab(own!)
    localStorage.clear()
    edit(doc, 'late')
    await settle()
    expect(await databases(name)).toEqual([])
  })

  it('a database that was deleted without a sign-out is made again, and the next sign-out finds it', async () => {
    const name = freshName()
    const doc = await stored(name)
    const [own] = await databases(name)
    await deleted(own!)
    edit(doc, 'after')
    await settle()
    expect(await databases(name)).toEqual([own])
    await resetScope('user')
    expect(await databases(name)).toEqual([])
  })

  it('a document with perUser: false stays, and is stored again after another tab deleted its database', async () => {
    const name = freshName()
    const doc = await stored(name, createYjsDoc(undefined, { perUser: false }))
    await resetScope('user')
    expect(await databases(name)).toEqual([name])
    await signOutInAnotherTab(name)
    edit(doc, 'after')
    await settle()
    expect(await databases(name)).toEqual([name])
  })
})
