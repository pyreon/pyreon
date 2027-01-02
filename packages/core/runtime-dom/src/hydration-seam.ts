import type { NativeItem, VNodeChild } from '@pyreon/core'
import type { CachedTemplate } from './template-cache'

export type Bind = (el: HTMLElement) => (() => void) | null

/**
 * The slot hydrator. ONE seam for a compiled `_mountSlot` / `_setChild`
 * (`template.ts`), a `_cond` and a parked text placeholder (`parked-text.ts`).
 *
 * `open === null` means a MARKER-LESS range: the slot was its element's SOLE
 * child, so SSR elided the `<!--$-->` pair and the extent is the parent's whole
 * child list. See `_mountSlot`.
 */
export type SlotHydrator = (
  children: VNodeChild | VNodeChild[],
  parent: Node,
  open: Comment | Text | null,
  unit?: 1,
) => () => void

/**
 * What a COMPILED TEMPLATE asks of hydration. `hydrateRoot` brings it
 * (`_installAdoption` in `template-adopt.ts`), from files that only
 * `hydrate.ts` imports, so an app that never hydrates does not carry them.
 * Nothing here may import one of those files.
 */
export interface Adoption {
  /** Builds a template: on the server node that waits for it, later at its cursor, or from a clone. */
  tpl: (tpl: CachedTemplate, html: string, bind: Bind, flags: number) => NativeItem
  /** Hydrates a component child whose element is a mount hole, `null` for any other. */
  hole: (child: VNodeChild | VNodeChild[], el: Element) => (() => void) | null
  slot: SlotHydrator
  /** Where the server's content of an adopted slot starts, `undefined` for the placeholder of a clone. */
  open: (placeholder: Node, sole: boolean | 0 | 1 | null | undefined) => Comment | Text | null | undefined
  /** The text node of an adopted text slot, `null` for the placeholder of a clone. */
  sent: (parent: Node, placeholder: Node) => Text | null
}

/**
 * `null` in an app that only mounts: one test, and nothing else is asked there.
 *
 * A variable of its own and no property of `_hydration`: without a compiled
 * template nothing reads it, and a minifier then drops what is written to it,
 * 3.5 KB (gzip) of a page that hydrates. It never drops a write to a property.
 * So what it brings must not read it: that is a use too, and all of it stays
 * (`hydration-code-on-demand.test.ts`).
 */
export let _adoption: Adoption | null = null

export function _setAdoption(adoption: Adoption): void {
  _adoption = adoption
}

/** What the code that an app without a template has too asks. A build that adopts sets the functions (`buildTpl`). */
export interface Hydration {
  /** Adopts what the server rendered where a text was expected, `null` for an ordinary text. Asked while `parked` is not 0. */
  text: (text: Text, child: () => VNodeChild) => (() => void) | null
  /** How many nodes hold server content that no binding has claimed yet. */
  parked: number
  /**
   * Called before a compiled bind hands an element to USER code (`_ref`, a spread
   * through `applyPropsWithRef`): `_hideRegions` in `regions.ts` hides the server
   * content of the running build's regions, so that code sees each element as a
   * fresh render's clone has it, empty.
   */
  hide: ((el: Element) => void) | null
  /** True during a synchronous hydration walk: elements are adopted, not new. */
  walks: boolean
}

export const _hydration = { hide: null, parked: 0, walks: false } as unknown as Hydration

export const _isHydrationActive = (): boolean => _hydration.walks
