import type { ClassValue } from '@pyreon/core'
import { cx, toKebabCase } from '@pyreon/core'
import { _isHydrationActive } from '@pyreon/runtime-dom/internal'
import { isDynamicProp, readLiveValue } from './live-prop'
import { attach, parsed } from './live-track'
import type { CSSProperties } from './types'
import { layers, mergeRefs, mergeStyles } from './utils'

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
 * the ref `decoratedProps` adds (the diff in `live-track.ts`), which diffs only the USER's class tokens and style
 * declarations on the element. It never rewrites the whole attribute, because
 * kinetic adds and removes its own phase classes and styles on the same
 * element imperatively, and a rewrite would wipe them: an element hidden by its
 * `leaveTo` class would show again when the user's class changed.
 */

export type DecorationKey = 'class' | 'style'

/** The user's class now: an accessor is called once, untracked. */
export const decorationClass = (holder: object): ClassValue =>
  readLiveValue<ClassValue>(holder, 'class')

/** The user's style now: an accessor is called once, untracked. */
export const decorationStyle = (holder: object): CSSProperties | string | undefined =>
  readLiveValue<CSSProperties | string>(holder, 'style')

/**
 * The props kinetic renders its element with: the user's class and style (as
 * they are now) merged with kinetic's own (`added`: the hidden state, the
 * stagger variables, the collapse height), plus `ref` with the live tracker
 * merged in.
 *
 * A key is taken over when kinetic adds to it, or, on a DOM element (`type` is
 * a tag name), when the user's value can change: the renderer would otherwise
 * rewrite the whole attribute on each change and wipe the phase classes and
 * styles kinetic sets mid-animation. Any other key flows through untouched and
 * stays live the ordinary way; a component child keeps its own accessor, since
 * kinetic cannot know where it puts it.
 *
 * A taken-over key whose value can change is followed by the tracker in
 * `live-track.ts`, attached by the ref. Its baseline is the user's value at
 * attach, which is what the first render wrote. A detach stops it; a remounted
 * element gets a fresh one. A static value costs no ref and no tracker.
 */
export const decoratedProps = (
  holder: object,
  added: { readonly class?: string | undefined; readonly style?: CSSProperties | undefined },
  ref: (el: HTMLElement | null) => void,
  type: unknown = '',
): Record<string, unknown> => {
  const extra: Record<string, unknown> = { ref }
  const live: DecorationKey[] = []
  for (const key of ['class', 'style'] as const) {
    const dynamic = isDynamicProp(holder, key)
    if (!added[key] && !(dynamic && typeof type === 'string')) continue
    extra[key] =
      key === 'class'
        ? cx([decorationClass(holder), added.class])
        : mergeStyles(decorationStyle(holder), added.style)
    if (dynamic) live.push(key)
  }
  if (live.length === 0) return extra
  let stop: (() => void) | undefined
  extra.ref = mergeRefs(ref, (el: HTMLElement | null) => {
    stop?.()
    if (!el) return
    // Each live key with the user's value now: the diff's baseline. Attached
    // synchronously, as every other binding is: a change made right after the
    // mount lands in the same flush. (It used to load as a lazy chunk, so the
    // class lagged until the chunk arrived and stayed frozen if it never did.)
    stop = attach(el, holder, live.map((key) => [key, readLiveValue(holder, key)] as const), added.class, layers)
  })

  return extra
}

/**
 * Takes the declarations `written`, which kinetic put on the element, off
 * again: each one gets the user's own value back, as it is now and with its
 * `!important`, or goes.
 *
 * One that has another value by now was written by someone else and stays. The
 * comparison is with what the browser reads (units, shorthands, `--x`).
 */
export const giveBack = (el: HTMLElement, holder: object, written: CSSProperties | undefined): void => {
  const theirs = parsed(el, written)
  const own = parsed(el, decorationStyle(holder))
  for (let i = 0; i < theirs.length; i++) {
    const name = theirs[i] as string
    if (el.style.getPropertyValue(name) !== theirs.getPropertyValue(name)) continue
    el.style.setProperty(name, own.getPropertyValue(name), own.getPropertyPriority(name))
  }
  // A shorthand with a `var()` has no value for each of its names: it comes back as a whole.
  for (const key of Object.keys(written ?? {})) {
    const name = toKebabCase(key)
    const value = own.getPropertyValue(name)
    if (value && !el.style.getPropertyValue(name)) el.style.setProperty(name, value, own.getPropertyPriority(name))
  }
}

/** Kinetic's own class and style on an element that is hidden. */
export interface HiddenState {
  readonly class?: string | undefined
  readonly style: CSSProperties | undefined
}

/**
 * The ref of an element that is open from the first render in the browser.
 *
 * The server may have sent the same element hidden (a stored "open", a media
 * query): then its hidden class and style are still there, and an open element
 * renders neither, so nothing took them off and it stayed invisible until it
 * was closed and opened again. This takes them off while the page of the server
 * is taken over, before `ref` can start an animation.
 *
 * An element the server sent open is left as it is:
 * - The hidden class goes only when all of it is at the end, where the server
 *   adds it: one name of it may be the element's own. A `class` the user gives
 *   is written in full by the renderer and needs nothing.
 * - A declaration goes only when it has the hidden value (`giveBack`).
 */
export const shownRef = (
  holder: object,
  hidden: HiddenState,
  ref: (el: HTMLElement | null) => void,
): ((el: HTMLElement | null) => void) => {
  if (!_isHydrationActive()) return ref

  return (el) => {
    if (el) {
      const { classList } = el
      const added = 'class' in holder ? undefined : hidden.class
      if (added && ` ${classList.value}`.endsWith(` ${added}`)) {
        classList.value = classList.value.slice(0, -added.length - 1)
      }
      giveBack(el, holder, hidden.style)
    }
    ref(el)
  }
}
