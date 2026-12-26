/**
 * The open layers of the page, and where Tab goes in them: one list for `useFocusTrap` of `@pyreon/hooks` and
 * `useOverlay` of `@pyreon/elements`. With a list each, two dialogs on top of each other both answer the same Tab. It
 * lives in core because `@pyreon/ui-system` packages may not depend on `@pyreon/fundamentals`, as `scroll-lock.ts`.
 *
 * A layer is added when it opens, so the last one is on top. The topmost that traps the focus answers Tab:
 * - Inside it, Tab goes round at the ends.
 * - From outside, Tab goes to its first control and Shift+Tab to its last.
 * - A layer that was opened from it, wherever that stands in the document, has a Tab order of its own. At its ends Tab
 *   goes on from the control that opened it.
 * - The popup of another library, which is not in the list, keeps the order of the browser if it stands after it.
 */
import { isServer } from '@pyreon/reactivity'

export interface Layer {
  /** Its element. `null` while there is none: the layer is passed over. */
  el: () => HTMLElement | null
  /** The control that opened it. */
  opener?: () => HTMLElement | null
  /** Whether Tab stays in it. Asked at each event, because the answer can change without a signal. */
  traps: () => boolean
  /** Bring the focus back that a click or a call of `focus()` took out of it. */
  recapture?: (el: HTMLElement) => void
}

const layers: Layer[] = []

// What `compareDocumentPosition` answers. The names on `Node` are long, and stay so in a bundle.
const APART = 1
const BEFORE = 2
const AFTER = 4

/** Add a layer that opens. The function that it returns takes it out again, in any order with the others. */
export function openLayer(layer: Layer): () => void {
  /* v8 ignore next — SSR guard; the suite runs under happy-dom */
  if (isServer) return () => {}
  layers.push(layer)
  if (layers.length === 1) {
    // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- one pair for all open layers: no component owns it
    document.addEventListener('keydown', onKeydown)
    // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- as above
    document.addEventListener('focusin', onFocusIn)
  }

  return () => {
    const at = layers.lastIndexOf(layer)
    if (at === -1) return
    layers.splice(at, 1)
    if (layers.length > 0) return
    document.removeEventListener('keydown', onKeydown)
    document.removeEventListener('focusin', onFocusIn)
  }
}

function topTrap(): { el: HTMLElement; layer: Layer } | undefined {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i] as Layer
    const el = layer.traps() ? layer.el() : null
    if (el) return { el, layer }
  }

  return undefined
}

/** The focused element as the tree of `el` sees it: in a shadow tree the document names only the host. */
function focusedFor(el: HTMLElement): Element {
  const { activeElement } = el.getRootNode() as Document | ShadowRoot

  return activeElement ?? el.ownerDocument.activeElement ?? el.ownerDocument.body
}

function onKeydown(e: KeyboardEvent): void {
  // A control can use Tab itself, as a code editor does to indent. Its handler ran before this one.
  const top = e.key === 'Tab' && !e.defaultPrevented ? topTrap() : undefined
  if (!top) return
  const { el, layer } = top
  const stops = getFocusable(el)
  const stay = layer.recapture ? undefined : el
  const to = stops.length > 0 ? nextStop(el, stops, focusedFor(el), e.shiftKey) : stay
  if (!to) return
  e.preventDefault()
  to.focus()
}

/** Where Tab goes from `active`. `undefined`: where the browser takes it. */
function nextStop(el: HTMLElement, stops: HTMLElement[], active: Element, back: boolean): HTMLElement | undefined {
  const end = stops[back ? stops.length - 1 : 0]
  if (el.contains(active)) return isLast(stops, active, back) ? end : undefined
  const { path, from } = openedFrom(el, active)
  if (path[0] && from) {
    if (!el.contains(from)) return end

    return isLast(getFocusable(path[0].own), active, back) ? (onward(path, el, back) ?? end) : undefined
  }

  return el.compareDocumentPosition(active) & (AFTER | APART) ? undefined : end
}

/** From the end of a layer Tab goes on from the control that opened it, in the layer around that one or in `el`. */
function onward(path: Opened[], el: HTMLElement, back: boolean): HTMLElement | undefined {
  for (const [i, { opener }] of path.entries()) {
    const stops = getFocusable(path[i + 1]?.own ?? el)
    const at = stops.findIndex((stop) => opener?.contains(stop))
    const to = stops[back ? at : at + 1]
    if (to) return to
  }

  return undefined
}

/** Whether no stop comes after `active` in the direction of Tab. */
function isLast(stops: HTMLElement[], active: Element, back: boolean): boolean {
  const at = stops.indexOf(active as HTMLElement)
  if (at !== -1) return at === (back ? 0 : stops.length - 1)
  const ahead = back ? BEFORE : AFTER

  // Text that takes the focus. A component with controls in a shadow tree is no stop either, and has some of its own.
  return active.hasAttribute('tabindex') && !stops.some((stop) => active.compareDocumentPosition(stop) & ahead)
}

type Opened = { own: HTMLElement; opener: HTMLElement | null }

/**
 * The open layers around `node`: the innermost, the one that it was opened from, and so on. `from` is what opened the
 * last of them, which is in `el` if they belong to it, and `null` if that is not known or not in the page any more.
 */
function openedFrom(el: HTMLElement, node: Node): { path: Opened[]; from: Node | null } {
  const path: Opened[] = []
  let from: Node | null = node
  for (let i = layers.length - 1; i >= 0 && !el.contains(from); i--) {
    const layer = layers[i] as Layer
    const own = layer.el()
    if (!own?.contains(from)) continue
    const opener = layer.opener?.() ?? null
    path.push({ own, opener })
    from = opener?.isConnected ? opener : null
  }

  return { path, from }
}

/** The trap on top, if it brings the focus back and the focus is neither in it nor in a layer that was opened from it. */
function lostFocus(): (() => void) | undefined {
  const top = topTrap()
  if (!top?.layer.recapture) return undefined
  const { el, layer } = top
  if (el.contains(openedFrom(el, focusedFor(el)).from)) return undefined

  return () => layer.recapture?.(el)
}

/**
 * One microtask later, and only if it is still so: something that closes the layer and gives the focus back to its
 * trigger in one go must keep it there.
 */
function onFocusIn(): void {
  if (lostFocus()) queueMicrotask(() => lostFocus()?.())
}

// Superset of the WHATWG "focusable area" set, mirroring focus-trap /
// react-aria. `[tabindex]` (any value) is collected then filtered by effective
// tabindex so `tabindex="-1"` on ANY element is excluded — not just the generic
// `[tabindex]` case the old selector special-cased.
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'audio[controls]',
  'video[controls]',
  'iframe',
  '[contenteditable]:not([contenteditable="false"])',
  'details > summary:first-of-type',
  '[tabindex]',
].join(',')

/**
 * The element's place in the tab order. An explicit numeric `tabindex` attribute
 * wins (below 0: Tab skips it); otherwise the element (matched by the focusable
 * selector) is natural-order tabindex 0. We read the ATTRIBUTE rather than the
 * `el.tabIndex` IDL property because DOM implementations disagree on the
 * default IDL value for intrinsically-focusable elements (a bare `<button>` is
 * `0` in Chromium but has been observed as `-1` in some polyfills) — the
 * attribute is portable.
 */
const tabIndexOf = (el: HTMLElement): number => Number.parseInt(el.getAttribute('tabindex') ?? '', 10) || 0

/**
 * A form control disabled directly OR by an ancestor `<fieldset disabled>`
 * (except within that fieldset's first `<legend>`, which stays interactive).
 */
function isDisabled(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement | HTMLInputElement).disabled) return true
  const fieldset = el.closest('fieldset[disabled]')
  if (fieldset) {
    const legend = fieldset.querySelector(':scope > legend')
    if (!legend || !legend.contains(el)) return true
  }

  return false
}

/**
 * Whether the element is invisible / inert and therefore un-tabbable. Uses the
 * element's own `checkVisibility()` in real browsers (authoritative for
 * `display:none` up the ancestor chain, `visibility:hidden/collapse`, and
 * `content-visibility`, paired with a client-rect zero-size check). Falls back
 * to computed CSS via the element's OWN view in layout-less environments
 * (happy-dom / jsdom) — always through `el.ownerDocument.defaultView`, never a
 * bare `getComputedStyle`/`window` global, so this stays SSR-safe + iframe-correct.
 */
function isHidden(el: HTMLElement): boolean {
  if (el.closest('[inert]')) return true
  if (el.hasAttribute('hidden')) return true

  const withCheck = el as HTMLElement & {
    checkVisibility?: (opts?: {
      visibilityProperty?: boolean
      contentVisibilityAuto?: boolean
    }) => boolean
  }
  // NOTE the ignore below sits on the FALLBACK, not on this branch. An earlier
  // version had it the other way round, on the stated rationale that "happy-dom
  // has no checkVisibility" — measured false: happy-dom reports
  // `typeof el.checkVisibility === 'function'`, so this branch IS the one the
  // node suite takes, and the ignore was excluding covered code while the
  // genuinely-unreachable fallback counted against coverage.
  if (typeof withCheck.checkVisibility === 'function') {
    if (
      !withCheck.checkVisibility({
        visibilityProperty: true,
        contentVisibilityAuto: true,
      })
    ) {
      return true
    }
    // Real layout available — a zero-size box has no client rects.
    return el.getClientRects().length === 0
  }

  /* v8 ignore start — the pre-checkVisibility fallback. Unreachable in BOTH
     suites: happy-dom implements checkVisibility (measured) and so does every
     browser Playwright runs, so control never arrives here. It stays for
     engines that predate the API, and for a detached element whose
     ownerDocument has no defaultView (SSR/robustness — `defaultView` is always
     set in the node suite). Deleting it would be the wrong trade: it is the
     only path that answers this question on an older engine. */
  const view = el.ownerDocument.defaultView
  if (!view) return false
  const style = view.getComputedStyle(el)

  return (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.visibility === 'collapse'
  )
  /* v8 ignore stop */
}

/** Radios with one name in one form are one stop: the focused, else the checked, else the first. */
function isStopOfGroup(el: HTMLElement, all: HTMLElement[]): boolean {
  const { type, name, form } = el as HTMLInputElement
  if (type !== 'radio' || !name) return true
  const group = (all as HTMLInputElement[]).filter((other) => other.type === type && other.name === name && other.form === form)

  return el === (group.find((radio) => radio === focusedFor(radio)) ?? group.find((radio) => radio.checked) ?? group[0])
}

/**
 * Tabbable descendants of `container`, in TAB order: positive-`tabindex`
 * elements first (ascending, document order as tiebreak), then the natural /
 * `tabindex="0"` group in document order. Hidden, inert, disabled, and
 * `tabindex="-1"` nodes are filtered out, and of a radio group all but one.
 */
export function getFocusable(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((el) => tabIndexOf(el) >= 0 && !isDisabled(el) && !isHidden(el))
    .filter((el, _, all) => isStopOfGroup(el, all))
  // `sort` is stable and `nodes` is in document order, so equal values keep that.
  const positive = nodes.filter((el) => tabIndexOf(el) > 0).sort((a, b) => tabIndexOf(a) - tabIndexOf(b))

  return [...positive, ...nodes.filter((el) => tabIndexOf(el) === 0)]
}
