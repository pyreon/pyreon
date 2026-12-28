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
 * What hydration puts into the code that mounts: one object, which
 * `hydrateRoot` fills (`_installAdoption` in `template-adopt.ts`). What it
 * brings is in files that only `hydrate.ts` imports, so an app that never
 * hydrates does not carry them. Nothing here may import one of those files.
 *
 * `slot` says for all of them whether they are there: one test, and none of the
 * others is asked in an app that only mounts.
 */
export interface Hydration {
  /** Builds a template: on the server node that waits for it, later at its cursor, or from a clone. */
  tpl: (tpl: CachedTemplate, html: string, bind: Bind, flags: number) => NativeItem
  /** Hydrates a component child whose element is a mount hole, `null` for any other. */
  hole: (child: VNodeChild | VNodeChild[], el: Element) => (() => void) | null
  slot: SlotHydrator | null
  /** Where the server's content of an adopted slot starts, `undefined` for the placeholder of a clone. */
  open: (placeholder: Node, sole: boolean | 0 | 1 | null | undefined) => Comment | Text | null | undefined
  /** The text node of an adopted text slot, `null` for the placeholder of a clone. */
  sent: (parent: Node, placeholder: Node) => Text | null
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

export const _hydration = { slot: null, hide: null, parked: 0, walks: false } as unknown as Hydration

export const _isHydrationActive = (): boolean => _hydration.walks
