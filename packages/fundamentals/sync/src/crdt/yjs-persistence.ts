import { IndexeddbPersistence } from 'y-indexeddb'
import { databaseFor, linkTo } from './user-doc'
import type { YjsCrdtDoc } from './yjs-adapter'

export interface YjsPersistence {
  /**
   * Resolves once the doc has loaded any state persisted in IndexedDB. Await
   * this BEFORE creating `syncedSignal`s, so create-if-missing sees the
   * persisted value rather than racing a fresh seed against the async load.
   */
  whenSynced: Promise<void>
  /** Stop persisting and close the IndexedDB connection. */
  dispose(): Promise<void>
}

/**
 * Persist a {@link YjsCrdtDoc} to IndexedDB so edits survive a reload (and the
 * app works offline). Thin wrapper over y-indexeddb's `IndexeddbPersistence`.
 *
 * Browser-only — it constructs the IndexedDB connection eagerly, so call it only
 * in the browser (importing this module under Node/SSR is safe; `y-indexeddb`
 * touches IndexedDB only on construction, not at import).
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
  const provider = new IndexeddbPersistence(name, doc.yDoc)
  let destroyed: Promise<void> | undefined
  const stop = linkTo([doc], () => {
    destroyed = provider.destroy()
  })

  return {
    whenSynced: provider.whenSynced.then(() => undefined),
    dispose() {
      stop()
      return destroyed!
    },
  }
}
