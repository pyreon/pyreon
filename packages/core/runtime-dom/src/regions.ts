import { reportRegionLost } from './hydration-debug'
import { clearContent, contentEnd } from './portal-targets'
import { _batch, PARKED, type Parked, _takeParked } from './parked-text'

/**
 * The hydration side of parked server content (`parked-text.ts`): what user
 * code must not see, and what a build leaves unclaimed. The first template that
 * adopts registers it, so a bundle without one carries none of it.
 *
 * #4599 `_setChild` REGIONS. An element the template leaves EMPTY and
 * `_setChild` fills holds the server's rendering of the value, marker-less. The
 * verifier parks it when that content is not a lone text, marked with its
 * first server child (PENDING). The rule: hydration removes only what it
 * recorded as server content, and claims by element identity, never by
 * position. The claim is in the slot hydrator (`hydrateMountSlot`), which
 * `_setChild` already calls.
 */

/**
 * Whether an element that the browser renders without children keeps what it holds. A custom element fills itself, the text of a
 * `<textarea>` is its value, what stands in a `contenteditable` is what the visitor wrote, and `<html>`, `<head>` and `<body>` hold
 * more than the page. Any other element is emptied: after hydration a page is what the browser renders.
 */
export const keepsContent = (el: Element): boolean =>
  /-|^(textarea|html|head|body)$/.test(el.localName) ||
  (el.closest('[contenteditable]')?.getAttribute('contenteditable') ?? 'false') !== 'false'

/**
 * The user-code hook (`_hydration.hide`, run by `_ref` and spreads with the
 * element they receive): hide the server content of every PENDING region of
 * the running build inside that element (itself included) in a fragment, so
 * the ref or spread sees each such element empty, as a fresh render's clone has
 * it. Code that reaches a region OUTSIDE its element through the DOM sees the
 * server content, as it does any adopted node. A region an earlier text write replaced keeps its stale first child as
 * its mark, which no later check matches again.
 */
export function _hideRegions(target: Element): void {
  if (_batch === null) return
  for (const el of _batch as (Element & Parked)[]) {
    const s = el[PARKED]
    // Only regions the code's element holds: a ref on an unrelated sibling
    // must not detach and reattach server nodes (an iframe reloads, media
    // pauses, focus is lost, a custom element disconnects).
    if (el.nodeType === 1 && s != null && s.nodeType !== 11 && el.firstChild === s && !keepsContent(el) && target.contains(el)) {
      // Re-marked in place: still parked, still in this batch.
      const f = document.createDocumentFragment()
      const stop = contentEnd(el)
      while (el.firstChild !== stop) f.appendChild(el.firstChild as ChildNode)
      el[PARKED] = f
      if (process.env.NODE_ENV !== 'production') {
        ;(globalThis as { __pyreon_count__?: (name: string) => void }).__pyreon_count__?.('runtime.tpl.hide')
      }
    }
  }
}

/**
 * Settle a closed batch's regions (run first by
 * `sweepParkedTexts` in `template-adopt.ts`, which then settles the text
 * placeholders). After a completed bind: an unclaimed region
 * whose element still holds exactly the recorded content is emptied (the
 * client renders it empty, as its clone would; see `keepsContent`) and a hidden one is dropped,
 * each reported in dev (a region user code filled, whose value mounted fresh,
 * is not: that is not a server/client difference). After a bind that THREW:
 * hidden content is put back, ahead of any node user code inserted, and nothing
 * is removed (a claimed region's cleanup keeps its nodes, see `claimRegion`).
 */
export function _settleRegions(parked: Node[], done: boolean): void {
  for (const el of parked as Element[]) {
    if (el.nodeType !== 1) continue
    const s = _takeParked(el)
    if (s == null) continue
    if (s.nodeType === 11) {
      // Server nodes first; nodes user code inserted follow them.
      if (!done) el.insertBefore(s, el.firstChild)
      else if (process.env.NODE_ENV !== 'production' && !(s as { _fellBack?: true })._fellBack) {
        reportRegionLost(el, s, el.textContent ?? '')
      }
    } else if (done && el.firstChild === s && !keepsContent(el)) {
      if (process.env.NODE_ENV !== 'production') reportRegionLost(el, el, '')
      clearContent(el)
    }
  }
}
