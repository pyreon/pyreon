import { DELEGATED_ELEMENTS } from './delegate'

/** A form control; `options` and `selectedOptions` are there on a `<select>`. */
type Field = HTMLInputElement & Partial<Pick<HTMLSelectElement, 'options' | 'selectedOptions'>>

/** A text field the visitor is in. The browser sends its `change` when they leave it. */
const TYPING = ':read-write:focus'

/** A part of the page between two markers. */
type Part = readonly [open: Node, close: Node]

// `Node.DOCUMENT_POSITION_PRECEDING` and `_FOLLOWING`, which a minifier cannot shorten.
const PRECEDING = 2
const FOLLOWING = 4

const isIn = (el: Node, [open, close]: Part): boolean =>
  open.compareDocumentPosition(el) === FOLLOWING && close.compareDocumentPosition(el) === PRECEDING

const chosen = (el: Field): string[] => Array.from(el.selectedOptions ?? [], (option) => option.value)

const shown = (el: Field): string => [el.checked, el.value, ...chosen(el)].join()

/** Whether the field shows something else than the server's markup, as this browser shows it. */
function isChanged(el: Field): boolean {
  const form = document.createElement('form')
  form.append(el.cloneNode(true))
  form.reset()

  return shown(el) !== shown(form.firstChild as Field)
}

/**
 * What the visitor may have changed. The browser marks a field once a change is
 * complete; a text that is being typed has no mark yet. A value that the browser
 * put back (Reload, Back) never gets one.
 */
function touchedFields(within: ParentNode): Iterable<Field> {
  try {
    return within.querySelectorAll<Field>(`:user-valid,:user-invalid,${TYPING}`)
  } catch {
    // This DOM does not know the selector.
    return []
  }
}

/**
 * Sends an event of `el` to the handlers in `within`. Those around it have heard
 * of it: from the browser, or when their own part of the page was hydrated.
 */
function tell(el: Field, type: string, within: Node): void {
  const event = new Event(type, { bubbles: true, composed: type === 'input' })
  const heard = new Set<Node>()
  for (let up: Node | null = within; up; up = up.parentElement) heard.add(up)
  el.dispatchEvent(Object.assign(event, { [DELEGATED_ELEMENTS]: heard }))
}

/** Keeps what the field shows. The result puts it back and tells the app. */
function keep(el: Field, within: Node): (hasFailed: boolean) => void {
  const { value, checked, options } = el
  const values = chosen(el)
  const wasChosen = (option: HTMLOptionElement): boolean => values.includes(option.value)
  // The caret, the undo steps and a word that is being composed are lost with any
  // write to a text field, so none reaches it.
  const isText = !options && checked === el.defaultChecked
  if (isText) Object.defineProperty(el, 'value', { configurable: true, get: () => value, set() {} })

  return (hasFailed) => {
    if (isText) delete (el as Partial<Field>).value
    else if (options) {
      const now = Array.from(options)
      // The app does not have that choice any more: it shows its own.
      if (values.length && !now.some(wasChosen)) return
      for (const option of now) option.selected = wasChosen(option)
    } else el.checked = checked
    if (hasFailed || !el.isConnected) return
    tell(el, 'input', within)
    if (!el.matches(TYPING)) tell(el, 'change', within)
  }
}

/**
 * Runs `walk`, which takes over the server's page in `within`, or only the part
 * of it between two markers. What a visitor typed, ticked or chose there before
 * counts as if it was done right after: the field keeps it, and its events are
 * sent when the handlers are there, so that the app knows it too. A part that
 * hydrates later (a lazy or async component, an island) does this with a walk of
 * its own: the handlers around it hear of it now, those inside of it then.
 *
 * An element that the walk replaced is gone, and its text with it.
 */
function keepChanges<T>(within: ParentNode & Node, walk: () => T, part?: Part): T {
  const kept: ReturnType<typeof keep>[] = []
  let hasFailed = true
  for (const el of touchedFields(within)) if ((!part || isIn(el, part)) && isChanged(el)) kept.push(keep(el, within))
  try {
    const result = walk()
    hasFailed = false

    return result
  } finally {
    for (const putBack of kept) putBack(hasFailed)
  }
}

/**
 * Read by `withVisitorChanges` alone, which only hydration calls. So a bundler
 * drops the assignment, and with it all of the above, from an app that mounts;
 * an app that hydrates and has no field never makes it.
 */
let tracked: typeof keepChanges | undefined

/** Every walk of hydration goes through here. `within` is `null` for a part that has left the page. */
export const withVisitorChanges = <T>(within: (ParentNode & Node) | null, walk: () => T, part?: Part): T =>
  tracked && within ? tracked(within, walk, part) : walk()

let hasHintedField = false

/**
 * Dev, for an element of the server that hydration takes over without compiled code:
 * names `trackVisitorChanges()` if this is a field and nothing in the app asked for it.
 * The compiler cannot see a tag that is only known when the app runs.
 */
export function hintUntrackedField(el: Element): void {
  if (tracked || hasHintedField || !el.matches('input:not([type=hidden]),textarea,select')) return
  hasHintedField = true
  if (process.env.NODE_ENV !== 'production') {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] What a visitor types into this <${el.localName}> before the page is hydrated is lost, because the compiler did not see the field: its tag is only known when the app runs, or the app is not compiled. Call trackVisitorChanges() from '@pyreon/runtime-dom' once, before hydrateRoot().`,
    )
  }
}

/**
 * Keep what a visitor typed, ticked or chose before the page was hydrated
 * (#5583), and tell the app. The compiler emits a call in every client module
 * with an `<input>`, a `<textarea>` or a `<select>`, so an app without one never
 * ships it, and neither does an app that does not hydrate. Idempotent. Call it
 * yourself in an app that is not compiled, or whose only fields have a tag that is
 * known when the app runs; `hintUntrackedField` names those.
 */
export function trackVisitorChanges(): void {
  tracked = keepChanges
}
