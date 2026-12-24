// Which namespace a parent gives its children (see "Element namespace" in mount.ts), and which parent is being mounted
// into. A module without imports, so the list reconciler can use it without the mount pipeline.

export const SVG_NS = 'http://www.w3.org/2000/svg'
export const MATHML_NS = 'http://www.w3.org/1998/Math/MathML'

export const NS_HTML = 0
export const NS_SVG = 1
export const NS_MATHML = 2

/** The namespace context the CHILDREN of a foreign element are parsed in. */
export function childNsOfForeign(el: Element, ns: string | null, localName: string): number {
  if (ns === SVG_NS) return localName === 'foreignObject' ? NS_HTML : NS_SVG
  if (ns === MATHML_NS) {
    if (
      localName === 'mi' ||
      localName === 'mo' ||
      localName === 'mn' ||
      localName === 'ms' ||
      localName === 'mtext'
    ) {
      return NS_HTML
    }
    if (localName === 'annotation-xml') {
      const enc = el.getAttribute('encoding')?.toLowerCase()
      return enc === 'text/html' || enc === 'application/xhtml+xml' ? NS_HTML : NS_MATHML
    }

    return NS_MATHML
  }

  return NS_HTML
}

/** A fragment that holds content for a while (a pending `<Suspense>`): the parent that content goes back to. */
interface Offscreen {
  _home?: Node
}

/** The namespace `parent` gives its children, read from the DOM. */
export function readChildNs(parent: Node): number {
  // `namespaceURI` is an Element member: a DocumentFragment, ShadowRoot or
  // Document parent reads `undefined` and is HTML content.
  const ns = (parent as Element).namespaceURI
  const home = ns === undefined ? (parent as Offscreen)._home : undefined
  if (home) return readChildNs(home)
  if (ns === SVG_NS || ns === MATHML_NS) {
    return childNsOfForeign(parent as Element, ns, (parent as Element).localName)
  }

  return NS_HTML
}

// ─── The parent being mounted into ───────────────────────────────────────────
//
// A compiled `<a>` that a component returns is built inside the setup, before it
// is inserted, and its namespace is that of the parent it goes into (#5285).
// `_tpl` cannot be told: the component wrote the call. Only a template whose
// root tag HTML shares with SVG reads this variable.
//
// `null` means: certainly HTML. Then nothing writes it, so a page pays one read
// per component. It leaves `null` only where foreign content begins: an `<svg>`
// or `<math>` element, a compiled template that contains one, or a mount,
// portal or later run whose parent is in one. From there on everything that
// calls code which returns content (a component, a child accessor, a list, an
// arm of `_cond`) says here where that content goes, and the parent is read from
// the DOM. What runs again later (an effect) keeps `_at(parent)` from its
// creation, and sets it back for the run, `null` included.
//
// One slot, always put back, so it never outlives the call and holds no node.

export let _into: Node | null = null

/** Say where content goes; returns what to put back in a `finally`. */
export function _enter(parent: Node | null): Node | null {
  const prev = _into
  _into = parent

  return prev
}

/** What a binding made now, for content of `parent`, passes to `_call` on each of its runs. */
export function _at(parent: Node): Node | null {
  return _into === null ? null : parent
}

/** The same for a parent this mount did not come from (a container, a portal target): asks the DOM. */
export function _rootAt(parent: Node): Node | null {
  return readChildNs(parent) === NS_HTML ? null : parent
}

/** `fn()`, whose result goes into `at`. A text node stands for its own parent. */
export function _call<R>(at: Node | null, fn: () => R): R {
  if (_into === at) return fn()
  const prev = _enter(at)
  try {
    return fn()
  } finally {
    _into = prev
  }
}

/** `fn(arg)`, whose result goes into `at`. */
export function _inParent<A, R>(at: Node | null, fn: (arg: A) => R, arg: A): R {
  if (_into === at) return fn(arg)
  const prev = _enter(at)
  try {
    return fn(arg)
  } finally {
    _into = prev
  }
}

/** The namespace of what is being mounted now. HTML when nothing is: an element made in an event handler. */
export function _intoNs(): number {
  const into = _into !== null && _into.nodeType === 3 ? _into.parentNode : _into

  return into === null ? NS_HTML : readChildNs(into)
}

/** Dev: which namespace a shared-tag root was built in, by its item. An entry dies with the item. */
const _builtNs = /* @__PURE__ */ new WeakMap<object, number>()

/** Dev: `_tpl` made `item`, whose root tag HTML shares with SVG, in namespace `ns`. */
export function devBuiltIn(item: object, ns: number): void {
  _builtNs.set(item, ns)
}

const NS_NAMES = ['HTML', 'SVG', 'MathML']

/** Dev: `item` goes into `parent`. Was it built for a parent of another namespace? */
export function warnPlaced(item: object, parent: Node): void {
  if (process.env.NODE_ENV === 'production') return
  const built = _builtNs.get(item)
  if (built === undefined) return
  const wanted = readChildNs(parent)
  if (wanted === built) return
  const tag = (item as { el: Element }).el.localName
  console.warn(
    `[Pyreon] A compiled <${tag}>, a tag HTML shares with SVG, is inserted under a parent that takes ${NS_NAMES[wanted]} children, but it was already built as ${NS_NAMES[built]}: the component that returns it was called before, somewhere else. It stays ${NS_NAMES[built]}. Use the component as JSX, or call it inside the element it belongs to.`,
  )
}
