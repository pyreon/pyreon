import type { ClassValue } from '@pyreon/core'
import { cx } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { isDynamicProp, readLiveValue } from './live-prop'
import type { CSSProperties } from './types'
import { consumerRef, mergeRefs, mergeStyles, styleText } from './utils'

/**
 * The user's `class` / `style` where kinetic merges its own into them (#5197).
 *
 * The initially-hidden render, the hidden fallback, the stagger variables and
 * the collapse wrapper all write ONE merged class and style: the user's value
 * plus kinetic's hidden state. Merging an accessor (`class={() => …}`, what a
 * compiled component prop passes) through `cx` or an object spread dropped it,
 * and a compiled `_rp` getter kept the value it had at setup.
 *
 * The first render takes the user's value as it is now (`decorationClass` / `decorationStyle`), so
 * the server and the first client paint agree. Later changes are applied by
 * `liveDecorationRef`, which diffs only the USER's class tokens and style
 * declarations on the element. It never rewrites the whole attribute, because
 * kinetic adds and removes its own phase classes and styles on the same
 * element imperatively, and a rewrite would wipe them: an element hidden by its
 * `leaveTo` class would show again when the user's class changed.
 */

type DecorationKey = 'class' | 'style'

/** The user's class now: an accessor is called once, untracked. */
export const decorationClass = (holder: object): ClassValue =>
  readLiveValue<ClassValue>(holder, 'class')

/** The user's style now: an accessor is called once, untracked. */
export const decorationStyle = (holder: object): CSSProperties | string | undefined =>
  readLiveValue<CSSProperties | string>(holder, 'style')

/**
 * The user's value as entries the diff compares: class tokens (`token → ''`),
 * or style declarations as the browser parses them (`property → value`, the
 * way it reads back what the renderer wrote). A detached scratch declaration
 * from the element's own document does the CSS-text parsing, `url(a;b)` and shorthands included.
 */
const entries = (el: HTMLElement, key: DecorationKey, value: unknown): Map<string, string> => {
  const out = new Map<string, string>()
  if (key === 'class') {
    for (const token of cx(value as ClassValue).split(/\s+/)) if (token) out.set(token, '')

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

/**
 * Follows one key: each run diffs the user's new entries against the last and
 * touches only what changed. The baseline is the value now, which is what the
 * first render wrote.
 */
const trackKey = (el: HTMLElement, holder: object, key: DecorationKey): (() => void) => {
  const isClass = key === 'class'
  let prev = entries(el, key, readLiveValue(holder, key))
  const e = effect(() => {
    const raw = (holder as Record<string, unknown>)[key]
    const next = entries(el, key, typeof raw === 'function' ? (raw as () => unknown)() : raw)
    for (const name of prev.keys()) {
      if (next.has(name)) continue
      if (isClass) el.classList.remove(name)
      else el.style.removeProperty(name)
    }
    for (const [name, value] of next) {
      if (prev.get(name) === value) continue
      if (isClass) el.classList.add(name)
      else el.style.setProperty(name, value)
    }
    prev = next
  })

  return () => e.dispose()
}

/**
 * A ref that keeps the holder's `class` / `style` (the given keys) live on the
 * element it receives, or `undefined` when none of them can change: a static
 * value costs nothing.
 *
 * The baseline for the diff is the value when the element attaches, which is
 * the value the first render wrote. Each attach starts a fresh tracker and a
 * detach stops it, so a remounted element is followed, not the old one.
 */
export const liveDecorationRef = (
  holder: object,
  keys: readonly DecorationKey[],
): ((el: HTMLElement | null) => void) | undefined => {
  const live = keys.filter((key) => isDynamicProp(holder, key))
  if (live.length === 0) return undefined
  let stops: Array<() => void> = []

  return (el) => {
    for (const stop of stops) stop()
    stops = []
    if (!el) return
    stops = live.map((key) => trackKey(el, holder, key))
  }
}

/**
 * The extra props that add kinetic's `style` to a child it clones (the stagger
 * variables), keeping the child's own style live. The child's own `ref` is
 * still called: it is read when the element attaches, as `consumerRef` does.
 */
export const withAddedStyle = (
  props: Record<string, unknown>,
  added: CSSProperties,
): Record<string, unknown> => {
  const extra: Record<string, unknown> = { style: mergeStyles(decorationStyle(props), added) }
  const live = liveDecorationRef(props, ['style'])
  if (live) extra.ref = mergeRefs(consumerRef<HTMLElement>(props), live)

  return extra
}

/**
 * The props of the initially-hidden render: the user's class and style (as they
 * are now) merged with kinetic's hidden state, plus `ref` with the live tracker
 * merged in. Only a key kinetic actually adds to is overridden; otherwise the
 * user's own prop flows through untouched and stays live the ordinary way.
 */
export const hiddenRenderProps = (
  holder: object,
  hidden: { readonly class?: string | undefined; readonly style?: CSSProperties | undefined },
  ref: (el: HTMLElement | null) => void,
): Record<string, unknown> => {
  const extra: Record<string, unknown> = {}
  const keys: DecorationKey[] = []
  if (hidden.class) {
    extra.class = cx([decorationClass(holder), hidden.class])
    keys.push('class')
  }
  if (hidden.style) {
    extra.style = mergeStyles(decorationStyle(holder), hidden.style)
    keys.push('style')
  }
  const live = liveDecorationRef(holder, keys)
  extra.ref = live ? mergeRefs(ref, live) : ref

  return extra
}
