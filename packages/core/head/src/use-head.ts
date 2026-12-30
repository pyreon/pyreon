import { onMount, useContext } from '@pyreon/core'
import { _countServerPart, _islandAlone } from '@pyreon/core/internal'
import { effect, getContextOwner, isClient, onScopeDispose } from '@pyreon/reactivity'
import { _address, _currentScope, _lasting } from '@pyreon/reactivity/internal'
import type { HeadContextValue, HeadEntry, HeadTag, UseHeadInput } from './context'
import { createHeadContext, documentAttrValue, HeadContext } from './context'
import { enter, syncDom } from './dom'

/**
 * Cast a strict tag interface to the internal props format, without the
 * entry's `key` (a dedupe identity, never an attribute) and without a value that
 * means "no attribute". A value becomes text here, in the component that says it: one
 * that throws there costs only that component, not the write of the whole page.
 */
function toProps(obj: Record<string, string | undefined>): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    const text = documentAttrValue(v)
    if (text !== null && k !== 'key') result[k] = text
  }

  return result
}

/**
 * The dedupe key of an entry that names its own `key`. Namespaced by tag kind,
 * so a script and a style that share a key are two tags, and an author key
 * never equals a derived one (`script-0`, a meta `name`, a script `src`).
 */
function explicitKey(tag: string, key: string | undefined): string | undefined {
  return key ? `key:${tag}:${key}` : undefined
}

function buildEntry(o: UseHeadInput): HeadEntry {
  const tags: HeadTag[] = []
  if (o.title != null) tags.push({ tag: 'title', key: 'title', children: o.title })
  // Every derived key names its tag kind (`meta:`, `script:` for a `src`,
  // `link-`, `style-`, …), so a meta named `title` or `base`, or a script
  // whose src is `base`, never replaces the <title> or <base> tag.
  // A meta tag is keyed by its name/property, so a page's `og:title`
  // replaces the layout's. Two cases share a name on purpose and must not
  // collapse into one tag: the same name for different `media`
  // (`theme-color` for light and dark), and a property Open Graph allows
  // several times (`article:tag`, `og:locale:alternate`). So `media` is
  // part of the key, and the 2nd, 3rd… use of a key in ONE `useHead` call
  // is keyed `<key>#1`, `<key>#2`… — still replaced position-by-position
  // by a later entry that sets the same list.
  //
  // An explicit `key` replaces all of that: it is the entry's identity for
  // its tag kind (two components' inline scripts with different keys are
  // both kept), does not count as a use of the name, and `toProps` leaves it
  // out so it is never written out.
  const metaUses = new Map<string, number>()
  o.meta?.forEach((m, i) => {
    // A meta without a name/property is keyed by the header or item it
    // declares (`http-equiv`, `itemprop`). A position key made a layout's
    // `charset` (meta-0) and a page's first `http-equiv` (also meta-0) one
    // tag, so the page's replaced the layout's charset.
    const named = m.name ?? m.property ?? m['http-equiv'] ?? m.itemprop
    const base =
      named === undefined ? `meta-${i}` : `meta:${m.media !== undefined ? `${named}|${m.media}` : named}`
    const n = metaUses.get(base) ?? 0
    if (!m.key) metaUses.set(base, n + 1)
    tags.push({
      tag: 'meta',
      key: explicitKey('meta', m.key) ?? (n === 0 ? base : `${base}#${n}`),
      props: toProps(m as Record<string, string | undefined>),
    })
  })
  o.link?.forEach((l, i) => {
    tags.push({
      tag: 'link',
      // `rel` + `href` + every attribute that makes two links to one URL mean
      // different things: an alternate's language (`x-default` and `en-US`
      // often share a URL), a feed's format (RSS and Atom), an icon's `sizes`,
      // a `media` condition. Two links are one tag only when all are equal, so
      // a page still replaces its layout's identical link. `canonical` is one
      // per page whatever its href: a page's replaces its layout's.
      key:
        explicitKey('link', l.key) ??
        (l.href && l.rel !== 'canonical'
          ? ['link', l.rel, l.href, l.hreflang, l.type, l.media, l.sizes].join('|')
          : l.rel
            ? `link-${l.rel}`
            : `link-${i}`),
      props: toProps(l as Record<string, string | undefined>),
    })
  })
  o.script?.forEach((s, i) => {
    const { children, ...rest } = s
    // Default `<script src=...>` tags to non-blocking: if the script
    // has a `src` AND the author hasn't picked a load strategy
    // explicitly (no `type`, `async`, OR `defer`), add `defer` so the
    // script doesn't block HTML parsing. This is the modern best
    // practice — Mozilla's "Web Performance Score" + Google's Core
    // Web Vitals both penalize render-blocking scripts. Inline
    // scripts (no `src`) are left alone (they're explicit synchronous
    // content by design); `type="module"` is also left alone (modules
    // are deferred by default per the HTML spec).
    const noLoadStrategy =
      rest.src !== undefined &&
      rest.type === undefined &&
      rest.async === undefined &&
      rest.defer === undefined
    const propsWithDefault = noLoadStrategy
      ? { ...rest, defer: '' }
      : rest
    tags.push({
      tag: 'script',
      key: explicitKey('script', s.key) ?? (s.src ? `script:${s.src}` : `script-${i}`),
      props: toProps(propsWithDefault as Record<string, string | undefined>),
      ...(children != null ? { children } : {}),
    })
  })
  o.style?.forEach((s, i) => {
    const { children, ...rest } = s
    tags.push({
      tag: 'style',
      key: explicitKey('style', s.key) ?? `style-${i}`,
      props: toProps(rest as Record<string, string | undefined>),
      children,
    })
  })
  o.noscript?.forEach((ns, i) => {
    tags.push({
      tag: 'noscript',
      key: explicitKey('noscript', ns.key) ?? `noscript-${i}`,
      children: ns.children,
    })
  })
  if (o.jsonLd) {
    tags.push({
      tag: 'script',
      key: 'jsonld',
      props: { type: 'application/ld+json' },
      children: JSON.stringify(o.jsonLd),
    })
  }
  if (o.speculationRules) {
    tags.push({
      tag: 'script',
      key: 'speculationrules',
      props: { type: 'speculationrules' },
      children: JSON.stringify(o.speculationRules),
    })
  }
  if (o.base)
    tags.push({
      tag: 'base',
      key: 'base',
      props: toProps(o.base as Record<string, string | undefined>),
    })
  for (const tag of tags) if (tag.children != null) tag.children = documentAttrValue(tag.children) ?? ''

  return {
    tags,
    titleTemplate: o.titleTemplate,
    htmlAttrs: o.htmlAttrs,
    bodyAttrs: o.bodyAttrs,
  }
}

/**
 * The head of an app with a router, for a call in the browser with no `<HeadProvider>` above it. The first call puts it
 * on the root of the app, where every later one finds it, and a `<HeadProvider>` too. An island on a static page has no
 * router: the tags of its page stay as they are.
 */
function appHead(): HeadContextValue | undefined {
  let app = getContextOwner()
  if (!isClient || !app || !_address.peek()?.()) return
  while (app._parent) app = app._parent
  const root = app
  const ctx = createHeadContext()
  // An island can bring a router of its own.
  ctx.island = _islandAlone()
  root.provideContext(HeadContext.id, ctx)
  // A page mounts in one go. Before all of it has registered, a tag of the server that belongs to a later component
  // looks stale: it would be removed and written again, and an inline script would run twice.
  ctx.waits = true
  _countServerPart(1)
  queueMicrotask(() => {
    ctx.waits = undefined
    // An effect: a `titleTemplate` may read a signal, and only the write calls it.
    if (root._isLive()) root.runInScope(() => effect(() => syncDom(ctx)))
    _countServerPart(-1)
  })

  return ctx
}

/**
 * Register head tags (title, meta, link, script, style, noscript, base, jsonLd)
 * for the current component.
 *
 * Accepts a static object or a reactive getter:
 *   useHead({ title: "My Page", meta: [{ name: "description", content: "..." }] })
 *   useHead(() => ({ title: `${count()} items` }))  // updates when signal changes
 *
 * Tags are deduplicated by key — innermost component wins.
 * In the browser it needs a <RouterProvider> above it (`startClient()` brings one) or a <HeadProvider>. On the server
 * `createHandler()` or `renderWithHead()` collects the tags. Anywhere else the call does nothing.
 */
export function useHead(input: UseHeadInput | (() => UseHeadInput)): void {
  const ctx = useContext(HeadContext) ?? appHead()
  if (!ctx) return

  // A render to a string has no scope, also where a test gives it a document.
  const scoped = isClient && _currentScope()
  const id = Symbol()
  const place = _lasting(useHead, input, () => ({}))

  if (typeof input === 'function') {
    if (isClient) {
      // CSR: reactive — re-register whenever signals change
      effect(() => {
        ctx.add(id, buildEntry(input()), place)
        syncDom(ctx)
      })
    } else {
      // SSR: evaluate once synchronously (no effects on server)
      ctx.add(id, buildEntry(input()), place)
    }
  } else {
    ctx.add(id, buildEntry(input), place)
    // The mount hook of an async component never runs: whoever ends the wait has to know that there is something to write.
    if (ctx.waits) syncDom(ctx)
    onMount(() => {
      syncDom(ctx)
    })
  }

  if (scoped) {
    // Not at the write: below a component that says something too, a nested head writes first.
    enter(ctx)
    // Not `onUnmount`, which a component whose setup throws after this call never reaches.
    onScopeDispose(() => {
      ctx.remove(id, place)
      syncDom(ctx)
    })
  }
}
