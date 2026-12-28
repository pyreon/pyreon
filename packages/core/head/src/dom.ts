import { HEAD_ATTR as ATTR, type HeadContextValue, type HeadTag } from './context'
import { _holds } from '@pyreon/reactivity/internal'
import { headAttrs } from './attr-guard'
import { applyTitleTemplate } from './title'

/** Tracks managed elements by key — avoids querySelectorAll on every sync */
const managedElements = new Map<string, Element>()

/**
 * The head that wrote each of them, and each attribute of <html> and <body>. Several can be in one document (two apps,
 * a call beside a `<HeadProvider>`, islands): each takes away only what it wrote itself. What the server wrote belongs
 * to the head of the app, and on a page without one to the page: an island leaves it.
 */
const writtenBy = new WeakMap<Node, HeadContextValue>()

const isOthers = (node: Node, ctx: HeadContextValue): boolean => (writtenBy.get(node) ?? (ctx.island ? undefined : ctx)) !== ctx

/** The tag of the page, while an island shows its own in that place. */
const pageTags = new WeakMap<Element, Element>()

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
 * Sync the resolved head tags to the real DOM <head>.
 * Uses incremental diffing: matches existing elements by key, patches attributes
 * in-place, adds new elements, and removes stale ones.
 * Also syncs htmlAttrs, bodyAttrs, and applies titleTemplate.
 * No-op on the server (typeof document === "undefined").
 */
// A tag may have no props (`noscript`) and no children (`meta`, `link`): an
// absent one is "none", never a crash (it took the whole sync down) and never
// the text "undefined".
function patchExistingTag(found: Element, tag: HeadTag): void {
  patchAttrs(found, tag.props ?? {})
  const content = tag.children ?? ''
  if (found.textContent !== content) found.textContent = content
}

/**
 * What may be written on `el`: the CLIENT half of the guard `serializeHead`
 * runs, for all three writers below. A hydrated page must not write what the
 * server refused — and here a handler name is not a byte divergence but a live
 * listener, while a structurally-invalid name makes `setAttribute` THROW and
 * takes the whole head sync down.
 */
function safeAttrs(el: Element, attrs: Record<string, unknown>): Record<string, string> {
  return headAttrs(attrs, el.localName)
}

function createNewTag(tag: HeadTag): Element {
  const el = document.createElement(tag.tag)
  const key = tag.key as string
  el.setAttribute(ATTR, key)
  for (const [k, v] of Object.entries(safeAttrs(el, tag.props ?? {}))) el.setAttribute(k, v)
  if (tag.children) el.textContent = tag.children

  return el
}

/** `el` has the text and the attributes of `tag`. */
const shows = (el: Element, tag: HeadTag): boolean =>
  el.localName === tag.tag &&
  el.textContent === (tag.children ?? '') &&
  Object.entries(safeAttrs(el, tag.props ?? {})).every(([k, v]) => el.getAttribute(k) === v)

export function syncDom(ctx: HeadContextValue): void {
  if (ctx.waits) {
    // `HeadProvider` calls it. It does not import this file, so an app that never calls `useHead` does not carry it.
    ctx.waits = () => syncDom(ctx)
    return
  }
  if (typeof document === 'undefined') return

  const tags = ctx.resolve()
  const titleTemplate = ctx.resolveTitleTemplate()

  // Seed from DOM on first sync, or re-seed if DOM was reset (e.g. between tests)
  let needsSeed = managedElements.size === 0
  if (!needsSeed) {
    // Check if a tracked element is still in the DOM
    const sample = managedElements.values().next().value
    if (sample && !sample.isConnected) {
      managedElements.clear()
      needsSeed = true
    }
  }
  if (needsSeed) {
    const existing = document.head.querySelectorAll(`[${ATTR}]`)
    for (const el of existing) {
      managedElements.set(el.getAttribute(ATTR) as string, el)
    }
  }

  const kept = new Set<string>()

  for (const tag of tags) {
    if (tag.tag === 'title') {
      document.title = applyTitleTemplate(String(tag.children), titleTemplate)
      titled.by = ctx
      continue
    }

    const key = tag.key as string
    const found = managedElements.get(key)
    const isPages = found && ctx.island && !writtenBy.has(found)
    let el = found

    if (isPages ? !shows(found, tag) : found?.localName !== tag.tag) {
      el = createNewTag(tag)
      if (isPages) pageTags.set(el, found)
      if (found?.parentNode) found.replaceWith(el)
      else document.head.appendChild(el)
      managedElements.set(key, el)
    } else if (!isPages) patchExistingTag(found as Element, tag)
    kept.add(key)
    writtenBy.set(el as Element, ctx)
  }

  // Remove stale elements
  for (const [key, el] of managedElements) {
    if (kept.has(key) || isOthers(el, ctx)) continue
    const pages = ctx.island && pageTags.get(el)
    if (pages) {
      el.replaceWith(pages)
      managedElements.set(key, pages)
    } else {
      el.remove()
      managedElements.delete(key)
    }
  }

  const syncAttrs = ctx.island ? syncIslandAttrs : syncElementAttrs
  syncAttrs(document.documentElement, ctx.resolveHtmlAttrs(), ctx)
  syncAttrs(document.body, ctx.resolveBodyAttrs(), ctx)
}

/**
 * Patch an element's attributes to match the desired props. One that is refused
 * is removed, like one that is gone: the tag ends up as a fresh render of the
 * same props writes it.
 */
function patchAttrs(el: Element, props: Record<string, unknown>): void {
  const next = safeAttrs(el, props)
  for (let i = el.attributes.length - 1; i >= 0; i--) {
    const attr = el.attributes[i]
    if (!attr || attr.name === ATTR) continue
    if (!(attr.name in next)) el.removeAttribute(attr.name)
  }
  for (const [k, v] of Object.entries(next)) {
    if (el.getAttribute(k) !== v) el.setAttribute(k, v)
  }
}

/**
 * `class` on <html> / <body> is a token list shared with the template (a
 * no-js marker) and the app (a theme switcher writing `classList`): head owns
 * only the tokens it ADDED, recorded in `data-pyreon-head-class`, and removes
 * only those. A token that was already present when head first asked for it
 * belongs to whoever put it there and is never removed by head. The server
 * writes the same marker (`applyDocumentAttrs`), so hydration starts from the
 * server's ownership: a server `light` the client replaces with `dark` is
 * removed, not orphaned.
 */
function syncClassTokens(el: Element, value: string | undefined, previous: string[]): string[] {
  const next = tokensOf(value)
  for (const t of previous) if (!next.includes(t)) el.classList.remove(t)
  const owned = next.filter((t) => previous.includes(t) || !el.classList.contains(t))
  el.classList.add(...owned)
  if (el.getAttribute('class') === '') el.removeAttribute('class')

  return owned
}

const tokensOf = (value: string | null | undefined): string[] => (value ?? '').split(/\s+/).filter(Boolean)

/** Sync pyreon-managed attributes on <html> or <body>. */
function syncElementAttrs(el: Element, desired: Record<string, unknown>, ctx: HeadContextValue): void {
  const attrs = safeAttrs(el, desired)
  const managed = Object.keys(attrs)
  // Remove previously managed attrs that are no longer present
  for (const name of (el.getAttribute(`${ATTR}-attrs`) ?? '').split(',')) {
    if (!name || name in attrs) continue
    const written = el.getAttributeNode(name)
    if (written && isOthers(written, ctx)) managed.push(name)
    else if (name === 'class') syncClass(el, undefined)
    else el.removeAttribute(name)
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') syncClass(el, v)
    else if (el.getAttribute(k) !== v) el.setAttribute(k, v)
    const written = el.getAttributeNode(k)
    if (written) writtenBy.set(written, ctx)
  }
  mark(el, 'attrs', managed.join(','))
}

const syncClass = (el: Element, value: string | undefined): void =>
  mark(el, 'class', syncClassTokens(el, value, tokensOf(el.getAttribute(`${ATTR}-class`))).join(' '))

function mark(el: Element, name: string, value: string): void {
  if (value) el.setAttribute(`${ATTR}-${name}`, value)
  else el.removeAttribute(`${ATTR}-${name}`)
}

/**
 * On <html> and <body> an island only sets what it asks for. What the page had there is back when the island does not
 * ask for it any more. An attribute or a class that the server wrote just so is the island's own from its first render.
 */
function syncIslandAttrs(el: Element, desired: Record<string, unknown>, ctx: HeadContextValue): void {
  const { class: tokens, ...attrs } = safeAttrs(el, desired)
  const all = ctx.island as Map<Element, Map<string, string | null>>
  const before = all.get(el) ?? new Map<string, string | null>()
  all.set(el, before)
  const sent = (name: string) => (el.getAttribute(`${ATTR}-${name}`) ?? '').split(/[ ,]/)
  const next = tokensOf(tokens)
  const own = [...tokensOf(before.get('class')), ...sent('class').filter((t) => next.includes(t))]
  before.set('class', syncClassTokens(el, tokens, own).join(' '))
  for (const [name, value] of before) {
    if (name === 'class' || name in attrs) continue
    before.delete(name)
    if (value === null) el.removeAttribute(name)
    else el.setAttribute(name, value)
  }
  for (const [k, v] of Object.entries(attrs)) {
    const now = el.getAttribute(k)
    if (!before.has(k)) before.set(k, now === v && sent('attrs').includes(k) ? null : now)
    if (now !== v) el.setAttribute(k, v)
    writtenBy.set(el.getAttributeNode(k) as Attr, ctx)
  }
}
