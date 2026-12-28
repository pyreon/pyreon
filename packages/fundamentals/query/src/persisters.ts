import { isClient } from '@pyreon/reactivity'
import { _claimUserData, _holdsInstance, _localStorage, _removeUserKey, _userStamp, type Holder } from '@pyreon/reactivity/internal'
import type {
  AsyncStorage,
  MaybePromise,
  PersistedClient,
  PersistedQuery,
  Persister,
  StoragePersisterOptions,
} from '@tanstack/query-persist-client-core'
import { experimental_createQueryPersister as tanstackQueryPersister, PERSISTER_KEY_PREFIX } from '@tanstack/query-persist-client-core'
import { createAsyncStoragePersister as tanstackAsync } from '@tanstack/query-async-storage-persister'
import { createSyncStoragePersister as tanstackSync } from '@tanstack/query-sync-storage-persister'
import { withFlush } from './persist-mutations'

// TanStack's storage persisters, plus the immediate write the mutation contract
// needs. Both throttle their writes (1 s by default, trailing), so storage held
// a mutation for up to a second after it SUCCEEDED, and a reload in that window
// sent it again. The contract writes through `FLUSH` the moment a mutation
// starts being persisted, when it settles, and when the page is hidden; the
// throttled write still runs and carries the same (or a newer) snapshot.

//
// What they store belongs to the signed-in user. In web storage every key gets
// a note, so a sign-out deletes it also on a page that never made the
// persister. Anywhere else it is named after its user, and not read for another.

/** `storage`, with a note per key when it is web storage. */
function noted<S extends object>(storage: S): S {
  _userStamp(_localStorage()) // From now on this page knows its user.
  if (!isClient || !(storage instanceof Storage)) return storage

  const removeItem = (key: string): void => _removeUserKey(storage, key)

  return {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) =>
      void _claimUserData(storage, _localStorage(), ['key', key], () => removeItem(key), () => storage.setItem(key, value)),
    removeItem,
  } as unknown as S
}

const DEFAULT_KEY = 'REACT_QUERY_OFFLINE_CACHE'

type SyncOptions = Parameters<typeof tanstackSync>[0]
type AsyncOptions = Parameters<typeof tanstackAsync>[0]

/**
 * TanStack's `createSyncStoragePersister` (localStorage / sessionStorage), with
 * an immediate write the mutation contract uses on settle and on page hide.
 * Same options.
 */
export function createSyncStoragePersister(options: SyncOptions): Persister {
  const storage = options.storage && noted(options.storage)
  const persister = tanstackSync({ ...options, storage })
  if (!storage) return persister
  const key = options.key ?? DEFAULT_KEY
  const serialize = options.serialize ?? JSON.stringify

  // A full storage throws here: the caller warns, and the throttled write right
  // behind this one applies `retry`.
  return withFlush(persister, (client: PersistedClient) => {
    storage.setItem(key, serialize(client))
  })
}

/**
 * TanStack's `createAsyncStoragePersister` (IndexedDB, React Native
 * AsyncStorage, any Promise-returning store), with the same immediate write.
 * It starts at once and completes asynchronously; locks are released only
 * after it has settled, but a page torn down in the same moment may not finish it.
 */
export function createAsyncStoragePersister(options: AsyncOptions): Persister {
  const storage = options.storage && noted(options.storage)
  const persister = tanstackAsync({ ...options, storage })
  if (!storage) return persister
  const key = options.key ?? DEFAULT_KEY
  const serialize = options.serialize ?? JSON.stringify

  // Returns the write: lock releases wait for it to settle, and a failure is
  // reported by the caller (see persist-mutations.ts).
  return withFlush(persister, async (client: PersistedClient) => {
    await storage.setItem(key, await serialize(client))
  })
}

/** Separates the app's `buster` from the user a query was stored for. */
const USER = '\u0000'

/**
 * TanStack's `experimental_createQueryPersister` (one entry per query). Same
 * options. `resetScope()` ends what it stored: an entry of an earlier user is
 * never read, and it is deleted at the sign-out in web storage and in a store
 * that has `entries()`.
 */
export function experimental_createQueryPersister<TStorageValue = string>(
  options: StoragePersisterOptions<TStorageValue>,
): ReturnType<typeof tanstackQueryPersister<TStorageValue>> {
  type Codec = Required<StoragePersisterOptions<TStorageValue>>
  const serialize = options.serialize ?? (JSON.stringify as Codec['serialize'])
  const deserialize = options.deserialize ?? (JSON.parse as Codec['deserialize'])
  const persister = tanstackQueryPersister<TStorageValue>({
    ...options,
    storage: options.storage && listed(noted(options.storage), options.prefix),
    serialize: (query) => serialize({ ...query, buster: query.buster + USER + _userStamp(_localStorage()) }),
    deserialize: async (stored) => {
      const query: PersistedQuery = await deserialize(stored)
      const [buster = '', user = ''] = query.buster.split(USER)

      // TanStack drops an entry whose `buster` is not the app's own.
      return { ...query, buster: user === _userStamp(_localStorage()) ? buster : query.buster + USER }
    },
  })

  return persister
}

type Listed = AsyncStorage<unknown> & { readonly prefix: string; entries(): MaybePromise<[string, unknown][]> }

/**
 * A store of the app's own that can list its entries, so a sign-out deletes
 * those of this persister. A new object, because every function of the persister closes
 * over it: it is registered for as long as one of them is in use.
 */
function listed<T>(storage: AsyncStorage<T>, prefix = PERSISTER_KEY_PREFIX): AsyncStorage<T> {
  const { entries } = storage
  if (!entries) return storage
  const own = {
    prefix,
    entries: () => entries.call(storage),
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: T) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  }
  _holdsInstance<Listed>(own as Listed, removeListed)

  return own
}

const removeListed: Holder<Listed> = async (_kit, storage) => {
  for (const [key] of await storage.entries()) if (key.startsWith(`${storage.prefix}-`)) await storage.removeItem(key)
}
