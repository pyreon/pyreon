import { _of, _ownEnd } from '@pyreon/reactivity/internal'
import { createContext, useContext } from './context'
import { _createVNode } from './h'
import type { CleanupFn, ComponentFn, Props, VNode, VNodeChild } from './types'
import { _PortalIds } from './unique-id'

/**
 * Symbol used as the VNode type for a Portal — runtime-dom mounts the
 * children into `target` instead of the normal parent. Named as `ForSymbol` is.
 */
export const PortalSymbol: unique symbol = Symbol(process.env.NODE_ENV === 'production' ? 'pyreon.Portal' : `pyreon.Portal ${import.meta.url}`)

/** What a Portal can put its content in. */
type PortalTarget = Element | ShadowRoot

export interface PortalProps {
  /**
   * Where the children go: an element or a shadow root, or a function that returns it. Leave it out for `document.body`.
   *
   * The function runs in the browser only, when the Portal mounts, and must find the element in the document then. Use it in code that also renders on the
   * server, where reading `document` in the prop itself throws before the Portal is even created.
   */
  target?: PortalTarget | (() => PortalTarget | null | undefined) | undefined
  children?: VNodeChild
}

/** Wraps the content of a portal, for a scope that reaches its content through the DOM. */
export type PortalWrapper = (children: VNodeChild, target: PortalTarget) => VNodeChild

/**
 * The DOM scope a portal takes with it. Context follows the component tree into
 * a portal, but CSS follows the DOM: a provider that scopes styles with an
 * element (CSS variables, a mode attribute) provides the wrapper that gives the
 * content of every portal below it the same scope. Called when the portal mounts,
 * so never on the server and never without a target.
 */
export const PortalWrapperContext = /* @__PURE__ */ createContext<PortalWrapper | null>(null)

/** Told about a portal that opens: the comments around its content. Returns what to call when it closes. */
export type PortalListener = (start: Comment, end: Comment) => () => void

/**
 * Who asks which portals its component tree opens. The content lies elsewhere in the page, so the DOM does not say whose it is.
 * A listener tells the one it found, so everybody further up hears of the portal too.
 */
export const PortalListenerContext = /* @__PURE__ */ createContext<PortalListener | null>(null)

type MountRoot = (child: VNodeChild, parent: Node, anchor: Node | null) => CleanupFn

/** What `runtime-dom` asks about live Portals while it hydrates. Empty until a Portal has mounted. */
export interface PortalHost {
  /** The first live Portal in `parent`, where the content of its own ends. */
  end?: ((parent: Node) => ChildNode | null) | undefined
}

/** The props of the vnode `Portal()` returns. It brings its mount function, so only an app with a Portal bundles that. */
export interface PortalVNodeProps {
  target: PortalTarget | null
  children: VNodeChild
  _mount: typeof mountPortal
}

/**
 * The start comments of the live Portals, by target. Held by identity: a page saved from a browser can hold a
 * `<!--portal-->` that no Portal owns. A target is in the map only while a Portal is live in it, and closing twice
 * changes nothing.
 */
const starts = /* @__PURE__ */ new Map<Node, Set<Node>>()

function firstPortal(parent: Node): ChildNode | null {
  const own = starts.get(parent)
  if (own === undefined) return null
  let node = parent.firstChild
  while (node !== null && !own.has(node)) node = node.nextSibling

  return node
}

function opened(target: Node, start: Comment): void {
  const own = starts.get(target)
  if (own) own.add(start)
  else starts.set(target, new Set([start]))
}

function closed(target: Node, start: Comment): void {
  const own = starts.get(target)
  if (own?.delete(start) && own.size === 0) starts.delete(target)
}

/** Mount a Portal's content into its target. Returns what removes it again. */
function mountPortal(props: PortalVNodeProps, mountRoot: MountRoot, delegate: (root: PortalTarget) => void, host: PortalHost): CleanupFn {
  const mark = _of.l.length
  const { target, children } = props
  if (!target) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        '[Pyreon] <Portal> received a falsy `target`, so it renders nothing. Provide a DOM element, or a function ' +
          'that returns one. The element must be in the document before the Portal mounts.',
      )
    }

    return () => {}
  }
  if (process.env.NODE_ENV !== 'production' && !(target instanceof Node)) {
    console.warn(
      `[Pyreon] <Portal> target must be a DOM node. Received ${typeof target}. ` +
        'Use document.getElementById() or a ref to get the target element.',
    )
  }
  // Portal content lives OUTSIDE the app's mount container, so delegated events
  // bubbling from it never reach the app root's listener — every delegated
  // handler inside a portal was silently dead. Make the Portal own its
  // delegation root. Safe when the target is an ANCESTOR of the app root
  // (document.body): the per-dispatch DELEGATED_ELEMENTS invoked-set makes an
  // outer root skip elements an inner one already handled. Idempotent.
  delegate(target)
  // Portal content mounts into `target` (e.g. document.body) — a LIVE parent
  // NOT removed as a unit, so mountRoot's cleanup does not remove the DOM.
  // Without an explicit remover a portaled modal / toast / tooltip LEAKS into
  // the target forever once its owner unmounts. Bracket the content with
  // comment markers and remove everything between them on dispose; mounting
  // before `portalEnd` keeps reactive content inside the bracket.
  const portalStart = target.ownerDocument.createComment('portal')
  const portalEnd = target.ownerDocument.createComment('/portal')
  target.appendChild(portalStart)
  target.appendChild(portalEnd)
  opened(target, portalStart)
  host.end = firstPortal
  const closing = useContext(PortalListenerContext)?.(portalStart, portalEnd)
  let disposePortal: CleanupFn = () => {}
  const end = (): void => {
    disposePortal()
    let node: ChildNode | null = portalStart.nextSibling
    while (node && node !== portalEnd) {
      const next = node.nextSibling
      node.remove()
      node = next
    }
    portalStart.remove()
    portalEnd.remove()
    closed(target, portalStart)
    closing?.()
  }
  // Before the content too: what a failed build leaves in the target, nobody else removes.
  _ownEnd(mark, end)
  const wrap = useContext(PortalWrapperContext)
  disposePortal = mountRoot(wrap ? wrap(children, target) : children, target, portalEnd)

  return _ownEnd(mark, end)
}

/**
 * Portal — renders `children` into a different DOM node than the
 * current parent tree.
 *
 * Useful for modals, tooltips, dropdowns, and any overlay that needs to
 * escape CSS overflow/stacking context restrictions.
 *
 * On the server a Portal renders nothing and its content does not run: the
 * content belongs to its target, which only the browser has. Hydration mounts
 * it, so what the content does (`useHead`, queries) starts in the browser.
 *
 * @example
 * // Render a modal in `document.body`, wherever <Modal> is used in the tree:
 * <Portal>
 *   <Modal onClose={close} />
 * </Portal>
 *
 * // Or in an element of your own:
 * <Portal target={() => document.getElementById('modals')}>
 *   <Modal onClose={close} />
 * </Portal>
 */
export function Portal(props: PortalProps): VNode {
  return _createVNode(
    PortalSymbol,
    {
      // Read when the Portal mounts, so never on the server.
      get target() {
        const target = props.target
        return typeof target === 'function' ? target() : target === undefined ? document.body : target
      },
      _mount: mountPortal,
      // The content numbers its unique ids apart from the page's: the server
      // did not run it, so counting it would shift every id after the Portal.
      children: _createVNode(_PortalIds as ComponentFn, props as unknown as Props, [], null),
    },
    [],
    null,
  )
}
