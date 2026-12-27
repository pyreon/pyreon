import type { VNodeChild } from '@pyreon/core'
import { _hydration, type SlotHydrator } from './hydration-seam'

/**
 * PARKED server content: what an adoption build has not yet handed to the bind
 * line that claims it. Two kinds share one mark and one per-build list.
 *
 * A compiled TEXT slot whose server content is not one text node (#4385). A
 * text binding (`bindPolymorphicText`, `_bindText`, `_bindProp`) is
 * polymorphic: `{parts(row)}` can render `['a ', <Code/>, ' b']`, and the
 * server renders that as elements. The compiled bind still resolves its slot to
 * ONE text node, so the slot's resolved text node is a PLACEHOLDER marked with
 * where the server content is: `null` for the element's whole child list (a
 * sole slot, markers elided by SSR), or the range's open `<!--$-->` comment.
 * The binding that receives it hands its accessor to the slot hydrator
 * (`hydrateMountSlot`), which adopts the content as a live reactive slot exactly
 * as a compiled `_mountSlot` does, reporting any real divergence.
 *
 * A `_setChild` REGION (#4599): an element the template leaves empty, holding
 * the server's marker-less rendering of a structural value. The element itself
 * is marked, with the server's FIRST child as recorded by the verifier, or with
 * a fragment once user code ran (`_hideRegions` in `regions.ts`). `_setChild`
 * claims it by identity through the slot hydrator.
 *
 * Carried on the node (leak class C: never a registry), and never on a plain
 * text cell. `_hydration.parked` counts marked nodes not yet consumed, so every
 * binding outside hydration pays one integer compare and nothing else.
 */
export const PARKED: unique symbol = Symbol('pyreon.parked')
export type Parked = Node & { [PARKED]?: Node | null | undefined }

export function _park(node: Node, server: Node | null): void {
  ;(node as Parked)[PARKED] = server
  _hydration.parked++
  ;(_batch ??= []).push(node)
}

/**
 * Consume `node`'s mark: what it records (see above), or `undefined` when the
 * node is not (or no longer) parked.
 */
export function _takeParked(node: Node): Node | null | undefined {
  const server = (node as Parked)[PARKED]
  if (server !== undefined) {
    ;(node as Parked)[PARKED] = undefined
    _hydration.parked--
  }

  return server
}

/**
 * The nodes parked during ONE adoption build. A binding that writes `.data`
 * directly (the selector-ternary and signal-method emits) never consumes a text
 * mark, and a region the client renders empty is never claimed. The build that
 * parked them settles what is left after its bind (`sweepParkedTexts` in
 * `template-adopt.ts`, and `_settleRegions` in `regions.ts`):
 * after a completed bind the unclaimed server content goes (what a clone
 * renders) and the change is reported; after a bind that THREW every mark is
 * released and nothing is removed. Frames nest (a bind hydrates holes and
 * regions whose components build their own templates): save/restore, never
 * reset.
 */
export let _batch: Node[] | null = null

export function _beginParkBatch(): Node[] | null {
  const prev = _batch
  _batch = null

  return prev
}

/** Close the batch opened by `_beginParkBatch`; returns what it parked. */
export function _endParkBatch(prev: Node[] | null): Node[] | null {
  const mine = _batch
  _batch = prev

  return mine
}

/**
 * If `text` is a parked slot placeholder, remove it and adopt the server content
 * for `child`; returns the slot's cleanup, or `null` for an ordinary text node.
 */
export function _adoptParkedText(text: Text, child: () => VNodeChild): (() => void) | null {
  const open = _takeParked(text) as Comment | null | undefined
  if (open === undefined) return null
  const parent = text.parentNode as Node
  parent.removeChild(text)

  // The binding's accessor IS a reactive child: the hydrator primes it once.
  // A placeholder is only ever parked by an adoption build, and adoption runs
  // under `hydrateRoot`, which registered the hydrator first.
  return (_hydration.slot as SlotHydrator)(child as unknown as VNodeChild, parent, open)
}
