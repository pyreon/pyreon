import type { ClassValue } from '@pyreon/core'
import { cx, normalizeStyleValue, toKebabCase } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { isDynamicProp, readLiveValue } from './live-prop'
import type { CSSProperties } from './types'
import { consumerRef, mergeRefs, mergeStyles } from './utils'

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

const resolve = (holder: object, key: DecorationKey): unknown => {
  const value = (holder as Record<string, unknown>)[key]

  return typeof value === 'function' ? (value as () => unknown)() : value
}

const classTokens = (value: unknown): Set<string> =>
  new Set(cx(value as ClassValue).split(/\s+/).filter(Boolean))

/** `;` that is not inside parentheses (`url(a;b)`), for splitting CSS text. */
const DECLARATION_SPLIT = /;(?![^(]*\))/

/** A style object or CSS text as `property → value`, the way the renderer writes it. */
const styleDeclarations = (value: unknown): Map<string, string> => {
  const out = new Map<string, string>()
  if (typeof value === 'string') {
    for (const part of value.split(DECLARATION_SPLIT)) {
      const colon = part.indexOf(':')
      if (colon < 0) continue
      const name = part.slice(0, colon).trim()
      const text = part.slice(colon + 1).trim()
      if (name && text) out.set(name, text)
    }

    return out
  }
  if (value == null || typeof value !== 'object') return out
  for (const [key, raw] of Object.entries(value as CSSProperties)) {
    if (raw == null || raw === '') continue
    out.set(key.startsWith('--') ? key : toKebabCase(key), normalizeStyleValue(key, raw))
  }

  return out
}

const syncClass = (el: HTMLElement, prev: Set<string>, next: Set<string>): void => {
  for (const token of prev) if (!next.has(token)) el.classList.remove(token)
  for (const token of next) if (!prev.has(token)) el.classList.add(token)
}

const syncStyle = (el: HTMLElement, prev: Map<string, string>, next: Map<string, string>): void => {
  for (const name of prev.keys()) if (!next.has(name)) el.style.removeProperty(name)
  for (const [name, value] of next) if (prev.get(name) !== value) el.style.setProperty(name, value)
}

const trackKey = (el: HTMLElement, holder: object, key: DecorationKey): (() => void) => {
  if (key === 'class') {
    let prev = classTokens(decorationClass(holder))
    const e = effect(() => {
      const next = classTokens(resolve(holder, key))
      syncClass(el, prev, next)
      prev = next
    })

    return () => e.dispose()
  }
  let prev = styleDeclarations(decorationStyle(holder))
  const e = effect(() => {
    const next = styleDeclarations(resolve(holder, key))
    syncStyle(el, prev, next)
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
