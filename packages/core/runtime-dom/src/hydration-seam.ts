import type { NativeItem, VNodeChild } from '@pyreon/core'
import type { CachedTemplate } from './template-cache'

/**
 * What hydration puts into the code that mounts. All of it is empty until
 * `hydrateRoot` runs, and what fills it is in files that only `hydrate.ts`
 * imports (`template-adopt.ts`, `parked-text.ts`, `regions.ts`), so an app that
 * never hydrates does not carry them.
 *
 * Nothing here may import one of those files.
 */

export type Bind = (el: HTMLElement) => (() => void) | null

/** Builds a template while the markup of a server is walked. Only set in that time: any other build is a clone. */
export let _adoptTpl: ((tpl: CachedTemplate, html: string, bind: Bind, flags: number) => NativeItem) | null = null

export function _setAdoptTpl(adopt: typeof _adoptTpl): void {
  _adoptTpl = adopt
}

/** Hydrates a component child whose element is a mount hole, `null` for any other. Only set while a bind with holes runs. */
export let _adoptHole: ((child: VNodeChild | VNodeChild[], el: Element) => (() => void) | null) | null = null

export function _setAdoptHole(adopt: typeof _adoptHole): void {
  _adoptHole = adopt
}

/** Adopts what the server rendered where a text was expected, `null` for an ordinary text. Only set while such content waits. */
export let _adoptText: ((text: Text, child: () => VNodeChild) => (() => void) | null) | null = null

export function _setAdoptText(adopt: typeof _adoptText): void {
  _adoptText = adopt
}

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

export let _slotHydrator: SlotHydrator | null = null
/** Where the server's content of an adopted slot starts, `undefined` for the placeholder of a clone. */
export let _serverSlot: ((placeholder: Node, sole: boolean | 0 | 1 | null | undefined) => Comment | Text | null | undefined) | null = null
/** The text node of an adopted text slot, `null` for the placeholder of a clone. */
export let _serverText: ((parent: Node, placeholder: Node) => Text | null) | null = null

/**
 * Called before a compiled bind hands an element to USER code (`_ref`, a spread
 * through `applyPropsWithRef`): `_hideRegions` in `regions.ts` hides the server
 * content of the running build's regions, so that code sees each element as a
 * fresh render's clone has it, empty.
 */
export let _userCodeHook: ((el: Element) => void) | null = null

/** Registered by `hydrateRoot`. */
export function _setSlots(hydrator: SlotHydrator, slot: typeof _serverSlot, text: typeof _serverText, hide: typeof _userCodeHook): void {
  _slotHydrator = hydrator
  _serverSlot = slot
  _serverText = text
  _userCodeHook = hide
}

let _walkActive = false

/** Returns the PREVIOUS value, so callers can save and restore: hydration roots nest. */
export function _setWalkActive(v: boolean): boolean {
  const prev = _walkActive
  _walkActive = v

  return prev
}

/** True during a synchronous hydration walk: elements are adopted, not new. */
export const _isHydrationActive = (): boolean => _walkActive
