import { HEAD_ATTR as ATTR, type HeadContextValue, type HeadTag } from './context'
import { _serverParts } from '@pyreon/core/internal'
import { _holds } from '@pyreon/reactivity/internal'
import { headAttrs } from './attr-guard'
import { applyTitleTemplate } from './title'

/** Tracks managed elements by key — avoids querySelectorAll on every sync */
const managedElements = new Map<string, Element>()

/**
 * The head that wrote each of them, and each attribute of <html> and <body>. Several can be in one document (two apps,
 * a call beside a `<HeadProvider>`, islands): each takes away only what it wrote itself. What the server wrote belongs
 * to the app, too, but maybe to a part whose code still loads: it stays until none waits. An island has only its own
 * part of the page, so there it belongs to the page.
 */
const writtenBy = new WeakMap<Node, HeadContextValue>()

function isOthers(node: Node, ctx: HeadContextValue): boolean {
  const by = writtenBy.get(node)
  if (by || ctx.island || !_serverParts.waiting) return (by ?? (ctx.island ? undefined : ctx)) !== ctx
  _serverParts.done = () => syncDom(ctx)

  return true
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

function createNewTag(tag: HeadTag): void {
  // SSR guard: only ever reached via the (also-guarded) `syncDom`, but
  // keep the guard local so the contract is self-evident and SSR-safe
  // even if a future caller invokes this directly. `syncDom` already
  // returns on `document === undefined`, so this is unreachable via any
  // real call path — an intentional defensive guard, hence v8-ignored.
  /* v8 ignore next */
  if (typeof document === 'undefined') return
  const el = document.createElement(tag.tag)
  const key = tag.key as string
  el.setAttribute(ATTR, key)
  for (const [k, v] of Object.entries(safeAttrs(el, tag.props ?? {}))) el.setAttribute(k, v)
  if (tag.children) el.textContent = tag.children
  document.head.appendChild(el)
  managedElements.set(key, el)
}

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

    if (found?.localName === tag.tag) patchExistingTag(found, tag)
    else {
      found?.remove()
      createNewTag(tag)
    }
    kept.add(key)
    writtenBy.set(managedElements.get(key) as Element, ctx)
  }

  // Remove stale elements
  for (const [key, el] of managedElements) {
    if (!kept.has(key) && !isOthers(el, ctx)) {
      el.remove()
      managedElements.delete(key)
    }
  }

  syncElementAttrs(document.documentElement, ctx.resolveHtmlAttrs(), ctx)
  syncElementAttrs(document.body, ctx.resolveBodyAttrs(), ctx)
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
 * removed, not orphaned. An island has a marker of its own (`prefix`). Of the
 * server's tokens it owns those it asks for: it wrote them there itself.
 */
function syncClassTokens(el: Element, value: string | undefined, prefix: string): void {
  const marker = `${prefix}-class`
  const next = (value ?? '').split(/\s+/).filter(Boolean)
  const previous = (el.getAttribute(marker) ?? '').split(' ').filter(Boolean)
  const sent = (el.getAttribute(`${ATTR}-class`) ?? '').split(' ')
  for (const t of previous) if (!next.includes(t)) el.classList.remove(t)
  const owned: string[] = []
  for (const t of next) {
    if (!previous.includes(t) && !sent.includes(t) && el.classList.contains(t)) continue
    el.classList.add(t)
    owned.push(t)
  }
  if (owned.length > 0) el.setAttribute(marker, owned.join(' '))
  else el.removeAttribute(marker)
  if (el.getAttribute('class') === '') el.removeAttribute('class')
}

/** Sync pyreon-managed attributes on <html> or <body>. An island has markers of its own beside those of the page. */
function syncElementAttrs(el: Element, desired: Record<string, unknown>, ctx: HeadContextValue): void {
  const attrs = safeAttrs(el, desired)
  const prefix = ctx.island ?? ATTR
  const marker = `${prefix}-attrs`
  const managed = Object.keys(attrs)
  // Several heads can have tokens in one `class`, so there it is the marker that a head writes.
  const nodeOf = (name: string) => el.getAttributeNode(name === 'class' ? `${prefix}-class` : name)
  // Remove previously managed attrs that are no longer present
  for (const name of (el.getAttribute(marker) ?? '').split(',')) {
    if (!name || name in attrs) continue
    const written = nodeOf(name)
    if (written && isOthers(written, ctx)) managed.push(name)
    else if (name === 'class') syncClassTokens(el, undefined, prefix)
    else el.removeAttribute(name)
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') syncClassTokens(el, v, prefix)
    else if (el.getAttribute(k) !== v) el.setAttribute(k, v)
    const written = nodeOf(k)
    if (written) writtenBy.set(written, ctx)
  }
  if (managed.length > 0) el.setAttribute(marker, managed.join(','))
  else el.removeAttribute(marker)
}
