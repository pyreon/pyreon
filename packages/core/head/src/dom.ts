import { HEAD_ATTR as ATTR, type HeadContextValue, type HeadEntry, type HeadTag } from './context'
import { _serverParts } from '@pyreon/core/internal'
import { effect, effectScope, untrack } from '@pyreon/reactivity'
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

/**
 * What the heads ask for, as text: tags by their key, attributes and class names on <html> and <body>, and the title. Only
 * what differs from the write before is written, so what something else changes stays: the class name of a theme switcher,
 * the `lang` of a page that the browser translates, the `media` of a stylesheet.
 */
let asked = /* @__PURE__ */ new Map<string, string>()

/** What they asked for at the write before. */
let before = asked

/** Notes what a head asks for, and says whether that is new. */
function isNew(what: string, text: string): boolean {
  asked.set(what, text)

  return before.get(what) !== text
}

/** In development: what the head of the document started with at the last write. */
let first: Element | null = null

/** Gives a head its place, after those that are there. One that has a place keeps it until nobody below it says something. */
export function enter(ctx: HeadContextValue): void {
  // Only a test empties the document, between two of its pages, and the first one is maybe still mounted.
  if (process.env.NODE_ENV !== 'production' && first && !first.isConnected && [...managedElements.values()].every((el) => !el.isConnected)) {
    heads.clear()
    asked.clear()
    first = null
  }
  heads.add(ctx)
}

/**
 * Whether something goes that no head asks for. What a head wrote goes. What the server wrote belongs to the app, but
 * maybe to a part whose code still loads, or to a head that has not written yet: it stays until none waits. An island has
 * only its own part of the page, so there it belongs to the page and stays.
 */
function goes(what: string, ctx: HeadContextValue): boolean {
  if (before.has(what)) return true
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
  for (const name in attrs) if (el.getAttribute(name) !== attrs[name]) el.setAttribute(name, attrs[name] as string)
  if (el.textContent !== content) el.textContent = content
}

/** Forgets the tags that something else took out of the document, and finds those that the server wrote. */
function readTags(from: HTMLHeadElement): void {
  for (const [key, el] of managedElements) if (!el.isConnected) managedElements.delete(key)
  if (managedElements.size === 0) {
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
  // Not at once: when the page of a route goes, the next one says something in the same go, and the head keeps its place.
  queueMicrotask(() => ctx.empty?.() && heads.delete(ctx))
  if (ctx.waits) {
    // `HeadProvider` calls it. It does not import this file, so an app that never calls `useHead` does not carry it.
    ctx.waits = () => syncDom(ctx)
    return
  }
  if (typeof document === 'undefined') return

  enter(ctx)
  ctx.follows?.dispose()
  ctx.follows = undefined
  if (typeof ctx.resolveTitleTemplate() !== 'function') return writeHead(ctx)
  // A template can read a signal, and only the write calls it. Who says the template, the title or anything else leaves in
  // any order, so the effect belongs to none of them: each write ends the one before, and the last one starts none.
  const scope = (ctx.follows = effectScope())
  untrack(() => scope.runInScope(() => effect(() => writeHead(ctx))))
}

function writeHead(ctx: HeadContextValue): void {
  if (typeof document === 'undefined') return
  readTags(document.head)
  const asking = [...heads].filter((head) => !head.waits)
  const tags = new Map<string, HeadTag>()
  let title: string | undefined

  for (const head of asking) {
    for (const tag of head.resolve()) {
      if (tag.tag !== 'title') tags.set(tag.key as string, tag)
      else {
        // Each head calls its own `titleTemplate` only: one that throws does not stop the others.
        if (head === ctx) head.title = applyTitleTemplate(tag.children ?? '', head.resolveTitleTemplate(), tag.route)
        title = head.title
        titled.by = head
      }
    }
  }

  before = asked
  asked = new Map()
  if (title !== undefined && isNew('', title)) document.title = title

  for (const [key, tag] of tags) {
    const found = managedElements.get(key)
    const changed = isNew(key, JSON.stringify(tag))

    if (found?.localName === tag.tag) {
      if (changed) writeTag(found, tag)
    } else {
      const el = document.createElement(tag.tag)
      el.setAttribute(ATTR, key)
      writeTag(el, tag)
      found?.remove()
      document.head.appendChild(el)
      managedElements.set(key, el)
    }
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
  if (process.env.NODE_ENV !== 'production') first = document.head.firstElementChild
}

/**
 * The view of a route says its title, before it shows its page: that is every click in an app, so it does nothing that the
 * title does not need. It is called where the view renders, and lets that depend on nothing.
 */
export function syncTitle(ctx: HeadContextValue, id: symbol, entry: HeadEntry): void {
  const { title, titleTemplate } = ctx.titleNow!(id, entry)
  // One that waits does not write yet, another head can have a title that counts more, and a template that is a function is
  // followed.
  if (ctx.waits || heads.add(ctx).size > 1 || typeof titleTemplate === 'function') return untrack(() => syncDom(ctx))
  if (!title) return
  ctx.title = applyTitleTemplate(title.children ?? '', titleTemplate, title.route)
  titled.by = ctx
  asked.set('', ctx.title)
  if (document.title !== ctx.title) document.title = ctx.title
}

/**
 * Sync the attributes that the heads ask for on <html> or <body>. The marker lists what a head or the server wrote, so
 * hydration starts from what the server wrote.
 *
 * `class` is a token list shared with the template (a no-js marker) and the app (a theme switcher writing `classList`):
 * head owns only the tokens it ADDED, recorded in `data-pyreon-head-class`, and removes only those. A token that was
 * already present when head first asked for it belongs to whoever put it there and is never removed by head. One that
 * something else took away stays away as long as a head goes on asking for it. The server writes the same marker
 * (`applyDocumentAttrs`): a server `light` the client replaces with `dark` is removed, not orphaned. Of several heads the
 * tokens add up.
 */
function syncElementAttrs(el: Element, heard: Record<string, string>[], ctx: HeadContextValue): void {
  const { localName } = el
  const all = heard.map((next) => headAttrs(next, localName))
  const attrs: Record<string, string> = Object.assign({}, ...all)
  const tokens = new Set(all.flatMap((next) => (next.class ?? '').split(/\s+/)).filter(Boolean))
  /** Writes what is new and the marker. What it listed and nobody asks for now goes, or stays in it for its owner. */
  const sync = (name: string, between: string, asks: string[], write: (what: string) => boolean, remove: (what: string) => void): void => {
    const marker = ATTR + name
    const id = localName + name
    const had = (el.getAttribute(marker) ?? '').split(between)
    const next = asks.filter((what) => (isNew(id + what, attrs[what] ?? '') && write(what)) || had.includes(what))

    for (const what of had) {
      if (!what || asks.includes(what)) continue
      if (goes(id + what, ctx)) remove(what)
      else next.push(what)
    }
    if (next.length > 0) el.setAttribute(marker, next.join(between))
    else el.removeAttribute(marker)
  }

  sync('-class', ' ', [...tokens], (token) => !el.classList.contains(token) && el.classList.toggle(token), (token) => el.classList.remove(token))
  sync(
    '-attrs',
    ',',
    Object.keys(attrs),
    (name) => {
      if (name !== 'class') el.setAttribute(name, attrs[name] as string)

      return true
    },
    (name) => {
      if (name !== 'class' || el.classList.length === 0) el.removeAttribute(name)
    },
  )
}
