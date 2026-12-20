import { effect } from '@pyreon/reactivity'
import { classTokens, type DecorationKey } from './live-decoration'
import type { CSSProperties } from './types'
import { type Layers, styleText } from './utils'

/**
 * The diff behind `liveDecorationRef` (#5197), loaded only once a kinetic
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
    for (const token of classTokens(value)) out.set(token, '')

    return out
  }
  const scratch = el.ownerDocument.createElement('i').style
  // An object goes through the renderer's own object → CSS text rules.
  scratch.cssText =
    typeof value === 'string' ? value : value && typeof value === 'object' ? styleText(value as CSSProperties) : ''
  for (let i = 0; i < scratch.length; i++) {
    const name = scratch[i] as string
    out.set(name, scratch.getPropertyValue(name))
  }

  return out
}

/** Kinetic owns `name` when it wrote it or the shorthand it belongs to (`transition` owns `transition-delay`). */
const owns = (layer: Layers, name: string): boolean => {
  for (const key of layer.owned) if (name === key || name.startsWith(`${key}-`)) return true

  return false
}

/**
 * Follows one key: each run diffs the user's new entries against the last and
 * touches only what changed. A class token kinetic still holds is not removed;
 * a style property kinetic owns is neither written nor removed, so kinetic's
 * value wins while it owns it, as it did when the user's style was read once.
 */
export const trackKey = (
  el: HTMLElement,
  holder: object,
  key: DecorationKey,
  layer: Layers,
  baseline: unknown,
): (() => void) => {
  const isClass = key === 'class'
  let prev = entries(el, key, baseline)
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
      } else if (!owns(layer, name)) el.style.removeProperty(name)
    }
    for (const [name, value] of next) {
      if (prev.get(name) === value) continue
      if (isClass) el.classList.add(name)
      else if (!owns(layer, name)) el.style.setProperty(name, value)
    }
    prev = next
  })

  return () => e.dispose()
}
