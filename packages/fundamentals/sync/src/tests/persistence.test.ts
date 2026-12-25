// @vitest-environment node
/**
 * `persistViaIndexedDB` against fake-indexeddb: load and store, compaction,
 * two tabs on one database, another tab deleting it, dispose (before, during
 * and after the load), a failed open, and the listeners and connection it
 * releases. Data compatibility with y-indexeddb, both ways, is in
 * `persistence-compat.test.ts`; real IndexedDB is in
 * `persistence.browser.test.ts`.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createYjsDoc, type YjsCrdtDoc } from '../crdt/yjs-adapter'
import { persistViaIndexedDB, type YjsPersistence } from '../crdt/yjs-persistence'

let seq = 0
const freshName = (): string => `persist-${++seq}`

const open: { persist: YjsPersistence; doc: YjsCrdtDoc }[] = []

function persisted(name: string): { persist: YjsPersistence; doc: YjsCrdtDoc } {
  const doc = createYjsDoc()
  const persist = persistViaIndexedDB(doc, name)
  const entry = { persist, doc }
  open.push(entry)

  return entry
}

afterEach(async () => {
  for (const { persist, doc } of open.splice(0)) {
    await persist.dispose()
    doc.dispose()
  }
})

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
}

/** Wait for IndexedDB requests queued so far to settle. */
const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))

function rawOpen(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** How many update entries the database holds. */
async function entries(name: string): Promise<number> {
  const db = await rawOpen(name)
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('updates').objectStore('updates').count()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

const map = (doc: YjsCrdtDoc) => doc.yDoc.getMap<unknown>('m')

describe('persistViaIndexedDB: load and store', () => {
  it('stores edits and loads them into a new doc before whenSynced resolves', async () => {
    const name = freshName()
    const a = persisted(name)
    await expect(a.persist.whenSynced).resolves.toBeUndefined()
    map(a.doc).set('title', 'Roadmap')
    map(a.doc).set('n', 3)
    await settle()

    const b = persisted(name)
    await b.persist.whenSynced
    expect(map(b.doc).get('title')).toBe('Roadmap')
    expect(map(b.doc).get('n')).toBe(3)
  })

  it('creates the y-indexeddb layout: version 1, an auto-increment `updates` store and `custom`', async () => {
    const name = freshName()
    await persisted(name).persist.whenSynced
    const db = await rawOpen(name)
    try {
      expect(db.version).toBe(1)
      expect([...db.objectStoreNames].sort()).toEqual(['custom', 'updates'])
      const store = db.transaction('updates').objectStore('updates')
      expect(store.autoIncrement).toBe(true)
      expect(store.keyPath).toBeNull()
    } finally {
      db.close()
    }
  })

  it('keeps an edit made before the load finished', async () => {
    const name = freshName()
    const a = persisted(name)
    await a.persist.whenSynced
    map(a.doc).set('stored', 1)
    await settle()

    const b = persisted(name)
    // Before `whenSynced`: covered by the load's merged-state write.
    map(b.doc).set('early', 2)
    await b.persist.whenSynced
    // Right after it resolves: appended.
    map(b.doc).set('late', 3)
    await settle()

    const c = persisted(name)
    await c.persist.whenSynced
    expect(map(c.doc).toJSON()).toEqual({ stored: 1, early: 2, late: 3 })
  })

  it('does not write back the updates it loads', async () => {
    const name = freshName()
    const a = persisted(name)
    await a.persist.whenSynced
    map(a.doc).set('x', 1)
    await settle()
    const before = await entries(name)

    const b = persisted(name)
    await b.persist.whenSynced
    await settle()
    // The load adds exactly one merged-state entry; the applied updates are not appended.
    expect(await entries(name)).toBe(before + 1)
  })
})

describe('persistViaIndexedDB: compaction', () => {
  it('keeps every entry up to 500', async () => {
    const name = freshName()
    const { persist, doc } = persisted(name)
    await persist.whenSynced
    for (let i = 0; i < 499; i++) {
      map(doc).set(`k${i}`, i)
    }
    await settle(1200)
    expect(await entries(name)).toBe(500)
  })

  it('merges past 500 entries into one, after the burst settles', async () => {
    const name = freshName()
    const { persist, doc } = persisted(name)
    await persist.whenSynced
    for (let i = 0; i < 500; i++) {
      map(doc).set(`k${i}`, i)
    }
    await settle()
    expect(await entries(name)).toBe(501)
    await settle(1200)
    expect(await entries(name)).toBe(1)

    const b = persisted(name)
    await b.persist.whenSynced
    expect(map(b.doc).size).toBe(500)
    expect(map(b.doc).get('k499')).toBe(499)
  })

  it('merges at load when the store already holds more than 500 entries', async () => {
    const name = freshName()
    const a = persisted(name)
    await a.persist.whenSynced
    for (let i = 0; i < 520; i++) {
      map(a.doc).set(`k${i}`, i)
    }
    await settle()
    // Closed before the delayed merge runs.
    await a.persist.dispose()
    expect(await entries(name)).toBe(521)

    const b = persisted(name)
    await b.persist.whenSynced
    expect(await entries(name)).toBe(1)
    expect(map(b.doc).size).toBe(520)
  })
})

describe('persistViaIndexedDB: two tabs on one database', () => {
  it('keeps both tabs\' edits', async () => {
    const name = freshName()
    const a = persisted(name)
    const b = persisted(name)
    await Promise.all([a.persist.whenSynced, b.persist.whenSynced])
    for (let i = 0; i < 20; i++) {
      map(i % 2 === 0 ? a.doc : b.doc).set(`k${i}`, i)
    }
    await settle()

    const c = persisted(name)
    await c.persist.whenSynced
    expect(map(c.doc).size).toBe(20)
  })

  it('a merge that takes in another tab\'s update leaves one entry', async () => {
    const name = freshName()
    const a = persisted(name)
    const b = persisted(name)
    await Promise.all([a.persist.whenSynced, b.persist.whenSynced])
    map(b.doc).set('fromB', 1)
    for (let i = 0; i < 500; i++) {
      map(a.doc).set(`a${i}`, i)
    }
    await settle(1300)
    // Applying B's update to A's doc must not store it a second time.
    expect(await entries(name)).toBe(1)
    expect(map(a.doc).get('fromB')).toBe(1)
  })

  it('a merge in one tab keeps an update the other tab appends meanwhile', async () => {
    const name = freshName()
    const a = persisted(name)
    const b = persisted(name)
    await Promise.all([a.persist.whenSynced, b.persist.whenSynced])
    for (let i = 0; i < 510; i++) {
      map(a.doc).set(`a${i}`, i)
    }
    await settle()
    // Tab B appends while tab A's merge is pending, and again right as it runs.
    map(b.doc).set('fromB', 1)
    await settle(990)
    map(b.doc).set('fromB2', 2)
    await settle(400)

    const c = persisted(name)
    await c.persist.whenSynced
    expect(map(c.doc).get('fromB')).toBe(1)
    expect(map(c.doc).get('fromB2')).toBe(2)
    expect(map(c.doc).get('a509')).toBe(509)
  })

  it('another tab deleting the database is not blocked, and the next edit stores the whole doc again', async () => {
    const name = freshName()
    const a = persisted(name)
    await a.persist.whenSynced
    map(a.doc).set('before', 1)
    await settle()

    const blocked = vi.fn()
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name)
      request.onblocked = blocked
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
    expect(blocked).not.toHaveBeenCalled()

    map(a.doc).set('after', 2)
    await settle(60)
    const c = persisted(name)
    await c.persist.whenSynced
    expect(map(c.doc).toJSON()).toEqual({ before: 1, after: 2 })
  })
})

describe('persistViaIndexedDB: dispose', () => {
  it('stops storing edits and closes the connection', async () => {
    const name = freshName()
    const { persist, doc } = persisted(name)
    await persist.whenSynced
    const off = vi.spyOn(doc.yDoc, 'off')
    const close = vi.spyOn(IDBDatabase.prototype, 'close')
    try {
      await persist.dispose()
      expect(off).toHaveBeenCalledWith('update', expect.any(Function))
      expect(off).toHaveBeenCalledWith('destroy', expect.any(Function))
      expect(close).toHaveBeenCalledTimes(1)
    } finally {
      close.mockRestore()
    }
    const before = await entries(name)
    map(doc).set('ignored', 1)
    await settle()
    expect(await entries(name)).toBe(before)
  })

  it('reopens after dispose with everything stored before it', async () => {
    const name = freshName()
    const a = persisted(name)
    await a.persist.whenSynced
    map(a.doc).set('kept', 1)
    await settle()
    // Detached, as `onCleanup(persist.dispose)` calls it; twice is harmless.
    const { dispose } = a.persist
    await dispose()
    await dispose()

    const b = persisted(name)
    await b.persist.whenSynced
    expect(map(b.doc).get('kept')).toBe(1)
  })

  it('dispose during the initial load rejects whenSynced and stores nothing more', async () => {
    const name = freshName()
    const { persist, doc } = persisted(name)
    const close = vi.spyOn(IDBDatabase.prototype, 'close')
    try {
      await persist.dispose()
      await expect(persist.whenSynced).rejects.toThrow('[Pyreon] persistViaIndexedDB')
      await expect(persist.whenSynced).rejects.toThrow('disposed before the stored state was loaded')
      // The connection that opened after dispose was closed.
      expect(close).toHaveBeenCalled()
    } finally {
      close.mockRestore()
    }
    map(doc).set('late', 1)
    await settle()
  })

  it('destroying the Y.Doc ends the persistence', async () => {
    const name = freshName()
    const doc = createYjsDoc()
    const persist = persistViaIndexedDB(doc, name)
    await persist.whenSynced
    const close = vi.spyOn(IDBDatabase.prototype, 'close')
    try {
      doc.yDoc.destroy()
      expect(close).toHaveBeenCalledTimes(1)
    } finally {
      close.mockRestore()
    }
  })
})

describe('persistViaIndexedDB: connection lost mid-flight', () => {
  /** Run `action` once, right after the next readwrite transaction starts. */
  function onNextTransaction(action: (tx: IDBTransaction) => void): () => void {
    const real = IDBDatabase.prototype.transaction
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...args: Parameters<IDBDatabase['transaction']>
    ) {
      spy.mockRestore()
      const tx = real.apply(this, args)
      action(tx)

      return tx
    })

    return () => spy.mockRestore()
  }

  /** Abort the transaction of the next `add`, as a write past the quota does. */
  function abortNextAdd(): () => void {
    const real = IDBObjectStore.prototype.add
    const spy = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['add']>
    ) {
      spy.mockRestore()
      const request = real.apply(this, args)
      this.transaction.abort()

      return request
    })

    return () => spy.mockRestore()
  }

  it('dispose while the stored state is being read rejects whenSynced and closes the connection', async () => {
    const { persist } = persisted(freshName())
    const close = vi.spyOn(IDBDatabase.prototype, 'close')
    const restore = onNextTransaction(() => void persist.dispose())
    try {
      await expect(persist.whenSynced).rejects.toThrow('disposed before the stored state was loaded')
      expect(close).toHaveBeenCalled()
    } finally {
      restore()
      close.mockRestore()
    }
  })

  it('dispose while the stored state is being read leaves the doc and the database as they are', async () => {
    const name = freshName()
    const a = persisted(name)
    await a.persist.whenSynced
    map(a.doc).set('stored', 1)
    await settle()
    const before = await entries(name)

    const b = persisted(name)
    const restore = onNextTransaction(() => void b.persist.dispose())
    try {
      await expect(b.persist.whenSynced).rejects.toThrow('disposed before the stored state was loaded')
    } finally {
      restore()
    }
    expect(map(b.doc).toJSON()).toEqual({})
    expect(await entries(name)).toBe(before)
  })

  it('a database deleted while it is being read does not strand later edits', async () => {
    const name = freshName()
    const a = persisted(name)
    const deleted = new Promise<void>((resolve, reject) => {
      const restore = onNextTransaction(() => {
        restore()
        deleteDatabase(name).then(resolve, reject)
      })
    })
    await a.persist.whenSynced
    await deleted
    map(a.doc).set('after', 1)
    await settle(60)

    const b = persisted(name)
    await b.persist.whenSynced
    expect(map(b.doc).get('after')).toBe(1)
  })

  it('a database deleted before the read answers is made again by the next edit', async () => {
    const name = freshName()
    let deleted: Promise<void> | undefined
    const restore = onNextTransaction((tx) => {
      // These come first, so the other tab is heard while the read still waits.
      for (let i = 0; i < 50; i++) {
        tx.objectStore('updates').count()
      }
      deleted = deleteDatabase(name)
    })
    const a = persisted(name)
    await a.persist.whenSynced
    restore()
    await deleted
    expect((await indexedDB.databases()).map((db) => db.name)).not.toContain(name)
    map(a.doc).set('after', 1)
    await settle(60)

    const b = persisted(name)
    await b.persist.whenSynced
    expect(map(b.doc).get('after')).toBe(1)
  })

  it('every edit made while it connects again is stored', async () => {
    const name = freshName()
    const a = persisted(name)
    await a.persist.whenSynced
    await deleteDatabase(name)
    map(a.doc).set('one', 1)
    map(a.doc).set('two', 2)
    await settle(60)

    const b = persisted(name)
    await b.persist.whenSynced
    expect(map(b.doc).toJSON()).toEqual({ one: 1, two: 2 })
  })

  it('dispose while it connects again stores nothing and reports nothing', async () => {
    const name = freshName()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const a = persisted(name)
    await a.persist.whenSynced
    await deleteDatabase(name)
    map(a.doc).set('late', 1)
    await a.persist.dispose()
    await settle(60)
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
    expect(await entries(name)).toBe(0)
  })

  it('a merge that is due after the database was deleted does nothing', async () => {
    const name = freshName()
    const a = persisted(name)
    await a.persist.whenSynced
    for (let i = 0; i < 500; i++) {
      map(a.doc).set(`k${i}`, i)
    }
    await settle()
    await deleteDatabase(name)
    await settle(1200)
    expect((await indexedDB.databases()).map((db) => db.name)).not.toContain(name)
  })

  it('an update that could not be stored is not reported in production', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubEnv('NODE_ENV', 'production')
    const a = persisted(freshName())
    await a.persist.whenSynced
    const restore = abortNextAdd()
    try {
      map(a.doc).set('lost', 1)
      await settle()
      expect(error).not.toHaveBeenCalled()
    } finally {
      restore()
      vi.unstubAllEnvs()
      error.mockRestore()
    }
  })

  it('an update that could not be stored is reported and stored with the next edit', async () => {
    const name = freshName()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const a = persisted(name)
    await a.persist.whenSynced
    const restore = abortNextAdd()
    try {
      map(a.doc).set('lost', 1)
      await settle()
      expect(error).toHaveBeenCalledTimes(1)
      expect(String(error.mock.calls[0]?.[0])).toContain('[Pyreon] persistViaIndexedDB')
      map(a.doc).set('next', 2)
      await settle(60)
    } finally {
      restore()
      error.mockRestore()
    }

    const b = persisted(name)
    await b.persist.whenSynced
    expect(map(b.doc).toJSON()).toEqual({ lost: 1, next: 2 })
  })

  it('a failed first write rejects whenSynced', async () => {
    const restore = abortNextAdd()
    try {
      await expect(persisted(freshName()).persist.whenSynced).rejects.toThrow('could not load the stored state')
    } finally {
      restore()
    }
  })

  it('a failed merge is reported and keeps every entry', async () => {
    const name = freshName()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const a = persisted(name)
    await a.persist.whenSynced
    for (let i = 0; i < 500; i++) {
      map(a.doc).set(`k${i}`, i)
    }
    await settle()
    const restore = abortNextAdd()
    try {
      await settle(1200)
      expect(String(error.mock.calls[0]?.[0])).toContain('compaction failed')
      expect(await entries(name)).toBe(501)
    } finally {
      restore()
      error.mockRestore()
    }
  })

  it('a failed reconnect is reported once and stops persisting', async () => {
    const name = freshName()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const a = persisted(name)
    await a.persist.whenSynced
    // The replacement database lacks the stores, so the reconnect cannot read it.
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name, 2)
      request.onupgradeneeded = () => {
        request.result.deleteObjectStore('updates')
      }
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
      request.onerror = () => reject(request.error)
    })
    try {
      map(a.doc).set('x', 1)
      await settle()
      map(a.doc).set('y', 2)
      await settle()
      expect(error).toHaveBeenCalledTimes(1)
      expect(String(error.mock.calls[0]?.[0])).toContain('could not reopen IndexedDB')
    } finally {
      error.mockRestore()
    }
  })
})

describe('persistViaIndexedDB: IndexedDB unavailable', () => {
  it('a failed open rejects whenSynced with a [Pyreon] error and releases the doc', async () => {
    // A real failing open: the database exists at version 2, and the open is
    // forced to ask for version 1 (VersionError). Private mode and an
    // exhausted quota fail through the same `error` event.
    const name = freshName()
    const v2 = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 2)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    v2.close()
    const realOpen = indexedDB.open.bind(indexedDB)
    const openSpy = vi.spyOn(indexedDB, 'open').mockImplementation((n: string) => realOpen(n, 1))
    const doc = createYjsDoc()
    const off = vi.spyOn(doc.yDoc, 'off')
    try {
      const persist = persistViaIndexedDB(doc, name)
      await expect(persist.whenSynced).rejects.toThrow('[Pyreon] persistViaIndexedDB')
      await expect(persist.whenSynced).rejects.toThrow('could not open IndexedDB')
      expect(off).toHaveBeenCalledWith('update', expect.any(Function))
      // Edits after the failure try nothing.
      map(doc).set('x', 1)
      await settle()
      expect(openSpy).toHaveBeenCalledTimes(1)
    } finally {
      openSpy.mockRestore()
      doc.dispose()
    }
  })

  it('without IndexedDB, whenSynced rejects', async () => {
    const saved = globalThis.indexedDB
    Reflect.deleteProperty(globalThis, 'indexedDB')
    const doc = createYjsDoc()
    try {
      const persist = persistViaIndexedDB(doc, freshName())
      await expect(persist.whenSynced).rejects.toThrow('IndexedDB is not available')
    } finally {
      globalThis.indexedDB = saved
      doc.dispose()
    }
  })

  it('a failure nobody awaits is not an unhandled rejection', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const saved = globalThis.indexedDB
    Reflect.deleteProperty(globalThis, 'indexedDB')
    const doc = createYjsDoc()
    try {
      persistViaIndexedDB(doc, freshName())
      await settle()
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      globalThis.indexedDB = saved
      process.off('unhandledRejection', unhandled)
      doc.dispose()
    }
  })
})
