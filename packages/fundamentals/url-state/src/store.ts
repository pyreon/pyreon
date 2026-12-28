// pyreon-lint-disable-file pyreon/no-window-in-ssr -- every way to the page's own address starts with `isClient`: the store of a server never listens and never writes
import { batch, isClient } from '@pyreon/reactivity'
import { _address, _hasOwner, _location, _onPopstate, _writeHistory, type AddressEdit, type AddressHost } from '@pyreon/reactivity/internal'

/**
 * One store per address: a router's, or the page's own when there is no
 * router. It holds what the address says plus the edits the address does not
 * show yet, so every cell of the page reads one state, and it is the only
 * place that writes the address.
 */

/** A parameter's values, as they stand in the address. Empty: not there. */
export type Values = readonly string[]

/** An edit of one parameter that the address does not show yet. */
interface Edit {
  values: Values
  /** The parameters it takes out of the address, unless they have an edit of their own. */
  resets: readonly string[]
  push: boolean
  /** It went out with a navigation that has not settled. */
  sent: boolean
}

export interface AddressStore {
  read(key: string): Values
  /** The first value of every parameter. The same object until something changes. */
  all(): Readonly<Record<string, string>>
  /**
   * Set `key`, and remove every parameter of `resets` with it. The cells show
   * it at once; the address follows at the end of the tick, or after `delay`
   * milliseconds, with everything else that was written until then.
   */
  write(key: string, values: Values, resets: readonly string[], push: boolean, delay: number): void
  /** On a server: it is of no request, so nothing may be written to it. */
  readonly closed: boolean
  /** Call `sync` after every change, until the returned function is called. */
  watch(sync: () => void): () => void
  /** Hand the edits over to the store of the router that took over the address. */
  moveTo(store: AddressStore): void
}

export const same = (a: Values, b: Values): boolean => a.length === b.length && a.every((value, i) => value === b[i])

/** An edit changes the page it is on: no scroll to the top, no transition (#4814). */
const EDIT: AddressEdit = { scroll: false, viewTransition: false }

/** Write `path` as a full URL: with `//x` at its start it would name another host. */
function write(how: 'pushState' | 'replaceState', state: unknown, path: string): void {
  const { href, pathname } = window.location
  _writeHistory(how, state, href.split(/[?#]/, 1)[0]!.slice(0, -pathname.length) + path)
}

/**
 * The page's address without a router: the one the app is at, also while the
 * browser refuses to show it (see `_writeHistory`). On a server there is none:
 * every cell shows its default.
 */
const pageHost: AddressHost = {
  mode: 'history',
  _currentPath: {
    peek() {
      const { pathname, search } = _location()

      return pathname + search
    },
    subscribe: _onPopstate,
  },
  /* v8 ignore next — only `whenOver` subscribes, and `flush` calls it only while `_busy()` is not 0: here it is always 0. */
  _loadingSignal: { subscribe: () => () => {} },
  _busy: () => 0,
  push: (path) => write('pushState', null, path),
  // The entry stays, and so does its state: it belongs to whoever made it (#4388).
  replace: (path) => write('replaceState', history.state, path),
  /* v8 ignore next — `flush` calls it for a navigation that rejects, and returns before that: `push` and `replace` here give none. */
  _reportFailure: () => {},
}

/** The first value of every parameter, with the edits in. */
function firstValues(params: URLSearchParams, edits: ReadonlyMap<string, Values>): Record<string, string> {
  const first = new Map<string, string>()
  for (const [key, value] of params) if (!first.has(key)) first.set(key, value)
  for (const [key, values] of edits) {
    if (values.length === 0) first.delete(key)
    else first.set(key, values[0]!)
  }

  return Object.assign(Object.create(null), Object.fromEntries(first))
}

/** The query that says what `params` and the edits say. */
function editedQuery(params: URLSearchParams, edits: ReadonlyMap<string, Values>): string {
  const next = new URLSearchParams(params)
  for (const [key, values] of edits) {
    // `set` keeps the parameter where it is in the address.
    if (values.length === 1) next.set(key, values[0]!)
    else {
      next.delete(key)
      for (const value of values) next.append(key, value)
    }
  }

  return next.toString()
}

/** Run `fn` when the navigation that `goesOn` tells of has settled. */
function whenOver(host: AddressHost, goesOn: () => boolean, fn: () => void): void {
  const stop = host._loadingSignal.subscribe(() => {
    if (goesOn()) return
    stop()
    queueMicrotask(fn)
  })
}

function createStore(host: AddressHost, closed = false): AddressStore {
  const edits = new Map<string, Edit>()
  const watchers = new Set<() => void>()
  /** The address as last looked at, and its two halves. */
  let seen: string | undefined
  let path = ''
  let params = new URLSearchParams()
  /** Where our newest navigation goes, its number for the host, and how many there were. */
  let target: string | undefined
  let ours = 0
  let count = 0
  let record: Record<string, string> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let stop: (() => void) | undefined

  /**
   * What the edits say, by parameter. What an edit resets is part of it: it
   * holds for as long as the edit does, whatever the address says meanwhile,
   * and is gone when the edit is.
   */
  const edited = (): Map<string, Values> => {
    const all = new Map<string, Values>()
    for (const [key, { values }] of edits) all.set(key, values)
    for (const { resets } of edits.values()) for (const key of resets) if (!all.has(key)) all.set(key, [])

    return all
  }

  const notify = (): void => {
    record = undefined
    batch(() => {
      for (const sync of [...watchers]) sync()
    })
  }

  /** Look at the address. What it says about a parameter is newer than an edit made before. */
  const follow = (): void => {
    const now = host._currentPath.peek()
    if (now === seen) return
    const [route = '', query = ''] = now.split('#', 1)[0]!.split(/\?(.*)/s)
    const next = new URLSearchParams(query)
    for (const [key, edit] of edits) {
      const theirs = now !== target && (route !== path || !same(params.getAll(key), next.getAll(key)))
      if (edit.sent || theirs) edits.delete(key)
    }
    seen = now
    path = route
    params = next
    notify()
  }

  /** Is a navigation under way that is not ours? It decides where the page goes. */
  const theirs = (): boolean => {
    const busy = host._busy()

    return busy !== 0 && busy !== ours
  }

  /** Our newest navigation is over. An edit it did not bring into the address was refused. */
  const settle = (): void => {
    for (const [key, edit] of edits) if (edit.sent) edits.delete(key)
    notify()
  }

  /** Bring every edit into the address with one navigation. */
  const flush = (): void => {
    clearTimeout(timer)
    follow()
    const all = [...edits.values()]
    if (all.every((edit) => edit.sent)) return
    if (theirs()) return whenOver(host, theirs, flush)
    const query = editedQuery(params, edited())
    // Written back to what the address says, and nothing else is on its way.
    if (host._busy() === 0 && query === params.toString()) return edits.clear()
    for (const edit of all) edit.sent = true
    // In history mode the router leaves the fragment to the browser.
    const hash = host.mode === 'history' ? _location().hash : seen!.slice(seen!.split('#', 1)[0]!.length)
    const to = `${path}${query && `?${query}`}${hash}`
    const id = ++count
    target = to
    const navigation = all.some((edit) => edit.push) ? host.push(to, EDIT) : host.replace(to, EDIT)
    if (!navigation) return follow()
    ours = host._busy()
    navigation
      .catch((error: unknown) => host._reportFailure(error, to))
      .then(() => {
        if (id === count) settle()
      })
  }

  const store: AddressStore = {
    closed,
    read: (key) => edited().get(key) ?? params.getAll(key),
    all: () => (record ??= firstValues(params, edited())),
    write(key, values, resets, push, delay) {
      follow()
      if (same(store.read(key), values)) return
      for (const other of resets) edits.delete(other)
      edits.set(key, { values, resets, push, sent: false })
      notify()
      if (!isClient) return
      if (delay > 0) {
        clearTimeout(timer)
        timer = setTimeout(flush, delay)
      } else queueMicrotask(flush)
    },
    watch(sync) {
      follow()
      if (isClient && watchers.size === 0) stop = host._currentPath.subscribe(follow)
      watchers.add(sync)

      return () => {
        watchers.delete(sync)
        if (watchers.size === 0) stop?.()
      }
    },
    moveTo(other) {
      for (const [key, { values, resets, push }] of edits) other.write(key, values, resets, push, 0)
      edits.clear()
    },
  }

  return store
}

/** Keyed by the router itself: on a server that is the request's, and goes with it. */
const stores = new WeakMap<AddressHost, AddressStore>()

/** The store of `host`, or of the page when there is no router. */
function storeOf(host: AddressHost | null | undefined): AddressStore {
  // Nothing on a server may outlive its request.
  if (!host && !isClient) return createStore(pageHost, !_hasOwner())
  const at = host ?? pageHost
  let store = stores.get(at)
  if (!store) stores.set(at, (store = createStore(at)))

  return store
}

/**
 * The store for a cell made here. A cell in a component keeps the router it
 * finds, as every hook of the router does. One made in a module, or before
 * there is a router, moves along when the active router changes. On a server
 * such a cell serves every request, so it looks for no router: a module that a
 * request loads runs inside that request, and would keep its address. Returns
 * the current store and a function that ends it.
 */
export function connect(sync: () => void): [store: () => AddressStore, end: () => void] {
  const find = (): AddressHost | null | undefined => (isClient || _hasOwner() ? _address.peek()?.() : null)
  const owned = _hasOwner()
  const found = find()
  let store = storeOf(found)
  let unwatch = store.watch(sync)
  const unfollow =
    !isClient || (found && owned)
      ? undefined
      : _address.subscribe(() => {
          const next = storeOf(find())
          if (next === store) return
          store.moveTo(next)
          unwatch()
          store = next
          unwatch = next.watch(sync)
          sync()
        })

  return [
    () => store,
    () => {
      unwatch()
      unfollow?.()
    },
  ]
}
