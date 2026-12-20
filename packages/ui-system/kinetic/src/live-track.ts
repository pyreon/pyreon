import type { ClassValue } from '@pyreon/core'
import { cx, normalizeStyleValue, toKebabCase } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
// This module is a lazy chunk: it imports kinetic's own modules for types
// only (the `layers` record is passed in). A value import would hoist them into
// a shared chunk that the main entry then imports statically.
import type { DecorationKey } from './live-decoration'
import type { Layers } from './utils'

/**
 * The diff behind `decoratedProps` (#5197), loaded only once a kinetic
 * element's `class` or `style` is a function.
 *
 * The user's value as entries the diff compares: class tokens (`token → ''`),
 * or style declarations as the browser parses them (`property → value`, the
 * way it reads back what the renderer wrote). A detached scratch declaration
 * from the element's own document does the CSS-text parsing, `url(a;b)` and
 * shorthands included.
 */
const entries = (el: HTMLElement, key: DecorationKey, value: unknown): Map<string, string> => {
  const out = new Map<string, string>()
  if (key === 'class') {
    for (const token of cx(value as ClassValue).split(/\s+/)) if (token) out.set(token, '')

    return out
  }
  const scratch = el.ownerDocument.createElement('i').style
  if (typeof value === 'string') scratch.cssText = value
  else if (value && typeof value === 'object') {
    // An object goes through the renderer's own key and value rules.
    for (const [k, v] of Object.entries(value)) {
      if (v != null && v !== '') scratch.setProperty(k.startsWith('--') ? k : toKebabCase(k), normalizeStyleValue(k, v))
    }
  }
  for (let i = 0; i < scratch.length; i++) {
    const name = scratch[i] as string
    out.set(name, scratch.getPropertyValue(name))
  }

  return out
}

/**
 * Follows one key: each run diffs the user's new entries against the last and
 * touches only what changed.
 *
 * A class token kinetic still holds is not removed (`layer.kin`). A style
 * property is touched only while the element still holds the user's last
 * value for it (`''` when the user had none): any other value was written by
 * kinetic (its hidden state, a phase style, the collapse height), so kinetic's
 * value wins while it owns the property, as it did when the user's style was
 * read once. A property kinetic set to exactly the user's value is
 * indistinguishable from the user's own, and follows the user.
 *
 * The first run also re-adds every user token: kinetic may have removed one
 * before this module loaded, while the owner record was still empty.
 */
const trackKey = (el: HTMLElement, holder: object, key: DecorationKey, layer: Layers, baseline: unknown): (() => void) => {
  const isClass = key === 'class'
  let prev = entries(el, key, baseline)
  let first = isClass
  const mine = (name: string): boolean => el.style.getPropertyValue(name) === (prev.get(name) ?? '')
  const e = effect(() => {
    const raw = (holder as Record<string, unknown>)[key]
    const next = entries(el, key, typeof raw === 'function' ? (raw as () => unknown)() : raw)
    if (isClass) {
      layer.user.clear()
      for (const token of next.keys()) layer.user.add(token)
    }
    for (const name of prev.keys()) {
      if (next.has(name)) continue
      if (isClass) {
        if (!layer.kin.has(name)) el.classList.remove(name)
      } else if (mine(name)) el.style.removeProperty(name)
    }
    for (const [name, value] of next) {
      if (!first && prev.get(name) === value) continue
      if (isClass) el.classList.add(name)
      else if (mine(name)) el.style.setProperty(name, value)
    }
    first = false
    prev = next
  })

  return () => e.dispose()
}

/**
 * Starts following the element. Its class owners are recorded from here on
 * (`layers`, read by `addClasses` / `removeClasses`): kinetic's tokens are the
 * ones it merged into the first render that the element still wears. A token
 * kinetic added while this module was loading is not known to be kinetic's;
 * one it removed then is put back by the first run if the user holds it.
 */
export const attach = (
  el: HTMLElement,
  holder: object,
  baseline: ReadonlyArray<readonly [DecorationKey, unknown]>,
  addedClass: string | undefined,
  layers: WeakMap<HTMLElement, Layers>,
): (() => void) => {
  const layer: Layers = { user: new Set(), kin: new Set() }
  for (const token of cx(addedClass).split(/\s+/)) if (token && el.classList.contains(token)) layer.kin.add(token)
  layers.set(el, layer)
  const stops = baseline.map(([key, value]) => trackKey(el, holder, key, layer, value))

  return () => {
    for (const stop of stops) stop()
    if (layers.get(el) === layer) layers.delete(el)
  }
}
