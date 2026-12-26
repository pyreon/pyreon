/**
 * reconcile — surgically diff new state into an existing createStore proxy.
 *
 * Instead of replacing the store root (which would trigger all downstream effects),
 * reconcile walks both the new value and the store in parallel and only calls
 * `.set()` on signals whose value actually changed.
 *
 * Ideal for applying API responses to a long-lived store:
 *
 * @example
 * const state = createStore({ user: { name: "Alice", age: 30 }, items: [] })
 *
 * // API response arrives:
 * reconcile({ user: { name: "Alice", age: 31 }, items: [{ id: 1 }] }, state)
 * // → only state.user.age signal fires (name unchanged)
 * // → state.items[0] is newly created
 *
 * Arrays are reconciled by index — elements at the same index are recursively
 * diffed rather than replaced wholesale. Excess old elements are removed.
 *
 * JSX in either side is one value: it is replaced, never diffed into.
 */

import { _isMergeable, _isPlainRecord } from './mergeable'
import { _isExtensible, isStore } from './store'

type AnyObject = Record<PropertyKey, unknown>

// Keys that, written through the bracket-assignment paths below, would
// mutate Object.prototype (or a constructor's prototype) instead of the
// store. `reconcile` is explicitly documented for applying API responses
// directly (`reconcile(JSON.parse(body), store)`), and
// `JSON.parse('{"__proto__":{…}}')` yields an OWN enumerable `__proto__`
// key that `Object.keys` returns — the canonical prototype-pollution
// merge vector. Skip these unconditionally on both the write and the
// stale-key-removal pass.
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function reconcile<T extends object>(source: T, target: T): void {
  _reconcileInner(source, target, new WeakSet())
}

function _reconcileInner(source: object, target: object, seen: WeakSet<object>): void {
  // The `seen` set is keyed on `source`, not `target` — protects against
  // CIRCULAR references in the source tree (avoids infinite recursion). A
  // consequence: DIAMOND-shaped sources (the SAME nested object referenced
  // from two different parent paths in `source`) only get reconciled into
  // their FIRST encountered position in `target`. The second occurrence is
  // skipped. This is intentional — reconcile assumes source is a tree, not
  // a DAG. Pass distinct object references (or deep-clone before reconcile)
  // if your source is a DAG.
  if (seen.has(source)) return
  seen.add(source)
  if (Array.isArray(source) && Array.isArray(target)) {
    _reconcileArray(source as unknown[], target as unknown[], seen)
  } else {
    _reconcileObject(source as AnyObject, target as AnyObject, seen)
  }
}

/**
 * Whether both are objects to walk in parallel. What is no store is replaced: nobody
 * hears a change in a row of a `shallowReactive` list, in a `Date` or in a `Map`. So is
 * what cannot take the change: a frozen object, or one that takes no new keys.
 */
function canDiff(sv: unknown, tv: unknown): boolean {
  return (
    sv !== null &&
    typeof sv === 'object' &&
    tv !== null &&
    typeof tv === 'object' &&
    _isMergeable(sv) &&
    _isMergeable(tv) &&
    isStore(tv) &&
    _isExtensible(tv)
  )
}

/** Frozen data could not take the next change, so the store gets a copy of it. */
function unfrozen(value: unknown, seen: WeakSet<object>): unknown {
  if (Object.isExtensible(value) || !(Array.isArray(value) || _isPlainRecord(value)) || seen.has(value)) return value
  const copy = Array.isArray(value) ? [] : {}
  _reconcileInner(value, copy, seen)

  return copy
}

function _reconcileArray(source: unknown[], target: unknown[], seen: WeakSet<object>): void {
  const targetLen = target.length
  const sourceLen = source.length

  // Update / add entries
  for (let i = 0; i < sourceLen; i++) {
    const sv = source[i]
    const tv = (target as unknown[])[i]

    if (i < targetLen && canDiff(sv, tv)) {
      // Both sides are objects — recurse into the store node
      _reconcileInner(sv as object, tv as object, seen)
    } else {
      // Scalar, new entry, or an object that is no store — write directly (signal will skip if equal via Object.is)
      ;(target as unknown[])[i] = unfrozen(sv, seen)
    }
  }

  // Trim excess entries
  if (targetLen > sourceLen) {
    target.length = sourceLen
  }
}

/** Whether `key` is a getter of the store and nothing else: the store makes that value itself. */
function isDerived(target: AnyObject, key: string): boolean {
  const own = Object.getOwnPropertyDescriptor(target, key)

  return own?.get !== undefined && own.set === undefined
}

function _reconcileObject(source: AnyObject, target: AnyObject, seen: WeakSet<object>): void {
  const sourceKeys = Object.keys(source)
  const targetKeys = new Set(Object.keys(target))

  for (const key of sourceKeys) {
    if (DANGEROUS_KEYS.has(key)) continue
    const sv = source[key]
    const tv = target[key]

    if (canDiff(sv, tv)) {
      // Both objects — recurse into the store node
      _reconcileInner(sv as object, tv as object, seen)
    } else if ((!Object.is(sv, tv) || sv === undefined) && !isDerived(target, key)) {
      // Scalar, JSX, or a raw object that is not proxied yet: assign
      target[key] = unfrozen(sv, seen)
    }

    targetKeys.delete(key)
  }

  // Remove keys that no longer exist in source
  for (const key of targetKeys) {
    if (DANGEROUS_KEYS.has(key) || Object.getOwnPropertyDescriptor(target, key)?.get) continue
    delete target[key]
  }
}
