import { HEAD_ATTR as ATTR, type HeadContextValue } from './context'
import { isElementEventHandlerAttr } from '@pyreon/core'
import { isHeadAttrSafe } from './attr-guard'
import { applyTitleTemplate } from './title'

/** Tracks managed elements by key — avoids querySelectorAll on every sync */
const managedElements = new Map<string, Element>()

/**
 * Sync the resolved head tags to the real DOM <head>.
 * Uses incremental diffing: matches existing elements by key, patches attributes
 * in-place, adds new elements, and removes stale ones.
 * Also syncs htmlAttrs, bodyAttrs, and applies titleTemplate.
 * No-op on the server (typeof document === "undefined").
 */
function patchExistingTag(
  found: Element,
  tag: { props: Record<string, unknown>; children: string },
  kept: Set<string>,
): void {
  kept.add(found.getAttribute(ATTR) as string)
  patchAttrs(found, tag.props as Record<string, string>)
  const content = String(tag.children)
  if (found.textContent !== content) found.textContent = content
}

function createNewTag(tag: {
  tag: string
  props: Record<string, unknown>
  children: string
  key: unknown
}): void {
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
  for (const [k, v] of Object.entries(tag.props as Record<string, string>)) {
    // The CLIENT half of the same guard `serializeHead` runs. Head has two
    // renderers and the guard existed in neither; fixing only the string one
    // would leave a hydrated page writing what the server refused — and here a
    // handler name is not a byte divergence but a live listener, while a
    // structurally-invalid name makes `setAttribute` THROW and takes the whole
    // head sync down.
    if (!isHeadAttrSafe(k, v, tag.tag, (n) => isElementEventHandlerAttr(el, n))) continue
    el.setAttribute(k, v)
  }
  if (tag.children) el.textContent = tag.children
  document.head.appendChild(el)
  managedElements.set(key, el)
}

export function syncDom(ctx: HeadContextValue): void {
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
      continue
    }

    const key = tag.key as string
    const found = managedElements.get(key)

    if (found && found.tagName.toLowerCase() === tag.tag) {
      patchExistingTag(found, tag as { props: Record<string, unknown>; children: string }, kept)
    } else {
      if (found) {
        found.remove()
        managedElements.delete(key)
      }
      createNewTag(
        tag as { tag: string; props: Record<string, unknown>; children: string; key: unknown },
      )
      kept.add(key)
    }
  }

  // Remove stale elements
  for (const [key, el] of managedElements) {
    if (!kept.has(key)) {
      el.remove()
      managedElements.delete(key)
    }
  }

  syncElementAttrs(document.documentElement, ctx.resolveHtmlAttrs())
  syncElementAttrs(document.body, ctx.resolveBodyAttrs())
}

/** Patch an element's attributes to match the desired props. */
function patchAttrs(el: Element, props: Record<string, string>): void {
  for (let i = el.attributes.length - 1; i >= 0; i--) {
    const attr = el.attributes[i]
    if (!attr || attr.name === ATTR) continue
    if (!(attr.name in props)) el.removeAttribute(attr.name)
  }
  for (const [k, v] of Object.entries(props)) {
    if (!isHeadAttrSafe(k, v, el.tagName.toLowerCase(), (n) => isElementEventHandlerAttr(el, n))) continue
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
function syncClassTokens(el: Element, value: string | undefined): void {
  const marker = `${ATTR}-class`
  const previous = (el.getAttribute(marker) ?? '').split(' ').filter(Boolean)
  const next = (value ?? '').split(/\s+/).filter(Boolean)
  for (const t of previous) if (!next.includes(t)) el.classList.remove(t)
  const owned: string[] = []
  for (const t of next) {
    if (!previous.includes(t) && el.classList.contains(t)) continue
    el.classList.add(t)
    owned.push(t)
  }
  if (owned.length > 0) el.setAttribute(marker, owned.join(' '))
  else el.removeAttribute(marker)
  if (el.getAttribute('class') === '') el.removeAttribute('class')
}

/** Sync pyreon-managed attributes on <html> or <body>. */
function syncElementAttrs(el: Element, attrs: Record<string, string>): void {
  // Remove previously managed attrs that are no longer present
  const managed = el.getAttribute(`${ATTR}-attrs`)
  if (managed) {
    for (const name of managed.split(',')) {
      if (!name || name in attrs) continue
      if (name === 'class') syncClassTokens(el, undefined)
      else el.removeAttribute(name)
    }
  }
  const keys: string[] = []
  for (const [k, v] of Object.entries(attrs)) {
    if (!isHeadAttrSafe(k, v, el.tagName.toLowerCase(), (n) => isElementEventHandlerAttr(el, n))) continue
    keys.push(k)
    if (k === 'class') syncClassTokens(el, v)
    else if (el.getAttribute(k) !== v) el.setAttribute(k, v)
  }
  if (keys.length > 0) {
    el.setAttribute(`${ATTR}-attrs`, keys.join(','))
  } else if (managed) {
    el.removeAttribute(`${ATTR}-attrs`)
  }
}
