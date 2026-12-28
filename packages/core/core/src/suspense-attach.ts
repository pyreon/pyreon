import type { SuspenseBoundary } from './suspense-context'
import type { VNodeChild } from './types'
import { effect, getContextOwner, runUntracked, runWithContextOwner } from '@pyreon/reactivity'

type Cleanup = () => void
/** The renderer's mount function, passed in so this module needs no renderer import. */
export type SuspenseMount = (child: VNodeChild, parent: Node, anchor: Node | null) => Cleanup
/** Runs what changes the page at `at`: the renderer runs the `onMount` hooks of that when all is in its place. */
export type SuspenseOperation = (at: Node, run: (body: () => void) => void, body: () => void) => void

/**
 * The DOM half of a `<Suspense>` boundary: show its fallback while any async
 * DESCENDANT it registered is still loading (see `SuspenseBoundary` in
 * `@pyreon/core`).
 *
 * `<Suspense>`'s own accessor only sees its DIRECT child, and for that child it
 * renders the fallback INSTEAD of the child — possible because a loading direct
 * child has nothing mounted yet. A descendant deeper down is different: it only
 * exists because its ancestors inside the boundary mounted, so replacing the
 * content with the fallback would unmount those ancestors (their state, their
 * DOM, a second run of their setup and `onMount` when they come back). Vue keeps
 * such a pending tree mounted off-screen; this does the same.
 *
 * `start`/`end` delimit everything the `<Suspense>` rendered. While the boundary
 * has pending loads the nodes between them are MOVED into a detached element
 * (still mounted, still reactive — every Pyreon boundary resolves its live
 * parent through its own marker) and the fallback is mounted in their place;
 * when the last load settles, the fallback goes and the same nodes move back.
 * No descendant is torn down, so nothing is lost and nothing runs twice.
 *
 * What it returns ends the boundary, and with it what it is given: the cleanup
 * of the content.
 */
export function attachSuspenseBoundary(
  boundary: SuspenseBoundary,
  start: Comment,
  end: Comment,
  mount: SuspenseMount,
  operate: SuspenseOperation = (_at, run, body) => run(body),
): (endContent?: Cleanup) => void {
  const owner = getContextOwner()
  // An element, not a fragment: the renderer takes a fragment for nodes that
  // are already gone, and content replaced while off-screen came back twice.
  let offscreen: Element | null = null
  let fallbackCleanup: Cleanup | null = null

  const e = effect(() => {
    const pending = boundary.pending() > 0
    operate(end, runUntracked, () => {
      const parent = end.parentNode
      if (parent === null) return
      if (pending && offscreen === null) {
        offscreen = holderFor(parent)
        // Read anew for each node: a custom element may move its neighbours when
        // it is taken out of the page or put back.
        for (let node = start.nextSibling; node !== null && node !== end; node = start.nextSibling) {
          offscreen.appendChild(node)
        }
        boundary.hide(true)
        // Bracketed and removed explicitly: `mount` may hand back a no-op
        // remover for nodes it expects a freshly-built parent to take with it
        // (`_elementDepth`), and this parent outlives the fallback.
        const fbStart = document.createComment('suspense-fallback')
        parent.insertBefore(fbStart, end)
        // The fallback is no content of this boundary: it is on the page while
        // the content is not, and a load in it is for the boundary around.
        const dispose = runWithContextOwner(owner?._parent ?? null, () => mount(boundary.fallback(), parent, end))
        fallbackCleanup = () => {
          dispose()
          for (let n = fbStart.nextSibling; n !== null && n !== end; ) {
            const next: ChildNode | null = n.nextSibling
            n.remove()
            n = next
          }
          fbStart.remove()
        }
      } else if (!pending) {
        if (offscreen !== null) {
          fallbackCleanup?.()
          fallbackCleanup = null
          while (offscreen.firstChild) parent.insertBefore(offscreen.firstChild, end)
          offscreen = null
        }
        // Also when the load was over before the content left the page: hooks wait since it began.
        boundary.hide(false)
      }
    })
  })

  return (endContent) => {
    // First, or content that ends would be put back: the last one in it that waits is gone then.
    e.dispose()
    // Before the fallback, whose cleanup may write what the content reads. Content
    // still off-screen resolves its live parent; only the delimiters are ours.
    endContent?.()
    fallbackCleanup?.()
    fallbackCleanup = null
    offscreen = null
    start.parentNode?.removeChild(start)
    end.parentNode?.removeChild(end)
  }
}

/**
 * Where the content of `parent` waits. What is created in it meanwhile takes its
 * namespace from it, so SVG and MathML wait in a copy of their own parent. HTML
 * takes a `div`: a copy of a custom element would start a second one.
 */
function holderFor(parent: Node): Element {
  const ns = (parent as Element).namespaceURI

  return ns && !ns.endsWith('xhtml')
    ? (parent.cloneNode() as Element)
    : (parent.ownerDocument as Document).createElement('div')
}
