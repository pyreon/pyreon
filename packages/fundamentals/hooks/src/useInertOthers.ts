import { onMount, provide, useContext } from '@pyreon/core'
import { PortalListenerContext } from '@pyreon/core/internal'
import { isServer, watch } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'

export interface UseInertOthersOptions {
  /**
   * Whether the hook is armed. Pass a getter (`() => isOpen()`) to arm/disarm
   * reactively. Defaults to `true` — the element's own lifecycle then gates
   * the hook: application follows `getEl()` (null = nothing inert), so a
   * dialog that renders only while open needs no explicit `enabled` at all.
   */
  enabled?: boolean | (() => boolean)
  /**
   * A CSS selector for elements outside that stay usable: the popup of a library that adds itself to `<body>`, such as a
   * date picker in the dialog (`'.flatpickr-calendar'`).
   */
  keep?: string | undefined
}

/** An element that stays usable, and the portals that belong to it. */
interface Panel {
  el: HTMLElement
  /** The comments around the content of each portal that the component of the panel has opened. */
  readonly portals: ReadonlySet<Node>
  /** What stays usable outside: the live regions, and what the app names with `keep`. */
  readonly keep: string
  /** Development only: the panel has named a popup that was disabled. */
  warned?: boolean
}

/** The panels that are open, in the order they were opened. A panel is in here from `open` to `close`, which its component calls. */
const panels: Panel[] = []

/** What is `inert` because of a panel. An element that was `inert` before is not in here, so it stays as it was. */
let inert = new Set<HTMLElement>()

/** Follows the page while a panel is open. */
let observer: MutationObserver | undefined

/** Never shown, so there is nothing to disable. */
const NOT_SHOWN = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'LINK', 'META'])

/** What a screen reader speaks when it changes. `inert` would silence it. */
const LIVE_REGION =
  '[aria-live]:not([aria-live="off"]),[data-live-announcer],[role="alert"],[role="status"],[role="log"],output'

/**
 * The panel that the user works in: the one opened last. When it contains other open panels, the innermost of them, because
 * panels that open together are mounted from the inside out.
 */
function panelInUse(): Panel | undefined {
  let last: Panel | undefined
  for (let i = panels.length - 1; i >= 0; i--) if (!last || last.el.contains(panels[i]!.el)) last = panels[i]

  return last
}

/** Everything outside of the panel: at each level from it up to `body`, the elements beside it. */
function outside({ el, portals, keep }: Panel): Set<HTMLElement> {
  const found = new Set<HTMLElement>()
  const { body } = el.ownerDocument

  const addChildren = (parent: Node, except?: Node): void => {
    let isOwnPortal = false
    for (const node of parent.childNodes) {
      if (portals.has(node)) isOwnPortal = !isOwnPortal
      else if (!isOwnPortal && node !== except && node instanceof HTMLElement) add(node)
    }
  }
  const add = (node: HTMLElement): void => {
    if (NOT_SHOWN.has(node.tagName) || node.matches(keep)) return
    // `inert` counts for everything inside, so an element around something that stays usable is left out, not its other children.
    if (node.querySelector(keep) || [...portals].some((mark) => node.contains(mark))) addChildren(node)
    else found.add(node)
  }

  let node: Node = el
  while (node !== body && node.parentElement) {
    addChildren(node.parentElement, node)
    node = node.parentElement
  }

  return found
}

/** Development only: an element came into the page and was disabled, while the user works in the panel. It may be a popup of it. */
function warnOfPopup(panel: Panel, changes: MutationRecord[]): void {
  if (process.env.NODE_ENV === 'production') return
  if (panel.warned || !panel.el.contains(panel.el.ownerDocument.activeElement)) return
  const popup = changes.flatMap(({ addedNodes }) => [...addedNodes]).find((node) => inert.has(node as HTMLElement))
  if (!popup) return
  panel.warned = true
  const tag = (popup.cloneNode(false) as HTMLElement).outerHTML.replace(/ inert(="")?|<\/.*$/g, '')
  console.warn(
    `[Pyreon] ${tag} was added to the page while a panel is open, so useInertOthers() disabled it. If it belongs to the ` +
      'panel, such as the popup of a date picker, name it with a CSS selector in the option `keep`: ' +
      "`useInertOthers(() => panel(), { keep: '.my-popup' })`.",
  )
}

/** Give the page the state that belongs to the open panels. */
function apply(): void {
  const panel = panelInUse()
  const next = panel ? outside(panel) : new Set<HTMLElement>()
  for (const el of inert) if (!next.has(el)) el.removeAttribute('inert')
  for (const el of next) {
    if (inert.has(el)) continue
    if (el.hasAttribute('inert')) next.delete(el)
    else el.setAttribute('inert', '')
  }
  inert = next

  if (!panel) {
    observer?.disconnect()
    observer = undefined
  } else if (!observer) {
    // What changes inside the panel does not concern the rest of the page.
    // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: a panel is there only after mount
    observer = new MutationObserver((changes) => {
      // It is disconnected with the last panel, so there is one.
      const now = panelInUse()!
      if (changes.every(({ target }) => now.el.contains(target))) return
      apply()
      if (process.env.NODE_ENV !== 'production') warnOfPopup(now, changes)
    })
    observer.observe(panel.el.ownerDocument.body, { childList: true, subtree: true })
  }
}

/**
 * Apply the native `inert` attribute to everything OUTSIDE the element returned by `getEl()`: the background becomes unfocusable,
 * unclickable and hidden from screen readers. `aria-modal="true"` only TELLS assistive tech that it is; this hook makes it TRUE.
 *
 * - **Follows the page**: what is added while the panel is open, a menu or a dialog of another part of the app, is disabled too.
 * - **Live regions stay active** wherever they are: `aria-live`, `role="alert"`, `"status"` and `"log"`, `<output>` and
 *   `[data-live-announcer]`. A toast is one, so it can be read and closed.
 * - **Portals of the panel stay active**: those that a component below the one that calls the hook opens, such as the menu of a
 *   select in the dialog.
 * - **The popup of another library** that adds itself to `<body>` is disabled, unless `keep` names it.
 * - **Several panels**: the last one opened is usable, and when it closes the one before it is.
 * - **Exact restore**: an element that was `inert` before stays so. All others get back what they had.
 * - **Reactive**: with a signal behind the getter (`() => dialogRef()`) it applies when the element mounts and ends when it
 *   unmounts (ref → null). `enabled` switches it without unmounting.
 *
 * SSR-safe (no-op on the server), self-cleaning on unmount.
 *
 * @example
 * ```tsx
 * const dialogRef = signal<HTMLElement | null>(null)
 *
 * // The dialog renders only while open, so the ref IS the lifecycle:
 * useInertOthers(() => dialogRef())
 * useFocusTrap(() => dialogRef(), { enabled: () => isOpen() })
 * ```
 */
export function useInertOthers(
  getEl: () => HTMLElement | null,
  options?: UseInertOthersOptions | boolean | (() => boolean),
): void {
  /* v8 ignore next — SSR/isServer guard; tests run with happy-dom */
  if (isServer) return

  // Normalize the overloaded 2nd arg (same shape as useFocusTrap): a
  // boolean / function is the `enabled` shorthand, an object the options bag.
  let opts: UseInertOthersOptions
  if (typeof options === 'object' && options !== null) {
    opts = options
  } else if (options === undefined) {
    opts = {}
  } else {
    opts = { enabled: options }
  }

  _lasting(useInertOthers, { getEl, opts }, (now) => {
    const portals = new Set<Node>()
    const above = useContext(PortalListenerContext)
    provide(PortalListenerContext, (start, end) => {
      portals.add(start).add(end)
      const closing = above?.(start, end)

      return () => {
        portals.delete(start)
        portals.delete(end)
        closing?.()
      }
    })

    let panel: Panel | undefined
    const hold = (el: HTMLElement | null): void => {
      // The same element again keeps its place: a dialog that opened after it stays usable.
      if (el === (panel?.el ?? null)) return
      if (el && panel) panel.el = el
      else if (el) panels.push((panel = { el, portals, keep: [LIVE_REGION, now().opts.keep].filter(Boolean).join() }))
      else {
        panels.splice(panels.lastIndexOf(panel!), 1)
        panel = undefined
      }
      apply()
    }

    onMount(() => {
      // Arming + element identity together, so flipping `enabled` OR the
      // element mounting/unmounting (signal-backed ref) both apply it anew.
      const stop = watch(
        () => {
          const { getEl: element, opts: { enabled = true } } = now()
          const armed = typeof enabled === 'function' ? enabled() : enabled

          return armed ? element() : null
        },
        hold,
        { immediate: true },
      )

      return () => {
        stop()
        hold(null)
      }
    })
  })
}

export default useInertOthers
