import { HEAD_ATTR as ATTR, type HeadContextValue, type HeadTag } from './context'
import { _serverParts } from '@pyreon/core/internal'
import { _holds } from '@pyreon/reactivity/internal'
import { headAttrs } from './attr-guard'
import { applyTitleTemplate } from './title'

/** Tracks managed elements by key — avoids querySelectorAll on every sync */
const managedElements = new Map<string, Element>()

/**
 * The heads of the document that have something to say, in the order of their first `useHead()`. Several can be there: two
 * apps, a `<HeadProvider>` with a context of its own, islands. They count like the components of one head: of a tag that
 * two of them set, the later one's is written, and the earlier one's is back when that is gone.
 */
const heads = /* @__PURE__ */ new Set<HeadContextValue>()

/** What a head wrote: the keys of tags, and the attributes and class names on <html> and <body>. */
const written = /* @__PURE__ */ new Set<string>()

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
 * Who wrote the title of the tab. It stays when the component that set it is
 * gone, until another one sets the next: after a sign-out it goes.
 */
const titled = /* @__PURE__ */ (() => {
  const last: { by?: HeadContextValue } = {}
  _holds((kit) => kit.title(last.by))

  return last
})()

function writeAttrs(el: Element, attrs: Record<string, string>): void {
  for (const [name, value] of Object.entries(attrs)) if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}

/**
 * Writes the attributes and the text of a tag, so that it ends up as a fresh render of the same props. The guard is the one
 * `serializeHead` runs: a page must not write here what the server refused. A handler name would be a live listener, and a
 * malformed name makes `setAttribute` throw, which takes the whole head down.
 *
 * A tag may have no props (`noscript`) and no children (`meta`, `link`): an absent one is "none", never the text "undefined".
 */
function writeTag(el: Element, tag: HeadTag): void {
  const attrs = headAttrs(tag.props ?? {}, el.localName)
  const content = tag.children ?? ''

  for (const { name } of [...el.attributes]) if (name !== ATTR && !(name in attrs)) el.removeAttribute(name)
  writeAttrs(el, attrs)
  if (el.textContent !== content) el.textContent = content
}

/** Forgets the tags that something else took out of the document, and finds those that the server wrote. */
function readTags(from: HTMLHeadElement): void {
  const known = managedElements.size
  for (const [key, el] of managedElements) if (!el.isConnected) managedElements.delete(key)
  if (managedElements.size === 0) {
    // All of them gone at once: the document was emptied, as between two tests. Another head writes when it changes.
    if (known) {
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
  else heads.add(ctx)
  const asking = [...heads].sort((a, b) => (a.since as number) - (b.since as number))
  const tags = new Map<string, HeadTag>()
  let title: string | undefined

  for (const head of asking) {
    for (const tag of head.resolve()) {
      if (tag.tag !== 'title') tags.set(tag.key as string, tag)
      else {
        title = applyTitleTemplate(String(tag.children), head.resolveTitleTemplate())
        titled.by = head
      }
    }
  }

  if (title !== undefined) document.title = title

  for (const [key, tag] of tags) {
    const found = managedElements.get(key)

    if (found?.localName === tag.tag) writeTag(found, tag)
    else {
      const el = document.createElement(tag.tag)
      el.setAttribute(ATTR, key)
      writeTag(el, tag)
      found?.remove()
      document.head.appendChild(el)
      managedElements.set(key, el)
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

  syncElementAttrs(document.documentElement, asking.map((head) => head.resolveHtmlAttrs()), ctx)
  syncElementAttrs(document.body, asking.map((head) => head.resolveBodyAttrs()), ctx)
}

/**
 * Sync the attributes that the heads ask for on <html> or <body>. The marker lists what a head or the server wrote, so
 * hydration starts from what the server wrote.
 *
 * `class` is a token list shared with the template (a no-js marker) and the app (a theme switcher writing `classList`):
 * head owns only the tokens it ADDED, recorded in `data-pyreon-head-class`, and removes only those. A token that was
 * already present when head first asked for it belongs to whoever put it there and is never removed by head. The server
 * writes the same marker (`applyDocumentAttrs`): a server `light` the client replaces with `dark` is removed, not
 * orphaned. Of several heads the tokens add up.
 */
function syncElementAttrs(el: Element, asked: Record<string, string>[], ctx: HeadContextValue): void {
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

  const all = asked.map((next) => headAttrs(next, el.localName))
  const { class: _, ...attrs }: Record<string, string> = Object.assign({}, ...all)
  const had = (el.getAttribute(`${ATTR}-class`) ?? '').split(' ')
  const tokens = new Set(all.flatMap((next) => (next.class ?? '').split(/\s+/)).filter(Boolean))
  const owned = [...tokens].filter((token) => had.includes(token) || !el.classList.contains(token))

  writeAttrs(el, attrs)
  for (const token of owned) el.classList.add(token)
  mark('-class', ' ', owned, (token) => el.classList.remove(token))
  mark('-attrs', ',', [...Object.keys(attrs), ...(owned.length > 0 ? ['class'] : [])], (name) => {
    if (name !== 'class' || el.classList.length === 0) el.removeAttribute(name)
  })
}
