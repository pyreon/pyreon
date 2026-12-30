import { HEAD_ATTR as ATTR, type HeadContextValue } from './context'
import { _serverParts } from '@pyreon/core/internal'
import { _holds } from '@pyreon/reactivity/internal'
import { headAttrs } from './attr-guard'
import { applyTitleTemplate } from './title'

/** Tracks managed elements by key — avoids querySelectorAll on every sync */
const managedElements = new Map<string, Element>()

/** Attributes by name. The text of a tag is under `''`, which is no attribute's name. */
type Attrs = Record<string, string>

/** What a head says, ready to be written. */
interface Said {
  tags: Map<string, readonly [name: string, has: Attrs]>
  title?: string | undefined
  html?: Attrs
  body?: Attrs
}

/**
 * The heads of the document that have something to say, and what. Several can be there: two apps, a `<HeadProvider>` with a
 * context of its own, islands. In the order of their first `useHead()` they count like the components of one head: of a tag
 * that two of them set, the later one's is written, and the earlier one's is back when that is gone.
 */
const heads = /* @__PURE__ */ new Map<HeadContextValue, Said>()

/** What a head wrote: the keys of tags, and the attributes and class names on <html> and <body>. */
const written = /* @__PURE__ */ new Set<string>()

/**
 * What the heads wrote last on an element. Only a difference to it is written, so what something else changes there stays:
 * the class name of a theme switcher, the `lang` of a page that the browser translates, the `media` of a stylesheet.
 */
const last = /* @__PURE__ */ new WeakMap<Element, Attrs>()

/**
 * Whether something goes that no head asks for. What a head wrote goes. What the server wrote belongs to the app, but
 * maybe to a part whose code still loads, or to a head that has not written yet: it stays until none waits. An island has
 * only its own part of the page, so there it belongs to the page and stays.
 */
function goes(what: string, ctx: HeadContextValue): boolean {
  if (written.delete(what)) return true
  if (ctx.island) return false
  if (_serverParts.waiting) _serverParts.done = () => syncDom(ctx)

  return !_serverParts.waiting
}

/**
 * Who wrote the title of the tab, and its text while a head asks for it. The title stays when the component that set it is
 * gone, until another one sets the next: after a sign-out it goes.
 */
const titled = /* @__PURE__ */ (() => {
  const now: { by?: HeadContextValue; text?: string | undefined } = {}
  _holds((kit) => kit.title(now.by))

  return now
})()

/**
 * Reads what a head says. This is where the code of the app runs (a `titleTemplate`). The guard is the one `serializeHead` runs: a page must not write what the server refused. A handler
 * name would be a live listener, and a malformed name makes `setAttribute` throw.
 *
 * A tag may have no props (`noscript`) and no children (`meta`, `link`): an absent one is "none", never the text "undefined".
 */
function read(head: HeadContextValue): Said {
  const tags: Said['tags'] = new Map()
  let title: string | undefined
  for (const { tag, key, props, children } of head.resolve()) {
    if (tag === 'title') title = applyTitleTemplate(String(children), head.resolveTitleTemplate())
    else tags.set(key as string, [tag, { ...headAttrs(props ?? {}, tag), [ATTR]: key as string, '': `${children ?? ''}` }])
  }

  return { tags, title, html: headAttrs(head.resolveHtmlAttrs(), 'html'), body: headAttrs(head.resolveBodyAttrs(), 'body') }
}

function attrsOf(el: Element): Attrs {
  const attrs: Attrs = {}
  for (const { name, value } of el.attributes) attrs[name] = value

  return attrs
}

/** Writes what `next` has in another way than `had`. */
function writeAttrs(el: Element, had: Attrs, next: Attrs): void {
  for (const [name, value] of Object.entries(next)) {
    if (had[name] === value) continue
    if (name) el.setAttribute(name, value)
    else el.textContent = value
  }
}

/** Writes a tag, so that a new one, and one of the server, ends up as a fresh render of the same props. */
function writeTag(el: Element, next: Attrs): void {
  const had = last.get(el) ?? { ...attrsOf(el), '': el.textContent ?? '' }
  for (const name in had) if (!(name in next)) el.removeAttribute(name)
  writeAttrs(el, had, next)
  last.set(el, next)
}

/** What the head started with at the last write. */
let first: Element | null = null

/** Forgets the tags that something else took out of the document, and finds those that the server wrote. */
function readTags(from: HTMLHeadElement): void {
  const known = managedElements.size
  for (const [key, el] of managedElements) if (!el.isConnected && managedElements.delete(key)) written.delete(key)
  if (managedElements.size === 0) {
    // Not only these: the document was emptied, as between two tests. Another head writes when it changes.
    if (known && !first?.isConnected) {
      heads.clear()
      written.clear()
    }
    for (const el of from.querySelectorAll(`[${ATTR}]`)) managedElements.set(el.getAttribute(ATTR) as string, el)
  }
}

/**
 * Sync the resolved head tags to the real DOM <head>.
 * Uses incremental diffing: matches existing elements by key, patches attributes
 * in-place, adds new elements, and removes stale ones.
 * Also syncs htmlAttrs, bodyAttrs, and applies titleTemplate.
 * No-op on the server (typeof document === "undefined").
 */
export function syncDom(ctx: HeadContextValue): void {
  if (ctx.waits) {
    // `HeadProvider` calls it. It does not import this file, so an app that never calls `useHead` does not carry it.
    ctx.waits = () => syncDom(ctx)
    return
  }
  if (typeof document === 'undefined') return

  readTags(document.head)
  if (ctx.empty?.()) heads.delete(ctx)
  else if (!heads.has(ctx)) heads.set(ctx, { tags: new Map() })
  const failed: unknown[] = []
  for (const head of heads.keys()) {
    try {
      heads.set(head, read(head))
    } catch (error) {
      // What it said before stays, and the others go on. A mistake of another head was reported when that one changed.
      if (head === ctx) failed.push(error)
    }
  }
  try {
    write(ctx)
  } catch (error) {
    // Such as an attribute name that this browser refuses: the next head that writes does not meet it again.
    heads.delete(ctx)
    failed.push(error)
  }
  first = document.head.firstElementChild
  if (failed.length > 0) throw failed[0]
}

let turn = 0

/** Writes what all heads say. `ctx` is the one that changed. */
function write(ctx: HeadContextValue): void {
  const mine = ++turn
  const asking = [...heads].sort(([a], [b]) => (a.since as number) - (b.since as number))
  const tags: Said['tags'] = new Map()
  let title: string | undefined
  let by = titled.by

  for (const [head, says] of asking) {
    for (const [key, tag] of says.tags) tags.set(key, tag)
    if (says.title === undefined) continue
    title = says.title
    by = head
  }

  if (title !== undefined && (title !== titled.text || by !== titled.by)) document.title = title
  Object.assign(titled, { by, text: title })

  for (const [key, [name, has]] of tags) {
    const found = managedElements.get(key)

    if (found?.localName === name) writeTag(found, has)
    else {
      const el = document.createElement(name)
      writeTag(el, has)
      found?.remove()
      managedElements.set(key, el)
      written.add(key)
      document.head.appendChild(el)
      // An inline script runs in there. If it changed a head, all is written already, and newer than what is here.
      if (turn !== mine) return
    }
    written.add(key)
  }

  // Remove stale elements
  for (const [key, el] of managedElements) {
    if (!tags.has(key) && goes(key, ctx)) {
      el.remove()
      managedElements.delete(key)
    }
  }

  syncElementAttrs(document.documentElement, asking.map(([, says]) => says.html ?? {}), ctx)
  syncElementAttrs(document.body, asking.map(([, says]) => says.body ?? {}), ctx)
}

const words = (text: string | undefined): string[] => (text ?? '').split(/\s+/).filter(Boolean)

/**
 * Sync the attributes that the heads ask for on <html> or <body>. The marker lists what a head or the server wrote, so
 * hydration starts from what the server wrote.
 *
 * `class` is a token list shared with the template (a no-js marker) and the app (a theme switcher writing `classList`):
 * head owns only the tokens it ADDED, recorded in `data-pyreon-head-class`, and removes only those. A token that was
 * already present when head first asked for it belongs to whoever put it there and is never removed by head. One that
 * something else took away stays away while a head goes on asking for it. The server writes the same marker
 * (`applyDocumentAttrs`): a server `light` the client replaces with `dark` is removed, not orphaned. Of several heads the
 * tokens add up.
 */
function syncElementAttrs(el: Element, asked: Attrs[], ctx: HeadContextValue): void {
  /** Writes the marker. What it listed and nobody asks for now goes, or stays in it for its owner. */
  const mark = (name: string, between: string, next: string[], remove: (what: string) => void): void => {
    const marker = ATTR + name
    const id = el.localName + name
    for (const what of next) written.add(id + what)
    for (const what of (el.getAttribute(marker) ?? '').split(between)) {
      if (!what || next.includes(what)) continue
      if (goes(id + what, ctx)) remove(what)
      else next.push(what)
    }
    if (next.length > 0) el.setAttribute(marker, next.join(between))
    else el.removeAttribute(marker)
  }

  const attrs: Attrs = Object.assign({}, ...asked)
  const names = Object.keys(attrs)
  const has = attrsOf(el)
  // Without the marker somebody cleaned the element: what was written last is gone.
  const before = has[`${ATTR}-attrs`] === undefined ? undefined : last.get(el)
  const added = words(has[`${ATTR}-class`])
  const known = words(before?.class)
  const tokens = [...new Set(asked.flatMap((one) => words(one.class)))]
  const owned = tokens.filter((token) => added.includes(token) || !(known.includes(token) || el.classList.contains(token)))

  delete attrs.class
  writeAttrs(el, { ...has, ...before }, attrs)
  last.set(el, { ...attrs, class: tokens.join(' ') })
  for (const token of owned) if (!added.includes(token)) el.classList.add(token)
  mark('-class', ' ', owned, (token) => el.classList.remove(token))
  mark('-attrs', ',', names, (name) => {
    if (name !== 'class' || el.classList.length === 0) el.removeAttribute(name)
  })
}
