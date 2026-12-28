/**
 * `persistViaIndexedDB` against Chromium's own IndexedDB. The other persistence
 * specs run on fake-indexeddb, which models the API but not the engine:
 * transaction lifetime, `versionchange` between connections and the order in
 * which `close()` waits for pending writes are the browser's here.
 *
 * "Reload" is a destroyed doc plus a new one on the same database.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createYjsDoc, type YjsCrdtDoc } from '../crdt/yjs-adapter'
import { persistViaIndexedDB, type YjsPersistence } from '../crdt/yjs-persistence'

let dbName = ''
let seq = 0
const open: { persist: YjsPersistence; doc: YjsCrdtDoc }[] = []

async function persisted(): Promise<{ persist: YjsPersistence; doc: YjsCrdtDoc }> {
  const doc = createYjsDoc()
  const entry = { doc, persist: persistViaIndexedDB(doc, dbName) }
  open.push(entry)
  await entry.persist.whenSynced

  return entry
}

const deleteDatabase = (name: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error(`deleteDatabase("${name}") was blocked`))
  })

beforeEach(() => {
  dbName = `pyreon-sync-persistence-${Date.now()}-${++seq}`
})

afterEach(async () => {
  for (const { persist, doc } of open.splice(0)) {
    await persist.dispose()
    doc.dispose()
  }
  await deleteDatabase(dbName)
})

describe('persistViaIndexedDB in a real browser', () => {
  it('an edit made right before dispose survives the reload', async () => {
    const first = await persisted()
    first.doc.yDoc.getMap('m').set('title', 'hello')
    first.doc.yDoc.getText('t').insert(0, 'text')
    // No wait: close() must let the pending writes finish.
    await first.persist.dispose()
    first.doc.dispose()

    const second = await persisted()
    expect(second.doc.yDoc.getMap('m').get('title')).toBe('hello')
    expect(second.doc.yDoc.getText('t').toString()).toBe('text')
  })

  it('two connections to one database both keep their edits', async () => {
    const a = await persisted()
    const b = await persisted()
    a.doc.yDoc.getMap('m').set('a', 1)
    b.doc.yDoc.getMap('m').set('b', 2)
    await a.persist.dispose()
    await b.persist.dispose()

    const next = await persisted()
    expect(next.doc.yDoc.getMap('m').toJSON()).toEqual({ a: 1, b: 2 })
  })

  it('does not block another connection deleting the database, and stores the doc again on the next edit', async () => {
    const first = await persisted()
    first.doc.yDoc.getMap('m').set('kept', true)
    // Rejects if this module's open connection blocks it.
    await deleteDatabase(dbName)

    first.doc.yDoc.getMap('m').set('after', true)
    await expect
      .poll(async () => {
        const reader = await persisted()

        return reader.doc.yDoc.getMap('m').toJSON()
      })
      .toEqual({ kept: true, after: true })
  })
})
