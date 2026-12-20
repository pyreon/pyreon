import type { ClassValue } from '@pyreon/core'
import { cx, toKebabCase } from '@pyreon/core'
import { isDynamicProp, readLiveValue } from './live-prop'
import type { CSSProperties } from './types'
import type { Layers } from './utils'
import { consumerRef, layers, mergeRefs, mergeStyles } from './utils'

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

export type DecorationKey = 'class' | 'style'

/** The user's class now: an accessor is called once, untracked. */
export const decorationClass = (holder: object): ClassValue =>
  readLiveValue<ClassValue>(holder, 'class')

/** The user's style now: an accessor is called once, untracked. */
export const decorationStyle = (holder: object): CSSProperties | string | undefined =>
  readLiveValue<CSSProperties | string>(holder, 'style')

/** Class tokens of a class value. */
export const classTokens = (value: unknown): string[] => cx(value as ClassValue).split(/\s+/).filter(Boolean)

let tracker: Promise<typeof import('./live-track')> | undefined
/**
 * The diff that applies the user's later changes. It is loaded on first use,
 * so an app whose kinetic class and style are never functions does not ship
 * it. Exported for tests, which await it before changing a signal.
 */
export const loadTracker = (): Promise<typeof import('./live-track')> => (tracker ??= import('./live-track'))

/**
 * A ref that keeps the holder's `class` / `style` (the given keys) live on the
 * element it receives, or `undefined` when none of them can change: a static
 * value costs nothing.
 *
 * `added` is what kinetic merged into the first render: its class tokens and
 * the style properties it owns. On attach the element's two owners are
 * recorded (`layers`): the user's class tokens now, and kinetic's. From then on
 * kinetic's own add/remove/assign and the user's diff each keep what the other
 * still holds, and a style property kinetic has written keeps kinetic's value.
 *
 * The baseline for the diff is the value when the element attaches, which is
 * the value the first render wrote, so a change made before the diff module
 * has loaded is applied once it has. A detach stops the tracker; a remounted
 * element gets a fresh one.
 */
export const liveDecorationRef = (
  holder: object,
  keys: readonly DecorationKey[],
  added: { readonly class?: string | undefined; readonly style?: CSSProperties | undefined } = {},
): ((el: HTMLElement | null) => void) | undefined => {
  const live = keys.filter((key) => isDynamicProp(holder, key))
  if (live.length === 0) return undefined
  let stop = (): void => {}

  return (el) => {
    stop()
    if (!el) return
    const layer: Layers = {
      user: new Set(live.includes('class') ? classTokens(decorationClass(holder)) : []),
      kin: new Set(classTokens(added.class)),
      owned: new Set(Object.keys(added.style ?? {}).map(toKebabCase)),
    }
    const baseline = { class: decorationClass(holder), style: decorationStyle(holder) }
    let stops: Array<() => void> | undefined
    layers.set(el, layer)
    stop = () => {
      stops ??= []
      for (const s of stops) s()
      if (layers.get(el) === layer) layers.delete(el)
    }
    void loadTracker().then((m) => {
      stops ??= live.map((key) => m.trackKey(el, holder, key, layer, baseline[key]))
    })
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
  const live = liveDecorationRef(props, ['style'], { style: added })
  if (live) extra.ref = mergeRefs(consumerRef<HTMLElement>(props), live)

  return extra
}

/**
 * The props kinetic renders its element with: the user's class and style (as
 * they are now) merged with kinetic's hidden state, plus `ref` with the live
 * tracker merged in. A key is taken over when kinetic adds to it, or, on a DOM
 * element (`element`), when the user's value can change: the renderer would
 * otherwise rewrite the whole attribute on each change and wipe the phase
 * classes and styles kinetic sets mid-animation. Any other key flows through
 * untouched and stays live the ordinary way; a component child keeps its own
 * accessor, since kinetic cannot know where it puts it.
 */
export const decoratedProps = (
  holder: object,
  hidden: { readonly class?: string | undefined; readonly style?: CSSProperties | undefined },
  ref: (el: HTMLElement | null) => void,
  element: boolean,
): Record<string, unknown> => {
  const extra: Record<string, unknown> = {}
  const keys: DecorationKey[] = []
  for (const key of ['class', 'style'] as const) {
    if (!hidden[key] && !(element && isDynamicProp(holder, key))) continue
    extra[key] =
      key === 'class'
        ? cx([decorationClass(holder), hidden.class])
        : mergeStyles(decorationStyle(holder), hidden.style)
    keys.push(key)
  }
  const live = liveDecorationRef(holder, keys, hidden)
  extra.ref = live ? mergeRefs(ref, live) : ref

  return extra
}
