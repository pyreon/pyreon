import * as Y from 'yjs'
import { databaseFor, isStillNoted, linkTo } from './user-doc'
import type { YjsCrdtDoc } from './yjs-adapter'

export interface YjsPersistence {
  /**
   * Resolves once the doc has loaded any state persisted in IndexedDB. Await
   * this BEFORE creating `syncedSignal`s, so create-if-missing sees the
   * persisted value rather than racing a fresh seed against the async load.
   * Rejects with a `[Pyreon]` error when IndexedDB cannot be opened (no
   * IndexedDB, private mode, quota) or when `dispose()` or a sign-out comes
   * before the load finished.
   */
  whenSynced: Promise<void>
  /** Stop persisting and close the IndexedDB connection. */
  dispose(): Promise<void>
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

function openDatabase(name: string, dbName: string): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(persistError(dbName, 'IndexedDB is not available in this environment'))
  }

  return new Promise<IDBDatabase>((resolve, reject) => {
    // No version: an existing database opens at its own version (1), a new
    // one is created at version 1 by the upgrade below.
    const request = indexedDB.open(name)
    request.onupgradeneeded = () => {
      // Only ever runs for a new, empty database (see above).
      request.result.createObjectStore(UPDATES, { autoIncrement: true })
      request.result.createObjectStore(CUSTOM)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).catch((error: unknown) => {
    throw persistError(dbName, 'could not open IndexedDB', error)
  })
}

/** One doc bound to one database, from the first open to `dispose()`. */
class IndexedDbPersistence {
  readonly whenSynced: Promise<void>
  readonly #yDoc: Y.Doc
  /** The database of this user, and what the app calls it. */
  readonly #name: string
  readonly #dbName: string
  /** False once a sign-out deletes it: the doc on this page is then of the user who left. */
  readonly #isStillTheirs: () => boolean
  /** Null while opening, and after another tab or the browser closed it. */
  #db: IDBDatabase | null = null
  #isReconnecting = false
  /** The stored state is in the doc, and the doc's state is stored. */
  #loaded = false
  #disposed = false
  /** Entries in the store, as far as this connection knows. */
  #stored = 0
  #compactTimer: ReturnType<typeof setTimeout> | null = null

  constructor(yDoc: Y.Doc, name: string, dbName: string, isStillTheirs: () => boolean) {
    this.#yDoc = yDoc
    this.#name = name
    this.#dbName = dbName
    this.#isStillTheirs = isStillTheirs
    yDoc.on('update', this.#onUpdate)
    yDoc.on('destroy', this.dispose)
    this.whenSynced = this.#connect().catch((error: unknown) => {
      // Not persisting: release the doc listeners now.
      this.#stop()
      throw error
    })
    // A caller that never awaits `whenSynced` must not get an unhandled
    // rejection; one that does still sees it reject.
    this.whenSynced.catch(() => undefined)
  }

  /** Bound: the doc and the sign-out call it on its own. */
  readonly dispose = (): void => {
    this.#disposed = true
    this.#stop()
  }

  readonly #onUpdate = (update: Uint8Array, origin: unknown): void => {
    // Applied from storage by this instance (`#read`): already stored.
    if (origin === this) {
      return
    }
    if (this.#db !== null) {
      this.#append(this.#db, update)
    } else if (this.#loaded) {
      // The connection is gone: reconnecting stores the whole doc, this update
      // included. (Before the first load lands, its state write covers it.)
      this.#reconnect()
    }
  }

  /** Listeners off, timer cleared, connection closed once its pending writes finish. */
  #stop(): void {
    this.#yDoc.off('update', this.#onUpdate)
    this.#yDoc.off('destroy', this.dispose)
    if (this.#compactTimer !== null) {
      clearTimeout(this.#compactTimer)
      this.#compactTimer = null
    }
    if (this.#db !== null) {
      this.#release(this.#db)
    }
  }

  /** Close `conn`; when it was the live one, the next edit reconnects. */
  #release(conn: IDBDatabase): void {
    conn.close()
    if (this.#db === conn) {
      this.#db = null
    }
  }

  async #connect(): Promise<void> {
    const conn = await openDatabase(this.#name, this.#dbName)
    let closed = this.#disposed
    // Another tab deleting or upgrading the database (`versionchange`): step
    // aside so it is not blocked. The browser closing the connection itself
    // (`close`, for example when site data is cleared): it is unusable. Either
    // way the next edit reconnects (`#onUpdate`).
    conn.onversionchange = conn.onclose = () => {
      closed = true
      this.#release(conn)
    }
    try {
      if (!closed) {
        await this.#load(conn, () => {
          this.#loaded = true
          this.#db = closed ? null : conn
        })
      }
    } catch (error) {
      this.#release(conn)
      throw persistError(this.#dbName, 'could not load the stored state', error)
    }
    if (this.#disposed) {
      conn.close()
      throw new Error(`[Pyreon] persistViaIndexedDB("${this.#dbName}"): disposed before the stored state was loaded.`)
    }
  }

  /**
   * Apply what is stored, then store the merged state, in one transaction. The
   * state write also covers every edit made before it, and `onStored` runs in
   * the same callback, so an edit made after it is appended: no edit falls
   * between the two.
   */
  #load(conn: IDBDatabase, onStored: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = conn.transaction(UPDATES, 'readwrite')
      const store = tx.objectStore(UPDATES)
      this.#read(store, (count) => {
        const merge = count > COMPACT_AFTER
        if (merge) {
          store.clear()
        }
        store.add(Y.encodeStateAsUpdate(this.#yDoc))
        this.#stored = merge ? 1 : count + 1
        onStored()
      })
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  }

  /**
   * Apply every update in `store` to the doc in one Yjs transaction, then call
   * `done` with their number. It runs inside the caller's IndexedDB
   * transaction, which stays open because `done` runs in the request callback.
   * After `dispose()` neither the doc nor the store is touched any more.
   */
  #read(store: IDBObjectStore, done: (count: number) => void): void {
    const request = store.getAll()
    request.onsuccess = () => {
      if (this.#disposed) {
        return
      }
      const updates = request.result as Uint8Array[]
      Y.transact(
        this.#yDoc,
        () => {
          for (const update of updates) {
            Y.applyUpdate(this.#yDoc, update, this)
          }
        },
        this,
        false,
      )
      done(updates.length)
    }
  }

  #reconnect(): void {
    if (this.#isReconnecting) {
      return
    }
    // Storing the doc again would bring back what the sign-out deleted.
    if (!this.#isStillTheirs()) {
      this.#stop()

      return
    }
    this.#isReconnecting = true
    void this.#connect()
      .catch((error: unknown) => {
        if (!this.#disposed) {
          this.#report('could not reopen IndexedDB', error)
        }
        this.#stop()
      })
      .finally(() => {
        this.#isReconnecting = false
      })
  }

  #append(conn: IDBDatabase, update: Uint8Array): void {
    const tx = conn.transaction(UPDATES, 'readwrite')
    tx.objectStore(UPDATES).add(update)
    // `abort`, not `error`: a write that exceeds the quota only aborts. The
    // stored updates now miss this one, so drop the connection: the next edit
    // reconnects, which stores the whole doc.
    tx.onabort = () => {
      this.#report('could not store an update', tx.error)
      this.#release(conn)
    }
    this.#stored++
    if (this.#stored > COMPACT_AFTER && this.#compactTimer === null) {
      this.#compactTimer = setTimeout(this.#compact, COMPACT_DELAY_MS)
    }
  }

  readonly #compact = (): void => {
    this.#compactTimer = null
    if (this.#db === null) {
      return
    }
    const tx = this.#db.transaction(UPDATES, 'readwrite')
    const store = tx.objectStore(UPDATES)
    // Merge what is stored now (another tab's appends included) into the doc,
    // then replace it with the merged state. No other write can fall in
    // between: IndexedDB runs one readwrite transaction on a store at a time.
    this.#read(store, () => {
      store.clear()
      store.add(Y.encodeStateAsUpdate(this.#yDoc))
      this.#stored = 1
    })
    tx.onabort = () => this.#report('compaction failed', tx.error)
  }

  #report(what: string, cause: unknown): void {
    if (process.env.NODE_ENV !== 'production') {
      console.error(persistError(this.#dbName, what, cause))
    }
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
 * merged into one entry (compaction), in a single IndexedDB transaction, so an
 * update another tab appends meanwhile is either merged or stored after it.
 *
 * Another tab deleting or upgrading the database (`versionchange`) closes this
 * connection so it never blocks that tab; the next edit reopens it and stores
 * the whole doc again, unless a sign-out deleted it. `dispose()` (or destroying the Y.Doc) removes the
 * listeners and closes the connection.
 *
 * Browser-only: it opens the IndexedDB connection on call (importing this
 * module under Node/SSR is safe). Without IndexedDB, `whenSynced` rejects.
 *
 * What is stored belongs to the signed-in user, unless `doc` was made with
 * `perUser: false`: `resetScope('user')` stops persisting and deletes the
 * database, and the next user gets one of their own.
 *
 * @example
 * const doc = createYjsDoc()
 * const persist = persistViaIndexedDB(doc, 'my-app-doc')
 * await persist.whenSynced            // load persisted state first
 * const title = syncedSignal({ doc, key: 'title', initial: 'Untitled' })
 */
export function persistViaIndexedDB(doc: YjsCrdtDoc, dbName: string): YjsPersistence {
  const name = databaseFor(doc, dbName)
  if (name === null) {
    const whenSynced = Promise.reject(
      new Error(
        `[Pyreon] persistViaIndexedDB("${dbName}"): another tab signed the user of this page out, so nothing is stored. The page is about to load again.`,
      ),
    )
    whenSynced.catch(() => undefined)

    return { whenSynced, dispose: () => Promise.resolve() }
  }
  const persistence = new IndexedDbPersistence(doc.yDoc, name, dbName, () => isStillNoted(doc, name))
  const stop = linkTo([doc], persistence.dispose)

  return {
    whenSynced: persistence.whenSynced,
    dispose() {
      stop()

      return Promise.resolve()
    },
  }
}
