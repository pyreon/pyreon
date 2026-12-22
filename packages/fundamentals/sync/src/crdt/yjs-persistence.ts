import * as Y from 'yjs'
import type { YjsCrdtDoc } from './yjs-adapter'

export interface YjsPersistence {
  /**
   * Resolves once the doc has loaded any state persisted in IndexedDB. Await
   * this BEFORE creating `syncedSignal`s, so create-if-missing sees the
   * persisted value rather than racing a fresh seed against the async load.
   * Rejects with a `[Pyreon]` error when IndexedDB cannot be opened (no
   * IndexedDB, private mode, quota) or when `destroy()` runs before the load.
   */
  whenSynced: Promise<void>
  /** Stop persisting and close the IndexedDB connection. */
  destroy(): Promise<void>
}

// ─── Storage layout ──────────────────────────────────────────────────────────
// The database layout y-indexeddb (the Yjs IndexedDB provider) uses, so data
// written by either one is read by the other with no migration: a database
// named after the document, version 1, with an `updates` object store
// (out-of-line auto-increment keys, each value one Yjs update as a Uint8Array)
// and a `custom` key-value store (created for layout parity; unused here).
// The document's state is the merge of every stored update, in any order.
//
// This is an independent implementation written from that layout and
// y-indexeddb's documented behaviour; no y-indexeddb source is copied.
// `tests/persistence-compat.test.ts` checks both directions against y-indexeddb
// (a devDependency used only for that test).

const UPDATES = 'updates'
const CUSTOM = 'custom'
/** More stored updates than this are merged into one entry. */
const COMPACT_AFTER = 500
/** Merge once the burst of edits that crossed the threshold has settled. */
const COMPACT_DELAY_MS = 1000

function persistError(dbName: string, what: string, cause?: unknown): Error {
  const detail = cause instanceof Error ? `: ${cause.message}` : ''

  return new Error(
    `[Pyreon] persistViaIndexedDB("${dbName}"): ${what}${detail}. The doc keeps working in memory but is not persisted; check that IndexedDB is available (it is not under SSR or in some private-browsing modes) and that storage quota is not exhausted.`,
    { cause },
  )
}

function openDatabase(dbName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    // No version: an existing database opens at its own version (1), a new
    // one is created at version 1 by the upgrade below.
    const request = indexedDB.open(dbName)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(UPDATES)) {
        db.createObjectStore(UPDATES, { autoIncrement: true })
      }
      if (!db.objectStoreNames.contains(CUSTOM)) {
        db.createObjectStore(CUSTOM)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/**
 * Read every stored update in `store`, apply them to `yDoc` in one Yjs
 * transaction, and return the highest key read (null for an empty store).
 * Runs inside the caller's IndexedDB transaction, which stays open because
 * everything here is synchronous in the request callbacks.
 */
function readInto(
  store: IDBObjectStore,
  yDoc: Y.Doc,
  origin: object,
  done: (lastKey: IDBValidKey | null, count: number) => void,
): void {
  const keys = store.getAllKeys()
  const values = store.getAll()
  values.onsuccess = () => {
    const updates = values.result as Uint8Array[]
    Y.transact(
      yDoc,
      () => {
        for (const update of updates) {
          Y.applyUpdate(yDoc, update, origin)
        }
      },
      origin,
      false,
    )
    const all = keys.result

    done(all.length > 0 ? (all[all.length - 1] as IDBValidKey) : null, all.length)
  }
}

/**
 * Persist a {@link YjsCrdtDoc} to IndexedDB so edits survive a reload (and the
 * app works offline).
 *
 * On open it applies every stored update to the doc in one transaction and
 * then stores the doc's merged state, which also persists any edit made before
 * the load finished; `whenSynced` resolves after that. Each later local or
 * remote edit is appended as one update. Past 500 stored updates they are
 * merged into one entry (compaction), in a single IndexedDB transaction that
 * deletes only the entries it merged, so an update another tab appends
 * meanwhile is kept.
 *
 * Another tab deleting or upgrading the database (`versionchange`) closes this
 * connection so it never blocks that tab; the next edit reopens it and stores
 * the whole doc again. `destroy()` (or destroying the Y.Doc) removes the
 * listeners and closes the connection.
 *
 * Browser-only: it opens the IndexedDB connection on call (importing this
 * module under Node/SSR is safe). Without IndexedDB, `whenSynced` rejects.
 *
 * @example
 * const doc = createYjsDoc()
 * const persist = persistViaIndexedDB(doc, 'my-app-doc')
 * await persist.whenSynced            // load persisted state first
 * const title = syncedSignal({ doc, key: 'title', initial: 'Untitled' })
 */
export function persistViaIndexedDB(doc: YjsCrdtDoc, dbName: string): YjsPersistence {
  const yDoc = doc.yDoc
  // Updates this module applies from storage carry this origin and are not
  // written back.
  const origin = {}
  let db: IDBDatabase | null = null
  let reconnecting: Promise<void> | null = null
  let loaded = false
  let destroyed = false
  let stored = 0
  let compactTimer: ReturnType<typeof setTimeout> | null = null

  const reportWriteError = (what: string, cause: unknown): void => {
    if (process.env.NODE_ENV !== 'production') {
      console.error(persistError(dbName, what, cause))
    }
  }

  const compact = (): void => {
    compactTimer = null
    const conn = db
    if (conn === null) {
      return
    }
    const tx = conn.transaction(UPDATES, 'readwrite')
    const store = tx.objectStore(UPDATES)
    // Merge what is stored now (another tab's appends included) into the doc,
    // then replace exactly those entries with the merged state.
    readInto(store, yDoc, origin, (lastKey) => {
      if (lastKey !== null) {
        store.delete(IDBKeyRange.upperBound(lastKey))
        store.add(Y.encodeStateAsUpdate(yDoc))
        stored = 1
      }
    })
    tx.onabort = () => reportWriteError('compaction failed', tx.error)
  }

  /** Close `conn`; when it was the live one, the next edit reconnects. */
  const release = (conn: IDBDatabase): void => {
    conn.close()
    if (db === conn) {
      db = null
    }
  }

  const append = (conn: IDBDatabase, update: Uint8Array): void => {
    const tx = conn.transaction(UPDATES, 'readwrite')
    tx.objectStore(UPDATES).add(update)
    // `abort`, not `error`: a write that exceeds the quota only aborts. The
    // stored updates now miss this one, so drop the connection: the next edit
    // reconnects, which stores the whole doc.
    tx.onabort = () => {
      reportWriteError('could not store an update', tx.error)
      release(conn)
    }
    stored++
    if (stored > COMPACT_AFTER && compactTimer === null) {
      compactTimer = setTimeout(compact, COMPACT_DELAY_MS)
    }
  }

  // Load: apply what is stored, then store the merged state, in one
  // transaction. The state write also covers every edit made before it, and
  // `onStored` runs in the same callback, so an edit made after it is appended:
  // no edit falls between the two.
  const load = (conn: IDBDatabase, onStored: () => void): Promise<void> =>
    new Promise((resolve, reject) => {
      const tx = conn.transaction(UPDATES, 'readwrite')
      const store = tx.objectStore(UPDATES)
      readInto(store, yDoc, origin, (lastKey, count) => {
        const merge = count > COMPACT_AFTER && lastKey !== null
        if (merge) {
          store.delete(IDBKeyRange.upperBound(lastKey))
        }
        store.add(Y.encodeStateAsUpdate(yDoc))
        stored = merge ? 1 : count + 1
        onStored()
      })
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })

  const connect = async (): Promise<void> => {
    let conn: IDBDatabase
    try {
      conn = await openDatabase(dbName)
    } catch (error) {
      throw persistError(dbName, 'could not open IndexedDB', error)
    }
    let closed = destroyed
    // Another tab deleting or upgrading the database (`versionchange`): step
    // aside so it is not blocked. The browser closing the connection itself
    // (`close`, for example when site data is cleared): it is unusable. Either
    // way the next edit reconnects (`onUpdate`).
    conn.onversionchange = conn.onclose = () => {
      closed = true
      release(conn)
    }
    try {
      if (!closed) {
        await load(conn, () => {
          loaded = true
          db = closed || destroyed ? null : conn
        })
      }
    } catch (error) {
      release(conn)
      throw persistError(dbName, 'could not load the stored state', error)
    }
    if (destroyed) {
      conn.close()
      throw persistError(dbName, 'destroyed before the stored state was loaded')
    }
  }

  // Stop persisting: listeners off, timer cleared, connection closed (pending
  // writes finish first; IndexedDB closes after them).
  const stop = (): void => {
    yDoc.off('update', onUpdate)
    yDoc.off('destroy', onDocDestroy)
    if (compactTimer !== null) {
      clearTimeout(compactTimer)
      compactTimer = null
    }
    db?.close()
    db = null
  }

  const reconnect = (): void => {
    reconnecting ??= connect()
      .catch((error: unknown) => {
        if (!destroyed) {
          reportWriteError('could not reopen IndexedDB', error)
        }
        stop()
      })
      .finally(() => {
        reconnecting = null
      })
  }

  const onUpdate = (update: Uint8Array, updateOrigin: unknown): void => {
    if (updateOrigin === origin || destroyed) {
      return
    }
    if (db !== null) {
      append(db, update)
    } else if (loaded) {
      // Closed by another tab's versionchange: reconnecting stores the whole
      // doc, this update included. (Before the first load lands, the load's
      // merged-state write covers it the same way.)
      reconnect()
    }
  }

  const destroy = (): Promise<void> => {
    if (!destroyed) {
      destroyed = true
      stop()
    }

    return Promise.resolve()
  }

  const onDocDestroy = (): void => {
    void destroy()
  }

  yDoc.on('update', onUpdate)
  yDoc.on('destroy', onDocDestroy)

  const whenSynced = (
    typeof indexedDB === 'undefined'
      ? Promise.reject(persistError(dbName, 'IndexedDB is not available in this environment'))
      : connect()
  ).catch((error: unknown) => {
    // Not persisting: release the doc listeners now.
    stop()
    throw error
  })
  // A caller that never awaits `whenSynced` must not get an unhandled
  // rejection; one that does still sees it reject.
  whenSynced.catch(() => undefined)

  return { whenSynced, destroy }
}
