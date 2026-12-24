import * as Y from 'yjs'
import { destroyDocAwareness } from './yjs-awareness'
import {
  type CrdtAdapter,
  type CrdtDoc,
  type CrdtMap,
  type CrdtOrigin,
  LOCAL_ORIGIN,
} from './types'
import { belongsToUser, type UserDoc } from './user-doc'

/**
 * Yjs implementation of the {@link CrdtAdapter} seam. The reactive bridge
 * (`syncedSignal` / `syncedStore`) runs over this UNCHANGED — the seam was
 * shaped to match Yjs's own model exactly: `doc.transact(fn, origin)` carries an
 * origin, and `Y.Map.observe((event, txn) => …)` reports `event.keysChanged`
 * (the changed-key Set) + `txn.origin` at the end of each transaction, local and
 * remote alike.
 *
 * Only this module (and `yjs-transport.ts`) import `yjs`; it ships behind the
 * `@pyreon/sync/yjs` subpath so the core bridge stays engine-free.
 *
 * v1 binds scalar map values. Yjs stores plain objects/arrays as-is (not as
 * nested Y types), so a whole-value replace works but is coarse — granular
 * collections (`Y.Array` / `Y.Text`) are a later phase.
 */

/**
 * A `Y.Doc` keeps its document, which a reset holds weakly: a map, a text or a
 * provider an app has kept reaches the `Y.Doc` only.
 */
const documents = new WeakMap<Y.Doc, YjsCrdtDoc>()

type Handler = (event: Y.YMapEvent<unknown>, txn: Y.Transaction) => void

class YjsCrdtMap implements CrdtMap {
  private readonly handlers = new Map<Handler, (changedKeys: ReadonlySet<string>, origin: CrdtOrigin) => void>()

  constructor(private ymap: Y.Map<unknown>) {}

  /** The same map of the document that replaced the last user's. */
  moveTo(ymap: Y.Map<unknown>): void {
    const gone = new Set(this.keys())
    this.ymap = ymap
    for (const [handler, cb] of this.handlers) {
      ymap.observe(handler)
      cb(gone, LOCAL_ORIGIN)
    }
  }

  get(key: string): unknown {
    return this.ymap.get(key)
  }

  set(key: string, value: unknown): void {
    this.ymap.set(key, value)
  }

  has(key: string): boolean {
    return this.ymap.has(key)
  }

  keys(): string[] {
    return [...this.ymap.keys()]
  }

  observe(
    cb: (changedKeys: ReadonlySet<string>, origin: CrdtOrigin) => void,
  ): () => void {
    const handler: Handler = (event, txn) => {
      cb(event.keysChanged, txn.origin)
    }
    this.handlers.set(handler, cb)
    this.ymap.observe(handler)

    return () => {
      this.handlers.delete(handler)
      this.ymap.unobserve(handler)
    }
  }
}

export interface YjsDocOptions {
  /**
   * `false`: the document does not belong to the signed-in user, so
   * `resetScope('user')` leaves it, its connections and what is stored of it
   * alone. Default: a sign-out ends the connections, deletes what is stored
   * and leaves an empty document.
   */
  perUser?: boolean | undefined
}

/**
 * A {@link CrdtDoc} backed by a Yjs document. Exposes the underlying `yDoc` so
 * the transport / persistence layers can wire the update stream — the bridge
 * itself only ever uses the {@link CrdtDoc} interface.
 */
export class YjsCrdtDoc implements CrdtDoc, UserDoc {
  /**
   * The underlying Yjs document — for transport (`yDoc.on('update', …)`) /
   * persistence. Read it where you need it: `resetScope('user')` replaces it
   * with an empty one.
   */
  yDoc: Y.Doc
  readonly perUser: boolean | undefined
  /** @internal */
  readonly _links = new Set<() => void>()
  /** Texts, lists and presence bound to `yDoc`: bound again when it is replaced. */
  private readonly bindings = new Map<object, () => () => void>()
  private readonly unbind = new Map<object, () => void>()
  private readonly maps = new Map<string, YjsCrdtMap>()

  constructor(yDoc?: Y.Doc, options: YjsDocOptions = {}) {
    this.yDoc = yDoc ?? new Y.Doc()
    this.perUser = options.perUser
    documents.set(this.yDoc, this)
    belongsToUser(this)
  }

  /** @internal Run `attach` now, and again for each document that replaces `yDoc`. Returns the function that ends it. */
  _bind(attach: () => () => void): () => void {
    const binding = {}
    this.bindings.set(binding, attach)
    this.unbind.set(binding, attach())

    return () => {
      this.unbind.get(binding)?.()
      this.unbind.delete(binding)
      this.bindings.delete(binding)
    }
  }

  /** @internal */
  _startOver(): void {
    for (const detach of this.unbind.values()) detach()
    this.dispose()
    this.yDoc = new Y.Doc()
    documents.set(this.yDoc, this)
    for (const [name, map] of this.maps) map.moveTo(this.yDoc.getMap(name))
    for (const [binding, attach] of this.bindings) this.unbind.set(binding, attach())
  }

  getMap(name: string): CrdtMap {
    let m = this.maps.get(name)
    if (!m) {
      m = new YjsCrdtMap(this.yDoc.getMap(name))
      this.maps.set(name, m)
    }

    return m
  }

  transact(fn: () => void, origin: CrdtOrigin = LOCAL_ORIGIN): void {
    this.yDoc.transact(fn, origin)
  }

  dispose(): void {
    // The doc OWNS its awareness lifecycle (a `syncedAwareness` view's dispose
    // only detaches its own listener) — tear it down here before the Y.Doc.
    destroyDocAwareness(this)
    this.yDoc.destroy()
  }
}

/** The Yjs engine factory. */
export class YjsAdapter implements CrdtAdapter {
  createDoc(): CrdtDoc {
    return new YjsCrdtDoc()
  }
}

/** Shared Yjs adapter instance. */
export const yjsAdapter: CrdtAdapter = new YjsAdapter()

/** Wrap an existing `Y.Doc` (or create a fresh one) as a {@link YjsCrdtDoc}. */
export function createYjsDoc(yDoc?: Y.Doc, options?: YjsDocOptions): YjsCrdtDoc {
  return new YjsCrdtDoc(yDoc, options)
}
