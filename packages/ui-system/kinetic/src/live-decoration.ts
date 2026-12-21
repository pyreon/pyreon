import type { ClassValue } from '@pyreon/core'
import { cx } from '@pyreon/core'
import { isDynamicProp, readLiveValue } from './live-prop'
import { attach } from './live-track'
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
